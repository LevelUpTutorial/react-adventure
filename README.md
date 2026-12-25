# A React Adventure

A mobile-first browser active-timing rhythm-RPG built with React and Vite, optimized for phones (e.g. Samsung Galaxy S26 FE) and scaling cleanly to tablets. Battle through 8 ten-encounter Act gauntlets against the Eclipse cult using dynamic shifting Perfect/Good sweet spots, active two-way Parrying, distinct Hero rhythm classes, 5 Enemy Behavior Archetypes, Combo-Spending Skills, weapon enchantments, roguelite level-up choices, and 6-slot ARPG gear with trigger-based affixes.

## Core Gameplay Loop

1. **Choose a Distinct Rhythm Hero** (each with its own `localStorage` save slot):
   - **Vanguard · Breaker (Male)**: Higher base HP (`260`), wider Parry window (`320ms`), **Hold-to-Charge Heavy Strike** (shatters enemy shields & staggers), and **Shield Synergy** (every successful Parry generates active Shield points on the `SHIELD` bar).
   - **Duelist · Striker (Female)**: Faster tempo (`1340ms` base cooldown), **Double-Beat Combo** (hitting a Gold **Perfect** strike immediately spawns a rapid follow-up mini-sweet-spot for a bonus strike), and high-risk precision (`165` base HP, tighter `235ms` Parry window).
2. **City Hub, 10-Encounter Act Gauntlets & Unified Run Summary**:
   - Each Act is a **10-encounter gauntlet** (`Encounter 1/10` → `10/10`) where your **HP persists between fights**, culminating in a guaranteed **Mini-Boss (`5/10`)** and **Act Boss (`10/10`)**.
   - Tapping **City** mid-run pauses combat and opens a safety confirmation (**Continue Run** / **Return to City**) to prevent accidental retreats.
   - All three Act endings — **Act Boss (`10/10`) Victory** (after level-up/chest/story reveals finish), **Hero Defeat** (with specific Cause of Death such as *Missed Normal Parry*, *Missed Tight Parry*, *Unparried Heavy Slam*, or *Counter-Stance Reflect* and lethal enemy name), and **Confirmed City Retreat** — present the unified **Run Summary** modal (with a `600ms` input guard) showing Act & reached encounter, peak Combo streak, outcome/cause, and latest equipped gear upgrades per slot before returning to **City Hub** with 100% HP restored and gauntlet/Combo/Aegis/Parry state reset.
   - **Stat Ceilings & Crit Overflow**: Parry Agility (`evade_chance`) caps at `50%`, Damage Reduction caps at `85%`, and Crit Chance above `100%` converts `1:1` into bonus **Crit Damage** so gear swaps and upgrades are never wasted.
3. **Active Two-Way Rhythm Combat**:
   - **Center-Converging Clash Bar & Dynamic Sweet Spots**: Both Hero **STRIKE** (left → center) and Enemy **PARRY** (right → center) timing tracks converge on a single glowing central clash reticle right above the action buttons. The **Good** (cyan/green) and **Perfect** (gold) zones shift dynamically after every strike so you can never zone out on a static spot. Perfect strikes grant **+35% damage**, **+15% crit chance**, hitstop freeze-frame, slash bursts, and haptic feedback.
   - **Combo Escalation & 50-Hit Combo Aegis**: Every **5x Combo** tier increases cursor tempo in exchange for **+25% bonus damage per tier** (with milestone audio stings at **15x**, **25x**, and **50x**). Every `50` consecutive hits charges a **Combo Aegis** (max 1 stored) that saves your Combo once on a Normal miss or unparried Normal hit (reset on City retreat).
   - **Two-State Active Parry (`NORMAL` vs `TIGHT`) & Riposte**: Watch the right **PARRY** lane of the Clash Bar—when the enemy pulse enters the warm amber/red zone against the center reticle, their portrait flashes red/gold and **COUNTER** lights up. Landing a Parry negates incoming damage, preserves/advances Combo, triggers a Riposte strike, and narrows the next Parry window into the **TIGHT** state (`60%` width, floored at `140ms`; single step with no further compounding). Missing a **TIGHT** parry deals hit damage, consumes an active Combo Aegis if charged, and resets the Parry window back to **NORMAL** while keeping your `attack_combo` intact; missing a **NORMAL** parry resets Combo (unless saved by Combo Aegis). Tight Parry also resets to Normal on enemy defeat, encounter transition, returning to City, or hero defeat.
4. **Enemy Archetypes**:
   - **🛡 Armored**: Starts with an Armor Shield bar (`50%` HP damage reduction on strikes and Combo Lightning) until broken by Perfect (Gold) hits, Good shield-breaking hits, Heavy Strikes, or Breaker skills (breaking shield grants full unreduced HP damage).
   - **⚔ Flurry**: Attacks in rapid 2–3 beat bursts requiring consecutive Parries (Ice enchantment slows flurry beats).
   - **🔮 Caster / Disruptor**: Channels hexes that shrink your Gold zone (Lightning stuns and Breaker skills interrupt the cast and clear hexes).
   - **👁 Counter-Stance**: Enters a 2-second reflective aura—tapping **STRIKE** reflects damage onto you, forcing you to hold fire or pierce with a Combo Skill.
   - **🔥 Enrager / Boss**: Enters Phase 2 at `50%` HP with faster attack rhythm and telegraphed **💥 HEAVY** slams.
5. **Combo-Spending Skills, Enchantments & Trigger-Based Loot**:
   - **Combo Skills**: Tap **Skills** mid-combat (or keys `1–4` on desktop) to spend Combo tactically:
     - *Elemental Surge (5x Combo)*: Heavy `2.8×` elemental burst scaling with your active Enchantment (Fire Burn, Ice Deep Slow, Lightning Interrupt, or Kinetic True Damage).
     - *Guard & Recover (5x Combo)*: Restores `22%` Max HP, generates `35%` Max Shield, and cleanses timing hexes.
     - *Astral Overdrive (8x Combo)*: Guaranteed-Crit `3.2×` barrage that pierces Counter-Stance and Armor Shields.
     - *Breaker & Stun (10x Combo)*: `2.3×` impact + shatters `100%` of Enemy Shield, breaks Stance/Hex, and Stuns.
   - **Weapon Enchantments & Anti-Stunlock**: Swap mid-combat between **Fire** (`+100%` Crit Dmg, `10%` Reflect), **Ice** (Wider Parry, slows enemies), **Lightning** (`-300ms` Cooldown, `30%` Stun), or **None**. To prevent infinite stunlocking, stunned enemies gain `1` full swing cycle of stun immunity, random Lightning stun chance halves after each stun (`30% → 15% → 7.5%`), and encounters cap at `3` total stuns.
   - **Trigger-Based Gear Affixes & Stacking Caps**: **6 gear slots** × **6 rarities** (Common → Perfect Legendary, with Legendary pity active on level `41+` drop tiers). **Uncommon+** drops roll **1–2 trigger-based affixes**, summarized cleanly in the Inventory modal with `MAX` cap badges:
     - `SKILL_REFUND`: capped at `50%` of skill cost (`5x` → max `2x`, `8x` → max `4x`, `10x` → max `5x`)
     - `PARRY_STAGGER`: capped at `1000ms` total
     - `COMBO_LIGHTNING`: capped at `250%` Attack (mitigated by active Armored shields)
     - `PARRY_BURN`: highest base duration + `1s` per extra piece, capped at `8s`
6. **Procedural Web Audio SFX, Per-Act Grooves & Split Audio Controls**:
   - **100% Procedural Web Audio API**: Synthesizes all combat cues (Hero slashes vs dull Enemy impacts, Normal vs higher-pitched Tight Parry chimes, Parry lockout clacks, Shield shatters, 50-hit Combo Aegis charged/saved/shattered, Duelist Double-Beat chimes, Vanguard Heavy Charge whoosh + slam, Caster & Counter-Stance telegraphs, Enchantment swaps, Skill stings, escalating interactive Chest taps & rarity-scaled Loot chimes, Boss entry thuds, `15x/25x/50x` Combo milestones, Level-Up/Upgrade chimes, and Victory/Defeat/Retreat cadences) routed through separate **SFX** and **Music** gain buses into a soft compressor/limiter.
   - **Adaptive Non-Synced Per-Act Grooves**: Calm sparse ambient bed in **City Hub** plus distinct key/scale/bass/percussion grooves across **Acts 1–8** (intentionally decoupled from `ClashTimingBar` cursor speed). Automatically layers faster tension hi-hats, sub-pulse, and an opened filter during **Mini-Boss (`5/10`)**, **Act Boss (`10/10`)**, and **Low HP (`< 35%` Max HP)** alongside a rate-limited heartbeat cue.
   - **Split SFX & Music HUD Toggles**: Independent `>= 40px` **SFX** and **Music** toggle buttons in the top HUD persist preferences in `localStorage` (`react-adventure-audio-prefs`) without affecting save compatibility.
7. **Snappy GPU Combat Animations & Interactive Rarity Loot Chests**:
   - **Conflict-Free Mobile VFX**: Directional lunges, impact flashes, knockbacks, Double-Beat echo slashes, Normal vs Tight Parry spark rings, Parry Lockout recoil flashes, Armored shield-plate shatters, normal & dramatic Act Boss (`10/10`) death shatters and entrances, archetype telegraph auras, elemental enchantment swap bursts (Fire/Ice/Lightning only; skipped for `None`), distinct Combo Skill pulses, escalating `15x/25x/50x` milestone pops & screen-edge auras, Combo Aegis lock/crack flares, a Low-HP (`< 35%`) pulsing screen-edge vignette (easing calmly on defeat/retreat and lifting on victory), and calm Run Summary entrances (celebratory victory shimmer vs subdued defeat/retreat fade) all animate strictly GPU-friendly `transform`/`opacity` on non-blocking overlays while respecting `prefers-reduced-motion`.
   - **Interactive Tap-to-Open Rarity Chests**: Loot drops wait cleanly for enemy death shatter, stories, and Level-Up picks before opening a rarity-matched chest with a `220ms` input guard so finishing-blow taps never skip it. Low-rarity downgrades (`Common`/`Uncommon`) open briskly in `1` tap (or auto-open cleanly), while upgrades and `Rare+` chests require `2–4` escalating taps (`2` for Common/Uncommon upgrades & Rare, `3` for Epic, `4` for Legendary & Perfect Legendary) with intensifying shake, scale anticipation, sparks, rising audio ticks, a `Skip` button, and rarity-scaled open burst + confetti before revealing stats in `LootPopup`.

## Tech Stack

- **UI**: React 18, custom mobile-first CSS (`100dvh` locked combat viewport, pointer-captured touch & hold controls, GPU `transform`/`opacity` keyframes, `prefers-reduced-motion` support)
- **Build Tool**: Vite (`@` alias → `./src`, `import.meta.glob` centralized asset loader)
- **Audio & Feedback**: 100% procedural Web Audio API SFX & adaptive per-Act grooves (split SFX/Music buses + soft limiter) + `navigator.vibrate` haptics + reduced-motion-aware `canvas-confetti`
- **Persistence**: `localStorage` (`react-adventure-male`, `react-adventure-female`, save compatibility v3; `react-adventure-audio-prefs` for SFX/Music mute preferences)
- **Testing & Linting**: Vitest + `@vitest/coverage-v8`, ESLint 9 (flat config), GitHub Actions CI

## Getting Started

```bash
npm install
npm run dev
```

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with HMR |
| `npm test` | Run Vitest unit tests once |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run test:coverage` | Run Vitest with V8 coverage report |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Serve production build locally |
| `npm run lint` | Run ESLint across the codebase |

## Deployment & Branching

- **Production deployments**: Vercel builds and deploys from `main` branch (not `master`).
- **Pull requests**: Always branch from `main` and open/merge PRs into `main` unless specified otherwise.

## Project Structure

```text
├── index.html                           # Mobile viewport shell + canvas-confetti CDN
├── vite.config.js                       # Vite config with `@` -> `./src` alias
└── src/
    ├── main.jsx                         # React entry point
    ├── App.jsx                          # Title screen, Vanguard/Duelist picker, save slots
    ├── App.css / index.css              # Mobile-first dark-fantasy UI, GPU combat/chest VFX & reduced-motion rules
    ├── assets/
    │   ├── index.js                     # Centralized Vite glob loader for all images & legacy clips
    │   ├── images/                      # Hero sprites, 8 Acts of enemies/bosses, items, chests, backgrounds
    │   └── sounds/                      # Legacy sword-hit.ogg, sword-hit-armor.wav
    ├── data/                            # Immutable static game data
    │   ├── constants.js                 # Save v3, hero classes, 50-hit Aegis, timing/parry/escalation, run outcomes/causes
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
    │   ├── gameStateFactory.js          # Fresh state creation, activeRun init + derived `computeHeroStats`
    │   ├── combat.js                    # Dynamic timing, Parry, Heavy/Double-Beat, Archetypes, Skills, milestones, death causes
    │   ├── loot.js                      # Pure loot & affix rolls, pity counters, equipment swaps
    │   ├── chestReveal.js               # Pure interactive rarity chest state machine, upgrade detection, tap rules & modal gating
    │   ├── progression.js               # XP curve, Act Gauntlet scheduler, unified Run Summary & City reset
    │   ├── storage.js                   # localStorage save/load, compatibility v3 & split audio prefs persistence
    │   └── audio.js                     # 100% procedural Web Audio SFX, City + Acts 1–8 grooves, tension, haptics, rarity confetti
    ├── hooks/
    │   └── useGameEngine.js             # rAF delta-time loop, sub-ms touch/hold timing, archetype AI, VFX/chest/music wiring
    └── components/                      # Focused, mobile-first React components
        ├── GameShell.jsx                # Top HUD, non-blocking screen-edge FX layer (Low-HP/jolt/milestones) & gated modals
        ├── CityHub.jsx                  # Hero summary, inventory trigger, 10-fight Act Gauntlet grid
        ├── ComboBanner.jsx              # 5x Escalation tier pill, 15x/25x/50x milestone pops, 50-hit Aegis & Shield bar
        ├── CombatArena.jsx              # Fighters, GPU motion/flash/telegraph layers, shield/death shatters, enchant/Aegis FX
        ├── ClashTimingBar.jsx           # 60/120fps rAF center-converging Strike & Parry clash bar
        ├── CombatControls.jsx           # Zero-latency tap/hold Strike, Counter, Enchant/City/Skills & XP dock
        ├── EnchantmentSheet.jsx         # Touch bottom-sheet for pausing & swapping enchantments
        ├── SkillsSheet.jsx              # Touch bottom-sheet for spending Combo on active skills
        ├── UpgradeModal.jsx             # Touch-friendly Level Up 1-of-3 picker
        ├── ChestRevealOverlay.jsx       # Interactive tap-to-open rarity chest reveal with mount guard, sparks & Skip
        ├── LootPopup.jsx                # Side-by-side gear & trigger-affix comparison modal
        ├── CharacterInventoryDialog.jsx # 3×3 equipment grid, affix summary, inspector & respec modal
        ├── ListHeroStats.jsx            # Derived stats table & +/- respec controls
        ├── StoryDialog.jsx              # Narrative & tutorial modal
        ├── CityConfirmModal.jsx         # Combat-pausing City retreat safety confirmation prompt
        ├── RunSummaryModal.jsx          # Unified Victory/Defeat/Retreat run summary with calm entrance & 600ms input guard
        └── PlaytimeDisplay.jsx          # Formatted HH:MM:SS runtime badge
```

## Planned Features

- Story encounters for Acts 2–7
- Dedicated **City** background artwork
- Secret Ending & New Game+ mode
