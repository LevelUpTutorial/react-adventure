# A React Adventure

A mobile-first browser active-timing rhythm-RPG built with React and Vite, optimized for phones (e.g. Samsung Galaxy S26 FE) and scaling cleanly to tablets. Battle through 8 scaled Act gauntlets (`10 / 15 / 15 / 20 / 20 / 25 / 25 / 30` encounters with a `+40%` Max HP Mini-Boss breather heal) against the Eclipse cult using dynamic shifting Perfect/Good sweet spots, state-morphing Clash Zone telegraphs, active two-way Parrying, distinct Hero rhythm classes, 5 Enemy Behavior Archetypes, Combo-Spending Skills, active tactical weapon enchantments with 1-tap mid-combat switching, roguelite level-up choices (`1%` `5×` Jackpots + every-5-level `3×` Pity), and 6-slot ARPG gear with trigger-based affixes.

## Core Gameplay Loop

1. **Choose a Distinct Rhythm Hero** (each with its own `localStorage` save slot):
   - **Vanguard · Breaker (Male)**: Higher base HP (`416`), tighter tactical tempo (`1540ms` base cooldown, `265ms` base Normal Parry / `159ms` Tight), **Hold-to-Charge Heavy Strike** (`>= 240ms`, shatters enemy shields & staggers), and **Shield Synergy** (every successful Parry generates active Shield points on the `SHIELD` bar).
   - **Duelist · Striker (Female)**: Fast tempo (`1260ms` base cooldown), **Double-Beat Combo** (hitting a Gold **Perfect** strike immediately spawns a rapid follow-up mini-sweet-spot for a bonus strike), and high-risk precision (`277` base HP, `230ms` base Normal Parry / `138ms` Tight).
2. **City Hub, Scaled Act Gauntlets (`10 / 15 / 15 / 20 / 20 / 25 / 25 / 30`), Mini-Boss Breather Heal & Unified Run Summary**:
   - Act gauntlets scale across the campaign with **persistent HP between fights** and an immediate **`+40%` Max HP breather heal** upon clearing each Act's Mini-Boss:
     - **Act 1**: `10` encounters (Mini-Boss at `5/10`, Act Boss at `10/10`)
     - **Acts 2–3**: `15` encounters (Mini-Boss at `8/15`, Act Boss at `15/15`)
     - **Acts 4–5**: `20` encounters (Mini-Boss at `10/20`, Act Boss at `20/20`)
     - **Acts 6–7**: `25` encounters (Mini-Boss at `13/25`, Act Boss at `25/25`)
     - **Act 8**: `30` encounters (Mini-Boss at `15/30`, Act Boss at `30/30`)
   - **Pacing & Durability Scaling**: XP rewards scale cleanly (`0.50×` regular enemies, `0.70×` Mini-Bosses, `0.90×` Act Bosses) while keeping level-up XP thresholds unchanged for seamless save compatibility. Enemy HP and Armored Shields scale non-compounded (`1.20×` regular enemies, exact `1.50×` Mini-Bosses and Act Bosses) with a progressive Act 5–8 durability ramp (`1.00×` Acts 1–4, `1.20×` Act 5, `1.50×` Act 6, `1.85×` Act 7, `2.25×` Act 8 applied once so HP and Armored Shields scale proportionally), with Hero HP (`+80` Max HP per level-up upgrade) and Rare+ loot rates tuned to match the longer tactical Act gauntlets.
   - Tapping **City** mid-run pauses combat and opens a safety confirmation (**Continue Run** / **Return to City**) to prevent accidental retreats.
   - All three Act endings — **Act Boss Victory** (after level-up/chest/story reveals finish), **Hero Defeat** (with specific Cause of Death such as *Missed Normal Parry*, *Missed Tight Parry*, *Unparried Heavy Slam*, or *Counter-Stance Reflect* and lethal enemy name), and **Confirmed City Retreat** — present the unified **Run Summary** modal (with a `600ms` input guard) showing dynamic `Encounter X/Y`, peak Combo streak, outcome/cause, and latest equipped gear upgrades per slot before returning to **City Hub** with 100% HP restored and gauntlet/Combo/Parry state reset.
   - **Stat Ceilings & Crit Overflow**: Parry Agility (`evade_chance`) caps at `50%`, Damage Reduction caps at `85%`, and Crit Chance above `100%` converts `1:1` into bonus **Crit Damage** so gear swaps and upgrades are never wasted.
3. **Active Two-Way Rhythm Combat & Peripheral Clash Zone**:
   - **Center-Converging Clash Bar & Single-Row Status Strip**: Both Hero **STRIKE** (left → center) and Enemy **PARRY** (right → center) timing tracks converge on a single glowing central clash reticle right above the action buttons. A strictly **single-row** (`flex-nowrap`) mirrored status strip sits above the Clash Bar distinguishing 1–4 buildup chips (`BURN ×N`, `CHILL -X%`, `STATIC ×N`) from vivid 5-hit countdown payoff chips (`SCORCHED Xs`, `FROSTBIT Xs`, `SHOCKED Xs`) alongside armor, `HOLD`, `⚔`, and `IMMUNE` badges without ever shifting the Clash Bar vertically on narrow phones.
   - **State-Morphing Clash Lanes**:
     - **Flurry**: Renders `2–3` visibly spaced pulses marching down the `PARRY` lane together.
     - **Heavy Slam**: Enlarged pulsing crimson/orange orb + **`💥 HEAVY · ⚡ STUN`** interrupt badge.
     - **Caster Hex**: Violet crackling sweep across the `PARRY` lane + **`🔮 HEX · ⚡ STUN`** interrupt badge.
     - **Counter-Stance**: Metallic violet reflective sheen across the `STRIKE` lane + **`👁 HOLD FIRE`**.
   - **Dynamic Sweet Spots & Combo Escalation**: The **Good** (cyan/green) and **Perfect** (gold) zones shift dynamically after every strike (`±46ms` global Perfect zone tightened `-5%` relative; Lightning widens its Good zone `+5%` relative to cushion its faster tempo without making Perfect easier). Perfect strikes grant **+35% damage**, **+15% crit chance**, hitstop freeze-frame, slash bursts, and haptic feedback. Every **5x Combo** tier increases cursor tempo in exchange for **+25% bonus damage per tier**, with hype badge pops and audio stings at **15x**, **25x**, and **50x**.
   - **Two-State Active Parry (`NORMAL` vs `TIGHT`) & Riposte**: Watch the right **PARRY** lane—when the enemy pulse enters the warm amber/red zone against the center reticle, their portrait flashes red/gold and **COUNTER** lights up. Landing a Parry negates incoming damage, preserves/advances Combo, triggers a Riposte strike, and narrows the next Parry window into the **TIGHT** state (`60%` width, floored at `130ms`; single step with no further compounding). Missing a **TIGHT** parry deals hit damage and resets the Parry window back to **NORMAL** while keeping your `attack_combo` intact; missing a **NORMAL** parry deals hit damage and resets Combo to `0`. Tight Parry also resets to Normal on enemy defeat, encounter transition, returning to City, or hero defeat.
4. **Enemy Archetypes**:
   - **🛡 Armored**: Starts with an Armor Shield bar (`50%` HP damage reduction on non-Fire strikes and Combo Lightning) until broken by Fire shield-pierce, Perfect (Gold) hits, Good shield-breaking hits, Heavy Strikes, or Breaker skills (breaking shield grants full unreduced HP damage).
   - **⚔ Flurry**: Attacks in rapid 2–3 beat bursts requiring consecutive Parries (Ice Chill/Frostbit slows flurry beats up to `-25%`).
   - **🔮 Caster / Disruptor**: Channels hexes (`~1.45s`) that shrink your Gold zone (Lightning strikes/surges and Breaker skills interrupt the cast and clear hexes).
   - **👁 Counter-Stance**: Enters a 2-second reflective aura—tapping **STRIKE** reflects damage onto you, forcing you to hold fire while Fire Burn ticks safely or pierce with a Combo Skill. When Counter-Stance ends (natural expiry or broken/cleared), your Strike timer resets cleanly to the far left (`0`) with Combo intact.
   - **🔥 Enrager / Boss**: Enters Phase 2 at `50%` HP with faster attack rhythm and telegraphed **`💥 HEAVY`** slams (`1450–1800ms` channel, interruptible by Lightning).
5. **5-Hit Elemental Rotation (1-Tap Switcher), Combo Skills & Trigger-Based Loot**:
   - **1-Tap Mid-Combat Weapon Enchantments (`🔥 | ❄️ | ⚡` · keys `Q / W / E`)**: Switch reactively right from the combat dock with **zero modal pause** (preserving Strike cursor progress; combat defaults to Fire or your last active element). Every valid strike (Good or Perfect) adds **strictly `+1` stack** (`1–4` buildup → hit `5` triggers a **`6s` non-refreshable payoff** that resets that element's buildup stacks back to `0` on expiry). Inactive element buttons display only a tiny subtle pulsing top-right corner pip when their matching payoff is active on the enemy:
     - **🔥 Fire (`Burn` → `Scorched`)**: Against shielded (`armored`) enemies, **`30%`** of strike damage pierces directly to HP and **`75%`** damages the shield bar. Hits `1–4` stack shield-ignoring **Burn DoT** (`4s`, ticks safely during `counterStance`); hit `5` triggers **`Scorched`** (`6s`, full-strength Burn DoT + **`+45%` bonus damage from Lightning**).
     - **❄️ Ice (`Chill` → `Frostbit`)**: Hits `1–4` apply ramping **Chill** (`-5%` enemy speed per stack: `-5%` to `-20%`, `4s` refreshed during buildup). Hit `5` triggers **`Frostbit`** (`6s`, speed slow capped at **`-25%`** with zero hard-freeze + **`+45%` bonus damage from Lightning**; overlapping `Frostbit` + `Scorched` apply `+45%` once).
     - **⚡ Lightning (`Static` → `Shocked`)**: Hits `1–4` build **Static** (`1–4` stacks); hit `5` triggers **`Shocked`** (`6s`, **`+40%` bonus damage from Fire** on both direct Fire strikes and Fire Burn DoT ticks). Also triggers **guaranteed Interrupt + Stun** on channeling Heavy Slams or Caster Hexes (zero RNG stun), trims attack cooldown by **`-150ms`**, widens the Good zone by **`+5%`**, and grants **`+1` bonus Combo** on **Perfect** strikes.
   - **Anti-Stunlock**: Stunned enemies gain `1` full swing cycle of stun immunity, stun bonus delay halves per prior stun (`0.5×` DR), and encounters cap at `3` total stuns.
   - **Combo Skills**: Tap **Skills** mid-combat (or keys `1–4` on desktop) to spend Combo tactically:
     - *Elemental Surge (5x Combo)*: Heavy `2.8×` elemental burst scaling with your active Enchantment (Fire `+2` Burn stacks, Ice `+2` Chill stacks, Lightning `+2` Static stacks + Interrupt/Stun, or Kinetic True Damage).
     - *Guard & Recover (5x Combo)*: Restores `22%` Max HP, generates `35%` Max Shield, and cleanses timing hexes.
     - *Astral Overdrive (8x Combo)*: Guaranteed-Crit `3.2×` barrage that pierces Counter-Stance and Armor Shields.
     - *Breaker & Stun (10x Combo)*: `2.3×` impact + shatters `100%` of Enemy Shield, breaks Stance/Hex, and Stuns.
   - **Trigger-Based Gear Affixes, Legendary Essence & Same-Slot Reforging**: **6 gear slots** × **6 rarities** (Common → Perfect Legendary, with Legendary pity active on level `41+` drop tiers). **Uncommon/Rare** drops roll **1** trigger affix, **Epic/Legendary** roll **2**, and **Perfect Legendaries** roll **3 strictly unique active affixes**, summarized cleanly in the Inventory modal with `MAX` cap badges:
     - `SKILL_REFUND`: capped at `50%` of skill cost (`5x` → max `2x`, `8x` → max `4x`, `10x` → max `5x`)
     - `PARRY_STAGGER`: capped at `1000ms` total
     - `COMBO_LIGHTNING`: capped at `250%` Attack (mitigated by active Armored shields, amplified `+45%` by Frostbit or Scorched)
     - `PARRY_BURN` / `PARRY_CHILL` / `PARRY_STATIC`: highest base duration + `1s` per extra piece capped at `8s` (`PARRY_STATIC` capped at `2` stacks)
     - **Legendary Essence Salvage (`✨`)**: Discarding a Legendary (`+1` Essence) or Perfect Legendary (`+3` Essence)—either via **Keep Equipped** or by replacing an already-equipped Legendary/Perfect Legendary when tapping **Equip**—banks persistent Legendary Essence tracked across **City Hub**, **Stats & Inventory**, and `LootPopup`.
     - **Repeatable Same-Slot Reforge (`⚒️ · 5 ✨`)**: Spend **`5` Legendary Essence** directly in `LootPopup` on any Legendary or Perfect Legendary drop to re-roll a brand-new item in the **exact same gear slot**. Reforging a Legendary is guaranteed to stay at least Legendary with the natural `DROP_CHANCES` conditional chance (`~9.09%`, `1/11`) to promote into a 3-affix **Perfect Legendary**, while reforging a Perfect Legendary is **guaranteed to remain Perfect Legendary**. Repeat as many times as your Essence allows before choosing **Keep Equipped** or **Equip**.
6. **Procedural Web Audio SFX, Multi-Voice Biome Music Sequencer & Compact Icon Audio Pills**:
   - **100% Procedural Web Audio API (Zero External Audio Files)**: Synthesizes all combat cues (Hero slashes vs dull Enemy impacts, Normal vs higher-pitched Tight Parry chimes, Parry lockout clacks, Shield shatters, Mini-Boss `+40%` Max HP breather heal chime, Duelist Double-Beat chimes, Vanguard Heavy Charge whoosh + slam, Caster & Counter-Stance telegraphs, Enchantment swaps, Skill stings, escalating interactive Chest taps & rarity-scaled Loot chimes, Boss entry thuds, `15x/25x/50x` Combo milestones, standard / golden `3×` Pity / radiant `5×` Jackpot Upgrade chimes, and Victory/Defeat/Retreat cadences) routed through separate **SFX** and **Music** gain buses into a soft compressor/limiter.
   - **Multi-Voice Lookahead Fantasy Sequencer (Decoupled from `ClashTimingBar`)**: Sample-accurate lookahead Web Audio scheduler (`95ms` tick, `155ms` lookahead, `onended` voice cleanup, and `28`-voice mobile polyphony cap) combining LFO-filtered detuned fifth pads, rhythmic ostinato bass, plucked leads/arpeggios & horn/brass/woodwind swells, humanized percussion with swing, stereo ping-pong `DelayNode` reflections, and space-distortion FX sweeps:
     - **City (`92 BPM` — Small Fantasy Village)**: *D Major / Lydian* harp/lute arpeggios, warm fifth pad, and gentle brushed/hand-drum village pulse.
     - **Acts 1–5 (`136–144 BPM` — Driving Fantasy Combat)**: **Act 1** Hearthfield Plains (*G Mixolydian*, `138 BPM`, heroic gallop & horn swells) · **Act 2** The Crimson Dunes (*D Phrygian Dominant / Hijaz*, `142 BPM`, syncopated desert percussion, dry oud riffs & smoldering brass) · **Act 3** Frostspire Peaks (*E Dorian*, `136 BPM`, crystalline bell plucks & tight icy stereo delay taps) · **Act 4** The Whispering Forest (*C Harmonic Minor*, `140 BPM`, bowed cello bass, eerie woodwinds & skittering timber percussion) · **Act 5** Forgotten Underground (*D Dorian / Aeolian*, `144 BPM`, cavern toms, metallic anvil clangs, marching brass fifths & stone reflections).
     - **Acts 6–8 (`150–160 BPM` — Unreal Space Distortion)**: **Act 6** The Radiant Spire (*F# Locrian / Whole-Tone*, `150 BPM`, shimmering tritones, synth-bell cascades & rising filter sweeps) · **Act 7** The Shattered Steppe (*A Diminished / Octatonic*, `155 BPM`, asymmetrical `7/8` pulse & pitch-bent stabs) · **Act 8** The Eclipse Gate (*B Phrygian + Bitonal Fifths*, `160 BPM`, double-time percussion barrage & dissonant swells).
   - **Dynamic Tension & Run-Ending Resolution**: Seamlessly layers a high-register counter-motif, wider filter cutoff, and stronger percussion accents during **Mini-Boss (`5/10`, `8/15`, `10/20`, `13/25`, `15/30`)** and **Act Boss (`10/10`, `15/15`, `20/20`, `25/25`, `30/30`)** encounters; weaves a subtle low-pass heartbeat pulse and tighter tension bed at **Low HP (`< 35%` Max HP)** alongside the rate-limited heartbeat cue; smoothly ducks and resolves on **Victory**, and slows/filters down on **Defeat** or **Retreat**.
   - **Compact Icon-Only SFX, Music & `?` Guide Pills**: Independent `40px × 40px` icon-only **SFX**, **Music**, and **`?` Mechanics Guide** toggles in the top HUD stay compact on phones, persist audio preferences in `localStorage` (`react-adventure-audio-prefs`) without affecting save compatibility, and open a tabbed, constant-driven quick reference modal (*Rhythm*, *Elements*, *Enemies*, *Loot & Runs*) that automatically pauses combat while open.
7. **Snappy GPU Combat Animations & Interactive Rarity Loot Chests**:
   - **Conflict-Free Mobile VFX**: Directional lunges, impact flashes, knockbacks, Double-Beat echo slashes, Normal vs Tight Parry spark rings, Parry Lockout recoil flashes, Armored shield-plate shatters, normal & dramatic Act Boss death shatters and entrances, archetype telegraph auras, elemental enchantment swap bursts, distinct Combo Skill pulses, escalating `15x/25x/50x` milestone pops & screen-edge auras, a Low-HP (`< 35%`) pulsing screen-edge vignette (easing calmly on defeat/retreat and lifting on victory), and calm Run Summary entrances (celebratory victory shimmer vs subdued defeat/retreat fade) all animate strictly GPU-friendly `transform`/`opacity` on non-blocking overlays while respecting `prefers-reduced-motion`.
   - **Interactive Tap-to-Open Rarity Chests**: Loot drops wait cleanly for enemy death shatter, stories, and Level-Up picks before opening a rarity-matched chest with a `220ms` input guard so finishing-blow taps never skip it. Low-rarity downgrades (`Common`/`Uncommon`) open briskly in `1` tap (or auto-open cleanly), while upgrades and `Rare+` chests require `2–4` escalating taps (`2` for Common/Uncommon upgrades & Rare, `3` for Epic, `4` for Legendary & Perfect Legendary) with intensifying shake, scale anticipation, sparks, rising audio ticks, a `Skip` button, and rarity-scaled open burst + confetti before revealing stats in `LootPopup`.
8. **3-Pillar Roguelite Level-Up Boons, `5×` Jackpots, Every-5-Level `3×` Pity & Free Act Reroll**:
   - **Strictly Aligned CSS `subgrid` Boon Pillars**: Level-Up presents 3 color-coded vertical pillars (Crimson Attack, Emerald Max HP, Amber/Solar Crit Chance & Crit Damage, Cyan Parry Agility, Violet Cooldown) with equal widths, equal heights, locked horizontal baselines across Icon, Stat Label, Tabular Delta, and Live `Current → New` Preview (showing exact `computeHeroStats()` jumps, `MAX!` cap highlights, and `+X% Crit Dmg` overflow hints), plus a compact emerald `💚 +20% HP` Second-Wind header badge.
   - **`5×` Jackpots (`1%`), Every-5-Level `3×` Pity & Free Act Reroll**: Each of the 3 sequential pick instances per level-up independently rolls a `1%` chance to promote 1 eligible pillar (`>= 5` remaining before cap) to a radiant **`5× JACKPOT`** (mythic gold-violet shimmer + brighter ascending chime). On every 5th hero level (`level % 5 === 0`), **all 3 pick instances** guarantee 1 eligible pillar (`>= 3` remaining) is promoted to golden **`3× EMPOWERED`** (never downgrading a `5×` Jackpot if both hit). Both `3×` and `5×` picks stay 100% compatible with City stat respec. Each Act run also grants **1 free Level-Up Reroll (`🎲 Reroll`)** with a crisp shuffle animation and card-shuffle SFX that never consumes a pick.

## Tech Stack

- **UI**: React 18, custom mobile-first CSS (`100dvh` locked combat viewport, pointer-captured touch & hold controls, GPU `transform`/`opacity` keyframes, `prefers-reduced-motion` support)
- **Build Tool**: Vite (`@` alias → `./src`, `import.meta.glob` centralized asset loader)
- **Audio & Feedback**: 100% procedural Web Audio API SFX & multi-voice lookahead biome music sequencer (split SFX/Music buses + LFO/Delay FX + soft limiter) + `navigator.vibrate` haptics + reduced-motion-aware `canvas-confetti`
- **Persistence**: `localStorage` (`react-adventure-male`, `react-adventure-female`, save compatibility v3 with automatic `migrateGameState()` upgrades; `react-adventure-audio-prefs` for SFX/Music mute preferences)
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
    ├── App.css / index.css              # Mobile-first dark-fantasy UI, Clash morphs, GPU VFX & reduced-motion rules
    ├── assets/
    │   ├── index.js                     # Centralized Vite glob loader for all images & legacy clips
    │   ├── images/                      # Hero sprites, 8 Acts of enemies/bosses, items, chests, backgrounds
    │   └── sounds/                      # Legacy sword-hit.ogg, sword-hit-armor.wav
    ├── data/                            # Immutable static game data
    │   ├── constants.js                 # Save v3, hero classes, XP/HP scaling, Mini-Boss heal, 5x/3x boon constants, timing/parry
    │   ├── locations.js                 # City + Acts 1–8 metadata & portrait/widescreen backgrounds
    │   ├── enchantments.js              # Tactical Fire / Ice / Lightning definitions, rules & normalizers
    │   ├── skills.js                    # Declarative Combo-Spending Skills (5x / 8x / 10x Combo)
    │   ├── affixes.js                   # Trigger-based gear affix pool, roller & stat aggregator
    │   ├── items.js                     # Trimmed Rare+ drop tables, stat ranges, rarity metadata, starter gear
    │   ├── enemyArchetypes.js           # 5 enemy behavior archetypes, Heavy Slam channel timings & 71 enemy assignments
    │   ├── enemies.js                   # 71 frozen enemy/elite/boss baseline templates across Acts 1–8
    │   ├── encounters.js                # Dynamic 10/15/15/20/20/25/25/30 Act Gauntlet metadata & Phase 1/2 tables
    │   ├── mechanicsGuide.js            # Constant-driven 4-tab Mechanics Guide builder & lightweight filter (zero hardcoded numbers)
    │   └── stories.js                   # Narrative & tutorial dialogs
    ├── engine/                          # Pure, DOM-free game logic
    │   ├── gameStateFactory.js          # Fresh state creation, dynamic activeRun init + derived `computeHeroStats`
    │   ├── combat.js                    # Dynamic timing, Parry, Heavy/Double-Beat, Fire/Ice/Lightning, Skills, Mini-Boss heal, death causes
    │   ├── loot.js                      # Pure loot & 3-affix Perfect rolls, Essence salvage, same-slot Reforge, pity & equip swaps
    │   ├── chestReveal.js               # Pure interactive rarity chest state machine, upgrade detection, tap rules & modal gating
    │   ├── progression.js               # XP curve, non-compounded enemy scaling, dynamic Act Gauntlet scheduler, 5x/3x boons, Run Summary
    │   ├── storage.js                   # localStorage save/load, v3 migration (`migrateGameState`) & split audio prefs persistence
    │   └── audio.js                     # 100% procedural Web Audio SFX (incl. Reforge/Salvage), lookahead biome music, haptics, confetti
    ├── hooks/
    │   └── useGameEngine.js             # rAF delta-time loop, zero-pause 1-tap swaps, Chill/Burn/AI timers, VFX/chest/music/Reforge wiring
    └── components/                      # Focused, mobile-first React components
        ├── GameShell.jsx                # Responsive Top HUD (Act titles + icon-only SFX/Music/? pills), screen-edge FX, toasts & modals
        ├── CityHub.jsx                  # Hero summary, banked Essence badge, inventory trigger, dynamic 10–30-fight Act Gauntlet grid
        ├── CombatArena.jsx              # Fighters, GPU motion/flash/telegraph layers, Burn/Chill/Static & Payoff/Interrupt FX
        ├── ClashTimingBar.jsx           # 60/120fps rAF Clash Bar with Shield micro-bar, status chips & state-morphing lanes
        ├── CombatControls.jsx           # Zero-latency tap/hold Strike, Counter, 1-tap 🔥|❄️|⚡ switcher, City/Skills & XP dock
        ├── SkillsSheet.jsx              # Touch bottom-sheet for spending Combo on active skills
        ├── UpgradeModal.jsx             # 3-pillar CSS subgrid Level-Up picker with 5× Jackpots, 3× Pity, live previews & Act Reroll
        ├── ChestRevealOverlay.jsx       # Interactive tap-to-open rarity chest reveal with mount guard, sparks & Skip
        ├── LootPopup.jsx                # Side-by-side gear & affix comparison modal with Essence pill, salvage hints & same-slot Reforge
        ├── CharacterInventoryDialog.jsx # 3×3 equipment grid, Essence pill, affix summary, inspector & respec modal
        ├── ListHeroStats.jsx            # Derived stats table (active Element) & +/- respec controls
        ├── StoryDialog.jsx              # Narrative & tutorial modal
        ├── CityConfirmModal.jsx         # Combat-pausing City retreat safety confirmation prompt
        ├── RunSummaryModal.jsx          # Unified Victory/Defeat/Retreat run summary with calm entrance & 600ms input guard
        ├── MechanicsGuideModal.jsx      # Compact tabbed constant-driven Mechanics Guide modal (auto-pauses combat)
        └── PlaytimeDisplay.jsx          # Formatted HH:MM:SS runtime badge
```

## Planned Features

- Story encounters for Acts 2–7
- Dedicated **City** background artwork
- Secret Ending & New Game+ mode
