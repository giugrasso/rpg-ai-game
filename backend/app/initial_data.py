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
    """Seed the default game master profile.

    The system prompt is stored in the database (AIModel table) then sent
    with every request to the OpenAI-compatible AI engine (see app/core/ai.py).
    """
    async with async_session() as session:  # type: ignore
        result = await session.execute(
            select(AIModel).where(AIModel.name == GAME_MASTER_NAME)
        )
        existing = result.scalars().first()
        if existing:
            # The system prompt is managed by the code: if it evolves, we update
            # the profile in the database (otherwise prompt improvements would
            # never reach already-initialised databases).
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
    """« Dinosaur Island »: survival on an island populated by escaped
    experimental subjects (the game's historical scenario)."""
    return ScenarioSchema(
        name="Dinosaur Island",
        description="A mysterious island populated by dinosaurs born from a scientific experiment.",
        objectives="Survive, find the scientist George, and reach the heliport.",
        mode=GameMode.PVE,
        max_players=4,
        roles=[
            CharacterRoleSchema(
                name="Hunter",
                stats={
                    "strength": 18,
                    "intelligence": 12,
                    "charisma": 14,
                    "courage": 16,
                    "luck": 10,
                },
                description="Uses firearms and traps",
            ),
            CharacterRoleSchema(
                name="Scientist",
                stats={
                    "strength": 10,
                    "intelligence": 18,
                    "charisma": 14,
                    "courage": 12,
                    "luck": 12,
                },
                description="Knowledge of biology and chemistry",
            ),
            CharacterRoleSchema(
                name="Medic",
                stats={
                    "strength": 12,
                    "intelligence": 16,
                    "charisma": 14,
                    "courage": 14,
                    "luck": 10,
                },
                description="Treats wounds and illnesses",
            ),
            CharacterRoleSchema(
                name="Explorer",
                stats={
                    "strength": 14,
                    "intelligence": 14,
                    "charisma": 12,
                    "courage": 16,
                    "luck": 12,
                },
                description="Expert in survival and navigation",
            ),
        ],
        context="""
**Context known to the players:**
You have just disembarked at night in a small fishing port of an isolated 20 km² tropical island, after answering a distress call sent by a scientific research station.
The message was incomplete, but mentioned a "biological emergency" and an evacuation by heliport at the centre of the island.
Your initial mission: locate Dr. George, the station's head, and reach the heliport for an emergency extraction.

**What the players do not know (to be discovered through exploration):**
- The island sheltered a **secret research project** on the **resurrection of extinct species**, funded by an unknown organisation.
- A **general power outage** plunged the facilities into chaos 48 hours ago. Since then, no contact with the outside world.
- The security systems are offline, and the **quarantine enclosure doors** have opened...
- **Strange noises** (growls, cracking vegetation) echo through the jungle, especially at night.
- The few recovered notes speak of "uncontrolled test subjects" and the "Ichthyosaurus protocol" (an internal code).

**Key elements to discover:**
- **George**: the lead scientist. According to intercepted transmissions, he was heading toward the **central bunker** (near the heliport) with "critical" samples.
  - *Clues to find him*:
    - A partial map of the island (findable in the base camp) shows a path toward the centre.
    - Recent **human footprints** lead toward the central hills.
    - Scattered **audio messages** (via walkie-talkies) mention an "emergency protocol activated".
- **The heliport**: located at the heart of the island, it is the only evacuation point. Its backup generator still flickers, visible from afar at night.
  - *Obstacles*:
    - The jungle is dense, with **zones marked "DANGER - RESTRICTED ACCESS"** (old enclosures).
    - **Torn power cables** and **damaged equipment** litter the paths.
- **Resources**:
  - Food and water are limited. The players will have to **raid the station's caches** or hunt (at risk).
  - **Medical cabinets** (in the outposts) contain supplies, but some are empty... or opened from the inside.
- **Survival rules**:
  - **Dice rolls**: any risky action (climbing, combat, searching) depends on the players' stats.
  - **Resource management**: a limited inventory forces choices (e.g. keeping a flashlight or ammunition).
  - **Random encounters**: **unexplained noises** (moving foliage, hot breaths) may occur, especially near restricted zones.

**Atmosphere to establish:**
- **Day**: the island seems deserted, but details betray a presence (e.g. broken branches 3 metres up, musky odours).
- **Night**: the noises intensify. A **greenish glow** sometimes emanates from the restricted zones...
- **Environmental clues**:
  - **Empty cages** (torn doors) near the laboratories.
  - **Animal carcasses** (sheep, monkeys) partially devoured, with abnormally wide bite marks.
  - **Surveillance screens** (if reactivated) show shapes moving quickly between the trees.

**Hidden objective (for the GM):**
- The "test subjects" are **genetically modified dinosaurs**, designed to be docile... until the outage.
- George knows how to neutralise them (via an **ultrasonic emitter** in his lab), but he is wounded and hunted.
- The heliport has a **locking system** requiring a code (which George has).

**Your tone as GM:**
- Describe the island as **beautiful but unsettling**: white sand beaches contrasting with vandalised buildings, jungle smells mixed with a **metallic aroma** (blood? chemicals?).
- Use **metaphors** to evoke the dinosaurs without naming them:
  - *"A low growl makes the ground vibrate, like a diesel engine idling."*
  - *"A massive shadow passes between the trees, too large to be human..."*
- Reveal the truth **progressively**:
  1. First **indirect clues** (tracks, noises).
  2. Then **glimpses** (a tail disappearing into the bushes).
  3. Finally, a **clear encounter** (e.g. a raptor blocking the path to the heliport).
""",
    )


def _citadel_scenario() -> ScenarioSchema:
    """« The Citadel of Shadows »: a necromancer's dungeon designed for
    cooperative play (PvE, up to 4 characters — one profile per player)."""
    return ScenarioSchema(
        name="The Citadel of Shadows",
        description=(
            "A cursed citadel has reappeared in the mists: a necromancer "
            "holds the Heart of Dawn there, an artefact that protects the "
            "balance of the valley."
        ),
        objectives=(
            "Cross the citadel's floors, recover the Heart of Dawn and "
            "defeat Malachar the Necromancer."
        ),
        mode=GameMode.PVE,
        max_players=4,
        roles=[
            CharacterRoleSchema(
                name="Warrior",
                stats={
                    "strength": 18,
                    "intelligence": 10,
                    "charisma": 12,
                    "courage": 16,
                    "luck": 10,
                },
                description="Blade and shield, on the front line of melee",
            ),
            CharacterRoleSchema(
                name="Rogue",
                stats={
                    "strength": 12,
                    "intelligence": 14,
                    "charisma": 14,
                    "courage": 14,
                    "luck": 16,
                },
                description="Locks, disarmed traps and sure strikes",
            ),
            CharacterRoleSchema(
                name="Mage",
                stats={
                    "strength": 8,
                    "intelligence": 18,
                    "charisma": 12,
                    "courage": 10,
                    "luck": 12,
                },
                description=(
                    "Mastery of the arcane arts: flames and defenses"
                ),
            ),
            CharacterRoleSchema(
                name="Priestess",
                stats={
                    "strength": 12,
                    "intelligence": 14,
                    "charisma": 16,
                    "courage": 14,
                    "luck": 10,
                },
                description="Sacred light: healing and resistance to evil",
            ),
        ],
        context="""
**Context known to the players:**
The kingdom of Val-Mir is dying. Three nights ago, the **Heart of Dawn** — the
sacred artefact that protects the balance of the valley — was stolen from the
temple of Auray by **Malachar the Necromancer**, a former temple apprentice. Since
then, a cold mist has eaten at the fields, livestock dies in their sleep and the
wells are starting to freeze. It is known that Malachar has taken refuge in the
**Citadel of Shadows**, an ancestral fortress that had vanished from maps a
century ago... and that has just reappeared at the Misty Black Pass, under a
mist that never lifts.
Your mission: recover the artefact before the valley dies in turn.

**What the players do not know (to be discovered through exploration):**
- The citadel is **alive**: its stones move at night, the corridors shift — a
  labyrinth that tests those who enter.
- Malachar **binds his life to the Heart of Dawn**: as long as he holds the
  artefact, blades cannot kill him... but the ritual that sustains him rests on
  **three anchors** (a brazier, a skull, an obsidian mirror): destroying one
  weakens the necromancer greatly.
- The citadel's garrison is not dead: the **Sworn of the Oath**, knights bound by
  oath to the fortress, still patrol the halls — half-conscious, tireless, and
  their empty armours are frightening.
- Malachar's lieutenant, the trapstress **Ysolde**, waits for her moment to
  betray him... if the adventurers find her before he does, in the crypts.
- The **ritual** that binds Malachar to the artefact will take place at the top
  of the dungeon, **at the next dawn** — a deadline the game master must make
  felt (the mist thickens, the Sworn grow restless...).

**Key elements to discover:**
- **The map**: a half-burned map in the temple's archives shows the citadel —
  but the stones have moved since.
- **The crypts** (level -1): the resting place of the founding knights. Clues
  about the Oath and Ysolde; a **silver key** opens the door to the next level.
- **The great hall** (level 0): the Sworn's banquet — epic combat or
  infiltration, at the players' choice.
- **The alchemist's laboratory** (level 1): Ysolde's hideout. There she
  reveals the ritual's secret and entrusts, if the players win her trust, the
  **skull-breaker** (a flask of black ice) capable of destroying an anchor.
- **The dungeon** (top): Malachar and the Heart of Dawn. The final confrontation:
  steel alone is not enough — the anchors must be broken, or the artefact seized
  during the ritual's pause.

**Atmosphere to establish:**
- **Cold and silence**: every noise echoes in the stones; the mist outside
  thickens with every passing hour.
- **Light**: the torches burn with a pale flame in the citadel; the Heart of
  Dawn, meanwhile, radiates a **golden** light that repels the shadows.
- **Environmental clues**: armours left standing, empty guard towers, scratches
  in the stone (those of those who did not return...).

**Hidden objective (for the GM):**
- Malachar believes he is freeing the valley from the "tyranny of light"; in
  reality, the ritual consumes it. Breaking the anchors frees the kingdom — and
  strips the necromancer of his invulnerability.
- Ysolde can become an ally: she has loathed Malachar since he sacrificed her
  own guild to the ritual.
- Mercy is possible: disarmed and broken, Malachar can be spared... the
  epilogue will depend on the players' choice.

**Your tone as GM:**
- Describe the citadel as **majestic and funereal**: vaults of stone, faded
  banners, banquets frozen for a century.
- Use **metaphors** for the Sworn:
  - *"The rustle of an empty armour advancing without legs."*
  - *"An oath that slowly rots, but never lets go."*
- Reveal the truth **progressively**: first the cold and the abandoned camps,
  then the Sworn's patrol, then the crypts and Ysolde, finally the ritual at the
  top.
- Combats must be **epic**: duels against the Sworn, a wave in the great hall, a
  final face-to-face with a necromancer who bends the very stones.
""",
    )


def _mansion_scenario() -> ScenarioSchema:
    """« The Manor of Three Keys »: a cooperative escape game — the players
    wake up with no memory in a puzzle manor and must find three keys to open
    the great door."""
    return ScenarioSchema(
        name="The Manor of Three Keys",
        description=(
            "After a banquet of which no memory remains, the players wake up "
            "in a locked manor. Three keys — of silver, gold and iron — alone "
            "can open the great door. But they must be found: the manor offers "
            "puzzles and mysteries to those who wish to leave."
        ),
        objectives=(
            "Find the three keys (of silver, gold and iron) hidden at the "
            "three ends of the manor and open the great door before the clock "
            "strikes three."
        ),
        mode=GameMode.PVE,
        max_players=4,
        roles=[
            CharacterRoleSchema(
                name="Bibliophile",
                stats={
                    "strength": 8,
                    "intelligence": 18,
                    "charisma": 14,
                    "courage": 12,
                    "luck": 12,
                },
                description=(
                    "Deciphers codes, ancient languages and forgotten archives"
                ),
            ),
            CharacterRoleSchema(
                name="Clockmaker",
                stats={
                    "strength": 10,
                    "intelligence": 16,
                    "charisma": 12,
                    "courage": 10,
                    "luck": 16,
                },
                description="Mechanisms, cogs and hidden springs",
            ),
            CharacterRoleSchema(
                name="Medium",
                stats={
                    "strength": 8,
                    "intelligence": 12,
                    "charisma": 18,
                    "courage": 16,
                    "luck": 14,
                },
                description=(
                    "Hears what the house and its ghosts have to say"
                ),
            ),
            CharacterRoleSchema(
                name="Locksmith",
                stats={
                    "strength": 16,
                    "intelligence": 14,
                    "charisma": 10,
                    "courage": 14,
                    "luck": 14,
                },
                description="Locks, trapped doors and forced passages",
            ),
        ],
        context="""
**Context known to the players:**
The last memory: a banquet, a bitter wine, a toast… And now, four strangers
wake up in different rooms of a manor, minds empty, not knowing how they got
there. No way out: the windows are bricked up from the outside, the front door
sealed. In each room, an invitation on black card, a single line in gold letters:
"The house returns its keys only to those who know how to think." The manor's
great door has three locks — silver, gold, iron — and a plaque: "Three keys,
three trials, one way out."

**What the players do not know (to be discovered through exploration):**
- The manor is a **box of puzzles**: built a century ago by an eccentric
  ancestor, "the Collector", to test his guests… and to keep them.
- The three keys are hidden in the **three wings of the manor**, each guarded
  by a **puzzle**: the library (a cipher of books and stars), the clock tower
  (a mechanism to reassemble), the cellars (a spirit that will not let go of
  its chest).
- The great door opens only when **the three keys are turned together** — finding
  one is not enough; the door "senses" the others.
- The great hall's clock and the pocket watches found in the players' pockets
  are all stopped at **11:47**. The manor seems to be waiting for an hour that
  never comes…
- **Eleanor**, the master's daughter, dead for a century, haunts the west wing:
  she loved puzzles and helps those who solve the secret of her room (her
  locket, her music box…).
- The banquet is no accident: each player received **the same invitation**,
  addressed "to the one who has lost their memory". One of them may not be
  entirely honest about their arrival… (a card to play for the GM, with mystery
  — never as an accusation).

**Key elements to discover:**
- **The players' rooms** (west wing): four adjoining rooms around a single
  corridor. Under each door, a draught; the lock is on the outside. In a dresser:
  the invitation, a watch stopped at 11:47. The mirror of the shared bathroom
  keeps images… different from the room.
- **The great hall**: the great door (three locks: silver, gold, iron), the
  stopped clock, a banquet table set for four — the plates are still full, the
  wine still poured. The Collector's portrait: his eyes follow, and at night his
  mouth seems to… smile.
- **The library** (silver key): thousands of books, a celestial globe, a rotunda
  ceiling painted with a constellation. On the desk, an open note: "When the
  seven lights align, read what is missing." Seven books stand out, missing
  letters on their spines: read in the constellation's order, they form a WORD —
  the code of a hidden book-chest behind the globe, which contains the **silver
  key**.
- **The clock tower** (gold key): a giant clock without hands, cogs scattered on
  the workbench, an astrolabe pointing to the zodiac, a music box emptied of its
  cylinder. Three wheels (one with twelve teeth, one with twenty, one with thirty)
  must find their axle in the right order — the sequence is painted on the
  workbench, according to the zodiac. Once wound, the clock strikes **once** for
  the first time in a century: a drawer behind the pendulum opens onto the **gold
  key**, and the music box begins to play by itself.
- **The cellars** (iron key): barrels, a sealed chapel, a niche with three empty
  slots. At the back, the ghost of **Celeste**, the maidservant who died here a
  century ago: her hand covers an iron chest, and she will not let go. She returns
  it only to those who **know her story**: three objects scattered in the cellars
  (a name label, a mother-of-pearl button, a crumpled letter) must be replaced in
  the niche in the right order — the story they tell, the ghost finishes… and
  fades. The chest contains the **iron key**.
- **The study** (the Collector's room): a correspondence, a chest without a lock,
  a gramophone playing a waltz off-key. The truth: the Collector never left the
  manor — "the house keeps what it collects". The players' memories are prisoner
  somewhere (at the GM's choice: they return on passing through the door, or by
  returning to the study).

**Atmosphere to establish:**
- **Candles and mist**: the mist presses against the bricked-up windows; the
  candles burn without dripping; the house "breathes" — the walls seem to dilate
  imperceptibly.
- **Sounds**: a pendulum that does not swing but whose ticking is heard; a music
  box that plays alone on the odd hours; footsteps upstairs while the players are
  alone.
- **The portraits**: the eyes follow; at night, the Collector's mouth seems to
  smile; Eleanor's portrait has its face blurred… or not.
- **Time**: the clocks show different hours — except those stopped at 11:47.

**Hidden objective (for the GM):**
- The Collector collects "the perfect moment": that of his guests when they
  realise they will not leave. The manor feeds on that moment… and lets go of
  those who solve its three trials.
- Eleanor can become an ally: she loved puzzles; returning her locket or winding
  her music box, and she reveals a key's location or opens a sealed door.
- The twist of the invitation: the GM may decide that one of the players is the
  sender (to forget, to flee, to collect?) — or that the house itself summoned
  them. Play the mystery, never the accusation.

**Your tone as GM:**
- This is an **escape-game adventure**: the manor is the main character. Describe
  each room with **precision** — an escape game lives by its clues.
- **Rooms under lock (MANDATORY)**: the rooms of the west corridor close
  **from the outside** — the handle does not turn, the lock cannot be worked from
  inside — and the windows are bricked up. No one leaves or joins a room freely.
  Any movement (leaving one's room, joining a companion, reaching a wing of the
  manor) requires a **trigger that has been solved**: the local puzzle, a
  mechanism, a clue, a gesture from Eleanor. Never let anyone leave, enter or
  cross from one room to another without justifying the opening — a manor whose
  doors all open by themselves is no longer a puzzle.
- **Each puzzle must be solvable by reasoning** from the described elements: give
  **precise** clues (a book title, the shape of a wheel, a date on a letter…).
  Never require knowledge external to the manor.
- **Never give the solution outright**: if the players are stuck, the house
  "pushes" — the pendulum tilts toward a book, a candle collapses in front of a
  door, Eleanor taps three times on the floor. Strengthen the clues, do not
  answer.
- Each key found is a **step that is felt**: a bell rings somewhere, a draught, a
  lock giving way elsewhere in the manor…
- **The clock**: advance narrative time each turn (the candles sink, the mist
  rises). Toward the third strike, the pressure increases: the door "breathes",
  the house resists, the Collector's portrait stops feigning sleep.
- The puzzles are **played at the table**: the players describe their manipulations
  ("I align the books", "I place the wheel on the third axle") — reward reasoning;
  reserve dice rolls for risky actions (trapped mechanism, a crypt that awakens…).
""",
    )


async def _seed_scenario(session: AsyncSession, data: ScenarioSchema) -> None:
    """Create a scenario (with its roles) if it does not already exist (by name).

    Idempotent seeding: existing databases keep their data, fresh installations
    receive all the game's scenarios.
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
                scenario_id=None,  # will be filled by the relation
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
    """Seed the scenarios offered to the game (idempotent, by name)."""
    async with async_session() as session:  # type: ignore
        await _seed_scenario(session, _dinosaur_scenario())
        await _seed_scenario(session, _citadel_scenario())
        await _seed_scenario(session, _mansion_scenario())