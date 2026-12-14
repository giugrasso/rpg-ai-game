"""Système d'objets : équipement de départ et inventaire.

Chaque profil de personnage (rôle du scénario) possède son propre pool
d'objets : à la création, le joueur reçoit `STARTING_ITEMS_COUNT` objets
tirés au hasard dans le pool de son rôle (pool générique si le rôle est
inconnu). En cours de partie, le maître de jeu peut faire trouver ou
perdre des objets (champs `items_found` / `items_lost` de la réponse IA,
voir app/api/routes/games.py). L'inventaire est limité (`MAX_ITEMS`) :
le contexte du scénario (« un inventaire limité force à faire des choix »)
impose de ne pas tout ramasser.
"""

import random

STARTING_ITEMS_COUNT = 3
MAX_ITEMS = 8

# (nom, description) — un pool par rôle de scénario, plus un pool générique.
ROLE_ITEMS: dict[str, list[tuple[str, str]]] = {
    "Chasseur": [
        ("Fusil de chasse", "Fiable à distance, mais les munitions se comptent."),
        ("Couteau de chasse", "Lame solide, indispensable pour dépecer et tailler."),
        ("Lasso", "Corde courte pour immobiliser, lier ou désarmer."),
        ("Piège à ressort", "Simple mais efficace pour surprendre une proie."),
        ("Corne de chasse", "Attirer l'attention... ou faire fuir. À double tranchant."),
        ("Tenue de camouflage", "Voiles et peinture pour se fondre dans la végétation."),
    ],
    "Scientifique": [
        ("Tablette de données", "Écran de fortune, encore quelques heures de batterie."),
        ("Kit d'analyse", "Réactifs et pipettes pour identifier une substance."),
        ("Blouse de laboratoire", "Protège des projections, pas des griffes."),
        ("Lampe ultraviolette", "Révèle les traces et les fluides invisibles."),
        ("Carnet de notes", "Annotations griffonnées, parfois utiles."),
        ("Stylo-torch", "Lampe de poche tenue dans la paume."),
    ],
    "Médecin": [
        ("Trousse de secours", "Compresses, antiseptique et bandes : le minimum vital."),
        ("Bistouri", "Précis, pour les soins comme pour le reste."),
        ("Fiole d'antidote", "Large spectre, dose unique."),
        ("Stéthoscope", "Entendre le cœur d'une proie avant de la dépecer."),
        ("Carnet de posologie", "Dosages notés de sa propre main."),
        ("Aiguilles sterilisables", "Indispensables aux piqûres de terrain."),
    ],
    "Explorateur": [
        ("Machette", "Ouvrir la jungle, tailler des marches, se défendre."),
        ("Boussole", "La boussole ne ment pas, contrairement aux cartes."),
        ("Corde de lin", "Vingt mètres de tractions et de sécurité."),
        ("Lampe frontale", "Les mains libres, même dans le noir."),
        ("Carte partielle", "Relevés à main levée, bourrés de zones entières."),
        ("Briquet", "Le feu : chaleur, eau bouillie, moral."),
    ],
    "Bibliophile": [
        ("Loupe", "Grossit les petits caractères, les filigranes et les traces effacées."),
        ("Carnet de notes", "Recopier les indices avant qu'ils ne s'évadent de la mémoire."),
        ("Gants de coton", "Manier les pages fragiles sans y laisser marque."),
        ("Plume et encre", "Copier un texte avant qu'il ne s'efface — s'il le faut."),
        ("Marque-page de satin", "Marquer plusieurs volumes à la fois sans les abîmer."),
        ("Catalogue ancien", "L'inventaire des ouvrages de la bibliothèque — il en manque quelques-uns."),
    ],
    "Horloger": [
        ("Tournevis d'horloger", "Les pointes les plus fines, pour les vis les plus discrètes."),
        ("Loupe d'atelier", "Une lentille montée sur tube, pour compter les dents d'une roue."),
        ("Pinces de précision", "Trois tailles pour saisir ressorts, goupilles et pivots cassés."),
        ("Huile fine", "Une goutte sur un essieu qui grogne, et le mécanisme avoue."),
        ("Petites roues dentées", "Des roues de rechange, pour un mécanisme cabossé."),
        ("Coffret à goupilles", "Des goupilles de tous diamètres, pour refaire prise ailleurs."),
    ],
    "Medium": [
        ("Pendule", "Une pierre suspendue à un fil de soie : pour les portes et les doutes."),
        ("Encens et sautoir", "Une odeur qui mincit le voile entre les vivants et les autres."),
        ("Bougie blanche", "Cire pure, mèche tressée : un cercle de lumière où les esprits se rangent."),
        ("Jeu de tarot", "Un jeu usé, que la main connaît mieux que les mots."),
        ("Planchette", "Un bois lisse sur trois pieds : les morts aiment écrire droit."),
        ("Ruban de deuil", "Un lien noir que la maison reconnaît — et qui l'ouvre parfois."),
    ],
    "Serrurière": [
        ("Crochets de serrurier", "Deux lames fines pour les serrures qui n'aiment pas la force."),
        ("Ciseau et maillet", "Forcer avec précision, quand la clé reste sourde."),
        ("Limes plates", "Rendre friable un panneton trop têtu."),
        ("Poudre de graphite", "La mine du crayon : une serrure qui grippe finit par avouer."),
        ("Pince universelle", "Embrasser, tourner, tenir : là où la clé refuse, la pince insiste."),
        ("Gants de cuir", "Protéger les mains des arêtes, des pièces et des pièges à ressort."),
    ],
}

GENERIC_ITEMS: list[tuple[str, str]] = [
    ("Couteau", "Couteau de poche, toujours utile."),
    ("Lampe torche", "Éclairage de fortune, batterie limitée."),
    ("Gourde", "Eau à disposition, mais il faudra la remplir."),
    ("Corde", "Quinze mètres de corde solide."),
    ("Allumettes", "Imperméables, pour allumer un feu."),
    ("Couverture de survie", "Reflecteur mince : chaud quand on est seul."),
    ("Rations", "Biscuits salés et chocolat : ça cale, ça ne nourrit pas."),
    ("Émetteur-récepteur", "Petite radio de bord, portée réduite."),
]


def roll_starting_items(role: str) -> list[dict]:
    """Tire l'équipement de départ d'un personnage selon son profil.

    Renvoie `STARTING_ITEMS_COUNT` objets distincts pris au hasard dans le
    pool du rôle (ou le pool générique si le rôle est inconnu), au format
    attendu par la colonne `Player.items`.
    """
    pool = ROLE_ITEMS.get(role, GENERIC_ITEMS)
    count = min(STARTING_ITEMS_COUNT, len(pool))
    chosen = random.sample(pool, count)
    return [
        {"name": name, "description": description, "origin": "depart"}
        for name, description in chosen
    ]