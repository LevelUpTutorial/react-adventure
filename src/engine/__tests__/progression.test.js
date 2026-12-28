import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CAUSE_OF_DEATH,
  GENDER_MALE,
  LEVELUP_EMPOWERED_CHANCE,
  LEVELUP_EMPOWERED_MILESTONE_INTERVAL,
  LEVELUP_EMPOWERED_MULT,
  LEVELUP_REROLLS_PER_ACT,
  MAX_LEVEL,
  MIN_ENEMY_ATTACK_SPEED,
  OPTIONS_PER_LEVELUP,
  RUN_OUTCOMES,
  UPGRADE_ATTACK_SPEED,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_DAMAGE,
  UPGRADE_EVADE_CHANCE,
  UPGRADE_LIMITS,
  UPGRADE_MAX_HEALTH,
  XP_SCALING,
  XP_TO_LEVEL2,
} from '@/data/constants.js';
import { ID_FIRE, ID_ICE, ID_NONE } from '@/data/enchantments.js';
import { ENEMIES } from '@/data/enemies.js';
import { ARCHETYPE_ARMORED, ARCHETYPE_FLURRY, ENEMY_ARCHETYPE_TIMING } from '@/data/enemyArchetypes.js';
import { ACT_ENCOUNTERS, ACT_GAUNTLET_META, GAUNTLET_TOTAL_ENCOUNTERS } from '@/data/encounters.js';
import { CITY_ID } from '@/data/locations.js';
import { computeHeroStats, createInitialGameState } from '@/engine/gameStateFactory.js';
import {
  ON_CLOSE_STORY_REGISTRY,
  RUN_AFTER_ENEMY_REGISTRY,
  UPGRADE_POOL,
  applyStatUpgrade,
  awardExperience,
  buildRunSummary,
  calculateXpToLevelUp,
  canRerollLevelUpChoices,
  classifyEnemyStrikeCauseOfDeath,
  computeUpgradePreview,
  createActiveEnemy,
  createEquippedUpgradeSnapshot,
  enterAct,
  formatUpgradeDelta,
  getEligibleUpgradeCount,
  getLevelUpRerollsLeft,
  isActBossEnemy,
  mergeEncounterLists,
  pickWeightedEncounter,
  recordRunEquippedUpgrade,
  refundStatUpgrade,
  rerollLevelUpChoices,
  resolveNextGauntletEncounter,
  retreatWithRunSummary,
  returnToCity,
  rollLevelUpChoices,
  runAfterEnemy,
  runOnCloseStory,
  stageRunSummary,
  syncActiveRun,
} from '@/engine/progression.js';

describe('calculateXpToLevelUp', () => {
  it('follows ceil(XP_TO_LEVEL2 * level^XP_SCALING)', () => {
    expect(calculateXpToLevelUp(1)).toBe(XP_TO_LEVEL2);
    expect(calculateXpToLevelUp(2)).toBe(Math.ceil(XP_TO_LEVEL2 * Math.pow(2, XP_SCALING)));
    expect(calculateXpToLevelUp(10)).toBe(Math.ceil(XP_TO_LEVEL2 * Math.pow(10, XP_SCALING)));
  });
});

describe('rollLevelUpChoices', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns OPTIONS_PER_LEVELUP distinct JSON-safe choices with { statKey, amount, isEmpowered } and respects custom count', () => {
    Math.random.mockReturnValue(0.5);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    const choices = rollLevelUpChoices(hero);
    expect(choices).toHaveLength(OPTIONS_PER_LEVELUP);
    expect(new Set(choices.map((c) => c.key)).size).toBe(OPTIONS_PER_LEVELUP);
    for (const c of choices) {
      expect(c.statKey).toBe(c.key);
      expect(c.amount).toBe(1);
      expect(c.isEmpowered).toBe(false);
    }
    expect(JSON.parse(JSON.stringify(choices))).toEqual(choices);

    const allChoices = rollLevelUpChoices(hero, UPGRADE_POOL.length);
    expect(allChoices).toHaveLength(UPGRADE_POOL.length);
    expect(rollLevelUpChoices(hero, 0)).toEqual([]);
  });

  it('rolls Empowered 3x choices independently at LEVELUP_EMPOWERED_CHANCE (1%) and triples delta labels', () => {
    expect(LEVELUP_EMPOWERED_CHANCE).toBe(0.01);
    expect(LEVELUP_EMPOWERED_MULT).toBe(3);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    // Low RNG (< 0.01) empowers all eligible pillars
    Math.random.mockReturnValue(0.009);
    const empoweredAll = rollLevelUpChoices(hero, UPGRADE_POOL.length);
    expect(empoweredAll.every((c) => c.isEmpowered && c.amount === 3)).toBe(true);
    expect(empoweredAll.find((c) => c.statKey === UPGRADE_DAMAGE).delta).toBe('+15');
    expect(empoweredAll.find((c) => c.statKey === UPGRADE_MAX_HEALTH).delta).toBe('+240');
    expect(empoweredAll.find((c) => c.statKey === UPGRADE_CRIT_CHANCE).delta).toBe('+6%');
    expect(empoweredAll.find((c) => c.statKey === UPGRADE_CRIT_DAMAGE).delta).toBe('+30%');
    expect(empoweredAll.find((c) => c.statKey === UPGRADE_EVADE_CHANCE).delta).toBe('+6%');
    expect(empoweredAll.find((c) => c.statKey === UPGRADE_ATTACK_SPEED).delta).toBe('-60ms');
    expect(formatUpgradeDelta('UNKNOWN_KEY', 3)).toBe('+3');

    // Exact boundary RNG (=== 0.01) on non-milestone level produces zero Empowered pillars
    Math.random.mockReturnValue(0.01);
    const boundaryNormal = rollLevelUpChoices({ ...hero, level: 4 });
    expect(boundaryNormal.every((c) => !c.isEmpowered && c.amount === 1)).toBe(true);

    // High RNG (>= 0.01) on non-milestone level produces zero Empowered pillars
    Math.random.mockReturnValue(0.95);
    const normalOnly = rollLevelUpChoices({ ...hero, level: 4 });
    expect(normalOnly.every((c) => !c.isEmpowered && c.amount === 1)).toBe(true);
  });

  it('guarantees at least 1 Empowered 3x pillar on every 5th hero level whenever any rolled choice has >= 3 remaining', () => {
    expect(LEVELUP_EMPOWERED_MILESTONE_INTERVAL).toBe(5);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    // Even when individual Empowered rolls all miss (>= 0.01), level 5/10/15 guarantees at least 1 Empowered pillar
    Math.random.mockReturnValue(0.99);
    for (const milestoneLevel of [5, 10, 15, 25]) {
      const rolled = rollLevelUpChoices({ ...hero, level: milestoneLevel });
      const empowered = rolled.filter((c) => c.isEmpowered);
      expect(empowered).toHaveLength(1);
      expect(empowered[0].amount).toBe(LEVELUP_EMPOWERED_MULT);
      expect(empowered[0].delta).toBe(formatUpgradeDelta(empowered[0].statKey, 3));
    }

    // Non-milestone levels do not force an Empowered roll
    const level6 = rollLevelUpChoices({ ...hero, level: 6 });
    expect(level6.some((c) => c.isEmpowered)).toBe(false);
  });

  it('excludes stats with < 3 upgrades remaining (0, 1, or 2 left) from Empowered rolls even on level % 5 === 0', () => {
    Math.random.mockReturnValue(0.001); // would normally empower every choice
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const nearCapHero = {
      ...hero,
      level: 10, // milestone level
      upgradeCounts: {
        [UPGRADE_DAMAGE]: UPGRADE_LIMITS[UPGRADE_DAMAGE], // maxed (0 left)
        [UPGRADE_MAX_HEALTH]: UPGRADE_LIMITS[UPGRADE_MAX_HEALTH], // maxed (0 left)
        [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE], // maxed (0 left)
        [UPGRADE_CRIT_DAMAGE]: UPGRADE_LIMITS[UPGRADE_CRIT_DAMAGE] - 1, // 1 left -> ineligible
        [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE] - 2, // 8/10 -> 2 left -> ineligible
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED] - 2, // 28/30 -> 2 left -> ineligible
      },
    };

    const ineligibleRolled = rollLevelUpChoices(nearCapHero);
    expect(ineligibleRolled).toHaveLength(3);
    expect(ineligibleRolled.every((c) => !c.isEmpowered && c.amount === 1)).toBe(true);

    // If 1 of the 3 rolled choices has >= 3 remaining on a milestone level, ONLY that eligible choice is promoted
    Math.random.mockReturnValue(0.99);
    const oneEligibleHero = {
      ...nearCapHero,
      upgradeCounts: {
        ...nearCapHero.upgradeCounts,
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED] - 3, // 27/30 -> 3 left -> eligible!
      },
    };
    const mixedRolled = rollLevelUpChoices(oneEligibleHero);
    const empowered = mixedRolled.filter((c) => c.isEmpowered);
    expect(empowered).toHaveLength(1);
    expect(empowered[0].statKey).toBe(UPGRADE_ATTACK_SPEED);
    expect(empowered[0].amount).toBe(3);
    expect(empowered[0].delta).toBe('-60ms');
  });

  it('filters out maxed upgrades and returns empty array when all are maxed', () => {
    Math.random.mockReturnValue(0.5);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const almostMaxed = {
      ...hero,
      upgradeCounts: {
        [UPGRADE_DAMAGE]: UPGRADE_LIMITS[UPGRADE_DAMAGE],
        [UPGRADE_MAX_HEALTH]: UPGRADE_LIMITS[UPGRADE_MAX_HEALTH],
        [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE],
        [UPGRADE_CRIT_DAMAGE]: UPGRADE_LIMITS[UPGRADE_CRIT_DAMAGE],
        [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE],
        [UPGRADE_ATTACK_SPEED]: 0,
      },
    };
    const oneLeft = rollLevelUpChoices(almostMaxed);
    expect(oneLeft.map((c) => c.key)).toEqual([UPGRADE_ATTACK_SPEED]);

    const allMaxed = {
      ...almostMaxed,
      upgradeCounts: {
        ...almostMaxed.upgradeCounts,
        [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED],
      },
    };
    expect(rollLevelUpChoices(allMaxed)).toEqual([]);
  });
});

describe('applyStatUpgrade & refundStatUpgrade', () => {
  it('increments upgrade count, handles spendUnspentPoint, HP gain, and attack speed clamping', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const heroDamaged = { ...hero, health: 200, unspent_points: 2 };

    // Normal level-up pick (does not spend unspent_points)
    const upDmg = applyStatUpgrade(heroDamaged, UPGRADE_DAMAGE, false);
    expect(upDmg.upgradeCounts[UPGRADE_DAMAGE]).toBe(1);
    expect(upDmg.unspent_points).toBe(2);

    // Spend unspent point on Max Health -> adds +80 HP
    const upHp = applyStatUpgrade(upDmg, UPGRADE_MAX_HEALTH, true);
    expect(upHp.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(1);
    expect(upHp.unspent_points).toBe(1);
    expect(upHp.health).toBe(280);

    // Spend unspent point on Attack Speed -> reduces attack_cooldown
    const upAspd = applyStatUpgrade(upHp, UPGRADE_ATTACK_SPEED, true);
    expect(upAspd.upgradeCounts[UPGRADE_ATTACK_SPEED]).toBe(1);
    expect(upAspd.unspent_points).toBe(0);
    expect(upAspd.attack_cooldown).toBe(1520);

    // Attempting to spend with 0 unspent_points or unknown key is a no-op
    expect(applyStatUpgrade(upAspd, UPGRADE_DAMAGE, true)).toBe(upAspd);
    expect(applyStatUpgrade(upAspd, 'NO_SUCH_STAT', false)).toBe(upAspd);

    // Attempting to exceed UPGRADE_LIMITS is a no-op
    const maxedEvade = {
      ...hero,
      unspent_points: 5,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE] },
    };
    expect(applyStatUpgrade(maxedEvade, UPGRADE_EVADE_CHANCE, true)).toBe(maxedEvade);
  });

  it('applies Empowered 3x upgrades cleanly, clamps near cap, and round-trips 100% with City refundStatUpgrade', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const damaged = { ...hero, health: 200, unspent_points: 0 };

    // Pick a 3x Empowered Max Health boon -> +3 upgrade points, +240 Max HP & current HP
    const empHp = applyStatUpgrade(damaged, UPGRADE_MAX_HEALTH, false, LEVELUP_EMPOWERED_MULT);
    expect(empHp.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(3);
    expect(empHp.unspent_points).toBe(0);
    expect(computeHeroStats(empHp).health_full).toBe(416 + 240);
    expect(empHp.health).toBe(440);

    // Refund all 3 points in City via refundStatUpgrade -> restores 0 count & yields 3 unspent_points
    const refundedOnce = refundStatUpgrade(empHp, UPGRADE_MAX_HEALTH);
    expect(refundedOnce.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(2);
    expect(refundedOnce.unspent_points).toBe(1);

    const refundedTwice = refundStatUpgrade(refundedOnce, UPGRADE_MAX_HEALTH);
    expect(refundedTwice.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(1);
    expect(refundedTwice.unspent_points).toBe(2);

    const refundedThrice = refundStatUpgrade(refundedTwice, UPGRADE_MAX_HEALTH);
    expect(refundedThrice.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(0);
    expect(refundedThrice.unspent_points).toBe(3);
    expect(computeHeroStats(refundedThrice).health_full).toBe(416);

    // Reallocate those 3 unspent points onto Attack Speed in City
    const reallocated = applyStatUpgrade(refundedThrice, UPGRADE_ATTACK_SPEED, true, 3);
    expect(reallocated.upgradeCounts[UPGRADE_ATTACK_SPEED]).toBe(3);
    expect(reallocated.unspent_points).toBe(0);
    expect(computeHeroStats(reallocated).attack_speed).toBe(1480);

    // Clamps cleanly if amount = 3 is applied at 28/30 (2 remaining)
    const nearSpeedCap = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_ATTACK_SPEED]: UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED] - 2 },
    };
    const clamped = applyStatUpgrade(nearSpeedCap, UPGRADE_ATTACK_SPEED, false, 3);
    expect(clamped.upgradeCounts[UPGRADE_ATTACK_SPEED]).toBe(UPGRADE_LIMITS[UPGRADE_ATTACK_SPEED]);
  });

  it('refunds upgrades, increments unspent_points, clamps HP down, and no-ops at 0', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    expect(refundStatUpgrade(hero, UPGRADE_DAMAGE)).toBe(hero);

    const upgraded = applyStatUpgrade(hero, UPGRADE_MAX_HEALTH, false);
    expect(upgraded.health).toBe(496);

    const refunded = refundStatUpgrade(upgraded, UPGRADE_MAX_HEALTH);
    expect(refunded.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(0);
    expect(refunded.unspent_points).toBe(1);
    expect(refunded.health).toBe(416);
  });
});

describe('computeUpgradePreview', () => {
  it('computes exact Current -> New transitions via computeHeroStats for all 6 stats (1x and 3x)', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    expect(computeUpgradePreview(hero, { statKey: UPGRADE_DAMAGE, amount: 1 })).toMatchObject({
      transitionText: '5 → 10',
      hitsCap: false,
      capText: null,
      overflowHint: null,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_DAMAGE, amount: 3 })).toMatchObject({
      transitionText: '5 → 20',
      hitsCap: false,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_MAX_HEALTH, amount: 3 })).toMatchObject({
      transitionText: '416 → 656',
      hitsCap: false,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_CRIT_CHANCE, amount: 1 })).toMatchObject({
      transitionText: '26% → 28%',
      overflowHint: null,
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_CRIT_DAMAGE, amount: 3 })).toMatchObject({
      transitionText: '175% → 205%',
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_EVADE_CHANCE, amount: 1 })).toMatchObject({
      transitionText: '10% → 12%',
    });
    expect(computeUpgradePreview(hero, { statKey: UPGRADE_ATTACK_SPEED, amount: 3 })).toMatchObject({
      transitionText: '1540 → 1480ms',
      hitsCap: false,
    });
    expect(computeUpgradePreview(hero, 'UNKNOWN_KEY').transitionText).toBe('');
  });

  it('flags MAX! cap hits and computes Crit Chance overflow -> Crit Damage conversion accurately', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    // 29/30 Cooldown hits cap
    const nearCdCap = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_ATTACK_SPEED]: 29 },
    };
    const cdCapPreview = computeUpgradePreview(nearCdCap, UPGRADE_ATTACK_SPEED, 1);
    expect(cdCapPreview.hitsCap).toBe(true);
    expect(cdCapPreview.capText).toBe('29/30 → MAX!');

    // 27/30 Cooldown + 3x Empowered hits cap
    const empCdCap = computeUpgradePreview(
      { ...hero, upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_ATTACK_SPEED]: 27 } },
      { statKey: UPGRADE_ATTACK_SPEED, amount: 3 },
    );
    expect(empCdCap.hitsCap).toBe(true);
    expect(empCdCap.capText).toBe('27/30 → MAX!');

    // Crit Chance crossing 100% (98% -> 100% + +4% Crit Dmg on 3x Empowered +6%)
    const crossingCritHero = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_CRIT_CHANCE]: 36 }, // 26 + 72 = 98%
    };
    const crossPreview = computeUpgradePreview(crossingCritHero, { statKey: UPGRADE_CRIT_CHANCE, amount: 3 });
    expect(crossPreview.transitionText).toBe('98% → 100%');
    expect(crossPreview.critOverflowGain).toBe(4);
    expect(crossPreview.overflowHint).toBe('+4% Crit Dmg');

    // Crit Chance already at 100% converts 100% into Crit Damage
    const overCritHero = {
      ...hero,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_CRIT_CHANCE]: 38 }, // 26 + 76 = 102% (+2 overflow)
    };
    const overPreview = computeUpgradePreview(overCritHero, { statKey: UPGRADE_CRIT_CHANCE, amount: 3 });
    expect(overPreview.transitionText).toBe('177% → 183%');
    expect(overPreview.critOverflowGain).toBe(6);
    expect(overPreview.overflowHint).toBe('+6% Crit Dmg');
  });
});

describe('Act Run levelupRerollsLeft & rerollLevelUpChoices', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts at 1 on enterAct, decrements to 0 on reroll, prefers a different combo, blocks when 0, and resets on new run', () => {
    expect(LEVELUP_REROLLS_PER_ACT).toBe(1);
    Math.random.mockReturnValue(0.5); // deterministic fixed RNG exercises forced-different combo branch too

    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act1');
    expect(getLevelUpRerollsLeft(state)).toBe(1);
    expect(canRerollLevelUpChoices(state)).toBe(true);
    expect(getEligibleUpgradeCount(state.hero)).toBe(UPGRADE_POOL.length);

    const initialChoices = rollLevelUpChoices(state.hero);
    const initialSig = initialChoices.map((c) => c.statKey).sort().join('|');

    const firstReroll = rerollLevelUpChoices(state, initialChoices);
    expect(firstReroll.didReroll).toBe(true);
    expect(firstReroll.choices).toHaveLength(OPTIONS_PER_LEVELUP);
    expect(getLevelUpRerollsLeft(firstReroll.nextState)).toBe(0);
    expect(canRerollLevelUpChoices(firstReroll.nextState)).toBe(false);
    // Combination must differ when > 3 eligible stats exist
    const rerolledSig = firstReroll.choices.map((c) => c.statKey).sort().join('|');
    expect(rerolledSig).not.toBe(initialSig);
    // Reroll never mutates hero stats or upgradeCounts
    expect(firstReroll.nextState.hero).toBe(state.hero);
    expect(JSON.parse(JSON.stringify(firstReroll.choices))).toEqual(firstReroll.choices);

    // Second reroll in the same Act run is blocked cleanly
    const blockedReroll = rerollLevelUpChoices(firstReroll.nextState, firstReroll.choices);
    expect(blockedReroll.didReroll).toBe(false);
    expect(blockedReroll.nextState).toBe(firstReroll.nextState);
    expect(blockedReroll.choices).toBe(firstReroll.choices);

    // Returning to City clears activeRun (0 rerolls), and entering a new Act resets to 1
    const inCity = returnToCity(firstReroll.nextState);
    expect(inCity.activeRun).toBeNull();
    expect(getLevelUpRerollsLeft(inCity)).toBe(0);

    const nextAct = enterAct(inCity, 'act2');
    expect(getLevelUpRerollsLeft(nextAct)).toBe(1);
    expect(canRerollLevelUpChoices(nextAct)).toBe(true);

    // Natural fresh-roll path (RNG yields a different combination on attempt 0)
    Math.random.mockReturnValue(0.95);
    const naturalReroll = rerollLevelUpChoices(nextAct, initialChoices);
    expect(naturalReroll.didReroll).toBe(true);
    expect(getLevelUpRerollsLeft(naturalReroll.nextState)).toBe(0);
    expect(naturalReroll.choices.map((c) => c.statKey).sort().join('|')).not.toBe(initialSig);
  });

  it('disables and blocks reroll cleanly when <= 3 eligible upgrades remain or activeRun lacks rerolls', () => {
    Math.random.mockReturnValue(0.3);
    const state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act1');
    const threeEligibleState = {
      ...state,
      hero: {
        ...state.hero,
        upgradeCounts: {
          [UPGRADE_DAMAGE]: UPGRADE_LIMITS[UPGRADE_DAMAGE],
          [UPGRADE_MAX_HEALTH]: UPGRADE_LIMITS[UPGRADE_MAX_HEALTH],
          [UPGRADE_CRIT_CHANCE]: UPGRADE_LIMITS[UPGRADE_CRIT_CHANCE],
          [UPGRADE_CRIT_DAMAGE]: 0,
          [UPGRADE_EVADE_CHANCE]: 0,
          [UPGRADE_ATTACK_SPEED]: 0,
        },
      },
    };

    expect(getEligibleUpgradeCount(threeEligibleState.hero)).toBe(3);
    expect(canRerollLevelUpChoices(threeEligibleState)).toBe(false);
    const currentChoices = rollLevelUpChoices(threeEligibleState.hero);
    const res = rerollLevelUpChoices(threeEligibleState, currentChoices);
    expect(res.didReroll).toBe(false);
    expect(res.nextState).toBe(threeEligibleState);
    expect(getLevelUpRerollsLeft(res.nextState)).toBe(1);

    // Older hydrated state missing activeRun.levelupRerollsLeft defaults safely to 0
    const legacyState = {
      ...state,
      activeRun: { actId: 'act1', highestEncounter: 2, peakCombo: 4, equippedUpgradesBySlot: {} },
    };
    expect(getLevelUpRerollsLeft(legacyState)).toBe(0);
    expect(canRerollLevelUpChoices(legacyState)).toBe(false);
  });
});

describe('awardExperience', () => {
  it('adds XP without leveling up when below threshold', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const res = awardExperience(hero, 40);
    expect(res.levelsGained).toBe(0);
    expect(res.hero.level).toBe(1);
    expect(res.hero.xp).toBe(40);
    expect(res.hero.health).toBe(416);
  });

  it('levels up once and grants +20% Max HP second-wind clamped to health_full', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const hurtHero = { ...hero, health: 100 };

    const res = awardExperience(hurtHero, 120);
    expect(res.levelsGained).toBe(1);
    expect(res.hero.level).toBe(2);
    expect(res.hero.xp).toBe(20);
    expect(res.hero.xp_to_levelup).toBe(calculateXpToLevelUp(2));
    expect(res.hero.health).toBe(100 + Math.round(416 * 0.2));
  });

  it('handles multi-level-up and clamps XP at MAX_LEVEL', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const hurtHero = { ...hero, health: 50 };

    const multi = awardExperience(hurtHero, 100 + calculateXpToLevelUp(2) + 10);
    expect(multi.levelsGained).toBe(2);
    expect(multi.hero.level).toBe(3);
    expect(multi.hero.xp).toBe(10);
    expect(multi.hero.health).toBe(50 + Math.round(416 * 0.4));

    const maxCap = awardExperience(hero, 1e9);
    expect(maxCap.hero.level).toBe(MAX_LEVEL);
    expect(maxCap.hero.xp).toBe(maxCap.hero.xp_to_levelup);
    expect(maxCap.levelsGained).toBe(MAX_LEVEL - 1);

    const alreadyMax = awardExperience(maxCap.hero, 500);
    expect(alreadyMax.levelsGained).toBe(0);
    expect(alreadyMax.hero.level).toBe(MAX_LEVEL);
    expect(alreadyMax.hero.xp).toBe(maxCap.hero.xp_to_levelup);
  });
});

describe('createActiveEnemy', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws on unknown enemyId', () => {
    expect(() => createActiveEnemy('NO_SUCH_ENEMY')).toThrow('Unknown enemyId: NO_SUCH_ENEMY');
  });

  it('spawns elites without level scaling and leaves static template frozen', () => {
    const template = ENEMIES.A1B1_THE_CORRUPTED_CHIEFTAIN;
    const spawned = createActiveEnemy('A1B1_THE_CORRUPTED_CHIEFTAIN');

    expect(spawned.enemyId).toBe('A1B1_THE_CORRUPTED_CHIEFTAIN');
    expect('image' in spawned).toBe(false);
    expect(spawned.level).toBe(template.level);
    expect(spawned.health).toBe(template.health);
    expect(spawned.health_full).toBe(template.health);
    expect(spawned.attack).toBe(template.attack);
    expect(spawned.shield).toBe(0);
    expect(spawned.burn_ticks).toBe(0);
    expect(spawned.burn_stacks).toBe(0);
    expect(spawned.status).toEqual({
      slowed: 0,
      chillStacks: 0,
      chillRemainingMs: 0,
      frostbitRemainingMs: 0,
      staticStacks: 0,
      shockedRemainingMs: 0,
      scorchedRemainingMs: 0,
    });
    expect(spawned.stance_state).toBe('idle');
    expect(spawned.enraged).toBe(false);
    expect(spawned.heavy_attack_next).toBe(false);
    expect(spawned.stun_count).toBe(0);
    expect(spawned.stun_immune_cycles).toBe(0);
    expect(Object.isFrozen(template)).toBe(true);
    expect(Object.isFrozen(spawned)).toBe(false);
  });

  it('scales non-elite level <= 3 only upward and builds Armored shield', () => {
    Math.random.mockReturnValue(0.0); // roll = 0, direction forced +1
    const boar = createActiveEnemy('WILD_BOAR');
    expect(boar.archetype).toBe(ARCHETYPE_ARMORED);
    expect(boar.level).toBe(ENEMIES.WILD_BOAR.level);
    expect(boar.shield_full).toBe(
      Math.max(20, Math.round(boar.health * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO)),
    );
    expect(boar.shield).toBe(boar.shield_full);
  });

  it('scales non-elite level > 3 upward and downward and exercises weightedRoll fallback', () => {
    // Direction = +1 (0.1 < 0.5), weightedRoll hits fallback at 1.0 -> levelRange = 3
    Math.random
      .mockReturnValueOnce(0.1)
      .mockReturnValueOnce(1.0);
    const up = createActiveEnemy('GOBLIN_SCOUT'); // base level 4
    expect(up.level).toBe(7);
    expect(up.health).toBeGreaterThan(ENEMIES.GOBLIN_SCOUT.health);
    expect(up.attack % 5).toBe(0);

    // Direction = -1 (0.9 >= 0.5), weightedRoll returns 2
    Math.random
      .mockReturnValueOnce(0.9)
      .mockReturnValueOnce(0.95);
    const down = createActiveEnemy('GOBLIN_SCOUT');
    expect(down.level).toBeLessThanOrEqual(4);
    expect(down.attack).toBeGreaterThanOrEqual(5);
  });

  it('applies Flurry min windup clamp and beat counts (2 below lv28, 3 at lv28+)', () => {
    Math.random.mockReturnValue(0.0);
    const crow = createActiveEnemy('PLAGUE_CROW'); // lv 2, speed 500
    expect(crow.archetype).toBe(ARCHETYPE_FLURRY);
    expect(crow.attack_speed).toBe(ENEMY_ARCHETYPE_TIMING.FLURRY_MIN_WINDUP_MS);
    expect(crow.flurry_max_beats).toBe(2);

    const shardlings = createActiveEnemy('ECLIPSE_SHARDLINGS'); // lv 62
    expect(shardlings.archetype).toBe(ARCHETYPE_FLURRY);
    expect(shardlings.attack_speed).toBe(ENEMY_ARCHETYPE_TIMING.FLURRY_MIN_WINDUP_MS);
    expect(shardlings.flurry_max_beats).toBe(3);

    // Non-flurry speed clamp (Wild Wolf base speed 700 -> clamped to 1200)
    const wolf = createActiveEnemy('WILD_WOLF');
    expect(wolf.attack_speed).toBe(MIN_ENEMY_ATTACK_SPEED);
  });
});

describe('mergeEncounterLists & pickWeightedEncounter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('merges encounter lists by replacing matching IDs without mutating inputs', () => {
    const current = [
      { id: 'A', weight: 10 },
      { id: 'B', weight: 20 },
    ];
    const updates = [
      { id: 'B', weight: 0 },
      { id: 'C', weight: 30 },
    ];
    const merged = mergeEncounterLists(current, updates);
    expect(merged).toEqual([
      { id: 'A', weight: 10 },
      { id: 'B', weight: 0 },
      { id: 'C', weight: 30 },
    ]);
    expect(current).toHaveLength(2);
    expect(merged[2]).not.toBe(updates[1]);
  });

  it('returns null on empty/null/zero-weight pools and picks weighted entries cleanly', () => {
    expect(pickWeightedEncounter(null)).toBeNull();
    expect(pickWeightedEncounter([])).toBeNull();
    expect(pickWeightedEncounter([{ id: 'A', weight: 0 }])).toBeNull();

    vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(1.0);
    const pool = [
      { id: 'A', weight: 25 },
      { id: 'B', weight: 75 },
    ];
    expect(pickWeightedEncounter(pool)).toEqual({ id: 'A', weight: 25 });
    expect(pickWeightedEncounter(pool)).toEqual({ id: 'B', weight: 75 });
  });
});

describe('resolveNextGauntletEncounter', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('consumes queued story without advancing step, and queued combat advancing step', () => {
    const state = createInitialGameState('Alden', GENDER_MALE, 'act1');

    const first = resolveNextGauntletEncounter(state);
    expect(first.encounter.id).toBe('TUTORIAL_1');
    expect(first.nextGauntlet.step).toBe(0);
    expect(first.nextQueue).toHaveLength(3);

    const second = resolveNextGauntletEncounter({
      ...state,
      next_encounters: first.nextQueue,
      gauntlet: first.nextGauntlet,
    });
    expect(second.encounter.id).toBe('WILD_BOAR');
    expect(second.nextGauntlet.step).toBe(1);
    expect(second.nextQueue).toHaveLength(2);
  });

  it('initializes missing or mismatched gauntlet and serves dynamic 10/15/20 Mini-Boss and Act Boss steps', () => {
    const state = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      next_encounters: [],
      gauntlet: { actId: 'act2', step: 8, total: 10 },
    };
    Math.random.mockReturnValue(0.0);

    const step1 = resolveNextGauntletEncounter(state);
    expect(step1.nextGauntlet).toEqual({ actId: 'act1', step: 1, total: 10 });
    expect(step1.encounter.category).toBe('combat');
    expect(ENEMIES[step1.encounter.enemyId].isElite).toBeFalsy();

    // Missing gauntlet and unknown act fallback
    const unknownAct = resolveNextGauntletEncounter({
      ...state,
      locationId: 'unknown',
      gauntlet: null,
      random_encounters: {},
    });
    expect(unknownAct.encounter).toBeNull();
    expect(unknownAct.nextGauntlet).toEqual({ actId: 'unknown', step: 0, total: GAUNTLET_TOTAL_ENCOUNTERS });

    // Act 1: Step 5 -> Mini-Boss, Step 10 -> Act Boss
    const miniBoss1 = resolveNextGauntletEncounter({
      ...state,
      gauntlet: { actId: 'act1', step: 4, total: 10 },
    });
    expect(miniBoss1.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act1.miniBossEnemyId,
      enemyId: ACT_GAUNTLET_META.act1.miniBossEnemyId,
      isMiniBoss: true,
    });
    expect(miniBoss1.nextGauntlet).toEqual({ actId: 'act1', step: 5, total: 10 });

    const boss1 = resolveNextGauntletEncounter({
      ...state,
      gauntlet: { actId: 'act1', step: 9, total: 10 },
    });
    expect(boss1.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act1.bossEnemyId,
      enemyId: ACT_GAUNTLET_META.act1.bossEnemyId,
      isActBoss: true,
    });
    expect(boss1.nextGauntlet).toEqual({ actId: 'act1', step: 10, total: 10 });

    // Acts 2–7 (15 encounters): Step 8 -> Mini-Boss, Step 15 -> Act Boss
    const act4Base = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act4'),
      next_encounters: [],
    };
    const miniBoss4 = resolveNextGauntletEncounter({
      ...act4Base,
      gauntlet: { actId: 'act4', step: 7, total: 10 }, // also self-heals legacy total=10 -> 15
    });
    expect(miniBoss4.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act4.miniBossEnemyId,
      enemyId: ACT_GAUNTLET_META.act4.miniBossEnemyId,
      isMiniBoss: true,
    });
    expect(miniBoss4.nextGauntlet).toEqual({ actId: 'act4', step: 8, total: 15 });

    const boss4 = resolveNextGauntletEncounter({
      ...act4Base,
      gauntlet: { actId: 'act4', step: 14, total: 15 },
    });
    expect(boss4.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act4.bossEnemyId,
      enemyId: ACT_GAUNTLET_META.act4.bossEnemyId,
      isActBoss: true,
    });
    expect(boss4.nextGauntlet).toEqual({ actId: 'act4', step: 15, total: 15 });

    // Act 8 (20 encounters): Step 10 -> Mini-Boss, Step 20 -> Act Boss
    const act8Base = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act8'),
      next_encounters: [],
    };
    const miniBoss8 = resolveNextGauntletEncounter({
      ...act8Base,
      gauntlet: { actId: 'act8', step: 9, total: 20 },
    });
    expect(miniBoss8.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act8.miniBossEnemyId,
      enemyId: ACT_GAUNTLET_META.act8.miniBossEnemyId,
      isMiniBoss: true,
    });
    expect(miniBoss8.nextGauntlet).toEqual({ actId: 'act8', step: 10, total: 20 });

    const boss8 = resolveNextGauntletEncounter({
      ...act8Base,
      gauntlet: { actId: 'act8', step: 19, total: 20 },
    });
    expect(boss8.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act8.bossEnemyId,
      enemyId: ACT_GAUNTLET_META.act8.bossEnemyId,
      isActBoss: true,
    });
    expect(boss8.nextGauntlet).toEqual({ actId: 'act8', step: 20, total: 20 });
  });

  it('does not advance combat step when rolling a random story encounter', () => {
    const state = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      next_encounters: [],
      random_encounters: {
        act1: [
          { category: 'story', id: 'STORY_ACT1_1', storyId: 'ACT1_1', weight: 100 },
        ],
      },
    };
    Math.random.mockReturnValue(0.1);
    const res = resolveNextGauntletEncounter(state);
    expect(res.encounter.category).toBe('story');
    expect(res.nextGauntlet.step).toBe(0);
  });

  it('filters elites out of normal steps even if present in random_encounters', () => {
    const state = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      next_encounters: [],
      random_encounters: {
        act1: [
          { category: 'combat', id: 'ELITE', enemyId: 'A1B1_THE_CORRUPTED_CHIEFTAIN', weight: 100 },
        ],
      },
    };
    expect(resolveNextGauntletEncounter(state).encounter).toBeNull();
  });
});

describe('RUN_AFTER_ENEMY_REGISTRY & ON_CLOSE_STORY_REGISTRY', () => {
  it('returns state unchanged for unknown keys', () => {
    const state = createInitialGameState();
    expect(runAfterEnemy(state, 'missingKey')).toBe(state);
    expect(runOnCloseStory(state, 'missingKey')).toBe(state);
  });

  it('executes all 16 enemy callbacks accurately (Acts 1–8 mini-bosses & bosses)', () => {
    const base = createInitialGameState('Alden', GENDER_MALE, 'act1');

    const transitions = [
      ['runAfterEnemyA1B1TheCorruptedChieftain', 'act1', 'CORRUPTED_FOREST_GUARDIAN'],
      ['runAfterEnemyA2B1TheScorchscaleBehemoth', 'act2', 'DUNE WRAITH'],
      ['runAfterEnemyA3B1FrostclawAlpha', 'act3', 'CHILLREND COLOSSUS'],
      ['runAfterEnemyA4B1TheWhisperingEldertree', 'act4', 'ECHOED GUARDIAN'],
      ['runAfterEnemyA5B1TheObsidianMaw', 'act5', 'RUNE-WROUGHT TITAN'],
      ['runAfterEnemyA6B1TheShardboundOracle', 'act6', 'SUNLIT PHANTOM'],
      ['runAfterEnemyA7B1TheSteppeTitan', 'act7', 'HERALD OF DESPAIR'],
      ['runAfterEnemyA8B1TheRiftbornDevourer', 'act8', 'VOID REVENANT'],
    ];

    for (const [key, actId, phase2Id] of transitions) {
      const next = runAfterEnemy(base, key);
      expect(next.random_encounters[actId].some((e) => e.id === phase2Id)).toBe(true);
    }

    // transitionToPhase2 with missing act table
    const emptyAct = runAfterEnemy({ ...base, random_encounters: {} }, 'runAfterEnemyA1B1TheCorruptedChieftain');
    expect(emptyAct.random_encounters.act1.length).toBe(ACT_ENCOUNTERS.act1.phase2.length);

    const bossCompletes = [
      ['runAfterEnemyA1B2TheCultInfiltrator', 'act1', 'The Cult Infiltrator', 2, 'act2'],
      ['runAfterEnemyA2B2TheAshbinderPriestess', 'act2', 'THE ASHBINDER PRIESTESS', 3, 'act3'],
      ['runAfterEnemyA3B2TheBoundMonk', 'act3', 'THE BOUND MONK', 4, 'act4'],
      ['runAfterEnemyA4B2KaelithsNightmare', 'act4', 'Kaelith s NIGHTMARE', 5, 'act5'],
      ['runAfterEnemyA5B2TheKeeperOfTheAbyss', 'act5', 'KEEPER OF THE ABYSS', 6, 'act6'],
      ['runAfterEnemyA6B2TheTyrantKing', 'act6', 'TYRANT KING', 7, 'act7'],
      ['runAfterEnemyA7B2TheShroudboundHighPriest', 'act7', 'SHROUDBOUND HIGH PRIEST', 8, 'act8'],
    ];

    for (const [key, actId, bossId, nextProg, nextActId] of bossCompletes) {
      const withBoss = {
        ...base,
        locationId: actId,
        random_encounters: {
          ...base.random_encounters,
          [actId]: [{ category: 'combat', id: bossId, enemyId: 'WILD_BOAR', weight: 5 }],
        },
      };
      const next = runAfterEnemy(withBoss, key);
      expect(next.acts_progression).toBe(nextProg);
      // Stays on cleared act until RunSummaryModal finalizes transition to CityHub
      expect(next.locationId).toBe(actId);
      expect(next.random_encounters[actId].find((e) => e.id === bossId).weight).toBe(0);
      expect(next.random_encounters[nextActId].length).toBeGreaterThan(0);
    }

    // completeActBoss with missing current table
    const bossMissing = runAfterEnemy(
      { ...base, random_encounters: {} },
      'runAfterEnemyA1B2TheCultInfiltrator',
    );
    expect(bossMissing.acts_progression).toBe(2);
    expect(bossMissing.locationId).toBe('act1');
    expect(bossMissing.random_encounters.act1).toEqual([]);
    expect(bossMissing.random_encounters.act2.length).toBeGreaterThan(0);

    // Act 8 final boss queues STORY_ACT8_ENDING and sets progression >= 9
    const act8Done = runAfterEnemy({ ...base, next_encounters: [] }, 'runAfterEnemyA8B2TheEclipseAvatar');
    expect(act8Done.acts_progression).toBe(9);
    expect(act8Done.next_encounters).toEqual([
      expect.objectContaining({ category: 'story', id: 'STORY_ACT8_ENDING', storyId: 'ACT8_ENDING' }),
    ]);

    expect(Object.keys(RUN_AFTER_ENEMY_REGISTRY)).toHaveLength(16);
  });

  it('executes all 10 story close callbacks accurately', () => {
    const base = createInitialGameState('Alden', GENDER_MALE, 'act1');

    expect(runOnCloseStory(base, 'onClose_STORY_DIALOG_TUTORIAL1')).toBe(base);
    expect(runOnCloseStory(base, 'onClose_STORY_DIALOG_TUTORIAL2')).toBe(base);

    const chain = [
      ['onClose_STORY_DIALOG_ACT1_1', 'STORY_ACT1_1', 'STORY_ACT1_2'],
      ['onClose_STORY_DIALOG_ACT1_2', 'STORY_ACT1_2', 'STORY_ACT1_3'],
      ['onClose_STORY_DIALOG_ACT1_3', 'STORY_ACT1_3', 'STORY_ACT1_4'],
      ['onClose_STORY_DIALOG_ACT1_4', 'STORY_ACT1_4', 'STORY_ACT1_5'],
      ['onClose_STORY_DIALOG_ACT1_5', 'STORY_ACT1_5', 'STORY_ACT1_6'],
      ['onClose_STORY_DIALOG_ACT1_6', 'STORY_ACT1_6', null],
      ['onClose_STORY_DIALOG_ACT1_SECRET', 'STORY_ACT1_SECRET', null],
    ];

    let cur = base;
    for (const [key, completedId, nextId] of chain) {
      cur = runOnCloseStory(cur, key);
      const completed = cur.random_encounters.act1.find((e) => e.id === completedId);
      expect(completed.completed).toBe(true);
      expect(completed.weight).toBe(0);
      if (nextId) {
        expect(cur.random_encounters.act1.some((e) => e.id === nextId)).toBe(true);
      }
    }

    // Missing act table in completeStoryAndChain
    const missingTable = runOnCloseStory({ ...base, random_encounters: {} }, 'onClose_STORY_DIALOG_ACT1_1');
    expect(missingTable.random_encounters.act1).toHaveLength(1);

    // Act 8 ending returns to city when no victory summary is staged,
    // and preserves staged victory summary so RunSummaryModal opens cleanly after the story closes
    const ending = runOnCloseStory({ ...base, locationId: 'act8' }, 'onClose_STORY_DIALOG_ACT8_ENDING');
    expect(ending.locationId).toBe(CITY_ID);
    expect(ending.gauntlet).toBeNull();
    expect(ending.hero.health).toBe(416);

    const stagedAct8 = stageRunSummary(
      { ...base, locationId: 'act8', activeRun: { actId: 'act8', highestEncounter: 20, peakCombo: 25, equippedUpgradesBySlot: {} } },
      { outcome: RUN_OUTCOMES.VICTORY, enemyName: 'The Eclipse Avatar', enemyId: 'A8B2_THE_ECLIPSE_AVATAR' },
    );
    const afterStory = runOnCloseStory(stagedAct8, 'onClose_STORY_DIALOG_ACT8_ENDING');
    expect(afterStory.locationId).toBe('act8');
    expect(afterStory.lastRunSummary.outcome).toBe(RUN_OUTCOMES.VICTORY);
    expect(afterStory.lastRunSummary.reachedEncounter).toBe(20);
    expect(afterStory.lastRunSummary.totalEncounters).toBe(20);

    expect(Object.keys(ON_CLOSE_STORY_REGISTRY)).toHaveLength(10);
  });
});

describe('returnToCity & enterAct', () => {
  it('heals hero, resets gauntlet/activeRun/lastRunSummary/combo/Aegis/Tight Parry, and preserves completed stories', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'act1');
    state = runOnCloseStory(state, 'onClose_STORY_DIALOG_ACT1_1');
    state = {
      ...state,
      attack_combo: 12,
      combo_shield: true,
      shield_charge: 34,
      parry_tight_active: true,
      followup_active: true,
      disruption: { type: 'shrink' },
      active_enemy: createActiveEnemy('WILD_BOAR'),
      activeRun: { actId: 'act1', highestEncounter: 6, peakCombo: 19, equippedUpgradesBySlot: {} },
      lastRunSummary: buildRunSummary(state, { outcome: RUN_OUTCOMES.RETREAT }),
      hero: { ...state.hero, isInCombat: true, health: 42, shield: 80 },
    };

    const city = returnToCity(state);
    expect(city.locationId).toBe(CITY_ID);
    expect(city.active_enemy).toBeNull();
    expect(city.gauntlet).toBeNull();
    expect(city.activeRun).toBeNull();
    expect(city.lastRunSummary).toBeNull();
    expect(city.next_encounters).toEqual([]);
    expect(city.attack_combo).toBe(0);
    expect(city.combo_shield).toBe(false);
    expect(city.shield_charge).toBe(0);
    expect(city.parry_tight_active).toBe(false);
    expect(city.followup_active).toBe(false);
    expect(city.disruption).toBeNull();
    expect(city.hero.isInCombat).toBe(false);
    expect(city.hero.health).toBe(416);
    expect(city.hero.shield).toBe(0);
    expect(city.random_encounters.act1.find((e) => e.id === 'STORY_ACT1_1').completed).toBe(true);
    expect(city.random_encounters.act1.some((e) => e.id === 'STORY_ACT1_2')).toBe(true);

    // Calling returnToCity when already in city keeps random_encounters reference
    const alreadyCity = returnToCity(city);
    expect(alreadyCity.random_encounters).toBe(city.random_encounters);
  });

  it('enters an act with dynamic 10/15/20 gauntlet, normalizes none->Fire, preserves Ice, and clamps shield', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'city');
    state = {
      ...state,
      parry_tight_active: true,
      lastRunSummary: { outcome: RUN_OUTCOMES.RETREAT },
      hero: { ...state.hero, current_enchantment: ID_NONE, shield: 999 },
    };
    const entered = enterAct(state, 'act2');
    expect(entered.locationId).toBe('act2');
    expect(entered.parry_tight_active).toBe(false);
    expect(entered.gauntlet).toEqual({ actId: 'act2', step: 0, total: 15 });
    expect(entered.activeRun).toEqual({
      actId: 'act2',
      highestEncounter: 0,
      peakCombo: 0,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 1,
    });
    expect(entered.lastRunSummary).toBeNull();
    expect(entered.hero.current_enchantment).toBe(ID_FIRE);
    expect(entered.hero.shield).toBe(270);
    expect(entered.hero.isInCombat).toBe(false);

    // Preserves chosen combat element (Ice) when entering Act 8 (20 encounters)
    const enteredAct8 = enterAct({ ...state, hero: { ...state.hero, current_enchantment: ID_ICE } }, 'act8');
    expect(enteredAct8.gauntlet).toEqual({ actId: 'act8', step: 0, total: 20 });
    expect(enteredAct8.hero.current_enchantment).toBe(ID_ICE);

    // Unknown act falls back gracefully to default total (10)
    const unknown = enterAct(state, 'act99');
    expect(unknown.gauntlet).toEqual({ actId: 'act99', step: 0, total: GAUNTLET_TOTAL_ENCOUNTERS });
    expect(unknown.activeRun).toEqual({
      actId: 'act99',
      highestEncounter: 0,
      peakCombo: 0,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 1,
    });
    expect(unknown.random_encounters.act99).toEqual([]);
  });
});

describe('Unified Run Summary & Run Tracking', () => {
  it('identifies Act Boss enemy IDs accurately across all 8 acts', () => {
    for (const meta of Object.values(ACT_GAUNTLET_META)) {
      expect(isActBossEnemy(meta.bossEnemyId)).toBe(true);
      expect(isActBossEnemy(meta.miniBossEnemyId)).toBe(false);
    }
    expect(isActBossEnemy('WILD_BOAR')).toBe(false);
    expect(isActBossEnemy(null)).toBe(false);
  });

  it('tracks highestEncounter (capped at dynamic Act total) and monotonic peakCombo across a run', () => {
    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act1');
    expect(state.activeRun.highestEncounter).toBe(0);
    expect(state.activeRun.peakCombo).toBe(0);

    state = syncActiveRun(state, { encounterStep: 3, combo: 14 });
    expect(state.activeRun.highestEncounter).toBe(3);
    expect(state.activeRun.peakCombo).toBe(14);

    // Lower encounter or combo never reduces recorded highs
    state = syncActiveRun(state, { encounterStep: 2, combo: 0 });
    expect(state.activeRun.highestEncounter).toBe(3);
    expect(state.activeRun.peakCombo).toBe(14);

    // Encounter clamps at Act 1 total (10)
    state = syncActiveRun(state, { encounterStep: 15, combo: 31 });
    expect(state.activeRun.highestEncounter).toBe(10);
    expect(state.activeRun.peakCombo).toBe(31);

    // Act 8 clamps at 20
    let act8State = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act8');
    act8State = syncActiveRun(act8State, { encounterStep: 18, combo: 12 });
    expect(act8State.activeRun.highestEncounter).toBe(18);
    act8State = syncActiveRun(act8State, { encounterStep: 25, combo: 12 });
    expect(act8State.activeRun.highestEncounter).toBe(20);

    // Handles legacy state without activeRun (defaults levelupRerollsLeft safely to 0) and no-ops in City
    const legacy = syncActiveRun(
      { ...createInitialGameState('Alden', GENDER_MALE, 'act2'), activeRun: null, gauntlet: { actId: 'act2', step: 4, total: 15 }, attack_combo: 9 },
    );
    expect(legacy.activeRun).toEqual({
      actId: 'act2',
      highestEncounter: 4,
      peakCombo: 9,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 0,
    });

    const inCity = createInitialGameState('Alden', GENDER_MALE, 'city');
    expect(syncActiveRun(inCity, { encounterStep: 2, combo: 5 })).toBe(inCity);
  });

  it('records only the latest equipped upgrade per slot, ignores invalid/kept items, and updates staged summaries', () => {
    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act3');

    const uncommonSword = {
      itemType: 'Sword',
      itemRarity: 'uncommon',
      subRarity: 'low',
      statDescriptions: ['Attack 16 [10–20]', 'Bonus Damage 3% [2%–5%]'],
      affixes: [{ id: 'PERFECT_SHIELD', value: 15, label: 'Perfect Strikes restore 15 Shield' }],
    };
    const epicSword = {
      itemType: 'Sword',
      itemRarity: 'epic',
      subRarity: 'high',
      statDescriptions: ['Attack 54 [40–60]'],
      affixes: [
        { id: 'PERFECT_SHIELD', value: 30, label: 'Perfect Strikes restore 30 Shield' },
        { id: 'PARRY_BURN', value: 4, label: 'Parrying applies Burn for 4s' },
      ],
    };
    const rareHelm = {
      itemType: 'Helm',
      itemRarity: 'rare',
      subRarity: 'high',
      statDescriptions: ['Damage Reduction 9% [5%–10%]'],
      affixes: [],
    };

    // Equip first sword -> recorded under sword
    state = recordRunEquippedUpgrade(state, uncommonSword);
    expect(state.activeRun.equippedUpgradesBySlot.sword).toEqual({
      slot: 'sword',
      itemType: 'Sword',
      rarity: 'uncommon',
      rarityLabel: 'Uncommon',
      subRarity: 'low',
      label: 'Uncommon Sword',
      affixCount: 1,
      summaryTags: ['Attack 16', '1 Affix'],
    });

    // Equip second sword -> overwrites sword slot (only latest kept)
    state = recordRunEquippedUpgrade(state, epicSword);
    expect(Object.keys(state.activeRun.equippedUpgradesBySlot)).toEqual(['sword']);
    expect(state.activeRun.equippedUpgradesBySlot.sword).toMatchObject({
      slot: 'sword',
      rarity: 'epic',
      label: 'Epic Sword',
      affixCount: 2,
      summaryTags: ['Attack 54', '2 Affixes'],
    });

    // Equip helm -> recorded under helm; declining a drop ("Keep") does not call recordRunEquippedUpgrade
    state = recordRunEquippedUpgrade(state, rareHelm);
    expect(Object.keys(state.activeRun.equippedUpgradesBySlot).sort()).toEqual(['helm', 'sword']);

    // Invalid item or City state no-ops safely
    expect(createEquippedUpgradeSnapshot({ itemType: 'Unknown' })).toBeNull();
    expect(recordRunEquippedUpgrade(state, { itemType: 'Unknown' })).toBe(state);
    const cityState = createInitialGameState('Alden', GENDER_MALE, 'city');
    expect(recordRunEquippedUpgrade(cityState, rareHelm)).toBe(cityState);

    // Equipping Act Boss loot after victory summary is staged refreshes summary.equippedUpgrades
    const stagedVictory = stageRunSummary(state, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Bound Monk',
      enemyId: 'A3B2_THE_BOUND_MONK',
    });
    const bossBoots = {
      itemType: 'Boots',
      itemRarity: 'legendary',
      subRarity: 'high',
      statDescriptions: ['Parry Agility 21% [13%–24%]'],
      affixes: [{ id: 'PARRY_STAGGER', value: 480, label: 'Parrying staggers enemy by +480ms' }],
    };
    const withBossLoot = recordRunEquippedUpgrade(stagedVictory, bossBoots);
    expect(withBossLoot.lastRunSummary.equippedUpgrades.map((u) => u.slot)).toEqual(['helm', 'sword', 'boots']);
    expect(withBossLoot.lastRunSummary.equippedUpgrades[2].label).toBe('Legendary Boots');

    // Legacy state without activeRun still records cleanly during an Act
    const legacyNoRun = recordRunEquippedUpgrade(
      { ...createInitialGameState('Alden', GENDER_MALE, 'act1'), activeRun: null },
      { itemType: 'Ring', itemRarity: 'unknownRarity' },
    );
    expect(legacyNoRun.activeRun.equippedUpgradesBySlot.ring).toMatchObject({
      slot: 'ring',
      rarity: 'unknownRarity',
      rarityLabel: 'Common',
      affixCount: 0,
      summaryTags: [],
    });
  });

  it('builds unified Run Summaries cleanly for victory, defeat, and retreat with dynamic 10/15/20 totals', () => {
    let state = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act2');
    state = syncActiveRun(state, { encounterStep: 6, combo: 24 });
    state = recordRunEquippedUpgrade(state, {
      itemType: 'Boots',
      itemRarity: 'rare',
      subRarity: 'low',
      statDescriptions: ['Parry Agility 5% [4%–7%]'],
      affixes: [],
    });
    state = recordRunEquippedUpgrade(state, {
      itemType: 'Helm',
      itemRarity: 'epic',
      subRarity: 'high',
      statDescriptions: ['Damage Reduction 16% [9%–20%]'],
      affixes: [{ id: 'PERFECT_HEAL', value: 22, label: 'Perfect Strikes restore 22 HP' }],
    });

    // 1. Victory on Act 2 always reports reachedEncounter = 15/15 and causeOfDeath = null
    const victory = buildRunSummary(state, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Ashbinder Priestess',
      enemyId: 'A2B2_THE_ASHBINDER_PRIESTESS',
      causeOfDeath: CAUSE_OF_DEATH.ENEMY_STRIKE, // ignored on victory
    });
    expect(victory).toEqual({
      outcome: RUN_OUTCOMES.VICTORY,
      actId: 'act2',
      actNumber: 2,
      actName: 'Act 2: The Crimson Dunes',
      actShortName: 'The Crimson Dunes',
      reachedEncounter: 15,
      totalEncounters: 15,
      encounterContext: 'Act 2 · Encounter 15/15',
      peakCombo: 24,
      enemyName: 'The Ashbinder Priestess',
      enemyId: 'A2B2_THE_ASHBINDER_PRIESTESS',
      causeOfDeath: null,
      equippedUpgrades: [
        expect.objectContaining({ slot: 'helm', label: 'Epic Helm' }),
        expect.objectContaining({ slot: 'boots', label: 'Rare Boots' }),
      ],
    });
    expect('levelsGained' in victory).toBe(false);
    expect('xpGained' in victory).toBe(false);

    // 2. Defeat records structured causeOfDeath (with Enemy Strike fallback) and dynamic totalEncounters
    const defeat = buildRunSummary(state, {
      outcome: RUN_OUTCOMES.DEFEAT,
      enemyName: 'Dune Wraith',
      enemyId: 'DUNE_WRAITH',
      causeOfDeath: CAUSE_OF_DEATH.MISSED_TIGHT_PARRY,
    });
    expect(defeat.outcome).toBe(RUN_OUTCOMES.DEFEAT);
    expect(defeat.reachedEncounter).toBe(6);
    expect(defeat.totalEncounters).toBe(15);
    expect(defeat.encounterContext).toBe('Act 2 · Encounter 6/15');
    expect(defeat.causeOfDeath).toBe(CAUSE_OF_DEATH.MISSED_TIGHT_PARRY);
    expect(defeat.enemyName).toBe('Dune Wraith');
    expect(defeat.enemyId).toBe('DUNE_WRAITH');

    const fallbackDefeat = buildRunSummary(state, { outcome: RUN_OUTCOMES.DEFEAT });
    expect(fallbackDefeat.causeOfDeath).toBe(CAUSE_OF_DEATH.ENEMY_STRIKE);

    // 3. Retreat uses shared retreatWithRunSummary staging helper
    const retreated = retreatWithRunSummary({
      ...state,
      parry_tight_active: true,
      followup_active: true,
      disruption: { type: 'shrink' },
      hero: { ...state.hero, isInCombat: true },
    });
    expect(retreated.hero.isInCombat).toBe(false);
    expect(retreated.parry_tight_active).toBe(false);
    expect(retreated.followup_active).toBe(false);
    expect(retreated.disruption).toBeNull();
    expect(retreated.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.RETREAT,
      actId: 'act2',
      reachedEncounter: 6,
      totalEncounters: 15,
      peakCombo: 24,
      causeOfDeath: null,
      enemyName: null,
      enemyId: null,
    });

    // 4. Act 8 victory reports 20/20
    const act8State = enterAct(createInitialGameState('Alden', GENDER_MALE, 'city'), 'act8');
    const act8Victory = buildRunSummary(act8State, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: 'The Eclipse Avatar',
      enemyId: 'A8B2_THE_ECLIPSE_AVATAR',
    });
    expect(act8Victory.reachedEncounter).toBe(20);
    expect(act8Victory.totalEncounters).toBe(20);
    expect(act8Victory.encounterContext).toBe('Act 8 · Encounter 20/20');

    // Edge fallback when called on empty/unknown act state
    const minimal = buildRunSummary({});
    expect(minimal.outcome).toBe(RUN_OUTCOMES.RETREAT);
    expect(minimal.actId).toBe('act1');
    expect(minimal.reachedEncounter).toBe(1);
    expect(minimal.totalEncounters).toBe(10);
    expect(minimal.equippedUpgrades).toEqual([]);
  });

  it('classifies all enemy-strike causes of death accurately', () => {
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: true, wasTightParry: true }))
      .toBe(CAUSE_OF_DEATH.UNPARRIED_HEAVY_SLAM);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: true, wasTightParry: false }))
      .toBe(CAUSE_OF_DEATH.UNPARRIED_HEAVY_SLAM);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: false, wasTightParry: true }))
      .toBe(CAUSE_OF_DEATH.MISSED_TIGHT_PARRY);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: false, wasTightParry: false }))
      .toBe(CAUSE_OF_DEATH.MISSED_NORMAL_PARRY);
    expect(classifyEnemyStrikeCauseOfDeath({ isHeavySwing: false, isParryable: false }))
      .toBe(CAUSE_OF_DEATH.ENEMY_STRIKE);
    expect(classifyEnemyStrikeCauseOfDeath()).toBe(CAUSE_OF_DEATH.ENEMY_STRIKE);
  });
});
