"""Item system: starting equipment and inventory.

Each character profile (scenario role) has its own item pool: on creation
the player receives `STARTING_ITEMS_COUNT` items drawn at random from the
role's pool (generic pool if the role is unknown). During the game, the
game master may have items found or lost (the `items_found` / `items_lost`
fields of the AI response, see app/api/routes/games.py). The inventory is
limited (`MAX_ITEMS`): the scenario context ("a limited inventory forces
choices") means not everything can be picked up.
"""

import random

STARTING_ITEMS_COUNT = 3
MAX_ITEMS = 8

# (name, description) — one pool per scenario role, plus a generic pool.
ROLE_ITEMS: dict[str, list[tuple[str, str]]] = {
    "Hunter": [
        ("Hunting rifle", "Reliable at range, but the ammunition is counted."),
        ("Hunting knife", "A solid blade, indispensable for field dressing and carving."),
        ("Lasso", "A short rope to immobilise, bind or disarm."),
        ("Spring trap", "Simple but effective for surprising prey."),
        ("Hunting horn", "To draw attention... or to scare it off. Double-edged."),
        ("Camouflage gear", "Netting and paint to blend into the vegetation."),
    ],
    "Scientist": [
        ("Data tablet", "A cobbled-together screen, a few hours of battery left."),
        ("Analysis kit", "Reagents and pipettes to identify a substance."),
        ("Lab coat", "Protects from splashes, not from claws."),
        ("Ultraviolet lamp", "Reveals traces and invisible fluids."),
        ("Notebook", "Scribbled annotations, sometimes useful."),
        ("Pen torch", "A flashlight held in the palm."),
    ],
    "Medic": [
        ("First aid kit", "Gauze, antiseptic and bandages: the bare minimum."),
        ("Scalpel", "Precise, for healing as much as for everything else."),
        ("Antidote vial", "Broad spectrum, single dose."),
        ("Stethoscope", "To hear a prey's heart before field dressing it."),
        ("Dosage notebook", "Doses noted in one's own hand."),
        ("Sterilisable needles", "Indispensable for field stitches."),
    ],
    "Explorer": [
        ("Machete", "To cut through the jungle, hack steps, defend oneself."),
        ("Compass", "The compass does not lie, unlike the maps."),
        ("Linen rope", "Twenty metres of grip and safety."),
        ("Headlamp", "Hands free, even in the dark."),
        ("Partial map", "Hand-drawn surveys, full of blank regions."),
        ("Lighter", "Fire: warmth, boiled water, morale."),
    ],
    "Bibliophile": [
        ("Magnifying glass", "For tiny type, watermarks and faded traces."),
        ("Notebook", "To copy clues down before they slip from memory."),
        ("Cotton gloves", "To handle fragile pages without leaving a mark."),
        ("Quill and ink", "To copy a text before it fades — if need be."),
        ("Satin bookmark", "To mark several volumes at once without harming them."),
        ("Old catalogue", "The inventory of the library's books — a few are missing."),
    ],
    "Clockmaker": [
        ("Clockmaker's screwdriver", "The finest tips, for the most discreet screws."),
        ("Workshop loupe", "A lens mounted on a tube, to count a gear's teeth."),
        ("Precision pliers", "Three sizes to grip springs, pins and broken pivots."),
        ("Fine oil", "One drop on a creaking axle, and the mechanism confesses."),
        ("Spare cogs", "Replacement gears, for a battered mechanism."),
        ("Pin case", "Pins of every diameter, to regain grip elsewhere."),
    ],
    "Medium": [
        ("Pendulum", "A stone on a silk thread: for doors and for doubts."),
        ("Incense and censer", "A scent that thins the veil between the living and the others."),
        ("White candle", "Pure wax, braided wick: a circle of light where spirits line up."),
        ("Tarot deck", "A worn deck the hand knows better than the words."),
        ("Ouija board", "Smooth wood on three legs: the dead like to write straight."),
        ("Mourning ribbon", "A black link the house recognises — and that sometimes opens it."),
    ],
    "Locksmith": [
        ("Lock picks", "Two thin blades for locks that dislike force."),
        ("Chisel and mallet", "To force with precision, when the key stays deaf."),
        ("Flat files", "To make a stubborn key brittle."),
        ("Graphite powder", "Pencil lead: a jamming lock eventually gives in."),
        ("Locksmith's vise-grip pliers", "To grip, turn and hold: where the key refuses, the pliers insist."),
        ("Leather gloves", "To protect hands from burrs, parts and spring traps."),
    ],
}

GENERIC_ITEMS: list[tuple[str, str]] = [
    ("Knife", "A pocket knife, always useful."),
    ("Flashlight", "Makehift lighting, limited battery."),
    ("Canteen", "Water on hand, but it will need refilling."),
    ("Rope", "Fifteen metres of sturdy rope."),
    ("Matches", "Waterproof, for starting a fire."),
    ("Survival blanket", "A thin reflector: warm when you are alone."),
    ("Rations", "Salty biscuits and chocolate: it fills you, it does not feed you."),
    ("Transceiver", "A small handheld radio, short range."),
]


def roll_starting_items(role: str) -> list[dict]:
    """Draw a character's starting equipment according to their profile.

    Returns `STARTING_ITEMS_COUNT` distinct items drawn at random from the
    role's pool (or the generic pool if the role is unknown), in the format
    expected by the `Player.items` column.
    """
    pool = ROLE_ITEMS.get(role, GENERIC_ITEMS)
    count = min(STARTING_ITEMS_COUNT, len(pool))
    chosen = random.sample(pool, count)
    return [
        {"name": name, "description": description, "origin": "depart"}
        for name, description in chosen
    ]