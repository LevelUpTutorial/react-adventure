# A React Adventure

A mobile-first browser active-timing rhythm-RPG built with React and Vite, optimized for phones (e.g. Samsung Galaxy S26 FE) and scaling cleanly to tablets. Battle through 8 ten-encounter Act gauntlets against the Eclipse cult using dynamic shifting Perfect/Good sweet spots, active two-way Parrying, distinct Hero rhythm classes, 5 Enemy Behavior Archetypes, Combo-Spending Skills, weapon enchantments, roguelite level-up choices, and 6-slot ARPG gear with trigger-based affixes.

## Core Gameplay Loop

1. **Choose a Distinct Rhythm Hero** (each with its own `localStorage` save slot):
   - **Vanguard · Breaker (Male)**: Higher base HP (`260`), wider Parry window (`320ms`), **Hold-to-Charge Heavy Strike** (shatters enemy shields & staggers), and **Shield Synergy** (every successful Parry generates active Shield points on the `SHIELD` bar).
   - **Duelist · Striker (Female)**: Faster tempo (`1340ms` base cooldown), **Double-Beat Combo** (hitting a Gold **Perfect** strike immediately spawns a rapid follow-up mini-sweet-spot for a bonus strike), and high-risk precision (`165` base HP, tighter `235ms` Parry window).
2. **City Hub & 10-Encounter Act Gauntlets**:
   - Each Act is a **10-encounter gauntlet** (`Encounter 1/10` → `10/10`) where your **HP persists between fights**, culminating in a guaranteed **Mini-Boss (`5/10`)** and **Act Boss (`10/10`)**.
   - Returning to the **City** restores 100% HP and allows free stat respec & gear inspection, while resetting your current Act gauntlet back to `Encounter 1/10`.
3. **Active Two-Way Rhythm Combat**:
   - **Center-Converging Clash Bar & Dynamic Sweet Spots**: Both Hero **STRIKE** (left → center) and Enemy **PARRY** (right → center) timing tracks converge on a single glowing central clash reticle right above the action buttons. The **Good** (cyan/green) and **Perfect** (gold) zones shift dynamically after every strike so you can never zone out on a static spot. Perfect strikes grant **+35% damage**, **+15% crit chance**, hitstop freeze-frame, slash bursts, and haptic feedback.
   - **Combo Escalation & 100-Hit Combo Aegis**: Every **5x Combo** tier increases cursor tempo in exchange for **+25% bonus damage per tier**. Every `100` consecutive hits charges a **Combo Aegis** (max 1 stored) that saves your Combo once on a miss or unparried hit.
   - **Active Parry & Riposte**: Watch the right **PARRY** lane of the Clash Bar—when the enemy pulse enters the warm amber/red zone against the center reticle (~`0.24s–0.32s` before impact), their portrait flashes red/gold and **COUNTER** lights up. Tapping **COUNTER** performs a **Parry**, negating incoming damage, preserving/advancing Combo, and triggering an immediate Riposte strike. Missing the parry takes the hit and resets Combo.
4. **Enemy Archetypes**:
   - **🛡 Armored**: Starts with an Armor Shield bar (`50%` HP damage reduction) until broken by Perfect (Gold) hits, Heavy Strikes, or Breaker skills.
   - **⚔ Flurry**: Attacks in rapid 2–3 beat bursts requiring consecutive Parries (Ice enchantment slows flurry beats).
   - **🔮 Caster / Disruptor**: Channels hexes that shrink your Gold zone or reverse cursor direction (Lightning stuns and Breaker skills interrupt the cast and clear hexes).
   - **👁 Counter-Stance**: Enters a 2-second reflective aura—tapping **STRIKE** reflects damage onto you, forcing you to hold fire or pierce with a Combo Skill.
   - **🔥 Enrager / Boss**: Enters Phase 2 at `50%` HP with faster attack rhythm and telegraphed **💥 HEAVY** slams.
5. **Combo-Spending Skills, Enchantments & Trigger-Based Loot**:
   - **Combo Skills**: Tap **Skills** mid-combat (or keys `1–4` on desktop) to spend Combo tactically:
     - *Elemental Surge (5x Combo)*: Heavy `2.8×` elemental burst scaling with your active Enchantment (Fire Burn, Ice Deep Slow, Lightning Interrupt, or Kinetic True Damage).
     - *Guard & Recover (5x Combo)*: Restores `22%` Max HP, generates `35%` Max Shield, and cleanses timing hexes.
     - *Astral Overdrive (8x Combo)*: Guaranteed-Crit `3.2×` barrage that pierces Counter-Stance and Armor Shields.
     - *Breaker & Stun (10x Combo)*: `2.3×` impact + shatters `100%` of Enemy Shield, breaks Stance/Hex, and Stuns.
   - **Weapon Enchantments**: Swap mid-combat between **Fire** (`+100%` Crit Dmg, `10%` Reflect), **Ice** (Wider Parry, slows enemies), **Lightning** (`-300ms` Cooldown, `30%` Stun), or **None**.
   - **Trigger-Based Gear Affixes**: **6 gear slots** × **6 rarities** (Common → Perfect Legendary). **Uncommon+** drops roll **1–2 trigger-based affixes** (e.g. *"Perfect Strikes restore 15 Shield"*, *"Parrying applies Burn for 3s"*, *"Every 3rd Combo hit triggers a free Lightning bolt"*, *"Breaking an enemy shield grants +3 Combo"*), shown in loot comparison and inventory inspection.

## Tech Stack

- **UI**: React 18, custom mobile-first CSS (`100dvh` locked combat viewport, pointer-captured touch & hold controls)
- **Build Tool**: Vite (`@` alias → `./src`, `import.meta.glob` centralized asset loader)
- **Audio & Feedback**: Web Audio synth chimes + combat sound effects + `navigator.vibrate` haptics + `canvas-confetti`
- **Persistence**: `localStorage` (`react-adventure-male`, `react-adventure-female`, save compatibility v3)
- **Linting**: ESLint 9 (flat config)

## Getting Started

```bash
npm install
npm run dev
```

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with HMR |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Serve production build locally |
| `npm run lint` | Run ESLint across the codebase |

## Deployment & Branching

- **Production deployments**: Vercel builds and deploys from the `main` branch (not `master`).
- **Pull requests**: Always branch from `main` and open/merge PRs into `main` unless specified otherwise.

## Project Structure

```text
├── index.html                           # Mobile viewport shell + canvas-confetti CDN
├── vite.config.js                       # Vite config with `@` -> `./src` alias
└── src/
    ├── main.jsx                         # React entry point
    ├── App.jsx                          # Title screen, Vanguard/Duelist picker, save slots
    ├── App.css / index.css              # Mobile-first dark-fantasy UI & combat VFX keyframes
    ├── assets/
    │   ├── index.js                     # Centralized Vite glob loader for all images & sounds
    │   ├── images/                      # Hero sprites, 8 Acts of enemies/bosses, items, backgrounds
    │   └── sounds/                      # sword-hit.ogg, sword-hit-armor.wav
    ├── data/                            # Immutable static game data
    │   ├── constants.js                 # Save v3, hero classes, timing/parry/escalation config, clamps
    │   ├── locations.js                 # City + Acts 1–8 metadata & portrait/widescreen backgrounds
    │   ├── enchantments.js              # Declarative Fire / Ice / Lightning / None definitions
    │   ├── skills.js                    # Declarative Combo-Spending Skills (5x / 8x / 10x Combo)
    │   ├── affixes.js                   # Trigger-based gear affix pool, roller & stat aggregator
    │   ├── items.js                     # Drop tables, stat ranges, rarity metadata, starter gear
    │   ├── enemyArchetypes.js           # 5 enemy behavior archetypes & 71 enemy assignments
    │   ├── enemies.js                   # 71 frozen enemy/elite/boss templates across Acts 1–8
    │   ├── encounters.js                # 10-encounter Act Gauntlet metadata & Phase 1/2 tables
    │   └── stories.js                   # Narrative & tutorial dialogs
    ├── engine/                          # Pure, DOM-free game logic
    │   ├── gameStateFactory.js          # Fresh state creation + pure derived `computeHeroStats`
    │   ├── combat.js                    # Dynamic timing, Parry, Heavy/Double-Beat, Archetypes, Skills
    │   ├── loot.js                      # Pure loot & affix rolls, pity counters, equipment swaps
    │   ├── progression.js               # XP curve, Act Gauntlet scheduler, enemy scaling, City reset
    │   ├── storage.js                   # localStorage save/load + compatibility validation
    │   └── audio.js                     # Sound clips, Web Audio synth chimes, haptics, confetti
    ├── hooks/
    │   └── useGameEngine.js             # rAF delta-time loop, sub-ms touch/hold timing, archetype AI
    └── components/                      # Focused, mobile-first React components
        ├── GameShell.jsx                # Top HUD (with Encounter X/10 pill), layout & modal wiring
        ├── CityHub.jsx                  # Hero summary, inventory trigger, 10-fight Act Gauntlet grid
        ├── ComboBanner.jsx              # 5x Escalation tier pill, 100-hit Aegis & active Shield bar
        ├── CombatArena.jsx              # Fighters, HP/Shield bars, Archetype/Status badges, bottom banner
        ├── ClashTimingBar.jsx           # 60/120fps rAF center-converging Strike & Parry clash bar
        ├── CombatControls.jsx           # Zero-latency tap/hold Strike, Counter, Enchant/City/Skills & XP dock
        ├── EnchantmentSheet.jsx         # Touch bottom-sheet for pausing & swapping enchantments
        ├── SkillsSheet.jsx              # Touch bottom-sheet for spending Combo on active skills
        ├── UpgradeModal.jsx             # Touch-friendly Level Up 1-of-3 picker
        ├── ChestRevealOverlay.jsx       # React-driven rarity chest & sparkle reveal
        ├── LootPopup.jsx                # Side-by-side gear & trigger-affix comparison modal
        ├── CharacterInventoryDialog.jsx # 3×3 equipment grid, affix summary, inspector & respec modal
        ├── ListHeroStats.jsx            # Derived stats table & +/- respec controls
        ├── StoryDialog.jsx              # Narrative & tutorial modal
        └── PlaytimeDisplay.jsx          # Formatted HH:MM:SS runtime badge
```

## Planned Features

- Story encounters for Acts 2–7
- Dedicated **City** background artwork
- Secret Ending & New Game+ mode
