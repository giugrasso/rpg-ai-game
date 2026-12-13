from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel.ext.asyncio.session import AsyncSession

from app import crud, models
from app.core.db import get_session
from app.items import roll_starting_items

router = APIRouter()

@router.get("/players", response_model=list[models.Player])
async def get_players(db: AsyncSession = Depends(get_session)):
    return await crud.get_players(db)

@router.post("/player", response_model=models.Player, status_code=201)
async def create_player(
    player: models.Player, db: AsyncSession = Depends(get_session)
):
    """Ajoute un personnage à une partie.

    Coopératif : on rejoint tant que la partie n'a pas commencé (premier
    tour du maître de jeu), qu'il reste de la place dans le scénario et
    que le profil n'est pas déjà attribué — un personnage et un profil
    par joueur.
    """
    game = await crud.get_game(db, player.game_id)
    if game is None:
        raise HTTPException(status_code=404, detail="Game not found")
    if not game.active:
        raise HTTPException(
            status_code=409, detail="This game is already finished"
        )
    # La partie est « rassemblée » tant qu'aucun tour n'a été joué ET que
    # l'initiative n'a pas été tirée (le joueur courant est alors fixé) :
    # au-delà, plus aucun personnage à ajouter — l'ordre de passage est figé.
    if game.actual_turn > 0 or game.current_player_id is not None:
        raise HTTPException(
            status_code=409,
            detail="La partie a déjà commencé : plus de personnage à ajouter.",
        )
    scenario = game.scenario
    if scenario is not None:
        if len(game.players) >= scenario.max_players:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Le scénario « "
                    f"{scenario.name} » accepte au plus "
                    f"{scenario.max_players} personnages."
                ),
            )
        taken = {p.role.strip().lower() for p in game.players}
        if player.role.strip().lower() in taken:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Ce profil est déjà attribué dans cette partie — "
                    "un personnage et un profil par joueur."
                ),
            )

    player_obj = models.Player(
        display_name=player.display_name,
        role=player.role,
        stats=player.stats,
        hp=player.hp,
        mp=player.mp,
        # Équipement de départ : trois objets tirés au hasard selon le
        # profil du personnage (pool du rôle, sinon pool générique).
        items=roll_starting_items(player.role),
        position=player.position,
        game_id=player.game_id,
    )
    await crud.create_player(db, player_obj)
    return player_obj

@router.get("/player/{player_id}", response_model=models.Player)
async def get_player(player_id: UUID, db: AsyncSession = Depends(get_session)):
    player = await crud.get_player(db, player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    return player

@router.delete("/player/{player_id}", status_code=204)
async def delete_player(player_id: UUID, db: AsyncSession = Depends(get_session)):
    player = await crud.get_player(db, player_id)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    await crud.delete_player(db, player)
