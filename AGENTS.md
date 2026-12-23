# AGENTS.md — A React Adventure

Guide for AI coding agents working on `react-adventure`. Read this before modifying code to save tokens and keep changes aligned with the architecture.

## 1. Project Snapshot

- **What it is**: Mobile-first single-player browser active-timing RPG (optimized for phones like Samsung Galaxy S26 FE and scaling cleanly to tablets) with 8 Acts, Perfect/Good/Miss timing combat, a 100-hit Combo Shield pity system, evade counter-attacks, weapon enchantments, roguelite level-ups, and 6-slot ARPG loot.
- **Stack**: React 18 (plain JS/JSX, no TypeScript), Vite 5, custom mobile-first CSS (no Bootstrap runtime), `canvas-confetti` CDN, ESLint 9.
- **Persistence**: `localStorage` under `react-adventure-male` and `react-adventure-female`, gated by `SAVE_COMPATIBILITY = 2` in `src/data/constants.js`.
- **Tests**: None configured yet; pure logic in `src/engine/` is DOM-free and ready for Vitest if requested.
- **Deployment & Branching**: Vercel builds and deploys from `main` (not `master`). Always use `main` as the base and target branch for pull requests and merges unless specified otherwise.

## 2. Commands

```bash
npm install      # Install dependencies
npm run dev      # Start Vite dev server
npm run lint     # Run ESLint (must pass with 0 errors)
npm run build    # Verify production bundle
npm run preview  # Serve production bundle
```

Always run `npm run lint` and `npm run build` after code edits.

## 3. Architecture & Module Map

- **`src/assets/index.js`**: Uses `import.meta.glob` to load all ~213 images and sound assets safely (`img()`, `getHeroNeutralImage()`, `getHeroCombatImage()`, `getItemImage()`, `getChestImage()`, `SND_SWORD_HIT`, `SND_SWORD_HIT_ARMOR`). Never add manual image import lists.
- **`src/data/`**: Pure, immutable game data.
  - `constants.js`: `SAVE_COMPATIBILITY` (`2`), archetypes, `TIMING` (Perfect/Good/Miss + 100-hit shield), `HITSTOP_MS`, upgrade limits, safety clamps (`MIN_ATTACK_SPEED = 350`, `MAX_DAMAGE_REDUCTION = 85`, `MAX_EVADE_CHANCE = 75`).
  - `locations.js`: `CITY_ID`, `LOCATION_CITY`, `ACTS` (1–8), `getLocationById()`.
  - `enchantments.js`: Declarative `ENCHANTMENTS` (`none`, `Fire`, `Ice`, `Lightning`).
  - `items.js`: `DROP_CHANCES`, `ITEM_TYPE_CHANCES`, `ITEM_SLOT_KEYS`, `RARITY_META`, stat ranges, `createStarterEquipment()`.
  - `enemies.js`: 71 `Object.freeze()` enemy/elite/boss templates referenced by `enemyId`.
  - `encounters.js`: `ACT_ENCOUNTERS` (`act1`..`act8`, each with `phase1` and `phase2`).
  - `stories.js`: `STORIES` tutorial & narrative dialogs.
- **`src/engine/`**: Pure, DOM-free game rules.
  - `gameStateFactory.js`: `createInitialGameState()` and `computeHeroStats(hero)` (all combat stats are derived deterministically from archetype + upgrades + 6 gear slots + current enchantment — never mutated incrementally).
  - `combat.js`: `getTimingWindows()`, `evaluateTiming()`, `getComboMultiplierPercent()`, `applyComboHit()`, `applyComboMiss()`, `resolveHeroStrike()`, `resolveHeroMiss()`, `resolveEnemyStrike()`, `selectHeroEnchantment()`.
  - `loot.js`: `rollEnemyLoot(enemyLevel, pity)` (pity counters stored in state) and `equipItemOnHero()`.
  - `progression.js`: `calculateXpToLevelUp()`, `rollLevelUpChoices()`, `applyStatUpgrade()`, `refundStatUpgrade()`, `awardExperience()`, `createActiveEnemy()` (clones frozen template before scaling), `mergeEncounterLists()`, `pickWeightedEncounter()`, `RUN_AFTER_ENEMY_REGISTRY`, `ON_CLOSE_STORY_REGISTRY`, `returnToCity()`, `enterAct()`.
  - `storage.js`: `saveGameState()`, `loadGameState()`, `isSaveCompatible()`.
  - `audio.js`: Audio clips, Web Audio synth chimes, `navigator.vibrate` haptics, `playConfettiFirework()`.
- **`src/hooks/useGameEngine.js`**: `requestAnimationFrame` delta-time loop. Keeps live cooldown timers in refs (`heroCooldownRef`, `enemyCooldownRef`) so 60/120fps bars animate with zero React re-renders; updates React state only on discrete events (hits, spawns, modals). Pause state (`isPaused`) is derived declaratively from open modal flags.
- **`src/components/`**: Focused mobile-first UI components (`GameShell`, `CityHub`, `ComboBanner`, `CombatArena`, `TimingBar`, `EnemyAttackBar`, `CombatControls`, `EnchantmentSheet`, `UpgradeModal`, `ChestRevealOverlay`, `LootPopup`, `CharacterInventoryDialog`, `ListHeroStats`, `StoryDialog`, `PlaytimeDisplay`).

## 4. Key Invariants & Conventions

### Git & Pull Requests
- Vercel builds and deploys the `main` branch (not `master`).
- Always branch from `main` and open/merge pull requests into `main` unless explicitly specified otherwise.

### Save-State Serialization
- `gameState` is persisted with `JSON.stringify` / `JSON.parse`.
- **Never store functions, DOM nodes, or asset URLs inside persisted state.** Locations use `locationId`, enemies use `enemyId`, stories use `storyId`, and post-boss/post-story callbacks use string keys in `RUN_AFTER_ENEMY_REGISTRY` and `ON_CLOSE_STORY_REGISTRY`.
- Bump `SAVE_COMPATIBILITY` in `src/data/constants.js` (or add a migration in `storage.js`) whenever breaking the save schema.

### Combat & Timing Rules
- Pure active timing (no auto-attack). Touch buttons use `onPointerDown` for zero-latency mobile input.
- Timing windows scale safely with `attack_speed` via `getTimingWindows(attackSpeed)`:
  - **Perfect**: `+35%` damage multiplier, `+15%` bonus crit chance, stronger hitstop/VFX/haptics.
  - **Good**: `1.0×` damage multiplier (guaranteed hit, scales with combo).
  - **Counter** (unlocked on evade): `+25%` damage multiplier, instant free strike (does not reset hero attack cooldown).
  - **Miss** (outside Good window or cooldown hits `0`): resets combo to `0`, **unless** `combo_shield === true` (earned after `100` consecutive hits, max 1 stored), which absorbs the miss, preserves `attack_combo`, and resets `shield_charge` to `0` to recharge over the next `100` hits.

### Mobile-First Layout
- Combat mode locks to `height: 100dvh; overflow: hidden;` with `touch-action: manipulation` so fast tapping never triggers browser zoom or scroll.
- Keep touch targets `>= 40px` (`>= 58–74px` for Strike/Counter) and test both phone (`~390×844` / `412×915`) and tablet (`~768×1024`) viewports.

### Remaining Content TODOs (Deferred)
- Active **Skills** system (placeholder disabled button in `CombatControls.jsx`).
- Story encounters for Acts 2–7.
- Dedicated City background images (currently reuses Act 1 backgrounds in `src/data/locations.js`).
- Unused assets still in repo: `ENEMY_TWISTED_BEAST` (not yet in Act 4 encounter table), `enemy_forest_guardian.webp`.
