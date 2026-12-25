import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  GENDER_MALE,
  MAX_LEVEL,
  MIN_ENEMY_ATTACK_SPEED,
  OPTIONS_PER_LEVELUP,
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
import { ENEMIES } from '@/data/enemies.js';
import { ARCHETYPE_ARMORED, ARCHETYPE_FLURRY, ENEMY_ARCHETYPE_TIMING } from '@/data/enemyArchetypes.js';
import { ACT_ENCOUNTERS, ACT_GAUNTLET_META, GAUNTLET_TOTAL_ENCOUNTERS } from '@/data/encounters.js';
import { CITY_ID } from '@/data/locations.js';
import { createInitialGameState } from '@/engine/gameStateFactory.js';
import {
  ON_CLOSE_STORY_REGISTRY,
  RUN_AFTER_ENEMY_REGISTRY,
  UPGRADE_POOL,
  applyStatUpgrade,
  awardExperience,
  calculateXpToLevelUp,
  createActiveEnemy,
  enterAct,
  mergeEncounterLists,
  pickWeightedEncounter,
  refundStatUpgrade,
  resolveNextGauntletEncounter,
  returnToCity,
  rollLevelUpChoices,
  runAfterEnemy,
  runOnCloseStory,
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

  it('returns OPTIONS_PER_LEVELUP distinct choices by default and respects custom count', () => {
    Math.random.mockReturnValue(0.2);
    const { hero } = createInitialGameState('Alden', GENDER_MALE);

    const choices = rollLevelUpChoices(hero);
    expect(choices).toHaveLength(OPTIONS_PER_LEVELUP);
    expect(new Set(choices.map((c) => c.key)).size).toBe(OPTIONS_PER_LEVELUP);

    const allChoices = rollLevelUpChoices(hero, UPGRADE_POOL.length);
    expect(allChoices).toHaveLength(UPGRADE_POOL.length);
  });

  it('filters out maxed upgrades and returns empty array when all are maxed', () => {
    Math.random.mockReturnValue(0);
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

    // Spend unspent point on Max Health -> adds +50 HP
    const upHp = applyStatUpgrade(upDmg, UPGRADE_MAX_HEALTH, true);
    expect(upHp.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(1);
    expect(upHp.unspent_points).toBe(1);
    expect(upHp.health).toBe(250);

    // Spend unspent point on Attack Speed -> reduces attack_cooldown
    const upAspd = applyStatUpgrade(upHp, UPGRADE_ATTACK_SPEED, true);
    expect(upAspd.upgradeCounts[UPGRADE_ATTACK_SPEED]).toBe(1);
    expect(upAspd.unspent_points).toBe(0);
    expect(upAspd.attack_cooldown).toBe(1740);

    // Attempting to spend with 0 unspent_points is a no-op
    expect(applyStatUpgrade(upAspd, UPGRADE_DAMAGE, true)).toBe(upAspd);

    // Attempting to exceed UPGRADE_LIMITS is a no-op
    const maxedEvade = {
      ...hero,
      unspent_points: 5,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_EVADE_CHANCE]: UPGRADE_LIMITS[UPGRADE_EVADE_CHANCE] },
    };
    expect(applyStatUpgrade(maxedEvade, UPGRADE_EVADE_CHANCE, true)).toBe(maxedEvade);
  });

  it('refunds upgrades, increments unspent_points, clamps HP down, and no-ops at 0', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    expect(refundStatUpgrade(hero, UPGRADE_DAMAGE)).toBe(hero);

    const upgraded = applyStatUpgrade(hero, UPGRADE_MAX_HEALTH, false);
    expect(upgraded.health).toBe(310);

    const refunded = refundStatUpgrade(upgraded, UPGRADE_MAX_HEALTH);
    expect(refunded.upgradeCounts[UPGRADE_MAX_HEALTH]).toBe(0);
    expect(refunded.unspent_points).toBe(1);
    expect(refunded.health).toBe(260);
  });
});

describe('awardExperience', () => {
  it('adds XP without leveling up when below threshold', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const res = awardExperience(hero, 40);
    expect(res.levelsGained).toBe(0);
    expect(res.hero.level).toBe(1);
    expect(res.hero.xp).toBe(40);
    expect(res.hero.health).toBe(260);
  });

  it('levels up once and grants +20% Max HP second-wind clamped to health_full', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const hurtHero = { ...hero, health: 100 };

    const res = awardExperience(hurtHero, 120);
    expect(res.levelsGained).toBe(1);
    expect(res.hero.level).toBe(2);
    expect(res.hero.xp).toBe(20);
    expect(res.hero.xp_to_levelup).toBe(calculateXpToLevelUp(2));
    expect(res.hero.health).toBe(100 + Math.round(260 * 0.2));
  });

  it('handles multi-level-up and clamps XP at MAX_LEVEL', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const hurtHero = { ...hero, health: 50 };

    const multi = awardExperience(hurtHero, 100 + calculateXpToLevelUp(2) + 10);
    expect(multi.levelsGained).toBe(2);
    expect(multi.hero.level).toBe(3);
    expect(multi.hero.xp).toBe(10);
    expect(multi.hero.health).toBe(50 + Math.round(260 * 0.4));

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
    expect(spawned.status).toEqual({ slowed: 0 });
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
      Math.max(12, Math.round(boar.health * ENEMY_ARCHETYPE_TIMING.ARMOR_SHIELD_HP_RATIO)),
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

  it('initializes missing or mismatched gauntlet and serves Mini-Boss (5) and Act Boss (10)', () => {
    const state = {
      ...createInitialGameState('Alden', GENDER_MALE, 'act1'),
      next_encounters: [],
      gauntlet: { actId: 'act2', step: 8, total: 10 },
    };
    Math.random.mockReturnValue(0.0);

    const step1 = resolveNextGauntletEncounter(state);
    expect(step1.nextGauntlet).toEqual({ actId: 'act1', step: 1, total: GAUNTLET_TOTAL_ENCOUNTERS });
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

    // Step 5 -> Mini-Boss
    const miniBoss = resolveNextGauntletEncounter({
      ...state,
      gauntlet: { actId: 'act1', step: 4, total: 10 },
    });
    expect(miniBoss.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act1.miniBossEnemyId,
      enemyId: ACT_GAUNTLET_META.act1.miniBossEnemyId,
      isMiniBoss: true,
    });
    expect(miniBoss.nextGauntlet.step).toBe(5);

    // Step 10 -> Act Boss
    const boss = resolveNextGauntletEncounter({
      ...state,
      gauntlet: { actId: 'act1', step: 9, total: 10 },
    });
    expect(boss.encounter).toEqual({
      category: 'combat',
      id: ACT_GAUNTLET_META.act1.bossEnemyId,
      enemyId: ACT_GAUNTLET_META.act1.bossEnemyId,
      isActBoss: true,
    });
    expect(boss.nextGauntlet.step).toBe(10);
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
      expect(next.locationId).toBe(nextActId);
      expect(next.gauntlet).toEqual({ actId: nextActId, step: 0, total: GAUNTLET_TOTAL_ENCOUNTERS });
      expect(next.random_encounters[actId].find((e) => e.id === bossId).weight).toBe(0);
    }

    // completeActBoss with missing current table
    const bossMissing = runAfterEnemy(
      { ...base, random_encounters: {} },
      'runAfterEnemyA1B2TheCultInfiltrator',
    );
    expect(bossMissing.locationId).toBe('act2');
    expect(bossMissing.random_encounters.act1).toEqual([]);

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

    // Act 8 ending returns to city
    const ending = runOnCloseStory({ ...base, locationId: 'act8' }, 'onClose_STORY_DIALOG_ACT8_ENDING');
    expect(ending.locationId).toBe(CITY_ID);
    expect(ending.gauntlet).toBeNull();
    expect(ending.hero.health).toBe(260);

    expect(Object.keys(ON_CLOSE_STORY_REGISTRY)).toHaveLength(10);
  });
});

describe('returnToCity & enterAct', () => {
  it('heals hero, resets gauntlet/combo/Aegis/Tight Parry, and preserves completed stories when returning from an Act', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'act1');
    state = runOnCloseStory(state, 'onClose_STORY_DIALOG_ACT1_1');
    state = {
      ...state,
      attack_combo: 12,
      combo_shield: true,
      shield_charge: 64,
      parry_tight_active: true,
      followup_active: true,
      disruption: { type: 'shrink' },
      active_enemy: createActiveEnemy('WILD_BOAR'),
      hero: { ...state.hero, isInCombat: true, health: 42, shield: 80 },
    };

    const city = returnToCity(state);
    expect(city.locationId).toBe(CITY_ID);
    expect(city.active_enemy).toBeNull();
    expect(city.gauntlet).toBeNull();
    expect(city.next_encounters).toEqual([]);
    expect(city.attack_combo).toBe(0);
    expect(city.combo_shield).toBe(false);
    expect(city.shield_charge).toBe(0);
    expect(city.parry_tight_active).toBe(false);
    expect(city.followup_active).toBe(false);
    expect(city.disruption).toBeNull();
    expect(city.hero.isInCombat).toBe(false);
    expect(city.hero.health).toBe(260);
    expect(city.hero.shield).toBe(0);
    expect(city.random_encounters.act1.find((e) => e.id === 'STORY_ACT1_1').completed).toBe(true);
    expect(city.random_encounters.act1.some((e) => e.id === 'STORY_ACT1_2')).toBe(true);

    // Calling returnToCity when already in city keeps random_encounters reference
    const alreadyCity = returnToCity(city);
    expect(alreadyCity.random_encounters).toBe(city.random_encounters);
  });

  it('enters an act with fresh gauntlet, resets parry_tight_active, preserves completed stories, and clamps shield', () => {
    let state = createInitialGameState('Alden', GENDER_MALE, 'city');
    state = {
      ...state,
      parry_tight_active: true,
      hero: { ...state.hero, shield: 999 },
    };
    const entered = enterAct(state, 'act2');
    expect(entered.locationId).toBe('act2');
    expect(entered.parry_tight_active).toBe(false);
    expect(entered.gauntlet).toEqual({ actId: 'act2', step: 0, total: GAUNTLET_TOTAL_ENCOUNTERS });
    expect(entered.hero.shield).toBe(169);
    expect(entered.hero.isInCombat).toBe(false);

    // Unknown act falls back gracefully
    const unknown = enterAct(state, 'act99');
    expect(unknown.gauntlet).toEqual({ actId: 'act99', step: 0, total: GAUNTLET_TOTAL_ENCOUNTERS });
    expect(unknown.random_encounters.act99).toEqual([]);
  });
});
