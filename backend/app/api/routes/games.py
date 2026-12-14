import ast
from random import randint
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel.ext.asyncio.session import AsyncSession

from app import crud, models
from app.core.ai import AIEngineError, AIEngineNotConfigured, chat_completion
from app.core.auth import get_current_user
from app.core.db import get_session
from app.items import MAX_ITEMS
from app.models import User
from app.prompts import GAME_MASTER_NAME, SYSTEM_PROMPT

router = APIRouter()


def _inventory_line(player: models.Player) -> str:
    """Inventaire du joueur tel qu'il est présenté au maître de jeu."""
    items = player.items or []
    if not items:
        return "no items"
    return ", ".join(str(it.get("name", "?")) for it in items)


def _next_alive_player(
    players_sorted: list[models.Player], current_id: UUID | None
) -> UUID | None:
    """Prochain personnage VIVANT dans l'ordre de passage (coopératif).

    Les personnages hors de combat (PV <= 0) sont sautés. Si tout le monde
    est tombé, le personnage courant est conservé (la scène finale concerne
    toute l'équipe). En solo, le tour reste au même personnage.
    """
    if not players_sorted:
        return current_id
    index = next(
        (i for i, p in enumerate(players_sorted) if p.id == current_id), None
    )
    if index is None:
        return players_sorted[0].id
    count = len(players_sorted)
    for step in range(1, count + 1):
        candidate = players_sorted[(index + step) % count]
        if candidate.alive:
            return candidate.id
    return current_id


async def _ask_game_master(db: AsyncSession, messages: list[dict]) -> str:
    """Appelle le moteur IA (compatible OpenAI) avec le profil game_master.

    Le system prompt du profil (table AIModel) est envoyé à chaque requête ;
    le profil peut surcharger le modèle par défaut (AIModel.model).
    """
    profile = await crud.get_gamemaster_by_name(db, GAME_MASTER_NAME)
    system_prompt = profile.system_prompt if profile else SYSTEM_PROMPT
    model = profile.model if profile else None

    try:
        return await chat_completion(messages, system=system_prompt, model=model)
    except AIEngineNotConfigured as exc:
        raise HTTPException(
            status_code=503, detail=f"Moteur IA non configuré : {exc}"
        )
    except AIEngineError as exc:
        raise HTTPException(status_code=502, detail=f"Moteur IA : {exc}")


def _parse_ai_response(
    raw: str, allow_empty_options: bool = False
) -> models.AIResponseValidator:
    """Valide la réponse du maître de jeu, même bruitée.

    Les moteurs locaux ajoutent parfois du texte autour du JSON
    (« JSON uniquement ci-dessous. », un bloc ```json … ```). On tente donc,
    dans l'ordre : le texte tel quel, le premier objet JSON du texte, puis un
    littéral Python. Sans recours possible, on renvoie une 500 détaillée.

    Une réponse sans aucune option est également rejetée : sans option, le
    joueur n'aurait plus rien à choisir et la partie serait bloquée. Seule
    exception : une partie terminée (scène finale), où l'absence d'options
    est attendue (`allow_empty_options`).
    """
    candidates = [raw]

    start, end = raw.find("{"), raw.rfind("}")
    if start != -1 and end > start:
        candidates.append(raw[start : end + 1])

    last_error: Exception | None = None
    for candidate in candidates:
        try:
            message = models.AIResponseValidator.model_validate_json(candidate)
        except Exception as exc:  # noqa: BLE001 — on tente la candidate suivante
            last_error = exc
            continue
        if not message.options and not allow_empty_options:
            last_error = ValueError("no option proposed")
            continue
        return message

    try:
        message = models.AIResponseValidator.model_validate(ast.literal_eval(raw))
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=(
                f"Invalid response format from AI: {last_error} "
                f"(Python literal: {exc})\nRaw: {raw}"
            ),
        ) from exc
    if not message.options and not allow_empty_options:
        raise HTTPException(
            status_code=500,
            detail=f"Invalid response format from AI: no option proposed\nRaw: {raw}",
        )
    return message


async def _ask_and_parse(
    db: AsyncSession,
    messages: list[dict],
    attempts: int = 2,
    allow_empty_options: bool = False,
) -> models.AIResponseValidator:
    """Interroge le maître de jeu et valide sa réponse, avec une relance.

    Les moteurs locaux omettent parfois entièrement le format JSON. On
    relance alors une fois en rejouant la réponse brute et en exigeant le
    JSON ; sans recours possible, la 500 détaillée du parseur remonte.
    """
    conversation = list(messages)
    for attempt in range(attempts):
        raw = await _ask_game_master(db, conversation)

        print(f"Réponse brute de l'IA : {raw}")

        try:
            return _parse_ai_response(raw, allow_empty_options=allow_empty_options)
        except HTTPException:
            if attempt == attempts - 1:
                raise
            retry_msg = (
                "Your response is not usable: it must be a "
                "JSON object. Reformat exactly the same response in the "
                "expected JSON format, with no text outside the JSON."
            )
            if not allow_empty_options:
                retry_msg += (
                    " The object must include at least one option (2 or 3)."
                )
            conversation = conversation + [
                {"role": models.ChatRole.ASSISTANT.value, "content": raw},
                {"role": models.ChatRole.USER.value, "content": retry_msg},
            ]

    raise AssertionError("inatteignable : la boucle lève ou retourne")


async def _apply_item_changes(
    db: AsyncSession, game: models.Game, ai_message: models.AIResponseValidator
) -> None:
    """Applique les événements d'inventaire annoncés par le maître de jeu.

    `items_found` ajoute des objets à l'inventaire du joueur courant
    (inventaire limité à MAX_ITEMS, doublons ignorés) ; `items_lost` retire
    les objets dont le nom correspond. Rien n'est appliqué une fois la
    partie terminée (l'épilogue ne redistribue pas d'équipement).
    """
    if not game.active:
        return
    player = next((p for p in game.players if p.id == game.current_player_id), None)
    if player is None:
        return

    items: list[dict] = list(player.items or [])
    changed = False
    for found in ai_message.items_found:
        name = found.name.strip()
        if not name or len(items) >= MAX_ITEMS:
            continue
        if any(str(it.get("name", "")).lower() == name.lower() for it in items):
            continue
        items.append(
            {
                "name": name,
                "description": found.description.strip(),
                "origin": "trouve",
            }
        )
        changed = True
    if ai_message.items_lost:
        lost = {name.strip().lower() for name in ai_message.items_lost if name.strip()}
        kept = [it for it in items if str(it.get("name", "")).lower() not in lost]
        if len(kept) != len(items):
            items = kept
            changed = True
    if changed:
        player.items = items
        await crud.update_player(db, player)


@router.get("/games", response_model=list[models.Game])
async def get_games(
    db: AsyncSession = Depends(get_session),
    user: User | None = Depends(get_current_user),
):
    """Liste des parties : celles du compte connecté, ou toutes (invité)."""
    return await crud.get_games(db, user_id=user.id if user else None)


@router.post("/game", response_model=models.Game, status_code=201)
async def create_game(
    game: models.GameSchema,
    db: AsyncSession = Depends(get_session),
    user: User | None = Depends(get_current_user),
):
    """Crée une partie ; elle est rattachée au compte connecté s'il y en a un
    (sinon partie « invité », rattachable plus tard à aucune — mode actuel)."""
    scenario = await crud.get_scenario(db, game.scenario_id)
    if scenario is None:
        raise HTTPException(status_code=404, detail="Scenario not found")
    game_obj = models.Game(
        scenario_id=game.scenario_id,
        user_id=user.id if user else None,
        actual_turn=game.turn,
        active=game.active,
        current_player_id=None,
    )
    await crud.create_game(db, game_obj)
    return game_obj


@router.get("/game/{game_id}", response_model=models.Game)
async def get_game(
    game_id: UUID,
    db: AsyncSession = Depends(get_session),
    user: User | None = Depends(get_current_user),
):
    game = await crud.get_game(db, game_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    # Une partie rattachée à un compte n'est visible que par son propriétaire :
    # un invité (pas de compte) ne peut pas non plus y accéder, et encore moins
    # la partie d'un joueur connecté. Les parties SANS compte (user_id None,
    # créées par des invités) restent accessibles à tous.
    if game.user_id is not None and (user is None or game.user_id != user.id):
        raise HTTPException(status_code=404, detail="Game not found")
    return game


@router.get("/game/{game_id}/players", response_model=list[models.Player])
async def get_game_players(
    game_id: UUID, db: AsyncSession = Depends(get_session)
):
    """Personnages d'une partie, dans l'ordre de passage (coopératif)."""
    game = await crud.get_game(db, game_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    players = await crud.get_players_by_game(db, game_id)
    return sorted(players, key=lambda p: p.order)


@router.delete("/game/{game_id}", status_code=204)
async def delete_game(
    game_id: UUID,
    db: AsyncSession = Depends(get_session),
    user: User | None = Depends(get_current_user),
):
    """Supprime une partie (historique et personnages inclus).

    Contrôle d'accès : une partie rattachée à un compte n'est supprimable
    que par son propriétaire (sinon 404 — même principe que le GET, la partie
    n'est pas révélée). Les parties SANS compte (invité) restent supprimables
    par tous, pour annuler un rassemblement qui n'a pas encore été lancé.
    """
    game = await crud.get_game(db, game_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    if game.user_id is not None and (user is None or game.user_id != user.id):
        raise HTTPException(status_code=404, detail="Game not found")
    await crud.delete_game(db, game)


@router.post("/game/{game_id}/roll_initiative", response_model=list[models.Player])
async def roll_initiative(game_id: UUID, db: AsyncSession = Depends(get_session)):
    game = await crud.get_game(db, game_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    # L'initiative se tire au rassemblement de l'équipe, une seule fois :
    # la relancer en cours de partie désorganiserait l'ordre de passage
    # (le joueur courant est fixé dès le premier tirage).
    if game.actual_turn > 0 or game.current_player_id is not None:
        raise HTTPException(
            status_code=409,
            detail="L'initiative a déjà été tirée pour cette partie",
        )

    players = await crud.get_players_by_game(db, game_id)
    if not players:
        raise HTTPException(status_code=404, detail="No players found for this game")

    import random

    # Roll initiative for each player and assign turn order
    for player in players:
        player.initiative = random.randint(1, 20) + player.stats.get("dexterity", 0)
        await crud.update_player(db, player)

    # Sort players by turn order descending
    players = sorted(players, key=lambda p: p.initiative, reverse=True)

    # Set players' order based on initiative
    for index, player in enumerate(players):
        player.order = index + 1
        await crud.update_player(db, player)

    # Set the current player to the one with the highest initiative
    game.current_player_id = players[0].id
    await crud.update_game(db, game)

    return players


@router.get("/game/{game_id}/history", response_model=list[models.History])
async def get_game_history(game_id: UUID, db: AsyncSession = Depends(get_session)):
    game = await crud.get_game(db, game_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    history_entries = await crud.get_history_by_game(db, game_id)
    return history_entries


@router.post(
    "/game/{game_id}/player_turn", response_model=models.PlayerTurnResult
)
async def play_player_turn(
    game_id: UUID,
    turn_data: models.PlayerTurnSchema,
    db: AsyncSession = Depends(get_session),
):
    """
    Joue un tour pour le joueur en cours, en fonction de l'option choisie.

    Un jet de dé (% d100) est lancé contre le taux de réussite de l'option :
    il est renvoyé avec l'état de la partie pour être animé côté frontend.
    """
    game = await crud.get_game(db, game_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    # Une partie terminée (victoire ou défaite) n'accepte plus de tour :
    # sans cette garde, l'API laisserait jouer après 30/30 ou après la mort
    # du personnage (le frontend bloque, mais pas l'API).
    if not game.active:
        raise HTTPException(
            status_code=409, detail="This game is already finished"
        )

    if game.phase != models.Phase.PLAYER:
        raise HTTPException(status_code=400, detail="It's not the player's turn")

    players = game.players
    actual_player = next((p for p in players if p.id == game.current_player_id), None)

    if actual_player is None:
        raise HTTPException(status_code=500, detail="Current player not found")

    # Récupérer l'option choisie
    option_id = turn_data.option_id

    # On récupère l'option choisie dans l'historique
    history_entries = await crud.get_history_by_game(db, game_id)
    if not history_entries:
        raise HTTPException(status_code=404, detail="No history found for this game")

    last_entry = history_entries[-1]

    options = last_entry.result.get("options", [])
    chosen_option = None

    for option in options:
        if option.get("id") == option_id:
            chosen_option = option
            break

    if not chosen_option or not chosen_option.get("description"):
        raise HTTPException(status_code=400, detail="Invalid option selected")

    option_description = chosen_option["description"]
    option_success_rate = chosen_option.get("success_rate", 1.0)

    # Jet de dé : l'option réussit si le jet (% d100) reste sous le seuil.
    # Le seuil fixé par le maître de jeu est ajusté par la stat du joueur
    # liée à l'option : écart à la moyenne (10) doublé, en points de
    # pourcentage (force 18 → +16, courage 8 → -4).
    related_stat = chosen_option.get("related_stat")
    stat_value = actual_player.stats.get(related_stat) if related_stat else None
    modifier = (stat_value - 10) * 2 if stat_value is not None else 0
    # Une action jugée impossible (taux nul) reste impossible : aucune stat
    # ne peut la sauver.
    if option_success_rate <= 0:
        modifier = 0
    base_target = int(option_success_rate * 100)
    target = max(0, min(100, base_target + modifier))
    # Gestion du risque : plus l'option est risquée, plus elle rapporte de
    # progression en cas de réussite (option sûre → +1, moyenne → +2/+3,
    # risquée → +4, désespérée → +5). Sans cela, l'option la plus sûre
    # serait toujours optimale et le joueur n'aurait aucune raison de
    # prendre des risques. Une action impossible (taux nul) ne rapporte rien.
    gain = (
        0
        if option_success_rate <= 0
        else 1 + int((1 - option_success_rate) * 4 + 0.5)
    )
    roll = randint(1, 100)
    success = roll <= target

    # Conséquences du jet : la réussite rapporte, l'échec fait perdre.
    # Les valeurs déclarées par le maître de jeu sur l'option sont des
    # ENJEUX (et non des certitudes) :
    # - réussite → les valeurs POSITIVES déclarées (récompenses : soins,
    #   butin, mana retrouvé) s'appliquent intégralement, en plus de la
    #   progression ;
    # - échec → les valeurs NÉGATIVES déclarées (dégâts, mana gaspillé)
    #   s'appliquent, amplifiées par le risque : plus l'option est
    #   risquée, plus la chute fait mal. Une option neutre ne coûte qu'un
    #   peu de fatigue.
    risk = 1.0 - option_success_rate
    declared_hp = float(chosen_option.get("health_point_change", 0.0))
    declared_mp = float(chosen_option.get("mana_point_change", 0.0))
    if success:
        hp_change = round(max(0.0, declared_hp) * 100.0, 1)
        mp_change = round(max(0.0, declared_mp) * 100.0, 1)
    else:
        hp_change = round(-(max(0.0, -declared_hp) * 100.0 + risk * 8.0), 1)
        mp_change = round(-max(0.0, -declared_mp) * 100.0, 1)

    dice = models.DiceRoll(
        roll=roll,
        base_target=base_target,
        target=target,
        success=success,
        stat=related_stat if stat_value is not None else None,
        stat_value=stat_value,
        modifier=modifier,
        # Un échec ne rapporte rien : le gain enregistré vaut 0 (sinon la
        # donnée stockée dans l'historique serait trompeuse).
        gain=gain if success else 0,
        hp_change=hp_change,
        mp_change=mp_change,
    )

    print(
        f"Player {actual_player.display_name} selected option {option_id}: {option_description} "
        f"(roll={roll}, base_target={base_target}, modifier={modifier}, target={target}, "
        f"success={success}, gain={gain}, hp_change={hp_change}, mp_change={mp_change})"
    )

    # Applique les conséquences sur le joueur
    actual_player.hp = max(0.0, min(100.0, actual_player.hp + hp_change))
    actual_player.mp = max(0.0, min(100.0, actual_player.mp + mp_change))
    if actual_player.hp <= 0:
        # PV à 0 : le personnage est hors de combat.
        actual_player.alive = False
        # Coopératif : la partie ne se termine que si TOUTE l'équipe est hors
        # de combat — les survivants continuent. En solo, il n'y a qu'un seul
        # personnage : sa mort met fin à l'aventure (comportement historique).
        if not any(p.alive for p in players):
            game.active = False
            print(f"💀 {actual_player.display_name} est hors de combat : la partie est perdue !")
        else:
            print(
                f"💀 {actual_player.display_name} est hors de combat — "
                "l'équipe continue sans lui !"
            )
    await crud.update_player(db, actual_player)

    # On place l'option choisie dans l'historique. Le dé est enregistré : le
    # frontend l'anime, et le maître de jeu le découvre via la narration
    # (stat et modificateur inclus, pour qu'il tienne compte de cet ajustement).
    stat_note = ""
    if modifier != 0 and related_stat and stat_value is not None:
        stat_note = (
            f" (base threshold {base_target} "
            f"{'raised' if modifier > 0 else 'lowered'} to {target} "
            f"by {related_stat} {stat_value}: {modifier:+d})"
        )
    # Les conséquences chiffrées sont transmises au maître de jeu : il les
    # narrera (blessures, soulagement, efforts) en restant cohérent.
    consequence_note = ""
    if hp_change > 0 or mp_change > 0:
        gains = []
        if hp_change > 0:
            gains.append(f"+{hp_change:g} HP")
        if mp_change > 0:
            gains.append(f"+{mp_change:g} mana")
        consequence_note = " Gains: " + ", ".join(gains) + "."
    elif hp_change < 0 or mp_change < 0:
        losses = []
        if hp_change < 0:
            losses.append(f"{hp_change:g} HP")
        if mp_change < 0:
            losses.append(f"{mp_change:g} mana")
        consequence_note = " Losses: " + ", ".join(losses) + "."
    history_entry = models.History(
        game_id=game.id,
        player_id=actual_player.id,
        action_role=models.ChatRole.USER,
        success=success,
        result={
            "narration": (
                f"{actual_player.display_name} chooses option {option_id}: "
                f"{option_description}. Dice roll: {roll} against a threshold of "
                f"{target}{stat_note} — "
                + (
                    f"success! +{gain} toward the objective{consequence_note}"
                    if success
                    else f"failure... no progress toward the objective{consequence_note}"
                )
            ),
            "options": [],
            "dice": dice.model_dump(),
        },
    )

    await crud.create_history_entry(db, history_entry)
    # On passe le tour à l'IA. Le joueur courant NE change pas ici : le
    # maître de jeu narrera la conséquence de SON action (inventaire et
    # événements d'objets qui lui sont liés). Le passage au personnage
    # suivant a lieu une fois le récit rédigé — voir play_ai_turn (tourner
    # ici ferait tourner deux fois par manche en coopératif).
    game.phase = models.Phase.AI

    # Conception : la progression vers l'objectif n'avance que sur un jet
    # réussi — un échec est un revers à surmonter, pas un progrès. Le gain
    # dépend du risque de l'option (voir plus haut). À 30/30, l'objectif est
    # atteint. Une mort (PV <= 0) met fin à la partie.
    if success and game.active:
        game.successed_turns = min(
            game.max_successed_turns, game.successed_turns + gain
        )
        if game.successed_turns >= game.max_successed_turns:
            game.active = False
            print("🏁 Objectif atteint : la partie est terminée !")

    await crud.update_game(db, game)

    # Le dé est ajouté à l'état de la partie pour animation côté frontend
    return models.PlayerTurnResult(**game.model_dump(), dice=dice)


@router.post("/game/{game_id}/ai_turn", response_model=models.Game)
async def play_ai_turn(game_id: UUID, db: AsyncSession = Depends(get_session)):
    """
    Joue un tour : soit l'IA parle (si c'est son tour), soit le joueur exécute une action.
    """
    game = await crud.get_game(db, game_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    json_exemple = models.AIResponseValidator(
        narration="You enter a dark, smoky tavern, where the smell of ale and aged wood fills the air. At the back of the room, a group of mercenaries talks in low voices around a table. They seem nervous, casting furtive glances toward the door.",
        options=[
            models.Option(
                id=1,
                description="You approach the group of mercenaries and ask if they need help.",
                success_rate=0.7,
                health_point_change=0.0,
                mana_point_change=0.0,
                related_stat="courage",
            ),
            models.Option(
                id=2,
                description="You decide to stay apart and observe the group to learn more about them.",
                success_rate=0.5,
                health_point_change=0.0,
                mana_point_change=0.0,
                related_stat="intelligence",
            ),
            models.Option(
                id=3,
                description="You order a drink at the bar and try to mix with the other patrons to gather information.",
                success_rate=0.6,
                health_point_change=0.0,
                mana_point_change=0.0,
                related_stat="charisma",
            ),
        ],
        # Les événements d'inventaire restent vides dans l'exemple : le
        # maître de jeu ne les utilise que lorsque la scène le justifie.
        items_found=[],
        items_lost=[],
    )

    players = game.players

    if game.phase == "AI":
        # C'est le tour de l'IA

        if game.actual_turn == 0:
            # Premier tour : l'IA décrit la scène
            scenario = game.scenario
            if not scenario:
                raise HTTPException(
                    status_code=404, detail="Scenario not found for this game"
                )

            # Prompt qui permet de souhaiter la bienvenue aux joueurs (en donnant les détails des joueurs à l'IA) dans le scénario
            prompt = f"The scenario is the following: {scenario.context}.\n\n"
            prompt += "The players are: \n"
            for player in players:
                prompt += f"\t{player.display_name}, a {player.role} with {player.hp} hit points and {player.mp} mana points. \n"
                prompt += f"\t\t{player.display_name}'s statistics are: {player.stats} and initiative {player.initiative}. \n"
                prompt += f"\t\t{player.display_name}'s inventory: {_inventory_line(player)}. \n"
            prompt += "\n\n**Welcome the players** by **introducing the scenario** and **reminding them why they are here**, describe the scene giving the information about where the players are and what they see, then propose possible action options to the current player.\n"
            prompt += f"\n\nRespond strictly in the requested JSON format, in English, without adding anything else.\n\nThe schema is as follows:\n{models.AIResponseValidator.model_json_schema()}"

            # prompt += f"\n\nVoici un exemple de réponse au format JSON attendu:\n{json_exemple.model_dump()}\n\n"

            # Récupération du joueur avec l'initiative la plus haute
            actual_player = next(
                (p for p in players if p.id == game.current_player_id), None
            )

            if actual_player is None:
                raise HTTPException(status_code=500, detail="Current player not found")

            prompt += f"\nIt is {actual_player.display_name}'s turn, who has the highest initiative. "
            if len(players) > 1:
                prompt += (
                    f"There are {len(players)} of them travelling together: each "
                    "with their own character, and they act in turn. "
                )

            print(f"Prompt pour l'IA : {prompt}")

            # Enregistre l'entrée d'historique
            history_entry = models.History(
                game_id=game.id,
                player_id=None,
                action_role=models.ChatRole.USER,
                success=True,
                result={
                    "narration": prompt,
                    "options": [],
                },  # Options vides pour l'instant
            )

            await crud.create_history_entry(db, history_entry)

            ai_message = await _ask_and_parse(
                db, [{"role": models.ChatRole.USER.value, "content": prompt}]
            )

            await _apply_item_changes(db, game, ai_message)

            print(f"Réponse de l'IA : {ai_message}")

            # Enregistre l'entrée d'historique
            history_entry = models.History(
                game_id=game.id,
                player_id=game.current_player_id,
                action_role=models.ChatRole.ASSISTANT,
                success=True,
                result=ai_message.model_dump(),
            )

            await crud.create_history_entry(db, history_entry)
            game.actual_turn += 1
            game.phase = models.Phase.PLAYER
            await crud.update_game(db, game)

        else:
            # Ce n'est pas le tour 0
            # On récupère l'historique pour "messages" à envoyer à l'IA
            # On ajoute l'ordre de répondre au format attendu par l'IA (dernier message = ordre)

            progression_percents: float = (
                float(game.successed_turns) / float(game.max_successed_turns)
            ) * 100.0
            progression_msg: str = ""

            if not game.active:
                # Partie terminée (victoire ou défaite) : ce tour du MJ est
                # la scène finale — il conclut l'histoire et ne propose plus
                # d'options (le frontend affichera le bilan de partie).
                victory = game.successed_turns >= game.max_successed_turns
                if victory:
                    progression_msg = (
                        "⚠️ The game is OVER: the players have reached the objective. "
                        "Now write the FINAL SCENE that closes the adventure: the epilogue "
                        "(where the characters are, what they have become, a touch "
                        "of emotion). Do NOT propose ANY option: respond with \"options\": [] "
                        "(empty list). This is the very last message of the story."
                    )
                else:
                    # Défaite : les points de vie à zéro (PV <= 0) mettent fin à
                    # la partie — les personnages sont MORTS. En solo, le seul
                    # personnage est tombé ; en coopératif, toute l'équipe. Le
                    # message doit être sans ambiguïté : sinon le maître de jeu
                    # lit l'« échec » du jet comme un contretemps narratif et
                    # continue l'action (le personnage se relève...) au lieu
                    # d'écrire la mort et la fin.
                    fallen = [p for p in players if not p.alive]
                    if len(fallen) > 1:
                        names = ", ".join(p.display_name for p in fallen[:-1])
                        names += f" and {fallen[-1].display_name}"
                        fallen_text = f"the whole party has fallen: {names} are DEAD"
                    elif fallen:
                        fallen_text = (
                            f"{fallen[0].display_name} has just DIED "
                            "(their hit points reached zero)"
                        )
                    else:
                        fallen_text = (
                            "the adventurer has just DIED (their hit points "
                            "reached zero)"
                        )
                    progression_msg = (
                        f"⚠️ GAME OVER — FATAL DEFEAT: {fallen_text}. "
                        "The adventure ends here. ABSOLUTE CONSTRAINT: "
                        "do NOT write the continuation of the action, do NOT "
                        "above all let the fallen characters survive — they are dead. "
                        "Narrate the fall and the fatal wounds, then "
                        "the EPILOGUE (a last image, what becomes of the "
                        "legend, a touch of emotion). Do NOT propose ANY "
                        "option: respond with \"options\": [] (empty list). "
                        "This is the very last message of the story, no "
                        "return is possible."
                    )
            # Partie en cours : on adapte le message de progression en fonction
            # de progression_percents — plus les joueurs approchent de 30/30,
            # plus on demande explicitement au maître de jeu de les conduire
            # vers le but.
            elif progression_percents < 25.0:
                progression_msg = "The players are still far from the objective."
            elif progression_percents < 50.0:
                progression_msg = "The players have made good progress, but the objective is still far: keep leading them toward it."
            elif progression_percents < 75.0:
                progression_msg = "Thanks to the recent successes, the players are drawing closer to the objective: bring them a little closer in this scene."
            elif progression_percents < 90.0:
                progression_msg = (
                    "Thanks to the recent successes, the players are approaching "
                    "the objective: bring them clearly closer to the goal in this scene."
                )
            else:
                progression_msg = "The players are about to reach the objective: lead them directly to the goal, victory is in reach."

            history_entries = await crud.get_history_by_game(db, game_id)
            messages = []
            for entry in history_entries:
                role = entry.action_role.value
                content = entry.result.get("narration", "")
                if content:
                    # Si c'est le dernier message, on insiste pour que l'IA réponde au format attendu
                    if entry == history_entries[-1]:
                        if not game.scenario:
                            raise HTTPException(
                                status_code=404,
                                detail="Scenario not found for this game",
                            )
                        content += "\n\nYour role is to run an interactive adventure with mandatory exploration, puzzles and combats. Never avoid a conflict or a fight; on the contrary, make them epic and engaging. Be descriptive in your narrations to immerse the players in the world."
                        if game.active:
                            content += " Propose toujours des options d'actions variées et intéressantes, en lien avec le contexte et les personnages des joueurs."
                            content += f"\n\nReminder of the objective: {game.scenario.objectives}. {progression_msg}\n"
                            # L'inventaire du joueur courant est rappelé au
                            # maître de jeu : ses événements d'objets
                            # (items_found / items_lost) doivent s'appuyer
                            # sur des objets réels.
                            inventory_player = next(
                                (p for p in players if p.id == game.current_player_id),
                                None,
                            )
                            if inventory_player is not None:
                                content += (
                                    f"\n\n{inventory_player.display_name}'s inventory: "
                                    f"{_inventory_line(inventory_player)}."
                                )
                            # Coopératif : les options qui suivent sont pour le
                            # prochain personnage à agir (le tour lui passe une
                            # fois le récit rédigé). On le lui rappelle, ainsi
                            # que les personnages hors de combat (le moteur les
                            # écarte du jeu, la narration doit rester cohérente).
                            if len(players) > 1:
                                upcoming_id = _next_alive_player(
                                    sorted(players, key=lambda p: p.order),
                                    game.current_player_id,
                                )
                                upcoming = next(
                                    (p for p in players if p.id == upcoming_id),
                                    None,
                                )
                                if upcoming is not None:
                                    content += (
                                        f"\n\nIt is {upcoming.display_name}'s turn "
                                        f"to act: address the following options to them."
                                    )
                                fallen = [p for p in players if not p.alive]
                                if fallen:
                                    content += (
                                        "\nOut of the fight: "
                                        + ", ".join(p.display_name for p in fallen)
                                        + " (they no longer take a turn)."
                                    )
                            content += f"\n\nHere is an example of a response in the expected JSON format:\n{json_exemple.model_dump()}\n\n"
                        else:
                            # Scène finale : pas d'exemple avec options, qui
                            # tenterait le modèle de proposer des actions.
                            content += f"\n\n{progression_msg}\n"
                        content += f"\n\nRespond strictly in the requested JSON format, in English, without adding anything else.\n\nThe schema is as follows:\n{models.AIResponseValidator.model_json_schema()}"
                        content += "\n\nUse only double quotes \" for keys and values.\n\n"

                    messages.append({"role": role, "content": content})

            print(f"Messages pour l'IA : {messages}")

            # Une partie terminée attend une réponse SANS options (scène
            # finale) : le parseur ne doit pas la rejeter comme une réponse
            # bloquante.
            ai_message = await _ask_and_parse(
                db, messages, allow_empty_options=not game.active
            )

            await _apply_item_changes(db, game, ai_message)

            # Sécurité : une partie terminée se conclut sans options, même
            # si le modèle en propose malgré la consigne.
            if not game.active:
                ai_message.options = []

            print(f"{ai_message.narration.lower()=}")
            print(f"{history_entries[-1].result.get('narration', '').lower()=}")

            # Si l'IA répète la même narration que la dernière fois, on considère que c'est une erreur
            if (
                history_entries
                and ai_message.narration.lower()
                == history_entries[-1].result.get("narration", "").lower()
            ):
                raise HTTPException(
                    status_code=500,
                    detail="AI response narration is identical to the last one, which is invalid.",
                )

            print(f"Réponse de l'IA : {ai_message}")

            # Enregistre l'entrée d'historique
            history_entry = models.History(
                game_id=game.id,
                player_id=game.current_player_id,
                action_role=models.ChatRole.ASSISTANT,
                success=True,
                result=ai_message.model_dump(),
            )

            await crud.create_history_entry(db, history_entry)

            game.actual_turn += 1
            game.phase = models.Phase.PLAYER

            # La scène et les options sont prêtes : le tour passe au
            # personnage VIVANT suivant (en coopératif, les hors de combat
            # sont sautés). En solo, le tour reste au même personnage. La
            # rotation n'a lieu qu'ICI : le tour joueur ne fait que changer
            # de phase (sinon on tournerait deux fois par manche).
            players_sorted = sorted(players, key=lambda p: p.order)
            game.current_player_id = _next_alive_player(
                players_sorted, game.current_player_id
            )

            await crud.update_game(db, game)

        return game

    else:
        raise HTTPException(status_code=400, detail="It's not the AI's turn")
