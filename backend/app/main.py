from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import admin, ai_models, auth, games, players, scenarios
from app.core.db import init_db
from app.initial_data import init_first_scenario, init_game_master

from .logging_config import logger


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting up...")

    logger.info("Initializing database...")
    await init_db()

    logger.info("Inserting initial data...")
    await init_game_master()

    logger.info("Inserting initial scenario...")
    await init_first_scenario()

    # yield = Starting app
    yield

    # Cleanup (shutdown)
    logger.info("Shutting down...")


app = FastAPI(lifespan=lifespan, debug=True, title="RPG AI Game API", version="0.0.1")

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    # 3000 : frontend (conteneur nginx) ; 5173 : serveur de dev Vite local
    allow_origins=["http://localhost:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(admin.router, prefix="/v1", tags=["admin"])
app.include_router(ai_models.router, prefix="/v1", tags=["aimodels"])
app.include_router(auth.router, prefix="/v1", tags=["auth"])
app.include_router(scenarios.router, prefix="/v1", tags=["scenarios"])
app.include_router(games.router, prefix="/v1", tags=["games"])
app.include_router(players.router, prefix="/v1", tags=["players"])


@app.get("/health", tags=["monitoring"])
async def health() -> dict[str, str]:
    """Sonde de vie (liveness).

    Route opérationnelle, volontairement hors du préfixe `/v1` : un moniteur
    externe interpote cette URL toutes les 30 s. Elle ne dépend d'aucune base
    ni d'aucun moteur IA — elle ne fait que confirmer que le processus répond.
    """
    return {"status": "ok"}
