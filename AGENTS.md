# AGENTS.md

RPG narratif type D&D : l'IA (Ollama) fait maître de jeu. Stack entière orchestrée par Docker Compose.

## Layout

- `backend/` — FastAPI + SQLModel (async, psycopg3) + Poetry, Python ≥ 3.13. Entrée : `app/main.py`.
- `frontend/` — React 19 + Vite 7 + TS. **Toujours le squelette Vite par défaut** (compteur dans `App.tsx`) ; `src/pages|services|state|hooks` sont vides.
- `ia/` — conteneur Ollama : `ollama-entrypoint.sh` tire le modèle de base au démarrage (modèles persistés dans `ia/ollama/`, gitignoré).
- `src/` à la racine : vide, à ignorer.

## Commands

```bash
docker compose up --build         # Full stack (frontend :3000, backend :8000, ollama :11434, pg :5432)
docker compose up --watch         # + hot sync of backend/ and frontend/
docker compose down -v            # Stop + wipe pgdata (see "no migrations")

cd backend && poetry install --no-root    # --no-root REQUIRED, see pitfalls
poetry run uvicorn app.main:app --reload  # from backend/, see network caveat below

cd frontend
npm install
npm run dev     # Vite on :5173 (CORS caveat below)
npm run lint    # eslint
npm run build   # tsc -b && vite build
```

- Smoke tests (**not pytest**) : `backend/app/test_backend.py` and `test_backend_loop.py` are plain `requests` scripts against the running stack on `http://localhost:8000/v1`, driving the real AI (slow, consumes tokens). From the container : `docker compose exec backend python app/test_backend.py`.
- API docs : http://localhost:8000/docs

## AI / Ollama — critical mechanism

- The backend never calls the base model directly : at startup `initial_data.init_game_master()` creates a **custom model `game_master`** via Ollama `/api/create` (`from: settings.OLLAMA_MODEL` + embedded SYSTEM_PROMPT in French). `games.py` then calls `client.chat(model="game_master")`.
- Creation is skipped if the DB already has a `game_master` row, or if `game_master:latest` already exists in Ollama → **changing `OLLAMA_MODEL` in `core/config.py` has no effect on an existing stack**. To apply it : `ollama rm game_master` + delete the DB row, or `docker compose down -v`.
- The AI must answer in JSON validated by `models.AIResponseValidator` (`format=` currently commented out in `games.py`) ; invalid response = HTTP 500.
- Base model is `gpt-oss:20b` (pulled by `ia/ollama-entrypoint.sh`, must stay consistent with `OLLAMA_MODEL`) ; first start = heavy download (`OLLAMA_KEEP_ALIVE=-1` keeps it in memory). References to `deepseek-r1:14b` in the README and `backend/.env` are **outdated**.

## Backend pitfalls

- **No migrations** : the schema is created at startup by `SQLModel.metadata.create_all` (`core/db.py`). Model changes are not applied to an existing DB → `docker compose down -v` or manual ALTER.
- **Config** : `core/config.py` reads `../.env` relative to the CWD (i.e. the repo root, which does not exist). The compose variables `DATABASE_URL` / `REDIS_URL` / `OLLAMA_URL` are **read by nothing** (dead config) ; what matters is the defaults `POSTGRES_*`, `OLLAMA_SERVER`, `OLLAMA_MODEL`. `backend/.env` is not loaded (wrong path) and outdated.
- **`poetry install` without `--no-root` fails** : pyproject declares a `src/backend` package that does not exist. `poetry.lock` is gitignored and absent.
- The defaults `POSTGRES_SERVER=db` and `OLLAMA_SERVER=http://ollama:11434` only resolve inside the compose network : for a local backend run, override with `localhost`.
- Redis is started by compose but **not used by any code** (contrary to the README).
- `app/main.old` : legacy, gitignored (`*.old`), do not edit.
- CORS only allows `http://localhost:3000` (the frontend container) : Vite dev on :5173 will be blocked by the browser.
- Startup seeding (`init_game_master`, `init_first_scenario`) is idempotent but requires Ollama to be up, otherwise it only logs errors.

## Frontend notes

- Production container : nginx serves the SPA and proxies `/api/` → `backend:8000` (prefix stripped, `frontend/nginx/nginx-default.conf`). The build arg `VITE_API_URL` is passed by the Dockerfile but **never used** in the code.
- No test framework configured.

## Git

- `main` is several weeks behind : the active work is on `draft-frontend` (most recent) and `new_backend`. **Check the current branch before editing.**
- `ia/ollama/` contains runtime data including **SSH private keys** (`id_ed25519*`) : gitignored, never commit.
- `.gitignore` ignores `*.lock` (including `poetry.lock`) and `*.old`.