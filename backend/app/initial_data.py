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


def _mansion_scenario() -> ScenarioSchema:
    """« Le Manoir des Trois Clés » : escape game coopératif — les joueurs
    se réveillent sans mémoire dans un manoir-énigme et doivent found
    trois clés pour ouvrir la grande porte."""
    return ScenarioSchema(
        name="Le Manoir des Trois Clés",
        description=(
            "Après un banquet dont aucun souvenir ne reste, les joueurs se "
            "réveillent dans un manoir verrouillé. Trois clés — d'argent, "
            "d'or et de fer — seules peuvent ouvrir la grande porte. Encore "
            "faut-il les trouver : le manoir propose énigmes et mystères "
            "à ceux qui veulent partir."
        ),
        objectives=(
            "Trouver les trois clés (d'argent, d'or et de fer) cachées aux "
            "trois extrémités du manoir et ouvrir la grande porte avant que "
            "l'horloge ne sonne trois coups."
        ),
        mode=GameMode.PVE,
        max_players=4,
        roles=[
            CharacterRoleSchema(
                name="Bibliophile",
                stats={
                    "force": 8,
                    "intelligence": 18,
                    "charisme": 14,
                    "courage": 12,
                    "chance": 12,
                },
                description=(
                    "Décrypte codes, langues anciennes et archives oubliées"
                ),
            ),
            CharacterRoleSchema(
                name="Horloger",
                stats={
                    "force": 10,
                    "intelligence": 16,
                    "charisme": 12,
                    "courage": 10,
                    "chance": 16,
                },
                description="Mécanismes, rouages et ressorts cachés",
            ),
            CharacterRoleSchema(
                name="Medium",
                stats={
                    "force": 8,
                    "intelligence": 12,
                    "charisme": 18,
                    "courage": 16,
                    "chance": 14,
                },
                description=(
                    "Entend ce que la maison et ses fantômes ont à dire"
                ),
            ),
            CharacterRoleSchema(
                name="Serrurière",
                stats={
                    "force": 16,
                    "intelligence": 14,
                    "charisme": 10,
                    "courage": 14,
                    "chance": 14,
                },
                description="Serrures, portes piégées et passages forcés",
            ),
        ],
        context="""
**Contexte connu des joueurs:**
Le dernier souvenir : un banquet, un vin amer, un toast… Et maintenant,
quatre inconnus se réveillent dans des chambres différentes d'un manoir, la
tête vide, sans savoir comment ils y sont arrivés. Aucune sortie : les
fenêtres sont murées de l'extérieur, la porte d'entrée scellée. Dans chaque
chambre, une invitation sur carte noire, une seule ligne en lettres dorées :
« La maison ne rend ses clés qu'à ceux qui savent penser. » La grande porte
du manoir comporte trois serrures — argent, or, fer — et une plaque :
« Trois clés, trois épreuves, une sortie. »

**Ce que les joueurs ignorent (à découvrir via l'exploration) :**
- Le manoir est une **boîte à énigmes** : construit il y a un siècle par un
  ancêtre excentrique, « Le Collectionneur », pour éprouver ses invités… et
  les garder.
- Les trois clés sont cachées aux **trois ailes du manoir**, chacune gardée
  par une **énigme** : la bibliothèque (un chiffre de livres et d'étoiles),
  la tour de l'horloge (un mécanisme à reconstituer), les caves (un esprit
  qui ne lâche pas son coffre).
- La grande porte ne s'ouvre que lorsque **les trois clés sont tournées
  ensemble** — en trouver une ne suffit pas ; la porte « sent » les autres.
- L'horloge de la grande salle et les montres de poche trouvées dans les
  poches des joueurs sont toutes arrêtées sur **11 h 47**. Le manoir semble
  attendre une heure qui ne vient pas…
- **Éléonore**, la fille du maître, morte il y a un siècle, hante l'aile
  ouest : elle aimait les énigmes et aide ceux qui résolvent le secret de
  sa chambre (son médaillon, sa boîte à musique…).
- Le banquet n'est pas le hasard : chaque joueur a reçu **la même
  invitation**, adressée « à celui qui a perdu sa mémoire ». L'un d'eux
  n'est peut-être pas tout à fait honnête sur sa venue… (carte à jouer par
  le MJ, avec mystère — jamais en accusation).

**Éléments clés à découvrir :**
- **Les chambres des joueurs** (aile ouest) : quatre chambres mitoyennes
  autour d'un couloir unique. Sous chaque porte, un courant d'air ; la
  serrure est à l'extérieur. Dans une commode : l'invitation, une montre
  arrêtée sur 11 h 47. Le miroir de la salle de bain commune garde des
  images… différentes de la pièce.
- **Le grand hall** : la grande porte (trois serrures : argent, or, fer),
  l'horloge arrêtée, une table de banquet dressée pour quatre — les assiettes
  sont encore pleines, le vin encore versé. Le portrait du Collectionneur :
  ses yeux suivent, et la nuit, sa bouche semble… sourire.
- **La bibliothèque** (clé d'argent) : des milliers de livres, un globe
  céleste, un plafond de rotonde peint d'une constellation. Sur le bureau,
  une note ouverte : « Quand les sept lumières s'aligneront, lisez ce qui
  manque. » Sept livres se détachent, des lettres manquantes sur leurs dos :
  lus dans l'ordre de la constellation, ils forment un MOT — le code d'un
  coffre-livre caché derrière le globe, qui contient la **clé d'argent**.
- **La tour de l'horloge** (clé d'or) : une horloge géante sans aiguilles,
  des roues dentées éparpillées sur l'établi, un astrolabe pointant vers le
  zodiaque, une boîte à musique vidée de son cylindre. Trois roues (une à
  douze dents, une à vingt, une à trente) doivent trouver leur essieu dans le
  bon ordre — la suite est peinte sur l'établi, selon le zodiaque. Le
  mécanisme remonté, l'horloge sonne **une fois** pour la première fois en un
  siècle : un tiroir derrière le pendule s'ouvre sur la **clé d'or**, et la
  boîte à musique se met à jouer toute seule.
- **Les caves** (clé de fer) : des tonneaux, une chapelle scellée, une
  niche à trois emplacements vides. Au fond, le fantôme de **Céleste**, la
  servante morte ici il y a un siècle : sa main recouvre un coffre de fer,
  et elle ne lâche pas. Elle ne le rend qu'à ceux qui **connaissent son
  histoire** : trois objets éparpillés dans les caves (une étiquette de nom,
  un bouton de nacre, une lettre froissée) doivent être replacés dans la
  niche dans le bon ordre — l'histoire qu'ils racontent, le fantôme la
  termine… et s'efface. Le coffre contient la **clé de fer**.
- **L'étude** (chambre du Collectionneur) : une correspondance, un coffre
  sans serrure, un gramophone qui joue une valse fausse. La vérité : le
  Collectionneur n'est jamais sorti du manoir — « la maison garde ce qu'elle
  collectionne ». Les mémoires des joueurs sont prisonnières quelque part
  (au choix du MJ : elles reviennent en franchissant la porte, ou en
  retournant à l'étude).

**Ambiance à instaurer :**
- **Bougies et brume** : la brume presse les fenêtres murées ; les bougies
  brûlent sans couler ; la maison « respire » — les murs semblent se
  dilater imperceptiblement.
- **Sons** : un pendule qui ne balance pas mais dont on entend le tic-tac ;
  une boîte à musique qui joue seule aux heures impaires ; des pas à
  l'étage alors que les joueurs sont seuls.
- **Les portraits** : les yeux suivent ; la nuit, la bouche du
  Collectionneur semble sourire ; le portrait d'Éléonore a le visage
  effacé… ou pas.
- **Le temps** : les horloges affichent des heures différentes — sauf
  celles arrêtées sur 11 h 47.

**Objectif caché (pour le MJ) :**
- Le Collectionneur collectionne « l'instant parfait » : celui de ses
  invités quand ils comprennent qu'ils ne sortiront pas. Le manoir se
  nourrit de cet instant… et lâche prise sur ceux qui résolvent ses trois
  épreuves.
- Éléonore peut devenir alliée : elle aimait les énigmes ; rendre son
  médaillon ou remonter sa boîte à musique, et elle révèle un emplacement de
  clé ou ouvre une porte scellée.
- Le retournement de l'invitation : le MJ peut décider que l'un des
  joueurs est l'expéditeur (pour oublier, fuir, collectionner ?) — ou que
  la maison elle-même les a convoqués. Jouer le mystère, jamais
  l'accusation.

**Ton en tant que MJ :**
- C'est une **aventure escape game** : le manoir est le personnage
  principal. Décris chaque pièce avec **précision** — un escape game vit
  par ses indices.
- **Des chambres sous clef (IMPÉRATIF)** : les chambres du couloir ouest se
  ferment **de l'extérieur** — la poignée ne tourne pas, la serrure ne se
  commande pas de l'intérieur — et les fenêtres sont murées. Personne ne
  quitte ni ne rejoint une chambre librement. Tout déplacement (sortir de sa
  chambre, rejoindre un camarade, atteindre une aile du manoir) exige un
  **déclencheur résolu** : l'énigme locale, un mécanisme, un indice, un geste
  d'Éléonore. Ne fais jamais sortir, entrer ou traverser d'une pièce à
  l'autre sans avoir justifié l'ouverture — un manoir dont les portes
  s'ouvrent toutes seules n'est plus une énigme.
- **Chaque énigme doit être résoluble par le raisonnement** à partir des
  éléments décrits : donne des indices **précis** (un titre de livre, la
  forme d'une roue, une date sur une lettre…). N'exige jamais de
  connaissance extérieure au manoir.
- **Ne donne jamais la solution d'emblée** : si les joueurs bloquent, la
  maison « pousse » — le pendule s'incline vers un livre, une bougie
  s'effondre devant une porte, Éléonore tape trois fois dans le plancher.
  Renforce les indices, ne réponds pas.
- Chaque clé trouvée est une **étape qui se sent** : une sonnette retentit
  quelque part, un courant d'air, une serrure qui cède ailleurs dans le
  manoir…
- **L'horloge** : fais avancer le temps narratif à chaque tour (les bougies
  baissent, la brume monte). Vers le troisième coup, la pression augmente :
  la porte « respire », la maison résiste, le portrait du Collectionneur
  cesse de feindre le sommeil.
- Les énigmes se **jouent à la table** : les joueurs décrivent leurs
  manipulations (« j'aligne les livres », « je place la roue sur le
  troisième essieu ») — récompense le raisonnement ; réserve les jets de dé
  aux actions risquées (mécanisme piégé, crypte qui s'éveille…).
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
        await _seed_scenario(session, _mansion_scenario())
