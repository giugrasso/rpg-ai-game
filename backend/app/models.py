from datetime import UTC, datetime
from enum import Enum
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, field_validator
from sqlmodel import JSON, Column, Field, Relationship, SQLModel


# === Database models ===
class AIModel(SQLModel, table=True):
    """Profil de maître de jeu : prompt système + modèle IA optionnel.

    Le prompt système est envoyé à chaque requête au moteur IA (compatible
    OpenAI), il n'y a plus de modèle "installé" côté serveur comme avec Ollama.
    """

    id: int | None = Field(default=None, primary_key=True)
    name: str
    model: str | None = Field(default=None)  # override de settings.OPENAI_MODEL
    system_prompt: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class User(SQLModel, table=True):
    """Compte local rattaché à un fournisseur d'identité (OIDC).

    Créé à la première connexion d'un « sub » (identifiant subject de
    l'IdP) ; mis à jour à chaque connexion. Les parties créées par un
    utilisateur connecté portent son `user_id` et peuvent être reprises
    depuis n'importe quel appareil.
    """

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    sub: str = Field(index=True, unique=True)
    email: str | None = None
    display_name: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    last_login: datetime = Field(default_factory=lambda: datetime.now(UTC))


# --- Scenario and Game Models ---


class GameMode(str, Enum):
    PVE = "PvE"
    PVP = "PvP"


class Scenario(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str
    description: str
    objectives: str
    mode: GameMode
    max_players: int
    context: str

    # Relations
    roles: list["ScenarioRole"] = Relationship(back_populates="scenario")
    games: list["Game"] = Relationship(back_populates="scenario")


class ScenarioRole(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    scenario_id: UUID | None = Field(foreign_key="scenario.id")
    name: str
    stats: dict[str, int] = Field(default_factory=dict, sa_column=Column(JSON))
    description: str | None = None

    # Relations
    scenario: Scenario | None = Relationship(back_populates="roles")


class Phase(str, Enum):
    AI = "AI"
    PLAYER = "PLAYER"


class Game(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    scenario_id: UUID = Field(foreign_key="scenario.id")
    # Compte propriétaire (OIDC) ; None = partie « invité ». Sert à retrouver
    # et reprendre une partie après connexion.
    user_id: UUID | None = Field(default=None, foreign_key="user.id", index=True)
    actual_turn: int = 0
    # Progression vers l'objectif : n'avance que sur un jet de dé réussi
    # (un échec est un revers à surmonter). `max_successed_turns` atteint →
    # l'objectif est atteint, la partie est gagnée. Des PV <= 0 terminent
    # aussi la partie (défaite).
    successed_turns: int = 0
    max_successed_turns: int = 30
    active: bool = True
    current_player_id: UUID | None = None
    phase: Phase = Field(default=Phase.AI)
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    last_updated: datetime = Field(default_factory=lambda: datetime.now(UTC))

    # Relations
    scenario: Scenario | None = Relationship(back_populates="games")
    players: list["Player"] = Relationship(back_populates="game")
    history_entries: list["History"] = Relationship(back_populates="game")


class Player(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    display_name: str
    role: str
    initiative: int = 0
    order: int = 0
    alive: bool = True
    stats: dict[str, int] = Field(default_factory=dict, sa_column=Column(JSON))
    hp: float
    mp: float
    # Inventaire : liste d'objets {name, description, origin} où origin vaut
    # "depart" (équipement de départ, tiré au hasard selon le profil) ou
    # "trouve" (découvert en cours de partie). Voir app/items.py.
    items: list[dict] = Field(default_factory=list, sa_column=Column(JSON))
    position: str = Field(default="start")
    game_id: UUID = Field(foreign_key="game.id")

    # Relations
    game: Game | None = Relationship(back_populates="players")
    history_entries: list["History"] = Relationship(back_populates="player")


class ChatRole(str, Enum):
    SYSTEM = "system"
    USER = "user"
    ASSISTANT = "assistant"


class History(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    game_id: UUID = Field(foreign_key="game.id")
    player_id: UUID | None = Field(default=None, foreign_key="player.id")
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))
    action_role: ChatRole
    success: bool = True
    result: dict = Field(default_factory=dict, sa_column=Column(JSON))

    # Relations
    game: Game = Relationship(back_populates="history_entries")
    player: Player | None = Relationship(back_populates="history_entries")


# === Pydantic models (for request/response) ===


class CharacterRoleSchema(BaseModel):
    name: str
    stats: dict[str, int]
    description: str | None = None


class ScenarioSchema(BaseModel):
    name: str
    description: str
    objectives: str
    mode: GameMode
    max_players: int
    context: str
    roles: list[CharacterRoleSchema]


class ScenarioRoleResponse(BaseModel):
    """Rôle de personnage tel que renvoyé par l'API (avec son identifiant)."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    scenario_id: UUID
    name: str
    stats: dict[str, int]
    description: str | None = None


class ScenarioResponse(BaseModel):
    """Scénario tel que renvoyé par l'API.

    Les modèles SQLModel (table=True) ne sérialisent que leurs colonnes :
    la relation `roles` serait perdue avec response_model=Scenario. Ce
    schéma Pydantic inclut explicitement les rôles, dont le frontend a
    besoin pour la création de personnage.
    """

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: str
    objectives: str
    mode: GameMode
    max_players: int
    context: str
    roles: list[ScenarioRoleResponse]


class SessionUser(BaseModel):
    """Compte connecté tel que renvoyé par l'API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    sub: str
    email: str | None = None
    display_name: str | None = None


class SessionInfo(BaseModel):
    """État de la connexion : l'authentification est-elle disponible, et
    quel compte (éventuellement) est connecté ?"""

    configured: bool
    user: SessionUser | None = None


class Option(BaseModel):
    id: int
    description: str
    success_rate: float = Field(ge=0.0, le=1.0)  # estimated success rate (0.0 to 1.0)
    # Enjeux de l'option (et non certitudes) : valeurs POSITIVES = récompense
    # appliquée en cas de réussite ; valeurs NÉGATIVES = pertes appliquées en
    # cas d'échec (amplifiées par le risque). ×100 points côté backend.
    health_point_change: float = Field(ge=-1.0, le=1.0)
    mana_point_change: float = Field(ge=-1.0, le=1.0)
    related_stat: str  # e.g. "force", "intelligence", etc.


class FoundItem(BaseModel):
    """Objet que le maître de jeu fait trouver aux joueurs (inventaire)."""

    name: str
    description: str = ""


class AIResponseValidator(BaseModel):
    narration: str
    options: list[Option] = []
    # Événements d'inventaire, occasionnels et justifiés par la scène :
    # objets découverts (items_found) ou perdus (items_lost, par nom).
    items_found: list[FoundItem] = []
    items_lost: list[str] = []

    @field_validator("options", "items_found", "items_lost", mode="before")
    @classmethod
    def validate_lists(cls, v):
        if v is None:
            return []
        return v


class GameSchema(BaseModel):
    scenario_id: UUID
    turn: int = 0
    active: bool = True


class PlayerTurnSchema(BaseModel):
    option_id: int


class DiceRoll(BaseModel):
    """Jet de dé (% d100) effectué pour tenter une option.

    `target` est le seuil effectif de réussite en pourcentage : le jet réussit
    si `roll <= target`. `base_target` est le seuil fixé par le maître de jeu ;
    il est ajusté par la stat du joueur liée à l'option (écart à la moyenne
    10, doublé, en points de pourcentage). Renvoyé au frontend pour animer le
    dé et informer le joueur de l'influence de ses stats.
    """

    roll: int = Field(ge=1, le=100)
    base_target: int = Field(ge=0, le=100)
    target: int = Field(ge=0, le=100)
    success: bool
    # Stat du joueur prise en compte pour ce jet (null si l'option n'y est
    # pas liée ou si le joueur ne la possède pas).
    stat: str | None = None
    stat_value: int | None = None
    # Points ajoutés au seuil de base (négatif = malus), 0 si sans effet.
    modifier: int = 0
    # Progression vers l'objectif gagnée en cas de réussite : d'autant plus
    # grande que l'option est risquée (sûre +1 … désespérée +5 ;
    # 0 = action impossible).
    gain: int = 0
    # Conséquences appliquées au joueur (signées) : en cas de réussite, les
    # valeurs positives déclarées par le maître de jeu (récompenses) ; en cas
    # d'échec, les valeurs négatives déclarées (enjeux), amplifiées par le
    # risque, plus une petite fatigue. 0 = sans effet.
    hp_change: float = 0.0
    mp_change: float = 0.0


class PlayerTurnResult(BaseModel):
    """État de la partie après un tour joueur, augmenté du jet de dé.

    Les champs de `Game` sont repris au premier niveau (le frontend et les
    smoke tests lisent déjà `phase` / `actual_turn`) ; seul le dé est ajouté.
    """

    id: UUID
    scenario_id: UUID
    actual_turn: int
    successed_turns: int
    max_successed_turns: int
    active: bool
    current_player_id: UUID | None
    phase: Phase
    created_at: datetime
    last_updated: datetime
    dice: DiceRoll
