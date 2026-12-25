# AGENTS.md — A React Adventure

Guide for AI coding agents working on `react-adventure`. Read this before modifying code to save tokens and keep changes aligned with the architecture.

## 1. Project Snapshot

- **What it is**: Mobile-first single-player browser active-timing rhythm-RPG (optimized for phones like Samsung Galaxy S26 FE and scaling cleanly to tablets) with 8 ten-encounter Act gauntlets, dynamic shifting Perfect/Good sweet spots, Active Parry & Riposte combat, 5x Combo Escalation, distinct Male/Female hero rhythm mechanics, 5 Enemy Behavior Archetypes, Combo-Spending Skills, weapon enchantments, roguelite level-ups, and 6-slot ARPG loot with trigger-based affixes.
- **Stack**: React 18 (plain JS/JSX, no TypeScript), Vite, custom mobile-first CSS (no Bootstrap runtime), `canvas-confetti` CDN, ESLint 9.
- **Persistence**: `localStorage` under `react-adventure-male` and `react-adventure-female`, gated by `SAVE_COMPATIBILITY = 3` in `src/data/constants.js`.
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
  - `constants.js`: `SAVE_COMPATIBILITY` (`3`), `HERO_ARCHETYPES` (Male Vanguard/Breaker vs. Female Duelist/Striker), `TIMING` (dynamic sweet-spot bounds, 5x Combo Escalation, Active Parry windows/lockout, Heavy Charge, Double-Beat Follow-up, 100-hit Combo Aegis), `HITSTOP_MS`, upgrade limits, safety clamps (`MIN_ATTACK_SPEED = 350`, `MIN_ENEMY_ATTACK_SPEED = 1200`, `MAX_DAMAGE_REDUCTION = 85`, `MAX_EVADE_CHANCE = 75`).
  - `locations.js`: `CITY_ID`, `LOCATION_CITY`, `ACTS` (1–8), `getLocationById()`.
  - `enchantments.js`: Declarative `ENCHANTMENTS` (`none`, `Fire`, `Ice`, `Lightning`).
  - `skills.js`: Declarative Combo-Spending `SKILLS` (`ELEMENTAL_BURST` 5x, `GUARD_RECOVER` 5x, `ASTRAL_OVERDRIVE` 8x, `SHATTER_STUN` 10x).
  - `affixes.js`: Declarative trigger-based gear affixes (`AFFIX_POOL`, `rollItemAffixes()`, `aggregateEquippedAffixes()`) for Uncommon+ loot (`1` affix on Uncommon/Rare, `2` on Epic/Legendary/Perfect Legendary).
  - `items.js`: `DROP_CHANCES`, `ITEM_TYPE_CHANCES`, `ITEM_SLOT_KEYS`, `RARITY_META`, stat ranges, `createStarterEquipment()`.
  - `enemyArchetypes.js`: 5 reusable behavior archetypes (`armored`, `flurry`, `disruptor`, `counterStance`, `enrager`), timing tunings, and assignments for all 71 enemy templates.
  - `enemies.js`: 71 `Object.freeze()` enemy/elite/boss templates referenced by `enemyId` with frozen `archetype`.
  - `encounters.js`: `ACT_GAUNTLET_META` (10 encounters per Act, Mini-Boss at `5/10`, Act Boss at `10/10`) and `ACT_ENCOUNTERS` (`act1`..`act8`, `phase1` & `phase2`).
  - `stories.js`: `STORIES` tutorial & narrative dialogs.
- **`src/engine/`**: Pure, DOM-free game rules.
  - `gameStateFactory.js`: `createInitialGameState()` and `computeHeroStats(hero)` (all combat stats, `parry_window_ms`, `shield_max`, `parry_shield_gain`, and `affixTotals` are derived deterministically from archetype + upgrades + 6 gear slots + current enchantment).
  - `combat.js`: `getComboEscalation()`, `getEffectiveAttackSpeed()`, `rollNextTimingCenter()`, `getTimingWindows()`, `evaluateTiming()`, `getParryWindowMs()`, `resolveHeroStrike()`, `resolveHeroParry()`, `resolveHeroSkill()`, `resolveHeroTimeout()`, `resolveHeroMiss()`, `resolveEnemyBurnTick()`, `resolveEnemyStrike()`, `selectHeroEnchantment()`.
  - `loot.js`: `rollEnemyLoot(enemyLevel, pity)` (rolls base stats + Uncommon+ trigger affixes) and `equipItemOnHero()`.
  - `progression.js`: `calculateXpToLevelUp()`, `rollLevelUpChoices()`, `applyStatUpgrade()`, `refundStatUpgrade()`, `awardExperience()` (persistent HP with +20% Max HP second-wind on level-up), `createActiveEnemy()`, `resolveNextGauntletEncounter()`, `RUN_AFTER_ENEMY_REGISTRY`, `ON_CLOSE_STORY_REGISTRY`, `returnToCity()` (heals 100% HP & resets current Act gauntlet), `enterAct()`.
  - `storage.js`: `saveGameState()`, `loadGameState()`, `isSaveCompatible()`.
  - `audio.js`: Audio clips, Web Audio synth chimes, `navigator.vibrate` haptics, `playConfettiFirework()`.
- **`src/hooks/useGameEngine.js`**: `requestAnimationFrame` delta-time loop. Keeps live cooldowns, hold-to-charge start time, parry lockout, burn DoT ticks, and enemy archetype timers in refs (`heroCooldownRef`, `enemyCooldownRef`, `chargeStartRef`, `parryLockoutRef`) so 60/120fps bars animate with zero React re-renders; updates React state only on discrete events. Pause state (`isPaused`) is derived declaratively from open modal flags.
- **`src/components/`**: Focused mobile-first UI components (`GameShell`, `CityHub`, `ComboBanner`, `CombatArena`, `ClashTimingBar`, `CombatControls`, `EnchantmentSheet`, `SkillsSheet`, `UpgradeModal`, `ChestRevealOverlay`, `LootPopup`, `CharacterInventoryDialog`, `ListHeroStats`, `StoryDialog`, `PlaytimeDisplay`).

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
- **Never store functions, DOM nodes, or asset URLs inside persisted state.** Locations use `locationId`, enemies use `enemyId`, stories use `storyId`, item affixes use `{ id, value, label }`, and post-boss/post-story callbacks use string keys in `RUN_AFTER_ENEMY_REGISTRY` and `ON_CLOSE_STORY_REGISTRY`.
- Bump `SAVE_COMPATIBILITY` in `src/data/constants.js` (or add a migration in `storage.js`) whenever breaking the save schema.

### Combat, Hero Classes, Archetypes & Gauntlets
- **Active Two-Way Rhythm**: No auto-attack and no passive RNG evade. Touch controls use `onPointerDown` / `onPointerUp` with pointer capture and `onContextMenu` suppression for zero-latency tap and hold input on mobile browsers.
- **Dynamic Timing & Escalation**: `timing_center` shifts left/right after every strike. Every `5x` Combo grants `+25%` damage and speeds up the cursor (`getComboEscalation()`). Every `100` consecutive hits charges a `combo_shield` (Combo Aegis) that prevents one combo reset.
- **Active Parry**: Tapping `COUNTER` while `enemyCooldown <= parryWindowMs` negates damage, preserves/advances Combo, triggers a Riposte strike, and (for Vanguard) generates Shield points. Early taps trigger `PARRY_LOCKOUT_MS` (`550ms`).
- **Hero Classes**:
  - **Male (`Vanguard` / Breaker)**: Holding `STRIKE` during windup (`>= 240ms`) charges a Heavy Strike that shatters enemy shields and staggers; wider Parry window + Parry Shield generation.
  - **Female (`Duelist` / Striker)**: Faster base cooldown; hitting a primary **Perfect** strike sets `followup_active = true` for a rapid `680ms` Double-Beat bonus strike (letting the optional follow-up expire does not break Combo).
- **Enemy Archetypes**: `armored` (50% HP dmg reduction until shield broken), `flurry` (2–3 rapid beats, slowed by Ice), `disruptor` (casts Gold-shrink or cursor-reverse hexes, interrupted by Lightning stun or Breaker skill), `counterStance` (2s reflective stance where `STRIKE` damages the player; holding fire preserves Combo and Skills pierce safely), `enrager` (faster rhythm + heavy slams below 50% HP).
- **10-Encounter Act Gauntlets**: `gauntlet: { actId, step, total: 10 }`. Hero HP persists between encounters; `5/10` spawns the Act Mini-Boss and `10/10` spawns the Act Boss. Retreating to `city` restores full HP and resets the current Act gauntlet.

### Mobile-First Layout
- Combat mode locks to `height: 100dvh; overflow: hidden;` with `touch-action: manipulation` and `-webkit-touch-callout: none` so fast tapping or hold-to-charge never triggers browser zoom, scroll, text selection, or context menus.
- Floating combat verdict banners anchor at the bottom of `.battle-arena` (`bottom: 8px`) so they never overlap fighter names or HP/Shield bars on narrow phone viewports.
- **Unified Center-Converging Clash Bar (`ClashTimingBar`)**: Combines Hero `STRIKE` (left → center, `0.0` to `1.0`) and Enemy `PARRY` (right → center, `0.0` to `1.0`) into one compact (`42–46px`) focal band with a central illuminated crosshair right above `STRIKE` / `COUNTER`, driven by a single `requestAnimationFrame` loop. The bottom utility row is ordered `[Enchant]` · `[City]` · `[Skills]` to keep town retreat centered away from accidental thumb misclicks.
- Keep touch targets `>= 40px` (`>= 58–74px` for Strike/Counter) and test both phone (`~390×844` / `412×915`) and tablet (`~768×1024`) viewports.

### Remaining Content TODOs (Deferred)
- Story encounters for Acts 2–7.
- Dedicated City background images (currently reuses Act 1 backgrounds in `src/data/locations.js`).
- Unused asset still in repo: `enemy_forest_guardian.webp`.
