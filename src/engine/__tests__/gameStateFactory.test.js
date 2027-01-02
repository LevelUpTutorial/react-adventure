import { describe, it, expect } from 'vitest';
import {
  DEFAULT_NAME,
  GENDER_FEMALE,
  GENDER_MALE,
  MAX_DAMAGE_REDUCTION,
  MAX_EVADE_CHANCE,
  MAX_HEALTH_INCREMENT,
  MIN_ATTACK_SPEED,
  SAVE_COMPATIBILITY,
  TIMING,
  UPGRADE_ATTACK_SPEED,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_DAMAGE,
  UPGRADE_EVADE_CHANCE,
  UPGRADE_MAX_HEALTH,
  XP_TO_LEVEL2,
} from '@/data/constants.js';
import { DEFAULT_ENCHANTMENT, ID_FIRE, ID_ICE, ID_LIGHTNING, ID_NONE } from '@/data/enchantments.js';
import {
  AFFIX_COMBO_LIGHTNING,
  AFFIX_PARRY_BURN,
  AFFIX_PARRY_CHILL,
  AFFIX_PARRY_RIPOSTE,
  AFFIX_PARRY_STAGGER,
  AFFIX_PARRY_STATIC,
  AFFIX_PERFECT_HEAL,
  AFFIX_PERFECT_SHIELD,
  AFFIX_SHIELD_BREAK_COMBO,
  AFFIX_SKILL_REFUND,
} from '@/data/affixes.js';
import { ACT_ENCOUNTERS, getActGauntletMeta } from '@/data/encounters.js';
import { computeHeroStats, createActiveRun, createInitialGameState } from '@/engine/gameStateFactory.js';

describe('createInitialGameState', () => {
  it('creates default male Vanguard state starting in act1 with Fire enchantment and 1.6x HP', () => {
    const state = createInitialGameState();

    expect(state.compatability).toBe(SAVE_COMPATIBILITY);
    expect(state.locationId).toBe('act1');
    expect(state.acts_progression).toBe(1);
    expect(state.playtime).toBe(0);
    expect(state.attack_combo).toBe(0);
    expect(state.best_combo).toBe(0);
    expect('combo_shield' in state).toBe(false);
    expect('shield_charge' in state).toBe(false);
    expect(state.parry_tight_active).toBe(false);
    expect(state.timing_center).toBe(TIMING.DEFAULT_CENTER_RATIO);
    expect(state.followup_active).toBe(false);
    expect(state.disruption).toBeNull();
    expect(state.gauntlet).toEqual({ actId: 'act1', step: 0, total: 10 });
    expect(state.activeRun).toEqual({
      actId: 'act1',
      highestEncounter: 0,
      peakCombo: 0,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 1,
      mode: 'story',
      heat: 0,
      modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
      respecEarnedThisRun: false,
    });
    expect(state.lastRunSummary).toBeNull();
    expect(state.normalEssence).toBe(0);
    expect(state.legendaryEssence).toBe(0);
    expect(state.respecPoints).toBe(0);
    expect(state.hasSeenAct8Ending).toBe(false);
    expect(state.savedModifierPreset).toEqual({
      enemyTempo: 0,
      enemyVitality: 0,
      precisionTrial: 0,
      enemyPower: 0,
    });
    expect(state.challenges.bestComboValid).toBe(0);
    expect(Object.keys(state.challenges.acts)).toHaveLength(8);
    expect(state.challenges.acts.act1).toEqual({ storyCleared: false, maxHeatCleared: 0 });
    expect(state.pity).toEqual({ item: 0, legendary: 0 });
    expect(state.active_enemy).toBeNull();

    expect(state.hero.name).toBe(DEFAULT_NAME);
    expect(state.hero.gender).toBe(GENDER_MALE);
    expect(state.hero.level).toBe(1);
    expect(state.hero.xp).toBe(0);
    expect(state.hero.xp_to_levelup).toBe(XP_TO_LEVEL2);
    expect(state.hero.health).toBe(416);
    expect(state.hero.shield).toBe(0);
    expect(state.hero.attack_cooldown).toBe(1540);
    expect(state.hero.current_enchantment).toBe(DEFAULT_ENCHANTMENT);
    expect(state.hero.current_enchantment).toBe(ID_FIRE);
    expect(state.hero.isInCombat).toBe(false);
    expect(state.hero.unspent_points).toBe(0);

    expect(state.hero.helm.itemType).toBe('Helm');
    expect(state.hero.armor.itemType).toBe('Armor');
    expect(state.hero.boots.itemType).toBe('Boots');
    expect(state.hero.amulet.itemType).toBe('Amulet');
    expect(state.hero.ring.itemType).toBe('Ring');
    expect(state.hero.sword.itemType).toBe('Sword');

    expect(state.next_encounters.map((e) => e.id)).toEqual([
      'TUTORIAL_1',
      'WILD_BOAR',
      'TUTORIAL_2',
      'PLAGUE_CROW',
    ]);
  });

  it('creates female Duelist state and respects custom hero name and city start', () => {
    const state = createInitialGameState('Lyra', GENDER_FEMALE, 'city');

    expect(state.hero.name).toBe('Lyra');
    expect(state.hero.gender).toBe(GENDER_FEMALE);
    expect(state.hero.health).toBe(277);
    expect(state.hero.attack_cooldown).toBe(1260);
    expect(state.hero.current_enchantment).toBe(ID_FIRE);
    expect(state.locationId).toBe('city');
    expect(state.gauntlet).toBeNull();
    expect(state.activeRun).toBeNull();
    expect(state.lastRunSummary).toBeNull();
  });

  it('falls back to DEFAULT_NAME when heroName is empty and sets dynamic 10/15/20/25/30 gauntlet totals', () => {
    const act3 = createInitialGameState('', GENDER_MALE, 'act3');
    expect(act3.hero.name).toBe(DEFAULT_NAME);
    expect(act3.locationId).toBe('act3');
    expect(act3.gauntlet).toEqual({ actId: 'act3', step: 0, total: 15 });
    expect(act3.activeRun).toEqual({
      actId: 'act3',
      highestEncounter: 0,
      peakCombo: 0,
      equippedUpgradesBySlot: {},
      levelupRerollsLeft: 1,
      mode: 'story',
      heat: 0,
      modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
      respecEarnedThisRun: false,
    });

    const act4 = createInitialGameState('Alden', GENDER_MALE, 'act4');
    expect(act4.gauntlet).toEqual({ actId: 'act4', step: 0, total: 20 });

    const act6 = createInitialGameState('Alden', GENDER_MALE, 'act6');
    expect(act6.gauntlet).toEqual({ actId: 'act6', step: 0, total: 25 });

    const act8 = createInitialGameState('Alden', GENDER_MALE, 'act8');
    expect(act8.gauntlet).toEqual({ actId: 'act8', step: 0, total: 30 });

    expect(createActiveRun('city')).toBeNull();
    expect(createActiveRun(null)).toBeNull();
    expect(createActiveRun('act1', 35).highestEncounter).toBe(getActGauntletMeta('act1').total);
    expect(createActiveRun('act2', 35).highestEncounter).toBe(15);
    expect(createActiveRun('act4', 35).highestEncounter).toBe(20);
    expect(createActiveRun('act6', 35).highestEncounter).toBe(25);
    expect(createActiveRun('act8', 35).highestEncounter).toBe(30);
    expect(createActiveRun('act2', -3).highestEncounter).toBe(0);
    expect(createActiveRun('act2', 0, { levelupRerollsLeft: 0 }).levelupRerollsLeft).toBe(0);
    expect(createActiveRun('act2', 0, { levelupRerollsLeft: -5 }).levelupRerollsLeft).toBe(0);
    expect(createActiveRun('act2', 0, { levelupRerollsLeft: Number.NaN }).levelupRerollsLeft).toBe(0);
  });

  it('deep-clones random_encounters so mutating state never mutates static ACT_ENCOUNTERS', () => {
    const state = createInitialGameState();

    expect(Object.keys(state.random_encounters)).toEqual(Object.keys(ACT_ENCOUNTERS));
    expect(state.random_encounters.act1).not.toBe(ACT_ENCOUNTERS.act1.phase1);
    expect(state.random_encounters.act1[0]).not.toBe(ACT_ENCOUNTERS.act1.phase1[0]);

    state.random_encounters.act1[0].weight = 999;
    expect(ACT_ENCOUNTERS.act1.phase1[0].weight).toBe(50);
  });

  it('defaults gameMode to softcore, supports hardcore, and normalizes unknown modes safely', () => {
    const defaultState = createInitialGameState('Alden', GENDER_MALE);
    expect(defaultState.gameMode).toBe('softcore');

    const hcState = createInitialGameState('Grim', GENDER_FEMALE, 'act1', 'hardcore');
    expect(hcState.gameMode).toBe('hardcore');
    expect(hcState.hero.gender).toBe(GENDER_FEMALE);

    const invalidState = createInitialGameState('Alden', GENDER_MALE, 'city', 'invalid-mode');
    expect(invalidState.gameMode).toBe('softcore');
  });
});

describe('computeHeroStats', () => {
  it('computes base Vanguard stats accurately with tightened timing and 1.6x HP', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const stats = computeHeroStats(hero);

    expect(stats).toEqual({
      mechanicId: 'heavy_charge',
      archetypeTitle: 'Vanguard',
      roleTag: 'Breaker',
      attack: 5,
      health_full: 416,
      shield_max: 270,
      parry_shield_gain: 60, // 18 + round(416 * 0.10)
      crit_chance: 26,
      crit_overflow: 0,
      crit_overflow_damage: 0,
      crit_damage: 175,
      evade_chance: 10,
      parry_window_ms: 265,
      attack_speed: 1540,
      good_zone_mult: 1,
      damage_reduction: 0,
      bonus_damage: 0,
      reflect_damage: 0,
      affixTotals: {
        perfectShield: 0,
        parryBurnSec: 0,
        parryChillSec: 0,
        parryStaticStacks: 0,
        comboLightningPct: 0,
        shieldBreakCombo: 0,
        perfectHeal: 0,
        parryRipostePct: 0,
        skillRefund: 0,
        parryStaggerMs: 0,
      },
    });

    expect(computeHeroStats({ ...hero, current_enchantment: ID_LIGHTNING }).good_zone_mult).toBe(1.05);
    expect(computeHeroStats({ ...hero, current_enchantment: ID_ICE }).good_zone_mult).toBe(1);
  });

  it('computes base Duelist stats accurately with early-game cushion (+5% HP and 230ms Parry)', () => {
    const { hero } = createInitialGameState('Lyra', GENDER_FEMALE);
    const stats = computeHeroStats(hero);

    expect(stats.mechanicId).toBe('double_beat');
    expect(stats.archetypeTitle).toBe('Duelist');
    expect(stats.roleTag).toBe('Striker');
    expect(stats.health_full).toBe(277);
    expect(stats.shield_max).toBe(180); // round(277 * 0.65)
    expect(stats.parry_shield_gain).toBe(0);
    expect(stats.crit_chance).toBe(22);
    expect(stats.crit_overflow).toBe(0);
    expect(stats.crit_overflow_damage).toBe(0);
    expect(stats.crit_damage).toBe(140);
    expect(stats.evade_chance).toBe(12);
    expect(stats.parry_window_ms).toBe(230);
    expect(stats.attack_speed).toBe(1260);
  });

  it('falls back to default archetype when gender is unknown and handles missing upgradeCounts/slots', () => {
    const stats = computeHeroStats({ gender: 'unknown', current_enchantment: ID_NONE });

    expect(stats.archetypeTitle).toBe('Vanguard');
    expect(stats.mechanicId).toBe('heavy_charge');
    expect(stats.attack).toBe(5);
    expect(stats.health_full).toBe(416);
    expect(stats.damage_reduction).toBe(0);
    expect(stats.bonus_damage).toBe(0);
    expect(stats.evade_chance).toBe(10);
    expect(stats.parry_window_ms).toBe(265);
  });

  it('combines all 6 upgrades, all 6 gear slots, reworked Fire (no crit/reflect crutch), and affixes', () => {
    const hero = {
      gender: GENDER_MALE,
      current_enchantment: ID_FIRE,
      upgradeCounts: {
        [UPGRADE_DAMAGE]: 4,
        [UPGRADE_MAX_HEALTH]: 2,
        [UPGRADE_CRIT_CHANCE]: 5,
        [UPGRADE_CRIT_DAMAGE]: 3,
        [UPGRADE_EVADE_CHANCE]: 4,
        [UPGRADE_ATTACK_SPEED]: 5,
      },
      helm: {
        itemStats: { damage_reduction: 10 },
        affixes: [
          { id: AFFIX_PERFECT_SHIELD, value: 20 },
          { id: AFFIX_PARRY_CHILL, value: 5 },
        ],
      },
      armor: {
        itemStats: { damage_reduction: 25 },
        affixes: [{ id: AFFIX_PARRY_BURN, value: 4 }],
      },
      boots: {
        itemStats: { evade_chance: 6 },
        affixes: [
          { id: AFFIX_PARRY_STAGGER, value: 300 },
          { id: AFFIX_PARRY_STATIC, value: 1 },
        ],
      },
      amulet: {
        itemStats: { bonus_damage: 8, damage_reduction: 5 },
        affixes: [{ id: AFFIX_PERFECT_HEAL, value: 14 }],
      },
      ring: {
        itemStats: { crit_chance: 4, crit_damage: 15 },
        affixes: [
          { id: AFFIX_PARRY_RIPOSTE, value: 35 },
          { id: AFFIX_SKILL_REFUND, value: 2 },
        ],
      },
      sword: {
        itemStats: { attack: 35, bonus_damage: 12, attack_speed: 100 },
        affixes: [
          { id: AFFIX_COMBO_LIGHTNING, value: 85 },
          { id: AFFIX_SHIELD_BREAK_COMBO, value: 5 },
        ],
      },
    };

    const stats = computeHeroStats(hero);
    const expectedHp = 416 + 2 * MAX_HEALTH_INCREMENT; // 416 + 160 = 576
    expect(stats.attack).toBe(60); // 5 + 20 + 35
    expect(stats.health_full).toBe(expectedHp);
    expect(stats.shield_max).toBe(Math.round(expectedHp * 0.65)); // 374
    expect(stats.parry_shield_gain).toBe(18 + Math.round(expectedHp * 0.1)); // 76
    expect(stats.crit_chance).toBe(40); // 26 + 10 + 4
    expect(stats.crit_overflow).toBe(0);
    expect(stats.crit_damage).toBe(220); // 175 + 30 + 15 (Fire no longer adds +100% Crit Damage)
    expect(stats.evade_chance).toBe(24); // 10 + 8 + 6
    expect(stats.parry_window_ms).toBe(286); // round(265 + (24 - 10) * 1.5)
    expect(stats.attack_speed).toBe(1340); // 1540 - 100 - 100
    expect(stats.damage_reduction).toBe(40); // 10 + 25 + 5
    expect(stats.bonus_damage).toBe(20); // 8 + 12
    expect(stats.reflect_damage).toBe(0); // Fire reflect removed
    expect(stats.affixTotals).toEqual({
      perfectShield: 20,
      parryBurnSec: 4,
      parryChillSec: 5,
      parryStaticStacks: 1,
      comboLightningPct: 85,
      shieldBreakCombo: 5,
      perfectHeal: 14,
      parryRipostePct: 35,
      skillRefund: 2,
      parryStaggerMs: 300,
    });
  });

  it('applies reworked Fire, Ice, and Lightning enchantment stat rules accurately', () => {
    const { hero } = createInitialGameState('Lyra', GENDER_FEMALE);

    const fireStats = computeHeroStats({ ...hero, current_enchantment: ID_FIRE });
    expect(fireStats.crit_damage).toBe(140);
    expect(fireStats.reflect_damage).toBe(0);
    expect(fireStats.attack_speed).toBe(1260);

    // Ice no longer grants passive evade or extra parry window
    const iceStats = computeHeroStats({ ...hero, current_enchantment: ID_ICE });
    expect(iceStats.evade_chance).toBe(12);
    expect(iceStats.parry_window_ms).toBe(230);
    expect(iceStats.attack_speed).toBe(1260);
    expect(iceStats.reflect_damage).toBe(0);

    // Lightning grants modest -150ms cooldown trim
    const lightningStats = computeHeroStats({ ...hero, current_enchantment: ID_LIGHTNING });
    expect(lightningStats.attack_speed).toBe(1110); // 1260 - 150
    expect(lightningStats.evade_chance).toBe(12);
    expect(lightningStats.crit_damage).toBe(140);
  });

  it('converts overflowing Crit Chance above 100% into bonus Crit Damage (1:1)', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const overCritHero = {
      ...hero,
      upgradeCounts: {
        ...hero.upgradeCounts,
        [UPGRADE_CRIT_CHANCE]: 42, // 26 + 84 = 110%
      },
      ring: { itemStats: { crit_chance: 10, crit_damage: 50 } }, // raw = 120%
    };

    const stats = computeHeroStats(overCritHero);
    expect(stats.crit_chance).toBe(100);
    expect(stats.crit_overflow).toBe(20);
    expect(stats.crit_overflow_damage).toBe(20);
    expect(stats.crit_damage).toBe(175 + 50 + 20);
  });

  it('enforces all stat safety clamps including MAX_EVADE_CHANCE = 50', () => {
    expect(MAX_EVADE_CHANCE).toBe(50);

    const maxedHero = {
      gender: GENDER_MALE,
      current_enchantment: ID_LIGHTNING,
      upgradeCounts: {
        [UPGRADE_CRIT_CHANCE]: 42, // 26 + 84 = 110
        [UPGRADE_EVADE_CHANCE]: 50,
        [UPGRADE_ATTACK_SPEED]: 100,
      },
      helm: { itemStats: { damage_reduction: 40 } },
      armor: { itemStats: { damage_reduction: 50 } },
      amulet: { itemStats: { damage_reduction: 20 } },
      boots: { itemStats: { evade_chance: 50 } },
      ring: { itemStats: { crit_chance: 50 } }, // raw = 160 -> overflow = 60
      sword: { itemStats: { attack_speed: 1000 } },
    };

    const stats = computeHeroStats(maxedHero);
    expect(stats.crit_chance).toBe(100);
    expect(stats.crit_overflow).toBe(60);
    expect(stats.crit_overflow_damage).toBe(60);
    expect(stats.crit_damage).toBe(175 + 60);
    expect(stats.evade_chance).toBe(50);
    expect(stats.parry_window_ms).toBe(325); // 265 + (50 - 10) * 1.5
    expect(stats.attack_speed).toBe(MIN_ATTACK_SPEED);
    expect(stats.damage_reduction).toBe(MAX_DAMAGE_REDUCTION);
  });

  it('computes capped parry_window_ms cleanly for both archetypes at MAX_EVADE_CHANCE = 50', () => {
    const { hero } = createInitialGameState('Alden', GENDER_MALE);
    const agiBootsHero = {
      ...hero,
      current_enchantment: ID_ICE,
      upgradeCounts: { ...hero.upgradeCounts, [UPGRADE_EVADE_CHANCE]: 15 }, // +30%
      boots: { itemStats: { evade_chance: 25 } }, // 10 + 30 + 25 = 65 -> clamped to 50
    };
    const vanguardStats = computeHeroStats(agiBootsHero);
    expect(vanguardStats.evade_chance).toBe(50);
    expect(vanguardStats.parry_window_ms).toBe(Math.round(265 + (50 - 10) * TIMING.PARRY_BONUS_PER_AGILITY));

    const duelistStats = computeHeroStats({
      ...agiBootsHero,
      gender: GENDER_FEMALE,
    });
    expect(duelistStats.evade_chance).toBe(50);
    expect(duelistStats.parry_window_ms).toBe(Math.round(230 + (50 - 12) * TIMING.PARRY_BONUS_PER_AGILITY));
  });
});
