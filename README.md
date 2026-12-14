# 🧙‍♂️ RPG-AI-Game

Un jeu de rôle narratif inspiré de Donjons & Dragons, propulsé par n'importe quel moteur IA **compatible avec l'API OpenAI** : OpenAI, vLLM, LM Studio, llama.cpp server, l'endpoint OpenAI d'Ollama…
Le jeu propose des parties courtes (~1h), en **solo ou coopératif** (jusqu'à 4 personnages par partie, chacun avec son profil), avec des classes aux caractéristiques uniques.
L'IA agit comme maître du jeu, se souvient des actions précédentes et adapte l'histoire en fonction de vos choix.

---

## 🎮 Les scénarios

Trois scénarios sont inclus :

| Scénario | Style | Profils |
|---|---|---|
| **Dinosaur Island** | Survie sur une île peuplée de dinosaures | Hunter, Scientist, Medic, Explorer |
| **The Citadel of Shadows** | PvE : donjon d'un nécromant | Warrior, Rogue, Mage, Priestess |
| **The Manor of Three Keys** | Escape game coopératif : trois clés gardées par trois énigmes à résoudre à la table | Bibliophile, Clockmaker, Medium, Locksmith |

## ⚔️ Mécanique de jeu

- **Jets de dé d100** : chaque proposition d'action porte un taux de réussite ; il est modulé par vos caractéristiques (`strength`, `intelligence`, `charisma`, `courage`, `luck`) — un jet réussit si le dé est inférieur ou égal au seuil effectif.
- **Progression** : seules les réussites font avancer l'objectif de la partie (30 réussites = victoire), avec un bonus pour les actions les plus risquées. Les échecs infligent des dégâts amplifiés par le risque.
- **Coopératif** : plusieurs personnages par partie, initiative tirée une fois au rassemblement, rotation des tours, personnages hors de combat (la partie ne se termine qu'à la chute de toute l'équipe).
- **Objets** : chaque personnage démarre avec 3 objets ; le maître de jeu en fait trouver ou perdre en cours de route (inventaire limité à 8).
- **Fin de partie** : victoire (objectif atteint) ou défaite (plus de PV), avec scène finale et épilogue écrits par le maître de jeu.

## ✨ Fonctionnalités

- 🎲 Création de personnage : nom + profil (chaque profil apporte ses caractéristiques et ses objets de départ).
- ⚔️ Mode **PvE** solo ou **coopératif** (jusqu'à 4 personnages, chacun joué depuis un appareil distinct).
- 🧠 Maître de jeu IA configurable (tout moteur compatible API OpenAI) pour la narration et la résolution des actions.
- 🔄 Sauvegarde et reprise de parties (PostgreSQL) ; les parties d'un compte connecté lui sont personnelles (suppression réservée au propriétaire).
- 🔐 Connexion optionnelle (OIDC / Keycloak, inscription libre) — le jeu reste entièrement utilisable en mode invité.
- 🌐 Interface web (React + Bootstrap) : narration en Markdown, dés animés, effets sonores synthétisés, lecture vocale de la narration.
- 🗣️ Traduction de l'interface côté navigateur via l'API Translator native (Chrome/Edge) — le contenu généré par l'IA est en anglais (source), traduit localement, sans service externe.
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

## 🔐 Connexion (OIDC)

Keycloak est fourni dans la stack : la connexion est **facultative** (sans compte, tout fonctionne en mode invité).

- Console d'administration : [http://localhost:8080/admin](http://localhost:8080/admin) (identifiants `KEYCLOAK_ADMIN_*` du `.env`).
- Un nouveau joueur clique « Se connecter » puis s'inscrit via le lien « Register » de Keycloak — inscription libre, sans vérification par mail.
- Connecté, un compte local est créé et les parties créées lui sont rattachées ; l'accueil liste alors « Reprendre une partie » vos parties. Les invités ne voient que les parties créées sans compte.
- Pour désactiver la connexion : laisser `OIDC_ISSUER_URL` vide dans le `.env`.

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
- Keycloak : [http://localhost:8080/admin](http://localhost:8080/admin)

---

## 💻 Lancement en local (sans Docker)

```bash
# PostgreSQL doit tourner quelque part (sinon : docker compose up db)
cd backend
poetry install
poetry run uvicorn app.main:app --reload
# Pour un backend local hors du réseau compose, overridez POSTGRES_SERVER
# (et OIDC_INTERNAL_ISSUER_URL) via le .env racine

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
├── backend/              # FastAPI + Poetry (Python 3.13)
│   ├── pyproject.toml
│   └── app/
│       ├── main.py       # Entrée FastAPI + lifespan (seed DB)
│       ├── models.py     # Modèles SQLModel + schémas Pydantic
│       ├── crud.py
│       ├── prompts.py    # Prompt système du maître de jeu (EN)
│       ├── initial_data.py # Seed : profil MJ + scénarios/rôles (EN)
│       ├── items.py      # Pool d'objets de départ (EN)
│       ├── core/         # config, db, client IA (app/core/ai.py), auth OIDC
│       └── api/routes/   # games, players, scenarios, auth, ai_models, admin
│
├── frontend/             # React 19 + Vite + Bootstrap
│   ├── package.json
│   └── src/
│
├── keycloak/             # Export du realm OIDC (importé au démarrage)
├── db/init/              # Init PostgreSQL (base keycloak)
├── docker-compose.yml    # db + keycloak + backend + frontend
├── .env.example          # Configuration moteur IA + OIDC
└── README.md
```

> ℹ️ Le contenu envoyé à l'IA (prompts, scénarios, objets) est en **anglais** :
> le modèle y est plus fidèle. L'interface, elle, est traduite côté navigateur
> (API Translator native, Chrome/Edge) ; les autres navigateurs affichent
> l'anglais.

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
- [x] Multi-scénarios (survie, PvE, escape game).
- [x] Coopératif : plusieurs personnages par partie, initiative, rotation des tours.
- [x] Connexion OIDC (Keycloak) + parties rattachées aux comptes.
- [x] Traduction de l'interface (API Translator native du navigateur).
- [x] Narration vocale (Web Speech API) et effets sonores (Web Audio API).
- [ ] Génération d'images pour immersion (V2).
- [ ] Scénarios supplémentaires.

---

## 📜 Licence

Ce projet est sous licence **Apache 2.0**.
Voir le fichier [LICENSE](LICENSE) pour plus d'informations.