# AGENTS.md

RPG narratif type D&D : l'IA fait maître de jeu via **tout moteur compatible API OpenAI** (OpenAI, vLLM, LM Studio, llama.cpp, endpoint OpenAI d'Ollama…). Stack orchestrée par Docker Compose.

## Layout

- `backend/` — FastAPI + SQLModel (async, psycopg3) + Poetry, Python 3.13 (SQLModel 0.0.25 casse sur 3.14, voir `requires-python` dans `backend/pyproject.toml`). Entrée : `app/main.py`.
- `frontend/` — React 19 + Vite 7 + TS + Bootstrap. Interface de jeu complète (App.tsx + composants `GameBoard`, `PlayerStats`, `ActionOptions`, client API `src/api/gameApi.ts`).
- `keycloak/` — export du realm OIDC (`realm-export.json`, importé au démarrage par le conteneur `keycloak` du compose).
- `db/init/` — scripts d'initialisation postgres (création de la base `keycloak` ; exécutés uniquement à la première initialisation du volume).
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
- `initial_data.init_game_master()` seed un **profil en base** (table `AIModel` : `name`, `model` optionnel, `system_prompt`) ; il n'y a plus de modèle personnalisé côté moteur. `games.py` envoie le system prompt à **chaque requête** (`_ask_game_master`), avec override de modèle possible via `AIModel.model`. **Le seed met à jour le `system_prompt` existant** quand `prompts.py` change (sinon les améliorations de prompt n'atteindraient jamais les bases déjà initialisées).
- Le system prompt vit dans `app/prompts.py` (prompt MJ en français, schéma JSON inclus).
- L'IA doit répondre en JSON validé par `models.AIResponseValidator` ; réponse invalide = HTTP 500. Moteur non configuré = HTTP 503 ; moteur injoignable/erreur = HTTP 502.
- Changer de modèle : éditer `.env` (`OPENAI_MODEL`) puis redémarrer le backend. Le profil `game_master` en base n'a de `model` que si un override a été créé.

## Mécanique de jeu (rappel)

- Jet % d100 : l'option réussit si `jet ≤ seuil` ; seuil effectif = base + (stat − 10) × 2, borné 0–100 ; taux 0 % = impossible quelle que soit la stat.
- Progression `successed_turns` : avance **uniquement sur jet réussi**, gain croissant avec le risque (`1 + int((1 − taux) × 4 + 0.5)` : sûr +1 … désespéré +5 ; **0 sur échec**, y compris dans le dé stocké en historique). 30/30 = victoire ; PV ≤ 0 = défaite.
- Conséquences des jets : les `health_point_change`/`mana_point_change` des options sont des **enjeux** (pas des certitudes) — **réussite** → les valeurs positives déclarées s'appliquent (récompenses) ; **échec** → les valeurs négatives déclarées s'appliquent, amplifiées par le risque, plus une fatigue (`risque × 8` PV). Le dé stocké porte `hp_change`/`mp_change` (animés par le frontend, transmis au MJ dans l'historique pour une narration cohérente).
- Objets : `Player.items` (colonne JSON `[{name, description, origin}]`, `origin` = `depart`/`trouve`) — 3 objets de départ tirés au hasard selon le profil (`app/items.py` : pools par rôle du scénario + pool générique). En jeu, le MJ annonce `items_found`/`items_lost` dans sa réponse IA (rarement : consigne « max 1 événement / 3 tours », inventaire limité à 8) ; `_apply_item_changes` les applique au joueur courant. La colonne `player.items` a été ajoutée à la base existante par **ALTER manuel** (pas de `down -v` nécessaire). Le prompt (`prompts.py`) contient une règle **impérative de cohérence** : ne jamais traiter comme « équipement en main » (« ton/votre [objet] », l'utiliser pour éclairer…) un objet **absent de l'inventaire rappelé** — un décor de scène n'est pas du matériel possédé ; si le MJ veut que le joueur s'en saisisse, il doit le déclarer dans `items_found`. (Ajoutée après un incident où le MJ racontait « votre lampe » sans jamais l'avoir déclarée.)
- Fin de partie (`active=False`) : l'API refuse tout tour joueur (**409**) ; le tour MJ suivant écrit la **scène finale** avec `options: []` — consigne au prompt + forçage backend ; le parseur accepte les options vides **uniquement** en fin de partie, `allow_empty_options`. Deux cas (branches dans `games.py`) : **victoire** (objectif atteint) → épilogue ; **défaite** (`hp <= 0`, le joueur passe `alive=False`) → message « DÉFAITE FATALE : {nom} vient de MOURIR » qui doit être **sans ambiguïté**, sinon le MJ lit l'« échec » du jet comme un contretemps et continue de narrer l'action après la mort (le personnage se relève — bug observé) ; il scénarise la mort puis l'épilogue. Le system prompt contient une section « Fin de partie : la scène finale prime sur toute règle » qui annule en fin de partie les règles « option de rattrapage » et « ne jamais bloquer le joueur » (elles poussaient le MJ à continuer l'histoire). Ensuite plus aucun tour possible. Le frontend affiche le bilan victoire/défaite et le badge « Partie terminée ».
- `game.last_updated` est rafraîchi à chaque `crud.update_game` : le tri « parties récentes » du lobby (« Reprendre une partie ») en dépend.

## Connexion (OIDC / Keycloak)

- **Keycloak** (conteneur du compose, `quay.io/keycloak/keycloak:26.8`, `start-dev --import-realm`) fournit l'authentification : realm `rpg-ai-game`, client confidentiel `rpg-backend` (authorization code + **PKCE S256**), console d'admin http://localhost:8080/admin (`KEYCLOAK_ADMIN_*` du `.env`).
- **Facultatif** : sans compte, tout fonctionne en mode invité (comportement historique). Connecté, un compte local (`user`, clé = `sub` OIDC) est créé/upserté à chaque connexion et les parties créées portent `user_id` → l'accueil liste « Reprendre une partie » (parties du compte, ou toutes en invité).
- **Inscription libre** : `registrationAllowed: true` + `verifyEmail: false` dans le realm export (pas de serveur SMTP dans la stack → la vérification par mail bloquerait l'inscription). Un nouveau joueur clique « Se connecter » puis le lien « New user? Register » de la page de login Keycloak ; après le formulaire, le flux OIDC se poursuit tout seul (retour callback → `?auth=ok`, connecté).
- Backend : `app/core/auth.py` (découverte, PKCE, échange de code, vérification id_token via JWKS, cookies signés HS256 `SECRET_KEY`) + routes `app/api/routes/auth.py` (`/v1/auth/session|login|callback|logout`). Cookie de session `rpg_session` (7 j, HttpOnly, SameSite=Lax).
- **Deux URLs vers l'IdP** (`OIDC_ISSUER_URL` publique côté navigateur / `OIDC_INTERNAL_ISSUER_URL` interne au réseau Docker, ex. `keycloak:8080`) : `KC_HOSTNAME: http://localhost:8080` (forme URL complète obligatoire) fait générer à Keycloak des URLs navigateur en `localhost:8080` ; le backend réécrit les URLs serveur via `_internal()`. `OIDC_ISSUER_URL` vide = auth désactivée.
- Pitfalls : la table `user` + la colonne `game.user_id` exigent `docker compose down -v` (pas de migrations) ; la base `keycloak` est créée par `db/init/00-keycloak.sql` (première initialisation du volume uniquement) ; Keycloak 26 pose ses cookies `AUTH_SESSION_ID`/`KC_RESTART` avec `Secure`+`SameSite=None` sur `http://localhost` (contexte « sûr » pour Chrome/Firefox/Edge, **pas pour Safari** — connus `cookie_not_found` ; les clients HTTP stricts type `requests` doivent relâcher le drapeau) ; le realm export n'accepte pas les champs inconnus (`loginWithOpenId` rejeté en 26.8) ; le formulaire de login KC 26 POSTe sur `login-actions/authenticate` avec le champ caché `credentialId` (sans attribut value) ; **modifier `realm-export.json` ne met PAS à jour une instance Keycloak existante** (`--import-realm` n'importe que les realms absents — vérifié empiriquement) : appliquer les changements via la console d'admin ou l'API (`PUT /admin/realms/rpg-ai-game`), ou faire `down -v` pour un volume neuf.
- Tests E2E : `/tmp/opencode/auth_e2e.py` (création d'un utilisateur via l'API d'admin, login → callback → partie rattachée → logout) et `/tmp/opencode/register_e2e.py` (inscription libre via le formulaire « Register » de la page de login, puis connexion et partie rattachée). Tous deux nettoient après passage.

## Backend pitfalls

- **No migrations** : the schema is created at startup by `SQLModel.metadata.create_all` (`core/db.py`). Model changes are not applied to an existing DB → `docker compose down -v` or manual ALTER. **Attention** : la table `aimodel` a changé (plus de colonnes `base`/`installed`, ajout de `model`) → une base existante d'avant le refactor casse ; faire `docker compose down -v`.
- **Config** : `core/config.py` lit `../.env` relatif au CWD. Les variables compose `DATABASE_URL` / `REDIS_URL` de l'ancien compose étaient mortes ; le nouveau compose ne passe plus que les `OPENAI_*`. Le default `POSTGRES_SERVER=db` ne résout que dans le réseau compose : pour un run local, override via le `.env` racine.
- Redis a été **supprimé du compose** (jamais utilisé par le code).
- Startup seeding (`init_game_master`, `init_first_scenario`) est idempotent et ne nécessite plus aucun service externe (plus d'appel HTTP au démarrage).

## Frontend notes

- `gameApi.ts` appelle `/api/v1/*` ; en prod, nginx strip le préfixe `/api/` et proxy vers `backend:8000` (`frontend/nginx/nginx-default.conf`). En dev Vite (:5173), il faut un proxy `/api` vers le backend ou passer par le conteneur — CORS backend autorisé pour :3000 et :5173.
- **Narration vocale** (`components/NarrationPlayer.tsx` + `hooks/useNarrationAudio.ts`) : lecture de la dernière narration via la **Web Speech API** du navigateur (`speechSynthesis`) — aucun service TTS, aucune infra. **Découpe = paragraphe** (`splitIntoSegments`) : chaque paragraphe est énoncé d'une traite (prosodie continue, pas de coupure en milieu de phrase) ; un paragraphe > 600 caractères est regroupé par **phrases entières**. Garde-fou `pause()`/`resume()` (~12 s) **seulement** sur les énoncés > 250 caractères, contre la coupure à ~15 s de certains moteurs (bug Chromium surtout lié aux voix Google ; Edge/voix Microsoft peu touchés) — il respecte une pause utilisateur. **Choix de voix** : automatique, en priorisant les voix **françaises neuronales** (`scoreVoice` : `fr-*` +100, « Natural/Online/Neural » +50 — les voix de bureau classiques sonnent robotiques) ; un **sélecteur de voix** permet de forcer une voix, mémorisée en `localStorage` (`rpg-narration-voice`) et appliquée immédiatement si une lecture est en cours. Contrôles : Écouter / Pause-Reprendre / Arrêter / Réécouter (repart de zéro). **Lecture automatique au survol** (case cochée par défaut, mémorisée en `localStorage` sous `rpg-narration-auto-read`) : la zone de jeu (narration + options, `NarrationHoverZone`) est enveloppée par `NarrationProvider` (`state/NarrationContext.tsx`, hook `state/useNarration.ts`) — souris dans la zone → la narration principale démarre/reprend, souris qui quitte → pause après ~200 ms (évite les à-coups entre zones adjacentes). **Survol d'une option** (`ActionOptions`, attribut `data-narration-option`) : c'est **l'option** qui est énoncée (`speakOption`), en interrompant la narration principale **sans perdre sa position** ; au retour sur la narration, `resumeMain` la reprend là où elle était (et ne la rejoue pas si elle avait déjà été menée jusqu'au bout — c'est le rôle de « Réécouter »). Le hook distingue deux cibles (`target` : `main`/`option`) et utilise un **compteur de génération** (`epochRef`) pour invalider les énoncés async obsolètes lors des enchaînements narration ↔ option. **Surlignage de la partie lue** : `GameBoard` rendu un `<p>` par segment (`splitIntoSegments`, même découpe que le moteur vocal), la classe `narration-segment-active` (liseré or + fond doré) marque le paragraphe en cours — uniquement quand `target === 'main'`. Le lecteur et la case à cocher partagent le contexte. Le lecteur se masque si `speechSynthesis` est indisponible ; la pulse est désactivée sous `prefers-reduced-motion`. Une nouvelle narration stoppe la lecture en cours.
- **Effets sonores** (`utils/sfx.ts` + `components/DiceRollOverlay.tsx` + `App.tsx`) : sons **synthétisés via la Web Audio API** (oscillateurs + bruit filtré, chaîne maîtresse = gain + compresseur), **aucun fichier audio, aucun service externe** (même philosophie que la narration Web Speech). Quatre sons : `playRoll()` (cliquetis qui se raréfie, au démarrage du roule), `playSuccess()` (arpège majeur ascendant C5–E5–G5–C6 + scintillement), `playFailure()` (impact sourd + chute grave), `playWritingDone()` (carillon doux D4/D5/A5 quand le **MJ a fini son récit** — joué dans `playAiTurn` et `chooseOption` après `refreshGameState`, donc uniquement en cas de succès). Les navigateurs bloquent l'audio avant tout geste utilisateur : `primeAudio()` est appelé au choix d'une option et au bouton « Continuer » pour créer/reprendre l'`AudioContext`. Le muet est **mémorisé** en `localStorage` (`rpg-sfx-muted`) avec un bouton 🔊/🔇 dans la navbar de jeu (hook `useSfxMute`, synchronisé via `subscribeMuted`). Sous `prefers-reduced-motion`, le son de roule est sauté (pas de phase de roule) mais les autres restent joués.
- Le build arg `VITE_API_URL` a été retiré du Dockerfile (jamais utilisé dans le code).
- No test framework configured.

## Git

- **Check the current branch before editing.** Le refactor OpenAI-compatible vit sur `refactor/openai-compatible`.
- `ia/ollama/` contains runtime data including **SSH private keys** (`id_ed25519*`) : gitignored, never commit.
- `.gitignore` ignores `*.lock` (including `poetry.lock`) and `*.old`.