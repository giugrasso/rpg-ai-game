# AGENTS.md

RPG narratif type D&D : l'IA fait maître de jeu via **tout moteur compatible API OpenAI** (OpenAI, vLLM, LM Studio, llama.cpp, endpoint OpenAI d'Ollama…). Stack orchestrée par Docker Compose.

## Layout

- `backend/` — FastAPI + SQLModel (async, psycopg3) + Poetry, Python 3.13 (SQLModel 0.0.25 casse sur 3.14, voir `requires-python` dans `backend/pyproject.toml`). Entrée : `app/main.py`.
- `frontend/` — React 19 + Vite 7 + TS + Bootstrap. Interface de jeu complète (App.tsx + composants `GameBoard`, `PlayerStats`, `ActionOptions`, client API `src/api/gameApi.ts`).
- `ia/` — plus de conteneur Ollama. `ia/ollama/` (gitignoré) peut encore contenir des données runtime locales ; ne jamais committer.

## Commands

```bash
docker compose up --build         # Full stack (frontend :3000, backend :8000, pg :5432)
docker compose up --watch         # + hot sync of backend/ and frontend/
docker compose down -v            # Stop + wipe pgdata (see "no migrations")

cd backend && poetry install      # fonctionne désormais (root package = `app`)
poetry run uvicorn app.main:app --reload  # from backend/, see network caveat below

cd frontend
npm install
npm run dev     # Vite on :5173 (CORS autorisé pour 3000 et 5173)
npm run lint    # eslint
npm run build   # tsc -b && vite build
```

- Smoke tests (**not pytest**) : `backend/app/test_backend.py` and `test_backend_loop.py` are plain `requests` scripts against the running stack on `http://localhost:8000/v1`, driving the real AI (slow, consumes tokens). From the container : `docker compose exec backend python app/test_backend.py`.
- API docs : http://localhost:8000/docs

## AI engine — critical mechanism

- Le backend ne connaît **aucun fournisseur précis** : `app/core/ai.py` construit un client `openai.AsyncOpenAI` avec `base_url=settings.OPENAI_API_BASE` → toute API compatible chat.completions convient.
- Configuration via le `.env` **à la racine** (`OPENAI_API_BASE` / `OPENAI_API_KEY` / `OPENAI_MODEL`, voir `.env.example`) : Docker Compose l'interpole dans le conteneur backend, et le backend local le lit via pydantic-settings (`env_file="../.env"` relatif au CWD = racine).
- `initial_data.init_game_master()` seed un **profil en base** (table `AIModel` : `name`, `model` optionnel, `system_prompt`) ; il n'y a plus de modèle personnalisé côté moteur. `games.py` envoie le system prompt à **chaque requête** (`_ask_game_master`), avec override de modèle possible via `AIModel.model`.
- Le system prompt vit dans `app/prompts.py` (prompt MJ en français, schéma JSON inclus).
- L'IA doit répondre en JSON validé par `models.AIResponseValidator` ; réponse invalide = HTTP 500. Moteur non configuré = HTTP 503 ; moteur injoignable/erreur = HTTP 502.
- Changer de modèle : éditer `.env` (`OPENAI_MODEL`) puis redémarrer le backend. Le profil `game_master` en base n'a de `model` que si un override a été créé.

## Backend pitfalls

- **No migrations** : the schema is created at startup by `SQLModel.metadata.create_all` (`core/db.py`). Model changes are not applied to an existing DB → `docker compose down -v` or manual ALTER. **Attention** : la table `aimodel` a changé (plus de colonnes `base`/`installed`, ajout de `model`) → une base existante d'avant le refactor casse ; faire `docker compose down -v`.
- **Config** : `core/config.py` lit `../.env` relatif au CWD. Les variables compose `DATABASE_URL` / `REDIS_URL` de l'ancien compose étaient mortes ; le nouveau compose ne passe plus que les `OPENAI_*`. Le default `POSTGRES_SERVER=db` ne résout que dans le réseau compose : pour un run local, override via le `.env` racine.
- Redis a été **supprimé du compose** (jamais utilisé par le code).
- Startup seeding (`init_game_master`, `init_first_scenario`) est idempotent et ne nécessite plus aucun service externe (plus d'appel HTTP au démarrage).

## Frontend notes

- `gameApi.ts` appelle `/api/v1/*` ; en prod, nginx strip le préfixe `/api/` et proxy vers `backend:8000` (`frontend/nginx/nginx-default.conf`). En dev Vite (:5173), il faut un proxy `/api` vers le backend ou passer par le conteneur — CORS backend autorisé pour :3000 et :5173.
- Le build arg `VITE_API_URL` a été retiré du Dockerfile (jamais utilisé dans le code).
- No test framework configured.

## Git

- **Check the current branch before editing.** Le refactor OpenAI-compatible vit sur `refactor/openai-compatible`.
- `ia/ollama/` contains runtime data including **SSH private keys** (`id_ed25519*`) : gitignored, never commit.
- `.gitignore` ignores `*.lock` (including `poetry.lock`) and `*.old`.