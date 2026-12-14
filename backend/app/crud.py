from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import selectinload
from sqlmodel import SQLModel, asc, select

from app.core.config import settings
from app.models import (
    AIModel,
    CharacterRoleSchema,
    Game,
    History,
    Player,
    Scenario,
    ScenarioRole,
    User,
)

# === Database management ===


async def destroy_db():
    """Destroy all tables in the database."""

    engine = create_async_engine(
        str(settings.SQLALCHEMY_DATABASE_URI),
        echo=True,
        future=True,
    )

    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.drop_all)


# === Gamemaster CRUD operations ===


async def get_gamemasters(db: AsyncSession):
    """Retrieve all gamemasters from the database."""
    result = await db.execute(select(AIModel))
    return result.scalars().all()


async def create_gamemaster(db: AsyncSession, gamemaster: AIModel) -> AIModel:
    """Create a new gamemaster in the database."""
    db.add(gamemaster)
    await db.commit()
    await db.refresh(gamemaster)
    return gamemaster


async def get_gamemaster(db: AsyncSession, gamemaster_id: int) -> AIModel | None:
    """Retrieve a gamemaster by its ID."""
    result = await db.execute(select(AIModel).where(AIModel.id == gamemaster_id))
    return result.scalars().first()


async def delete_gamemaster(db: AsyncSession, gamemaster: AIModel) -> None:
    """Delete a gamemaster from the database."""
    await db.delete(gamemaster)
    await db.commit()


async def get_gamemaster_by_name(db: AsyncSession, name: str) -> AIModel | None:
    """Retrieve a gamemaster profile by its name."""
    result = await db.execute(select(AIModel).where(AIModel.name == name))
    return result.scalars().first()


# === Scenario CRUD operations ===


async def get_scenarios(db: AsyncSession):
    """Retrieve all scenarios with their roles."""
    result = await db.execute(
        select(Scenario).options(selectinload(Scenario.roles))  # type: ignore
    )
    scenarios = result.scalars().all()
    return scenarios


async def is_scenario_name_existing(db: AsyncSession, name: str) -> bool:
    """Check if a scenario with the given name already exists."""
    result = await db.execute(select(Scenario).where(Scenario.name == name))
    scenario = result.scalars().first()
    return scenario is not None


async def create_scenario(db: AsyncSession, scenario: Scenario) -> Scenario:
    """Create a new scenario in the database."""
    db.add(scenario)
    await db.commit()
    await db.refresh(scenario)
    return scenario


async def add_roles_to_scenario(
    db: AsyncSession, scenario_id: UUID, roles: list[CharacterRoleSchema]
) -> list["ScenarioRole"]:
    """Add roles to a scenario and return the created roles."""
    created_roles: list[ScenarioRole] = []

    try:
        for role_data in roles:
            role = ScenarioRole(
                scenario_id=scenario_id,
                name=role_data.name,
                stats=role_data.stats,
                description=role_data.description,
            )
            db.add(role)
            created_roles.append(role)

        await db.commit()

        # Recharge les IDs générés en DB
        for role in created_roles:
            await db.refresh(role)

    except Exception:
        await db.rollback()
        raise

    return created_roles


async def get_scenario(db: AsyncSession, scenario_id: UUID) -> Scenario | None:
    """Retrieve a scenario by its ID."""
    result = await db.execute(
        select(Scenario)
        .where(Scenario.id == scenario_id)
        .options(selectinload(Scenario.roles))  # type: ignore
    )
    return result.scalars().first()


async def delete_scenario(db: AsyncSession, scenario: Scenario) -> None:
    """Delete a scenario from the database."""
    await db.delete(scenario)
    await db.commit()


# === Game CRUD operations ===


async def get_games(
    db: AsyncSession, user_id: UUID | None = None
) -> Sequence[Game]:
    """Récupérer les parties avec leur scénario.

    `user_id` renseigné : uniquement les parties de ce compte. `user_id`
    vide (invité) : uniquement les parties SANS compte (`user_id IS NULL`) —
    les parties rattachées à un compte connecté ne sont jamais listées pour
    un invité (elles lui restent invisibles).
    """
    query = select(Game).options(selectinload(Game.scenario))  # type: ignore
    if user_id is None:
        query = query.where(Game.user_id.is_(None))
    else:
        query = query.where(Game.user_id == user_id)
    result = await db.execute(query)
    return result.scalars().all()


# === Users (comptes OIDC) ===


async def get_user_by_id(db: AsyncSession, user_id: UUID) -> User | None:
    """Récupérer un compte par son identifiant local."""
    result = await db.execute(select(User).where(User.id == user_id))
    return result.scalar_one_or_none()


async def get_user_by_sub(db: AsyncSession, sub: str) -> User | None:
    """Récupérer un compte par son identifiant « subject » chez l'IdP."""
    result = await db.execute(select(User).where(User.sub == sub))
    return result.scalar_one_or_none()


async def upsert_oidc_user(
    db: AsyncSession,
    *,
    sub: str,
    email: str | None,
    display_name: str | None,
) -> User:
    """Créer ou rafraîchir le compte local d'un utilisateur OIDC connecté."""
    user = await get_user_by_sub(db, sub)
    now = datetime.now(UTC)
    if user is None:
        user = User(sub=sub, email=email, display_name=display_name, last_login=now)
        db.add(user)
    else:
        user.email = email
        user.display_name = display_name
        user.last_login = now
    await db.commit()
    await db.refresh(user)
    return user


async def create_game(db: AsyncSession, game: Game) -> Game:
    """Create a new game in the database."""
    db.add(game)
    await db.commit()
    await db.refresh(game)
    return game


async def get_game(db: AsyncSession, game_id: UUID) -> Game | None:
    """Retrieve a game by its ID."""
    result = await db.execute(
        select(Game)
        .where(Game.id == game_id)
        .options(
            selectinload(Game.players),  # type: ignore
            selectinload(Game.scenario),  # type: ignore
        )
    )
    return result.scalars().first()


async def delete_game(db: AsyncSession, game: Game) -> None:
    """Delete a game and everything linked to it (history, players)."""
    game_id = game.id
    # Les FK game_id sont NOT NULL : en supprimant le jeu directement,
    # SQLAlchemy tenterait de désocier les enfants (UPDATE ... SET game_id = NULL)
    # → IntegrityError. On supprime donc d'abord explicitement les entrées liées.
    await db.execute(delete(History).where(History.game_id == game_id))
    await db.execute(delete(Player).where(Player.game_id == game_id))
    await db.execute(delete(Game).where(Game.id == game_id))
    await db.commit()


async def update_game(db: AsyncSession, game: Game) -> Game:
    """Update a game's information in the database."""
    # Le tri « parties les plus récentes » de l'accueil s'appuie sur ce
    # champ : il doit refléter la dernière activité, pas la création.
    game.last_updated = datetime.now(UTC)
    db.add(game)
    await db.commit()
    await db.refresh(game)
    return game


# === Player CRUD operations ===


async def get_players(db: AsyncSession) -> Sequence[Player]:
    """Retrieve all players with their games."""
    result = await db.execute(
        select(Player).options(selectinload(Player.game))  # type: ignore
    )
    return result.scalars().all()


async def create_player(db: AsyncSession, player: Player) -> Player:
    """Create a new player in the database."""
    db.add(player)
    await db.commit()
    await db.refresh(player)
    return player


async def get_player(db: AsyncSession, player_id: UUID) -> Player | None:
    """Retrieve a player by its ID."""
    result = await db.execute(
        select(Player).where(Player.id == player_id).options(selectinload(Player.game))  # type: ignore
    )
    return result.scalars().first()


async def delete_player(db: AsyncSession, player: Player) -> None:
    """Delete a player from the database."""
    await db.delete(player)
    await db.commit()


async def get_players_by_game(db: AsyncSession, game_id: UUID) -> Sequence[Player]:
    """Retrieve all players for a specific game."""
    result = await db.execute(
        select(Player)
        .where(Player.game_id == game_id)
        .options(selectinload(Player.game))  # type: ignore
    )
    return result.scalars().all()


async def update_player(db: AsyncSession, player: Player) -> Player:
    """Update a player's information in the database."""
    db.add(player)
    await db.commit()
    await db.refresh(player)
    return player


# === History CRUD operations ===


async def create_history_entry(db: AsyncSession, history_entry: "History") -> "History":
    """Create a new history entry in the database."""
    db.add(history_entry)
    await db.commit()
    await db.refresh(history_entry)
    return history_entry


async def get_history_by_game(db: AsyncSession, game_id: UUID) -> Sequence["History"]:
    """Retrieve all history entries for a specific game."""
    result = await db.execute(
        select(History)
        .where(History.game_id == game_id)
        .order_by(asc(History.timestamp))
        .options(selectinload(History.player))  # type: ignore
    )
    return result.scalars().all()


async def get_history_by_player(
    db: AsyncSession, player_id: UUID
) -> Sequence["History"]:
    """Retrieve all history entries for a specific player."""
    result = await db.execute(
        select(History)
        .where(History.player_id == player_id)
        .options(selectinload(History.game))  # type: ignore
    )
    return result.scalars().all()
