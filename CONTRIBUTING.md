# Contribuer à RPG-AI-Game

Merci de votre intérêt ! 🚀

## Pré-requis

- Python 3.13 (SQLModel 0.0.25 casse sur Python 3.14 — voir `requires-python` dans `backend/pyproject.toml`)
- Poetry >=2.0.0 & <3.0.0
- Node.js 20+
- Docker et Docker Compose

## Installation

1. Clonez le repo et votre fork éventuel :

   ```bash
   git clone https://github.com/giugrasso/rpg-ai-game.git
   cd rpg-ai-game
   ```

2. Copiez le fichier `.env.example` et renseignez votre moteur IA
   (`OPENAI_API_BASE`, `OPENAI_MODEL` — section « Configuration du moteur IA »
   du README) :

   ```bash
   cp .env.example .env
   ```

3. Lancez le projet :

   ```bash
   docker compose up --build
   ```

## Règles de contribution

* Les PR doivent cibler la branche `main`.
* **Pas de migrations** : le schéma est créé au démarrage par
  `SQLModel.metadata.create_all`. Tout changement de modèle exige
  `docker compose down -v` (ou un ALTER manuel à documenter dans la PR).
* **Le contenu envoyé à l'IA est en anglais** : prompts (`app/prompts.py`),
  scénarios/rôles (`app/initial_data.py`), objets (`app/items.py`) et messages
  du moteur sont en anglais — le modèle local fuit les autres langues. Ne pas
  traduire ce contenu ; l'interface est traduite côté navigateur.
* Les scénarios sont seedés **par nom** (idempotent) : renommer un scénario
  existant créerait un doublon sur une base déjà initialisée.
* Lint : `ruff check backend/` (depuis la racine) et `npm run lint`
  (frontend). Build frontend : `npm run build` (`tsc -b` + Vite).
* Pas de framework de tests : les smoke tests sont des scripts `requests`
  (`backend/app/test_backend.py`, `test_backend_loop.py`) exécutés contre la
  stack lancée — ils pilotent le vrai moteur IA (lents, consomment des jetons)
  : `docker compose exec backend python app/test_backend.py`.
* Documentez vos changements utilisateur dans le `README.md` ; les pièges
  d'implémentation et la mécanique de jeu sont recencés dans `AGENTS.md`.
* Ne jamais committer `ia/ollama/` (données runtime éventuelles, y compris des
  clés SSH).

## Communication

* Les discussions se font via GitHub Issues et Pull Requests.