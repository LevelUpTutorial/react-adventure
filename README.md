# A React Adventure

A mobile-first browser active-timing RPG built with React and Vite, optimized for phones (e.g. Samsung Galaxy S26 FE) and scaling cleanly to tablets. Battle through 8 acts against the Eclipse cult using Perfect/Good/Miss timing combat, evasion counter-attacks, weapon enchantments, roguelite level-up choices, and 6-slot ARPG gear drops.

## Core Gameplay Loop

1. **Choose a Hero Archetype** (`Vanguard` / Male or `Blade Dancer` / Female, each with its own `localStorage` save slot):
   - **Vanguard (Male)**: High Critical Hit Chance & Critical Hit Damage (`1875ms` base cooldown).
   - **Blade Dancer (Female)**: Fast attack speed (`1475ms` base cooldown) & high Evade Chance.
2. **City Hub**:
   - Restores full HP, displays Run Time & Best Combo, opens **Stats & Inventory** (3×3 gear grid + free stat point respec), and lets you launch into any unlocked Act.
3. **Pure Active-Timing Combat**:
   - **Perfect / Good / Miss**: Watch the 60/120fps timing gauge and tap **STRIKE** in the **Good** (green) zone for a guaranteed hit, or nail the **Perfect** (gold) center for **+35% damage**, **+15% crit chance**, hitstop freeze-frame, slash bursts, screen shake, and haptic feedback.
   - **Combo & 100-Hit Combo Shield**: Consecutive hits scale your damage (`+2%` per stack above 1, up to `+300%`). Missing resets your combo to `0`, **except** every `100` consecutive hits charges a **Combo Shield** (max 1 stored) that absorbs your next miss and keeps your combo intact, then recharges over the next `100` hits.
   - **Evade & Counter Attack**: Dodging an enemy strike activates **COUNTER** for an immediate `+25%` damage retaliation strike that also builds combo.
   - **Weapon Enchantments**: Tap **Enchant** mid-combat to pause and swap between **Fire** (`+100%` Crit Dmg, `10%` Reflect), **Ice** (`+10%` Evade, slows enemies), **Lightning** (`-300ms` Cooldown, `30%` Stun), or **None** without dropping combo.
4. **Leveling, Loot & 8-Act Campaign**:
   - **Level 1–70** roguelite level-ups (3 sequential "pick 1 of 3" stat upgrades).
   - **6 gear slots** (Helm, Armor, Boots, Sword, Amulet, Ring) × **6 rarities** (Common → Perfect Legendary) with pity counters, chest reveal animation, and side-by-side gear comparison.
   - **8 two-phase Acts**: Defeat each Act's Mid-Act Elite to unlock Phase 2 and the Act Boss; defeat the Act Boss to unlock the next Act (*Hearthfield Plains* → *The Eclipse Gate*).

## Tech Stack

- **UI**: React 18, custom mobile-first CSS (`100dvh` combat viewport, zero Bootstrap dependency)
- **Build Tool**: Vite 5 (`@` alias → `./src`, `import.meta.glob` centralized asset loader)
- **Audio & Feedback**: Web Audio synth chimes + combat sound effects + `navigator.vibrate` haptics + `canvas-confetti`
- **Persistence**: `localStorage` (`react-adventure-male`, `react-adventure-female`, save compatibility v2)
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
    ├── App.jsx                          # Title screen, archetype & name picker, save slots
    ├── App.css / index.css              # Mobile-first dark-fantasy UI & combat VFX keyframes
    ├── assets/
    │   ├── index.js                     # Centralized Vite glob loader for all images & sounds
    │   ├── images/                      # 40 hero sprites, 8 Acts of enemies/bosses, items, backgrounds
    │   └── sounds/                      # sword-hit.ogg, sword-hit-armor.wav
    ├── data/                            # Immutable static game data
    │   ├── constants.js                 # Save v2, timing tiers, combo shield, upgrade limits, clamps
    │   ├── locations.js                 # City + Acts 1–8 metadata & portrait/widescreen backgrounds
    │   ├── enchantments.js              # Declarative Fire / Ice / Lightning / None definitions
    │   ├── items.js                     # Drop tables, stat ranges, rarity metadata, starter gear
    │   ├── enemies.js                   # 71 frozen enemy/elite/boss templates across Acts 1–8
    │   ├── encounters.js                # Weighted Phase 1 & Phase 2 encounter tables per Act
    │   └── stories.js                   # Narrative & tutorial dialogs
    ├── engine/                          # Pure, DOM-free game logic
    │   ├── gameStateFactory.js          # Fresh state creation + pure derived `computeHeroStats`
    │   ├── combat.js                    # Perfect/Good/Miss timing, Combo Shield, Counter, Enemy AI
    │   ├── loot.js                      # Pure loot rolls, saved pity counters, equipment swaps
    │   ├── progression.js               # XP curve, upgrades/respec, enemy scaling, boss/story hooks
    │   ├── storage.js                   # localStorage save/load + compatibility validation
    │   └── audio.js                     # Sound clips, Web Audio synth chimes, haptics, confetti
    ├── hooks/
    │   └── useGameEngine.js             # rAF delta-time loop, sub-ms touch timing, hitstop, FX state
    └── components/                      # Focused, mobile-first React components
        ├── GameShell.jsx                # Top HUD, responsive background, layout & modal wiring
        ├── CityHub.jsx                  # Hero summary, inventory trigger, responsive Acts 1–8 grid
        ├── ComboBanner.jsx              # Active combo heat pill & 100-hit Combo Shield meter
        ├── CombatArena.jsx              # Hero vs. Enemy stage, HP bars, floating text, bursts, shake
        ├── TimingBar.jsx                # 60/120fps rAF timing bar with Good & Perfect zones
        ├── EnemyAttackBar.jsx           # 60/120fps rAF enemy telegraph bar
        ├── CombatControls.jsx           # Zero-latency pointerDown Strike/Counter thumb dock & XP bar
        ├── EnchantmentSheet.jsx         # Touch bottom-sheet for pausing & swapping enchantments
        ├── UpgradeModal.jsx             # Touch-friendly Level Up 1-of-3 picker
        ├── ChestRevealOverlay.jsx       # React-driven rarity chest & sparkle reveal
        ├── LootPopup.jsx                # Side-by-side gear comparison modal
        ├── CharacterInventoryDialog.jsx # 3×3 equipment grid, item inspector & respec modal
        ├── ListHeroStats.jsx            # Derived stats table & +/- respec controls
        ├── StoryDialog.jsx              # Narrative & tutorial modal
        └── PlaytimeDisplay.jsx          # Formatted HH:MM:SS runtime badge
```

## Planned Features

- Active **Skills** system (placeholder button retained in the combat dock)
- Story encounters for Acts 2–7
- Dedicated **City** background artwork
- Secret Ending & New Game+ mode
