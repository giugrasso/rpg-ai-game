from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.db import async_session
from app.models import (
    AIModel,
    CharacterRoleSchema,
    GameMode,
    Scenario,
    ScenarioRole,
    ScenarioSchema,
)
from app.prompts import GAME_MASTER_NAME, SYSTEM_PROMPT

from .logging_config import logger


async def init_game_master():
    """Seed du profil de maître de jeu par défaut.

    Le system prompt est stocké en base (table AIModel) puis envoyé à
    chaque requête au moteur IA compatible OpenAI (voir app/core/ai.py).
    """
    async with async_session() as session:  # type: ignore
        result = await session.execute(
            select(AIModel).where(AIModel.name == GAME_MASTER_NAME)
        )
        existing = result.scalars().first()
        if existing:
            # Le system prompt est géré par le code : s'il évolue, on met à
            # jour le profil en base (sinon les améliorations de prompt ne
            # s'appliqueraient jamais aux bases existantes).
            if existing.system_prompt != SYSTEM_PROMPT:
                existing.system_prompt = SYSTEM_PROMPT
                await session.commit()
                logger.info("Game master profile updated.")
            else:
                logger.info("Game master profile already exists.")
            return

        session.add(AIModel(name=GAME_MASTER_NAME, system_prompt=SYSTEM_PROMPT))
        await session.commit()
        logger.info("Game master profile created.")


def _dinosaur_scenario() -> ScenarioSchema:
    """« L'île des dinosaures » : survie sur une île peuplée de sujets
    d'expérimentation échappés (scénario historique du jeu)."""
    return ScenarioSchema(
        name="L'ile des dinosaures",
        description="Une ile mystérieuse peuplée de dinosaures issus d'une expérience scientifique.",
        objectives="Survivre, trouver le scientifique George, et atteindre l'héliport.",
        mode=GameMode.PVE,
        max_players=4,
        roles=[
            CharacterRoleSchema(
                name="Chasseur",
                stats={
                    "force": 18,
                    "intelligence": 12,
                    "charisme": 14,
                    "courage": 16,
                    "chance": 10,
                },
                description="Utilise des armes à feu et des pièges",
            ),
            CharacterRoleSchema(
                name="Scientifique",
                stats={
                    "force": 10,
                    "intelligence": 18,
                    "charisme": 14,
                    "courage": 12,
                    "chance": 12,
                },
                description="Connaissances en biologie et chimie",
            ),
            CharacterRoleSchema(
                name="Médecin",
                stats={
                    "force": 12,
                    "intelligence": 16,
                    "charisme": 14,
                    "courage": 14,
                    "chance": 10,
                },
                description="Soigne les blessures et maladies",
            ),
            CharacterRoleSchema(
                name="Explorateur",
                stats={
                    "force": 14,
                    "intelligence": 14,
                    "charisme": 12,
                    "courage": 16,
                    "chance": 12,
                },
                description="Expert en survie et navigation",
            ),
        ],
        context="""
**Contexte connu des joueurs:**
Vous venez de débarquer de nuit dans un petit port de pêcheur d'une île tropicale isolée de 20 km², après avoir répondu à un appel de détresse lancé par une station de recherche scientifique.
Le message était incomplet, mais mentionnait une "urgence biologique" et une évacuation par héliport au centre de l'île.
Votre mission initiale : localiser le Dr. George, le responsable de la station, et vous rendre à l'héliport pour une extraction d'urgence.

**Ce que les joueurs ignorent (à découvrir via l'exploration) :**
- L'île abritait un **projet de recherche secret** sur la **résurrection d'espèces éteintes**, financé par une organisation inconnue.
- Une **panne de courant générale** a plongé les installations dans le chaos il y a 48 heures. Depuis, plus aucun contact avec l'extérieur.
- Les systèmes de sécurité sont hors ligne, et les **portes des enclos de quarantaine** se sont ouvertes...
- Des **bruits étranges** (grondements, craquements de végétation) résonnent dans la jungle, surtout la nuit.
- Les rares notes retrouvées parlent de "sujets d'expérience non contrôlés" et de "protocole Ichthyosaure" (un code interne).

**Éléments clés à découvrir :**
- **George** : Le scientifique en chef. D'après les transmissions interceptées, il se dirigeait vers le **bunker central** (près de l'héliport) avec des échantillons "critiques".
  - *Indices pour le trouver* :
    - Une carte partielle de l'île (trouvable dans le camp de base) montre un chemin vers le centre.
    - Des **traces de pas humains** récentes mènent vers les collines centrales.
    - Des **messages audio** dispersés (via talkies-walkies) mentionnent un "protocole d'urgence activé".
- **L'héliport** : Situé au cœur de l'île, c'est le seul point d'évacuation. Son générateur de secours clignote encore, visible de loin la nuit.
  - *Obstacles* :
    - La jungle est dense, avec des **zones marquées "DANGER - ACCÈS RESTREINT"** (anciens enclos).
    - Des **câbles électriques arrachés** et des **équipements endommagés** jonchent les sentiers.
- **Ressources** :
  - Nourriture et eau sont limitées. Les joueurs devront **piller les caches de la station** ou chasser (avec des risques).
  - Des **armoires médicales** (dans les avant-postes) contiennent des soins, mais certaines sont vides... ou ouvertes de l'intérieur.
- **Règles de survie** :
  - **Jets de dés** : Toute action risquée (escalade, combat, fouille) dépend des stats des joueurs.
  - **Gestion des ressources** : Un inventaire limité force à faire des choix (ex : garder une lampe torche ou des munitions).
  - **Rencontres aléatoires** : Des **bruits inexpliqués** (feuillages qui bougent, souffles chauds) peuvent survenir, surtout près des zones restreintes.

**Ambiance à instaurer :**
- **Jour** : L'île semble déserte, mais des détails trahissent une présence (ex : branches cassées à 3 mètres de haut, odeurs musquées).
- **Nuit** : Les bruits s'intensifient. Une **lueur verdâtre** émane parfois des zones restreintes...
- **Indices environnementaux** :
  - Des **cages vides** (portes arrachées) près des laboratoires.
  - Des **cadavres d'animaux** (moutons, singes) partiellement dévorés, avec des morsures anormalement larges.
  - Des **écrans de surveillance** (si réactivés) montrent des silhouettes se déplaçant rapidement entre les arbres.

**Objectif caché (pour le MJ) :**
- Les "sujets d'expérience" sont des **dinosaures génétiquement modifiés**, conçus pour être dociles... jusqu'à la panne.
- George sait comment les neutraliser (via un **émetteur à ultrasons** dans son labo), mais il est blessé et traqué.
- L'héliport a un **système de verrouillage** nécessitant un code (que George possède).

**Ton en tant que MJ :**
- Décris l'île comme **belle mais inquiétante** : plages de sable blanc contrastant avec des bâtiments vandalisés, odeurs de jungle mélangées à un **arôme métallique** (sang ? produits chimiques ?).
- Utilise des **métaphores** pour évoquer les dinosaures sans les nommer :
  - *"Un grognement sourd fait vibrer le sol, comme un moteur diesel au ralenti."*
  - *"Une ombre massive passe entre les arbres, trop grande pour un humain..."*
- Révèle la vérité **progressivement** :
  1. D'abord des **indices indirects** (empreintes, bruits).
  2. Puis des **aperçus** (queue qui disparaît dans les buissons).
  3. Enfin, une **rencontre claire** (ex : un raptor bloquant le chemin de l'héliport).
""",
    )


def _citadel_scenario() -> ScenarioSchema:
    """« La Citadelle des Ombres » : donjon necromantique pensé pour le
    coopératif (PvE, jusqu'à 4 personnages — un profil par joueur)."""
    return ScenarioSchema(
        name="La Citadelle des Ombres",
        description=(
            "Une citadelle maudite est réapparue dans les brumes : un "
            "nécromancien y retient le Cœur de l'Aube, artefact qui protège "
            "l'équilibre de la vallée."
        ),
        objectives=(
            "Traverser les étages de la citadelle, récupérer le Cœur de "
            "l'Aube et vaincre Malachar le Nécromancien."
        ),
        mode=GameMode.PVE,
        max_players=4,
        roles=[
            CharacterRoleSchema(
                name="Guerrier",
                stats={
                    "force": 18,
                    "intelligence": 10,
                    "charisme": 12,
                    "courage": 16,
                    "chance": 10,
                },
                description="Lame et bouclier, en première ligne de la mêlée",
            ),
            CharacterRoleSchema(
                name="Voleuse",
                stats={
                    "force": 12,
                    "intelligence": 14,
                    "charisme": 14,
                    "courage": 14,
                    "chance": 16,
                },
                description="Serrures, pièges désamorcés et coups sûrs",
            ),
            CharacterRoleSchema(
                name="Mage",
                stats={
                    "force": 8,
                    "intelligence": 18,
                    "charisme": 12,
                    "courage": 10,
                    "chance": 12,
                },
                description=(
                    "Maîtrise des arts arcaniques : flammes et défenses"
                ),
            ),
            CharacterRoleSchema(
                name="Prêtresse",
                stats={
                    "force": 12,
                    "intelligence": 14,
                    "charisme": 16,
                    "courage": 14,
                    "chance": 10,
                },
                description="Lumière sacrée : soins et résistance au mal",
            ),
        ],
        context="""
**Contexte connu des joueurs:**
Le royaume de Val-Mir agonise. Il y a trois nuits, le **Cœur de l'Aube** —
l'artefact sacré qui protège l'équilibre de la vallée — a été volé au temple
d'Auray par **Malachar le Nécromancien**, un ancien apprenti du temple. Depuis,
une brume froide ronge les champs, le bétail meurt dans son sommeil et les
puits commencent à geler. On sait que Malachar s'est réfugié dans la
**Citadelle des Ombres**, forteresse ancestrale qui avait disparu des cartes il
y a un siècle... et qui vient de réapparaître au col de Brume-Noire, sous une
brume qui ne se lève jamais.
Votre mission : récupérer l'artefact avant que la vallée ne meure à son tour.

**Ce que les joueurs ignorent (à découvrir via l'exploration) :**
- La citadelle est **vivante** : ses pierres se déplacent la nuit, les couloirs
  changent de place — un labyrinthe qui éprouve ceux qui y entrent.
- Malachar **lie sa vie au Cœur de l'Aube** : tant qu'il tient l'artefact, les
  lames ne peuvent le tuer... mais le rituel qui le sustente repose sur
  **trois ancrages** (un brasero, un crâne, un miroir d'obsidienne) : en
  détruire un affaiblit nettement le nécromancien.
- La garnison de la citadelle n'est pas morte : les **Obligés du Serment**,
  chevaliers liés par serment à la forteresse, patrouillent encore les salles —
  à demi-conscients, infatigables, et leurs armures vides font peur.
- Le lieutenant de Malachar, la trappeuse **Ysolde**, attend son moment pour le
  trahir... si les aventuriers la trouvent avant lui, dans les cryptes.
- Le **rituel** qui soude Malachar à l'artefact aura lieu au sommet du donjon,
  **à la prochaine aube** — une échéance que le maître de jeu doit faire
  sentir (la brume s'épaissit, les Obligés s'agitent...).

**Éléments clés à découvrir :**
- **La carte** : une carte à moitié brûlée dans les archives du temple montre
  la citadelle — mais les pierres ont bougé depuis.
- **Les cryptes** (niveau -1) : le repos des chevaliers fondateurs. Indices
  sur le Serment et Ysolde ; une **clef d'argent** ouvre la porte du niveau
  suivant.
- **La grande salle** (niveau 0) : le banquet des Obligés — combat épique ou
  infiltration, au choix des joueurs.
- **Le laboratoire de l'alchimiste** (niveau 1) : la cachette d'Ysolde. Elle y
  révèle le secret du rituel et confie, si les joueurs gagnent sa confiance, le
  **brise-crâne** (un flacon de glace noire) capable de détruire un ancrage.
- **Le donjon** (sommet) : Malachar et le Cœur de l'Aube. L'affrontement
  final : l'acier seul ne suffit pas — il faut avoir brisé les ancrages, ou
  saisir l'artefact pendant la pause du rituel.

**Ambiance à instaurer :**
- **Froid et silence** : chaque bruit résonne dans les pierres ; la brume
  dehors s'épaissit à chaque heure qui passe.
- **Lumière** : les torches brûlent d'une flamme pâle dans la citadelle ; le
  Cœur de l'Aube, lui, répand une lumière **dorée** qui repousse les ombres.
- **Indices environnementaux** : des armures laissées debout, des tours de
  garde vides, des griffures dans la pierre (celles de ceux qui ne sont pas
  revenus...).

**Objectif caché (pour le MJ) :**
- Malachar croit libérer la vallée de la « tyrannie de la lumière » ; en
  réalité, le rituel la consume. Briser les ancrages libère le royaume — et
  ôte son invulnérabilité au nécromancien.
- Ysolde peut devenir alliée : elle déteste Malachar depuis qu'il a sacrifié
  sa propre guilde au rituel.
- La miséricorde est possible : désarmé et brisé, Malachar peut être épargné...
  l'épilogue dépendra du choix des joueurs.

**Ton en tant que MJ :**
- Décris la citadelle comme **majestueuse et funéraire** : voûtes de pierre,
  bannières fanées, banquets figés depuis un siècle.
- Utilise des **métaphores** pour les Obligés :
  - *« Le froissement d'une armure vide qui avance sans jambes. »*
  - *« Un serment qui pourrit lentement, mais qui ne lâche jamais. »*
- Révèle la vérité **progressivement** : d'abord le froid et les camps
  abandonnés, puis la patrouille des Obligés, ensuite les cryptes et Ysolde,
  enfin le rituel au sommet.
- Les combats doivent être **épiques** : duels contre les Obligés, vague dans
  la grande salle, face-à-face final avec un nécromancien qui plie les pierres
  elles-mêmes.
""",
    )


async def _seed_scenario(session: AsyncSession, data: ScenarioSchema) -> None:
    """Crée un scénario (avec ses rôles) s'il n'existe pas déjà (par nom).

    Seeding idempotent : les bases existantes conservent leurs données, les
    nouvelles installations reçoivent tous les scénarios du jeu.
    """
    result = await session.execute(
        select(Scenario).where(Scenario.name == data.name)
    )
    if result.scalars().first():
        logger.info(f"Scenario already exists: {data.name}")
        return

    scenario = Scenario(
        name=data.name,
        description=data.description,
        objectives=data.objectives,
        mode=data.mode,
        max_players=data.max_players,
        context=data.context,
        roles=[
            ScenarioRole(
                scenario_id=None,  # sera rempli par la relation
                name=r.name,
                stats=r.stats,
                description=r.description,
            )
            for r in data.roles
        ],
    )
    session.add(scenario)
    await session.commit()
    await session.refresh(scenario)
    logger.info(f"Scenario with roles created: {data.name}")


async def init_scenarios():
    """Seed des scénarios proposés au jeu (idempotent, par nom)."""
    async with async_session() as session:  # type: ignore
        await _seed_scenario(session, _dinosaur_scenario())
        await _seed_scenario(session, _citadel_scenario())
