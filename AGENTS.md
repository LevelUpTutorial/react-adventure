# AGENTS.md — A React Adventure

Guide for AI coding agents working on `react-adventure`. Read this before modifying code to save tokens and keep changes aligned with the architecture.

## 1. Project Snapshot

- **What it is**: Mobile-first single-player browser active-timing rhythm-RPG (optimized for phones like Samsung Galaxy S26 FE and scaling cleanly to tablets) with 8 ten-encounter Act gauntlets, dynamic shifting Perfect/Good sweet spots, Active Parry & Riposte combat, 5x Combo Escalation, distinct Male/Female hero rhythm mechanics, 5 Enemy Behavior Archetypes, Combo-Spending Skills, weapon enchantments, roguelite level-ups, and 6-slot ARPG loot with trigger-based affixes.
- **Stack**: React 18 (plain JS/JSX, no TypeScript), Vite, custom mobile-first CSS (no Bootstrap runtime), `canvas-confetti` CDN, ESLint 9.
- **Persistence**: `localStorage` under `react-adventure-male` and `react-adventure-female`, gated by `SAVE_COMPATIBILITY = 3` in `src/data/constants.js`, plus independent audio preferences under `react-adventure-audio-prefs` (`{ sfxMuted, musicMuted }`) so audio toggles never affect save compatibility.
- **Tests**: Vitest + `@vitest/coverage-v8` unit test suites in `src/engine/__tests__/` and `src/data/__tests__/` covering all engine modules and data helpers/integrity.
- **Deployment & Branching**: Vercel builds and deploys from `main` (not `master`). Always use `main` as the base and target branch for pull requests and merges unless specified otherwise.

## 2. Commands

```bash
npm install           # Install dependencies
npm run dev           # Start Vite dev server
npm test              # Run Vitest unit tests once
npm run test:watch    # Run Vitest in watch mode
npm run test:coverage # Run Vitest with V8 coverage report
npm run lint          # Run ESLint (must pass with 0 errors)
npm run build         # Verify production bundle
npm run preview       # Serve production bundle
```

Always run `npm test`, `npm run lint`, and `npm run build` after code edits.

## 3. Architecture & Module Map

- **`src/assets/index.js`**: Uses `import.meta.glob` to load all ~213 images and sound assets safely (`img()`, `getHeroNeutralImage()`, `getHeroCombatImage()`, `getItemImage()`, `getChestImage()`, `SND_SWORD_HIT`, `SND_SWORD_HIT_ARMOR`). Never add manual image import lists.
- **`src/data/`**: Pure, immutable game data.
  - `constants.js`: `SAVE_COMPATIBILITY` (`3`), `HERO_ARCHETYPES` (Male Vanguard/Breaker vs. Female Duelist/Striker), `COMBO_AEGIS_THRESHOLD` (`50`), `COMBO_MILESTONES` (`[15, 25, 50]`), `LOW_HP_THRESHOLD_RATIO` (`0.35`), `TIMING` (dynamic sweet-spot bounds, 5x Combo Escalation, two-state Normal/Tight Active Parry windows/lockout, Heavy Charge, Double-Beat Follow-up, 50-hit Combo Aegis), `AFFIX_CAPS` (`SKILL_REFUND <= floor(cost * 0.5)`, `PARRY_STAGGER <= 1000ms`, `COMBO_LIGHTNING <= 250%`, `PARRY_BURN <= 8s`), `STUN_RULES` (max `3` stuns/encounter, `1`-cycle post-stun immunity, `0.5×` diminishing returns), `HITSTOP_MS`, `RUN_OUTCOMES` (`victory` / `defeat` / `retreat`), `CAUSE_OF_DEATH` (`Missed Normal Parry`, `Missed Tight Parry`, `Unparried Heavy Slam`, `Counter-Stance Reflect`, `Enemy Strike`), `RUN_SUMMARY_INPUT_GUARD_MS` (`600ms`), upgrade limits, safety clamps (`MIN_ATTACK_SPEED = 350`, `MIN_ENEMY_ATTACK_SPEED = 1200`, `MAX_DAMAGE_REDUCTION = 85`, `MAX_EVADE_CHANCE = 50`, `MAX_CRIT_CHANCE = 100` with `1:1` Crit overflow → Crit Damage).
  - `locations.js`: `CITY_ID`, `LOCATION_CITY`, `ACTS` (1–8), `getLocationById()`.
  - `enchantments.js`: Declarative `ENCHANTMENTS` (`none`, `Fire`, `Ice`, `Lightning`).
  - `skills.js`: Declarative Combo-Spending `SKILLS` (`ELEMENTAL_BURST` 5x, `GUARD_RECOVER` 5x, `ASTRAL_OVERDRIVE` 8x, `SHATTER_STUN` 10x).
  - `affixes.js`: Declarative trigger-based gear affixes (`AFFIX_POOL`, `rollItemAffixes()`, `aggregateEquippedAffixes()`, `getEffectiveSkillRefund()`, `summarizeEquippedAffixes()`) for Uncommon+ loot (`1` affix on Uncommon/Rare, `2` on Epic/Legendary/Perfect Legendary) with enforced stacking caps.
  - `items.js`: `DROP_CHANCES`, `ITEM_TYPE_CHANCES`, `ITEM_SLOT_KEYS`, `RARITY_META`, stat ranges, `createStarterEquipment()`.
  - `enemyArchetypes.js`: 5 reusable behavior archetypes (`armored`, `flurry`, `disruptor`, `counterStance`, `enrager`), timing tunings, and assignments for all 71 enemy templates.
  - `enemies.js`: 71 `Object.freeze()` enemy/elite/boss templates referenced by `enemyId` with frozen `archetype` and `getEnemyImage(enemyId)` lookup helper.
  - `encounters.js`: `ACT_GAUNTLET_META` (10 encounters per Act, Mini-Boss at `5/10`, Act Boss at `10/10`) and `ACT_ENCOUNTERS` (`act1`..`act8`, `phase1` & `phase2`).
  - `stories.js`: `STORIES` tutorial & narrative dialogs.
- **`src/engine/`**: Pure, DOM-free game rules.
  - `gameStateFactory.js`: `createInitialGameState()`, `createActiveRun()`, and `computeHeroStats(hero)` (all combat stats, `crit_overflow` / `crit_overflow_damage`, `parry_window_ms`, `shield_max`, `parry_shield_gain`, and capped `affixTotals` are derived deterministically from archetype + upgrades + 6 gear slots + current enchantment).
  - `combat.js`: `getComboEscalation()`, `getCrossedComboMilestone()`, `getEffectiveAttackSpeed()`, `rollNextTimingCenter()`, `getTimingWindows()`, `evaluateTiming()`, `getParryWindowMs()`, `resolveHeroStrike()`, `resolveHeroParry()`, `resolveHeroSkill()`, `resolveHeroTimeout()`, `resolveHeroMiss()`, `resolveEnemyBurnTick()`, `resolveEnemyStrike()`, `selectHeroEnchantment()`.
  - `loot.js`: `rollEnemyLoot(enemyLevel, pity)` (rolls base stats + Uncommon+ trigger affixes; legendary pity activates on any drop tier with `legendary > 0`, currently level `41+`) and `equipItemOnHero()`.
  - `chestReveal.js`: Pure, DOM-free interactive rarity chest reveal state machine (`isLootUpgrade()`, `getChestTapTarget()`, `shouldAutoOpenChest()`, `createChestRevealState()`, `canDisplayChestReveal()`, `canDisplayLootPopup()`, `advanceChestTap()`, `triggerChestAutoOpen()`, `completeChestOpenBurst()`, `skipChestReveal()`, `CHEST_TIMING`). Never stores asset URLs, DOM nodes, or functions.
  - `progression.js`: `calculateXpToLevelUp()`, `rollLevelUpChoices()`, `applyStatUpgrade()`, `refundStatUpgrade()`, `awardExperience()` (persistent HP with +20% Max HP second-wind on level-up), `createActiveEnemy()` (strips asset URLs, stores `enemyId`), `resolveNextGauntletEncounter()`, `isActBossEnemy()`, `syncActiveRun()`, `createEquippedUpgradeSnapshot()`, `recordRunEquippedUpgrade()`, `classifyEnemyStrikeCauseOfDeath()`, `buildRunSummary()`, `stageRunSummary()`, `retreatWithRunSummary()`, `RUN_AFTER_ENEMY_REGISTRY`, `ON_CLOSE_STORY_REGISTRY`, `returnToCity()` (heals 100% HP, resets gauntlet, `activeRun`, `lastRunSummary`, Combo, 50-hit Combo Aegis, and Tight Parry), `enterAct()` (starts a fresh `activeRun` and clears `lastRunSummary`).
  - `storage.js`: `saveGameState()`, `loadGameState()`, `isSaveCompatible()`, `AUDIO_PREFS_STORAGE_KEY`, `loadAudioPreferences()`, `saveAudioPreferences()`.
  - `audio.js`: 100% procedural Web Audio API SFX & non-synced per-Act rhythm groove engine (`MUSIC_PROFILES` for City ambient + Acts 1–8, separate `sfxGain` & `musicGain` buses routed through a `DynamicsCompressor` soft limiter, seamless Mini-Boss `5/10` / Act Boss `10/10` / Low-HP `< 35%` tension modulation, rate-limited Low-HP heartbeat pulse, Tight vs Normal Parry chimes, escalating chest tap cues via `playChestTapFeedback()`, boss entry cues via `playBossEntryFeedback()`, rarity-scaled loot drop cues, `15x/25x/50x` combo milestones, run outcome & level-up stings), `navigator.vibrate` haptics, `prefersReducedMotion()`, cooldown-guarded `playConfettiFirework()`, and rarity-scaled `playRarityConfetti()`.
- **`src/hooks/useGameEngine.js`**: `requestAnimationFrame` delta-time loop. Keeps live cooldowns, hold-to-charge start time, parry lockout, burn DoT ticks, and enemy archetype timers in refs (`heroCooldownRef`, `enemyCooldownRef`, `chargeStartRef`, `parryLockoutRef`) so 60/120fps bars animate with zero React re-renders; updates React state only on discrete events. Pause state (`isPaused`) is derived declaratively from open modal flags (including City retreat confirmation and `lastRunSummary`), drives adaptive music context (`updateMusicContext`), split `isSfxMuted` / `isMusicMuted` toggles, enemy/boss death & entry pacing, and gated modal sequencing (`StoryDialog` → `UpgradeModal` → `ChestRevealOverlay` → `LootPopup` → `RunSummaryModal`).
- **`src/components/`**: Focused mobile-first UI components (`GameShell`, `CityHub`, `ComboBanner`, `CombatArena`, `ClashTimingBar`, `CombatControls`, `EnchantmentSheet`, `SkillsSheet`, `UpgradeModal`, `ChestRevealOverlay`, `LootPopup`, `CharacterInventoryDialog`, `ListHeroStats`, `StoryDialog`, `CityConfirmModal`, `RunSummaryModal`, `PlaytimeDisplay`).

## 4. Key Invariants & Conventions

### Git & Pull Requests
- Vercel builds and deploys the `main` branch (not `master`).
- Always branch from `main` and open/merge pull requests into `main` unless explicitly specified otherwise.

### Testing & Verification Rule (Mandatory)
- Every code change MUST run `npm test`, `npm run lint`, and `npm run build` before finishing.
- When gameplay logic, formulas, caps, affixes, skills, archetypes, loot, or progression are intentionally changed, update existing affected tests to reflect the new intended behavior and add tests for any new logic or branches.
- If a test fails unexpectedly, treat it as a regression and fix the implementation—NEVER skip (`it.skip`), delete, or weaken assertions to force a pass.
- Keep iterating and fixing until **100% of tests pass**, ESLint reports 0 errors, and the production build succeeds.

### Save-State Serialization
- `gameState` is persisted with `JSON.stringify` / `JSON.parse`.
- **Never store functions, DOM nodes, or asset URLs inside persisted state.** Locations use `locationId`, enemies use `enemyId` (`createActiveEnemy()` strips `template.image`; UI resolves via `getEnemyImage()`), stories use `storyId`, item affixes use `{ id, value, label }`, `activeRun` & `lastRunSummary` store strictly plain JSON snapshots (`slot`, `itemType`, `rarity`, `subRarity`, `label`, `affixCount`, `summaryTags`, `causeOfDeath`, `enemyName`, `enemyId`), and post-boss/post-story callbacks use string keys in `RUN_AFTER_ENEMY_REGISTRY` and `ON_CLOSE_STORY_REGISTRY`.
- Bump `SAVE_COMPATIBILITY` in `src/data/constants.js` (or add a migration in `storage.js`) whenever breaking the save schema.

### Combat, Hero Classes, Archetypes & Gauntlets
- **Active Two-Way Rhythm**: No auto-attack and no passive RNG evade. Touch controls use `onPointerDown` / `onPointerUp` with pointer capture and `onContextMenu` suppression for zero-latency tap and hold input on mobile browsers.
- **Dynamic Timing & Escalation**: `timing_center` shifts left/right after every strike. Every `5x` Combo grants `+25%` damage and speeds up the cursor (`getComboEscalation()`). Every `50` consecutive hits charges a `combo_shield` (Combo Aegis) that prevents one Normal combo reset; returning to City resets `combo_shield` and `shield_charge` alongside `attack_combo`.
- **Two-State Normal/Tight Active Parry**: Tapping `COUNTER` while `enemyCooldown <= parryWindowMs` negates damage, preserves/advances Combo, triggers a Riposte strike, generates Shield points (Vanguard), and transitions the next Parry window from **Normal** to **Tight** (`60%` of normal window, clamped `>= MIN_PARRY_WINDOW_MS = 140ms`; single step with no further compounding). Early taps trigger `PARRY_LOCKOUT_MS` (`550ms`). Missing a **Tight** parry deals enemy damage, consumes any active Combo Aegis (`combo_shield`), and resets the Parry window back to **Normal** without resetting `attack_combo` to `0` (only missing a **Normal** parry resets `attack_combo`). Tight Parry resets to Normal on enemy defeat, encounter transition, returning to City, or hero defeat.
- **Anti-Stunlock & Crit Overflow**: Enemies gain `1` full swing cycle of stun immunity after being stunned, random Lightning stun chance halves per prior stun (`30% → 15% → 7.5%`), and encounters cap at `3` total stuns (`STUN_RULES`). Excess Crit Chance above `100%` converts `1:1` into bonus Crit Damage.
- **Hero Classes**:
  - **Male (`Vanguard` / Breaker)**: Holding `STRIKE` during windup (`>= 240ms`) charges a Heavy Strike that shatters enemy shields and staggers; wider Parry window + Parry Shield generation.
  - **Female (`Duelist` / Striker)**: Faster base cooldown; hitting a primary **Perfect** strike sets `followup_active = true` for a rapid `680ms` Double-Beat bonus strike (letting the optional follow-up expire does not break Combo).
- **Enemy Archetypes**: `armored` (50% HP dmg reduction on strikes and Combo Lightning until shield is broken; breaking shield on Good or Perfect grants full unreduced HP damage), `flurry` (2–3 rapid beats, slowed by Ice), `disruptor` (casts Gold-shrink hexes, interrupted by Lightning stun or Breaker skill), `counterStance` (2s reflective stance where `STRIKE` damages the player; holding fire preserves Combo and Skills pierce safely), `enrager` (faster rhythm + heavy slams below 50% HP, including on Fire reflect).
- **10-Encounter Act Gauntlets & Unified Run Summary**: `gauntlet: { actId, step, total: 10 }` and `activeRun: { actId, highestEncounter, peakCombo, equippedUpgradesBySlot }`. Hero HP persists between encounters; `5/10` spawns the Act Mini-Boss and `10/10` spawns the Act Boss. All three gauntlet endings — **Act Boss (`10/10`) victory** (after any level-up/chest/loot/victory story finishes), **hero defeat** (with specific `causeOfDeath` and lethal enemy name), and **confirmed voluntary City retreat** (via `CityConfirmModal` pausing combat) — stage `lastRunSummary` through `buildRunSummary()` / `stageRunSummary()` and open `RunSummaryModal` (with a `600ms` input guard on `Return to City`). `equippedUpgradesBySlot` stores only the latest explicitly equipped item per gear slot and ignores "Keep" choices. Finalizing `Return to City` calls `returnToCity()`, restoring 100% HP and resetting gauntlet, `activeRun`, `lastRunSummary`, Combo, Combo Aegis, and Parry state before landing on `CityHub`.

### GPU Combat Animations & Interactive Rarity Loot Chest Reveal
- **Zero-Conflict GPU Layers (`transform` & `opacity` only)**: Portrait motion (`.fighter-motion`), impact flashes (`.portrait-flash`), persistent enemy telegraphs (`.enemy-telegraph-aura`), shield/death shatters, enchantment swap bursts (Fire/Ice/Lightning only; skipped for `none`), Aegis lock/crack flares, and screen-edge overlays (`.screen-edge-fx`: Low-HP `< 35%` vignette easing calmly on `defeat`/`retreat` and lifting on `victory`, hit edge jolt, `15x/25x/50x` milestone edge aura) are strictly separated across non-blocking (`pointer-events: none`) layers so animations never conflict, double-stack, repaint `<img>` filters, or swallow `STRIKE` / `COUNTER` taps.
- **Pacing & Reduced Motion**: Snappy normal combat timing (`~150–260ms`) vs weightier Act Boss death shatter (`~680ms`), boss entry (`~560ms`), and calm `RunSummaryModal` transitions (`~500–560ms` with celebratory victory shimmer vs subdued defeat/retreat fade). Both `App.css` (`@media (prefers-reduced-motion: reduce)`) and `audio.js` (`prefersReducedMotion()`) respect reduced-motion preferences.
- **Interactive Rarity Chest Reveal (`ChestRevealOverlay` + `src/engine/chestReveal.js`)**: Gated by `canDisplayChestReveal()` so it always waits for enemy death shatter, `StoryDialog`, and `UpgradeModal` before mounting (at `z-index: 108`), with preloaded `getChestImage()` sprites and a `220ms` mount input guard (`CHEST_TIMING.MOUNT_GUARD_MS`) preventing finishing-blow taps from skipping the chest. Tap requirements scale by rarity & upgrade status (`1` tap + brisk auto-open for `Common`/`Uncommon` downgrades; `2` taps for `Common`/`Uncommon` upgrades & `Rare`; `3` taps for `Epic`; `4` taps for `Legendary`/`Perfect Legendary`) with escalating shake/scale/glow/particles, tactile `playChestTapFeedback()` cues, `Skip` button, and open-burst `playLootDropFeedback()` + `playRarityConfetti()` before handing off cleanly to `LootPopup`.

### Procedural Web Audio & Split Toggles
- All active SFX and background music grooves are synthesized via Web Audio API nodes (oscillators, cached noise buffer, biquad filters, gain envelopes, and a `DynamicsCompressor` soft limiter) with zero external audio downloads (`src/assets/index.js` retains legacy clip exports untouched).
- Act grooves (City ambient + Acts 1–8) run on their own non-synced tempos so the shifting `ClashTimingBar` cursor remains unambiguous; tension modulation layers extra hi-hat pulse, sub-pulse, and an opened lowpass filter during Mini-Boss (`5/10`), Act Boss (`10/10`), and Low HP (`< 35%` Max HP), alongside a rate-limited Low-HP heartbeat cue.
- The top HUD renders independent **SFX** and **Music** toggles (`>= 40px` touch targets, `aria-pressed`) backed by separate `sfxGain` and `musicGain` buses and persisted under `react-adventure-audio-prefs`.

### Mobile-First Layout
- Combat mode locks to `height: 100dvh; overflow: hidden;` with `touch-action: manipulation` and `-webkit-touch-callout: none` so fast tapping or hold-to-charge never triggers browser zoom, scroll, text selection, or context menus.
- Floating combat verdict banners anchor at the bottom of `.battle-arena` (`bottom: 8px`) so they never overlap fighter names or HP/Shield bars on narrow phone viewports.
- **Unified Center-Converging Clash Bar (`ClashTimingBar`)**: Combines Hero `STRIKE` (left → center, `0.0` to `1.0`) and Enemy `PARRY` (right → center, `0.0` to `1.0`) into one compact (`42–46px`) focal band with a central illuminated crosshair right above `STRIKE` / `COUNTER`, driven by a single `requestAnimationFrame` loop. The bottom utility row is ordered `[Enchant]` · `[City]` · `[Skills]` to keep town retreat centered away from accidental thumb misclicks, and tapping `City` opens `CityConfirmModal` before retreating.
- Keep touch targets `>= 40px` (`>= 58–74px` for Strike/Counter) and test both phone (`~390×844` / `412×915`) and tablet (`~768×1024`) viewports.

### Remaining Content TODOs (Deferred)
- Story encounters for Acts 2–7.
- Dedicated City background images (currently reuses Act 1 backgrounds in `src/data/locations.js`).
- Unused asset still in repo: `enemy_forest_guardian.webp`.
