# 🧙‍♂️ RPG-AI-Game

Un jeu de rôle narratif inspiré de Donjons & Dragons, propulsé par n'importe quel moteur IA **compatible avec l'API OpenAI** : OpenAI, vLLM, LM Studio, llama.cpp server, l'endpoint OpenAI d'Ollama…
Le jeu propose des parties courtes (~1h), en **mode solo, PvE coopératif ou PvP compétitif**, avec des classes aux caractéristiques uniques.
L'IA agit comme maître du jeu, se souvient des actions précédentes et adapte l'histoire en fonction de vos choix.

---

## 🚀 Fonctionnalités (MVP)

- 🎲 Création de personnage avec répartition de points sur les attributs.
- ⚔️ Mode **PvE** (joueurs coopèrent contre des ennemis contrôlés par l'IA).
- 🛡️ Mode **PvP** (joueurs s'affrontent dans des factions différentes).
- 🧠 Maître de jeu IA configurable (tout moteur compatible API OpenAI) pour la narration et la résolution des actions.
- 🔄 Sauvegarde et reprise de parties (PostgreSQL).
- 🌐 Interface web (React + Bootstrap).
- 🐍 Backend (FastAPI + Poetry, asynchrone).

---

## ⚙️ Configuration du moteur IA

Copiez le fichier d'exemple et renseignez votre moteur :

```bash
cp .env.example .env
```

| Variable | Description | Exemples |
|---|---|---|
| `OPENAI_API_BASE` | URL de base du moteur, **doit inclure `/v1`** | `https://api.openai.com/v1`, `http://localhost:1234/v1` (LM Studio), `http://localhost:11434/v1` (Ollama) |
| `OPENAI_API_KEY` | Clé API (ignorée par la plupart des moteurs locaux, laissez `EMPTY`) | `sk-...` |
| `OPENAI_MODEL` | Modèle demandé au moteur | `gpt-4o-mini`, `llama-3.2`, `gpt-oss:20b` |

Le fichier `.env` à la racine est utilisé à la fois par Docker Compose (interpolation) et par le backend lancé en local.

---

## 🐳 Démarrage rapide avec Docker Compose

### 1. Cloner le projet et configurer le moteur IA

```bash
git clone https://github.com/giugrasso/rpg-ai-game.git
cd rpg-ai-game
cp .env.example .env   # puis éditer .env (voir section Configuration)
```

### 2. Lancer la stack

```bash
docker compose up --build
# ou, pour le hot-reload :
docker compose up --watch
```

### 3. Accéder aux services

- Frontend : [http://localhost:3000](http://localhost:3000)
- Backend (FastAPI docs) : [http://localhost:8000/docs](http://localhost:8000/docs)

---

## 💻 Lancement en local (sans Docker)

```bash
# PostgreSQL doit tourner quelque part (sinon : docker compose up db)
cd backend
poetry install --no-root
poetry run uvicorn app.main:app --reload
# Pour un backend local, overridez POSTGRES_SERVER/OLLAMA_SERVER… via le .env racine

cd frontend
npm install
npm run dev   # Vite sur :5173 (CORS déjà autorisé)
```

> ⚠️ Le projet n'a **pas de migrations** : le schéma est créé au démarrage
> (`SQLModel.metadata.create_all`). Après un changement de modèle, faites
> `docker compose down -v` (attention : ça efface la base) ou un ALTER manuel.

---

## 📂 Structure du projet

```
rpg-ai-game/
│
├── backend/              # FastAPI + Poetry (Python ≥ 3.13)
│   ├── pyproject.toml
│   └── app/
│       ├── main.py       # Entrée FastAPI + lifespan (seed DB)
│       ├── models.py     # Modèles SQLModel + schémas Pydantic
│       ├── crud.py
│       ├── prompts.py    # Prompt système du maître de jeu
│       ├── core/         # config, db, client IA (app/core/ai.py)
│       └── api/routes/   # games, players, scenarios, admin
│
├── frontend/             # React 19 + Vite + Bootstrap
│   ├── package.json
│   └── src/
│
├── docker-compose.yml    # db + backend + frontend
├── .env.example          # Configuration du moteur IA
└── README.md
```

---

## 🤝 Contribuer

Les contributions sont bienvenues !
Pour contribuer :

1. Forkez le projet.
2. Créez une branche.
3. Commitez vos changements.
4. Poussez la branche.
5. Ouvrez une Pull Request 🚀.

Consultez le fichier [CONTRIBUTING](CONTRIBUTING.md) pour plus de détails.

---

## 🧑‍💻 Roadmap

- [x] MVP jouable en mode solo (FastAPI + moteur IA compatible OpenAI).
- [ ] Gestion multijoueur (WebSocket).
- [ ] Scénarios PvE et PvP supplémentaires.
- [ ] Sauvegarde/chargement de parties.
- [ ] Génération d'images pour immersion (V2).

---

## 📜 Licence

Ce projet est sous licence **Apache 2.0**.
Voir le fichier [LICENSE](LICENSE) pour plus d'informations.