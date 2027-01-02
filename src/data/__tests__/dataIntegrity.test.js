import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ACT_DURABILITY_MULT,
  AFFIX_CAPS,
  GENDER_FEMALE,
  GENDER_MALE,
  HERO_ARCHETYPES,
  MAX_HEALTH_INCREMENT,
  TIMING,
} from '@/data/constants.js';
import {
  AFFIX_COMBO_LIGHTNING,
  AFFIX_PARRY_BURN,
  AFFIX_PARRY_CHILL,
  AFFIX_PARRY_RIPOSTE,
  AFFIX_PARRY_STAGGER,
  AFFIX_PARRY_STATIC,
  AFFIX_PERFECT_HEAL,
  AFFIX_PERFECT_SHIELD,
  AFFIX_POOL,
  AFFIX_SHIELD_BREAK_COMBO,
  AFFIX_SKILL_REFUND,
  RARITY_AFFIX_COUNT,
  aggregateEquippedAffixes,
  getEffectiveSkillRefund,
  rollItemAffixes,
  summarizeEquippedAffixes,
} from '@/data/affixes.js';
import {
  COMBAT_ENCHANTMENT_IDS,
  COMBAT_ENCHANTMENT_LIST,
  DEFAULT_ENCHANTMENT,
  ENCHANTMENTS,
  ENCHANTMENT_RULES,
  ID_FIRE,
  ID_ICE,
  ID_LIGHTNING,
  ID_NONE,
  getEnchantment,
  getIceChillSlowPctForStacks,
  isCombatEnchantment,
  normalizeCombatEnchantment,
} from '@/data/enchantments.js';
import { ENEMIES, getEnemyImage } from '@/data/enemies.js';
import {
  ARCHETYPE_ARMORED,
  ENEMY_ARCHETYPE_BY_ID,
  ENEMY_ARCHETYPE_META,
  getEnemyArchetype,
} from '@/data/enemyArchetypes.js';
import {
  ACT_ENCOUNTERS,
  ACT_GAUNTLET_META,
  getActDurabilityMult,
  getActGauntletMeta,
  getEnemyActId,
} from '@/data/encounters.js';
import {
  AMULET_STAT_RANGES,
  ARMOR_STAT_RANGES,
  BOOTS_STAT_RANGES,
  DROP_CHANCES,
  HELM_STAT_RANGES,
  RARITY_META,
  RING_STAT_RANGES,
  SWORD_STAT_RANGES,
  createStarterEquipment,
} from '@/data/items.js';
import { ACTS, CITY_ID, LOCATION_CITY, getLocationById } from '@/data/locations.js';
import {
  SKILLS,
  SKILL_BLOOD_PACT,
  SKILL_IDS,
  SKILL_LIST,
  SKILL_NO_MERCY,
  SKILL_RULES,
  SKILL_TACTICAL_SURGE,
  createCleanSkillState,
} from '@/data/skills.js';
import { STORIES } from '@/data/stories.js';
import { createInitialGameState } from '@/engine/gameStateFactory.js';
import { ON_CLOSE_STORY_REGISTRY, RUN_AFTER_ENEMY_REGISTRY } from '@/engine/progression.js';

describe('src/data helpers', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rollItemAffixes returns right count per rarity (3 unique on Perfect Legendary, 2 on Epic/Legendary) and clamps tiny pools safely', () => {
    expect(rollItemAffixes('common')).toEqual([]);
    expect(rollItemAffixes('unknownRarity')).toEqual([]);

    // Fixed shuffle order so we can deterministically inspect all affixes
    Math.random.mockReturnValue(0.99);
    const uncommon = rollItemAffixes('uncommon');
    const rare = rollItemAffixes('rare');
    const epic = rollItemAffixes('epic');
    const legendary = rollItemAffixes('legendary');
    const perfect = rollItemAffixes('perfectLegendary');

    expect(RARITY_AFFIX_COUNT.epic).toBe(2);
    expect(RARITY_AFFIX_COUNT.legendary).toBe(2);
    expect(RARITY_AFFIX_COUNT.perfectLegendary).toBe(3);

    expect(uncommon).toHaveLength(1);
    expect(rare).toHaveLength(1);
    expect(epic).toHaveLength(2);
    expect(legendary).toHaveLength(2);
    expect(perfect).toHaveLength(3);
    expect(new Set(perfect.map((a) => a.id)).size).toBe(3);

    // Exercise every formatter in AFFIX_POOL explicitly
    for (const def of AFFIX_POOL) {
      const text = def.format(def.values.uncommon);
      expect(typeof text).toBe('string');
      expect(text.length).toBeGreaterThan(5);
    }

    // Exercise non-identity shuffle branch and verify zero duplicates across repeated rolls
    Math.random.mockReturnValue(0.1);
    const shuffledEpic = rollItemAffixes('epic');
    expect(shuffledEpic).toHaveLength(2);
    expect(new Set(shuffledEpic.map((a) => a.id)).size).toBe(2);

    const shuffledPerfect = rollItemAffixes('perfectLegendary');
    expect(shuffledPerfect).toHaveLength(3);
    expect(new Set(shuffledPerfect.map((a) => a.id)).size).toBe(3);

    // Safe clamping when eligible pool has fewer than 3 unique entries (even with duplicate pool defs)
    const tinyPool = [AFFIX_POOL[0], AFFIX_POOL[0], AFFIX_POOL[1]];
    const clampedPerfect = rollItemAffixes('perfectLegendary', tinyPool);
    expect(clampedPerfect).toHaveLength(2);
    expect(new Set(clampedPerfect.map((a) => a.id)).size).toBe(2);
    expect(rollItemAffixes('perfectLegendary', [])).toEqual([]);
  });

  it('getEffectiveSkillRefund caps refunds at Math.floor(comboCost * 0.5)', () => {
    expect(getEffectiveSkillRefund(10, 5)).toBe(2); // 5x -> max 2x (min net 3x)
    expect(getEffectiveSkillRefund(10, 15)).toBe(7); // 15x -> max 7x (min net 8x)
    expect(AFFIX_CAPS.MAX_SKILL_REFUND_DISPLAY).toBe(7);
    expect(getEffectiveSkillRefund(1, 5)).toBe(1);
    expect(getEffectiveSkillRefund(0, 5)).toBe(0);
    expect(getEffectiveSkillRefund(-3, 5)).toBe(0);
    expect(getEffectiveSkillRefund(3, 0)).toBe(0);
  });

  it('aggregateEquippedAffixes enforces caps (PARRY_BURN/CHILL +1s/piece <= 8s, PARRY_STATIC <= 2, PARRY_STAGGER <= 1000ms, COMBO_LIGHTNING <= 250%)', () => {
    expect(aggregateEquippedAffixes(null)).toEqual({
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
    });

    // Exercise plural formatter branch on AFFIX_PARRY_STATIC as well
    const staticDef = AFFIX_POOL.find((d) => d.id === AFFIX_PARRY_STATIC);
    expect(staticDef.format(1)).toBe('Parrying applies 1 Static stack');
    expect(staticDef.format(2)).toBe('Parrying applies 2 Static stacks');

    const hero = {
      helm: {
        affixes: [
          { id: AFFIX_PERFECT_SHIELD, value: 15 },
          { id: AFFIX_PARRY_BURN, value: 3 },
          { id: AFFIX_PARRY_CHILL, value: 3 },
        ],
      },
      armor: {
        affixes: [
          { id: AFFIX_PERFECT_SHIELD, value: 22 },
          { id: AFFIX_PARRY_BURN, value: 5 },
          { id: AFFIX_PARRY_CHILL, value: 4 },
        ],
      },
      boots: {
        affixes: [
          { id: AFFIX_COMBO_LIGHTNING, value: 70 },
          { id: AFFIX_PARRY_STAGGER, value: 240 },
          { id: AFFIX_PARRY_STATIC, value: 1 },
        ],
      },
      amulet: {
        affixes: [
          { id: AFFIX_SHIELD_BREAK_COMBO, value: 4 },
          { id: AFFIX_PERFECT_HEAL, value: 14 },
        ],
      },
      ring: {
        affixes: [
          { id: AFFIX_PARRY_RIPOSTE, value: 35 },
          { id: AFFIX_SKILL_REFUND, value: 2 },
        ],
      },
      sword: {
        affixes: [
          { id: 'UNKNOWN_AFFIX', value: 99 },
          { id: AFFIX_PERFECT_HEAL, value: 0 },
          { id: AFFIX_SKILL_REFUND, value: 'not-a-number' },
          null,
        ],
      },
    };

    expect(aggregateEquippedAffixes(hero)).toEqual({
      perfectShield: 37,
      parryBurnSec: 6, // highest base (5) + 1s for 2nd piece
      parryChillSec: 5, // highest base (4) + 1s for 2nd piece
      parryStaticStacks: 1,
      comboLightningPct: 70,
      shieldBreakCombo: 4,
      perfectHeal: 14,
      parryRipostePct: 35,
      skillRefund: 2,
      parryStaggerMs: 240,
    });

    // Stack past every cap across 6 slots
    const overCappedHero = {
      helm: {
        affixes: [
          { id: AFFIX_PARRY_BURN, value: 6 },
          { id: AFFIX_PARRY_CHILL, value: 6 },
          { id: AFFIX_PARRY_STAGGER, value: 600 },
        ],
      },
      armor: {
        affixes: [
          { id: AFFIX_PARRY_BURN, value: 5 },
          { id: AFFIX_PARRY_CHILL, value: 5 },
          { id: AFFIX_PARRY_STAGGER, value: 600 },
        ],
      },
      boots: {
        affixes: [
          { id: AFFIX_PARRY_BURN, value: 4 },
          { id: AFFIX_PARRY_CHILL, value: 4 },
          { id: AFFIX_COMBO_LIGHTNING, value: 125 },
        ],
      },
      amulet: {
        affixes: [
          { id: AFFIX_PARRY_BURN, value: 4 },
          { id: AFFIX_PARRY_CHILL, value: 4 },
          { id: AFFIX_COMBO_LIGHTNING, value: 125 },
        ],
      },
      ring: {
        affixes: [
          { id: AFFIX_COMBO_LIGHTNING, value: 125 },
          { id: AFFIX_SKILL_REFUND, value: 4 },
          { id: AFFIX_PARRY_STATIC, value: 2 },
        ],
      },
      sword: {
        affixes: [
          { id: AFFIX_SKILL_REFUND, value: 4 },
          { id: AFFIX_PARRY_STATIC, value: 2 },
        ],
      },
    };

    const cappedTotals = aggregateEquippedAffixes(overCappedHero);
    expect(cappedTotals.parryBurnSec).toBe(AFFIX_CAPS.PARRY_BURN_SEC); // min(8, 6 + 3) = 8
    expect(cappedTotals.parryChillSec).toBe(AFFIX_CAPS.PARRY_CHILL_SEC); // min(8, 6 + 3) = 8
    expect(cappedTotals.parryStaticStacks).toBe(AFFIX_CAPS.PARRY_STATIC_STACKS); // min(2, 4) = 2
    expect(cappedTotals.parryStaggerMs).toBe(AFFIX_CAPS.PARRY_STAGGER_MS); // min(1000, 1200) = 1000
    expect(cappedTotals.comboLightningPct).toBe(AFFIX_CAPS.COMBO_LIGHTNING_PCT); // min(250, 375) = 250
    expect(cappedTotals.skillRefund).toBe(8);

    // summarizeEquippedAffixes emits one line per active trigger with MAX flags on capped entries
    const summaries = summarizeEquippedAffixes(overCappedHero);
    expect(summaries.map((s) => s.id)).toEqual([
      AFFIX_PARRY_BURN,
      AFFIX_PARRY_CHILL,
      AFFIX_PARRY_STATIC,
      AFFIX_PARRY_STAGGER,
      AFFIX_COMBO_LIGHTNING,
      AFFIX_SKILL_REFUND,
    ]);
    expect(summaries.every((s) => s.isCapped)).toBe(true);
    expect(summaries.find((s) => s.id === AFFIX_SKILL_REFUND).label).toContain('max 50% cost');
    expect(summaries.find((s) => s.id === AFFIX_SKILL_REFUND).value).toBe(AFFIX_CAPS.MAX_SKILL_REFUND_DISPLAY);

    // Uncapped triggers report isCapped: false and accurate stacked piece counts
    const uncappedSummaries = summarizeEquippedAffixes(hero);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PERFECT_SHIELD).isCapped).toBe(false);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PERFECT_SHIELD).count).toBe(2);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PARRY_BURN).isCapped).toBe(false);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PARRY_BURN).count).toBe(2);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PARRY_CHILL).isCapped).toBe(false);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PARRY_CHILL).count).toBe(2);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PARRY_STATIC).isCapped).toBe(false);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PARRY_STATIC).count).toBe(1);
    expect(summaries.find((s) => s.id === AFFIX_PARRY_BURN).count).toBe(4);
  });

  it('getEnemyImage resolves artwork for valid enemyId and returns empty string for unknown IDs', () => {
    expect(getEnemyImage('WILD_BOAR')).toBe(ENEMIES.WILD_BOAR.image);
    expect(getEnemyImage('WILD_BOAR').length).toBeGreaterThan(0);
    expect(getEnemyImage('NO_SUCH_ENEMY')).toBe('');
  });

  it('createStarterEquipment returns fresh 6-slot common gear objects', () => {
    const a = createStarterEquipment();
    const b = createStarterEquipment();
    expect(Object.keys(a)).toEqual(['helm', 'armor', 'boots', 'amulet', 'ring', 'sword']);
    expect(a).not.toBe(b);
    expect(a.sword).not.toBe(b.sword);
  });

  it('getEnchantment, normalizeCombatEnchantment, and ENCHANTMENT_RULES enforce reworked tactical counters and +5% Ice slow buff', () => {
    expect(getEnchantment(ID_FIRE).id).toBe(ID_FIRE);
    expect(getEnchantment(ID_ICE).id).toBe(ID_ICE);
    expect(getEnchantment(ID_LIGHTNING).id).toBe(ID_LIGHTNING);
    expect(getEnchantment(ID_NONE).id).toBe(ID_NONE);
    expect(getEnchantment('invalid').id).toBe(ID_NONE);

    expect(DEFAULT_ENCHANTMENT).toBe(ID_FIRE);
    expect(COMBAT_ENCHANTMENT_IDS).toEqual([ID_FIRE, ID_ICE, ID_LIGHTNING]);
    expect(COMBAT_ENCHANTMENT_LIST.map((e) => e.id)).toEqual([ID_FIRE, ID_ICE, ID_LIGHTNING]);

    expect(isCombatEnchantment(ID_FIRE)).toBe(true);
    expect(isCombatEnchantment(ID_ICE)).toBe(true);
    expect(isCombatEnchantment(ID_LIGHTNING)).toBe(true);
    expect(isCombatEnchantment(ID_NONE)).toBe(false);
    expect(isCombatEnchantment('bogus')).toBe(false);

    expect(normalizeCombatEnchantment(ID_ICE)).toBe(ID_ICE);
    expect(normalizeCombatEnchantment(ID_LIGHTNING)).toBe(ID_LIGHTNING);
    expect(normalizeCombatEnchantment(ID_NONE)).toBe(DEFAULT_ENCHANTMENT);
    expect(normalizeCombatEnchantment(null)).toBe(DEFAULT_ENCHANTMENT);

    // Verify passive/RNG crutches removed & 5-hit Elemental Rotation roles configured
    expect(ENCHANTMENT_RULES.ELEMENTAL_BUILDUP_MAX_STACKS).toBe(4);
    expect(ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS).toBe(5);
    expect(ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS).toBe(6000);
    expect(ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC).toBe(6);

    expect(ENCHANTMENTS[ID_FIRE].critDamage).toBe(0);
    expect(ENCHANTMENTS[ID_FIRE].reflectDamage).toBe(0);
    expect(ENCHANTMENTS[ID_FIRE].shieldPierceHpRatio).toBe(ENCHANTMENT_RULES.FIRE_SHIELD_PIERCE_HP_RATIO);
    expect(ENCHANTMENTS[ID_FIRE].shieldDamageRatio).toBe(ENCHANTMENT_RULES.FIRE_SHIELD_DAMAGE_RATIO);
    expect(ENCHANTMENTS[ID_FIRE].burnMaxStacks).toBe(5);
    expect(ENCHANTMENTS[ID_FIRE].scorchedLightningMult).toBe(1.45);

    expect(ENCHANTMENTS[ID_ICE].evadeChance).toBe(0);
    expect(ENCHANTMENTS[ID_ICE].chillMaxStacks).toBe(4);
    expect(ENCHANTMENTS[ID_ICE].chillBaseSlowPct).toBe(10);
    expect(ENCHANTMENTS[ID_ICE].chillSlowPctPerStack).toBe(5);
    expect(ENCHANTMENTS[ID_ICE].frostbitSlowPct).toBe(30);
    expect(ENCHANTMENTS[ID_ICE].frostbitLightningMult).toBe(1.45);
    expect(ENCHANTMENTS[ID_ICE].brittleDamageMult).toBeUndefined();
    expect(ENCHANTMENTS[ID_ICE].shortDesc).toContain('-10% to -25%');
    expect(ENCHANTMENTS[ID_ICE].shortDesc).toContain('-30%');
    expect(getIceChillSlowPctForStacks(0)).toBe(0);
    expect(getIceChillSlowPctForStacks(1)).toBe(10);
    expect(getIceChillSlowPctForStacks(2)).toBe(15);
    expect(getIceChillSlowPctForStacks(3)).toBe(20);
    expect(getIceChillSlowPctForStacks(4)).toBe(25);
    expect(getIceChillSlowPctForStacks(9)).toBe(25);

    expect(ENCHANTMENTS[ID_LIGHTNING].attackSpeedBonus).toBe(150);
    expect(ENCHANTMENTS[ID_LIGHTNING].stunChance).toBe(0);
    expect(ENCHANTMENTS[ID_LIGHTNING].interruptsTelegraphs).toBe(true);
    expect(ENCHANTMENTS[ID_LIGHTNING].perfectComboBonus).toBe(1);
    expect(ENCHANTMENTS[ID_LIGHTNING].staticMaxStacks).toBe(4);
    expect(ENCHANTMENTS[ID_LIGHTNING].shockedFireMult).toBe(1.4);
    expect(ENCHANTMENTS[ID_LIGHTNING].payoffId).toBe('shocked');
    expect(ENCHANTMENTS[ID_FIRE].payoffId).toBe('scorched');
    expect(ENCHANTMENTS[ID_ICE].payoffId).toBe('frostbit');
    expect(ENCHANTMENTS[ID_LIGHTNING].payoffTriggerStacks).toBe(5);
    expect(ENCHANTMENTS[ID_LIGHTNING].payoffDurationMs).toBe(6000);

    // Verify timing zone rebalance constants (-5% global Perfect, +5% Lightning Good)
    expect(TIMING.PERFECT_HALF_MS).toBe(46);
    expect(TIMING.PERFECT_SPEED_RATIO).toBe(0.057);
    expect(TIMING.FOLLOWUP_PERFECT_HALF_MS).toBe(44);
    expect(TIMING.LIGHTNING_GOOD_ZONE_MULT).toBe(1.05);
  });

  it('defines the 3 reworked declarative Combo Skills cleanly with zero legacy skills', () => {
    expect(SKILL_IDS).toEqual([SKILL_TACTICAL_SURGE, SKILL_BLOOD_PACT, SKILL_NO_MERCY]);
    expect(SKILL_LIST).toHaveLength(3);
    expect(SKILL_LIST.map((s) => s.hotkey)).toEqual(['1', '2', '3']);

    expect(SKILLS[SKILL_TACTICAL_SURGE]).toMatchObject({
      comboCost: 5,
      cooldownMs: 5000,
      durationMs: 0,
    });
    expect(SKILLS[SKILL_BLOOD_PACT]).toMatchObject({
      comboCost: 15,
      cooldownMs: 0,
      durationMs: 20000,
      lifestealRatio: 0.01,
      lifestealPct: 1,
      attackSpeedBonusPct: 5,
    });
    expect(SKILLS[SKILL_BLOOD_PACT].baseDesc).toContain('+1% Lifesteal');
    expect(SKILLS[SKILL_NO_MERCY]).toMatchObject({
      comboCost: 15,
      cooldownMs: 0,
      durationMs: 20000,
      damageDealtBonusPct: 10,
      damageTakenPenaltyPct: 10,
    });
    expect(SKILL_RULES.TACTICAL_SURGE_COOLDOWN_MS).toBe(5000);
    expect(SKILL_RULES.BLOOD_PACT_DURATION_MS).toBe(20000);
    expect(SKILL_RULES.NO_MERCY_DURATION_MS).toBe(20000);
    expect(createCleanSkillState()).toEqual({
      active: {
        [SKILL_TACTICAL_SURGE]: 0,
        [SKILL_BLOOD_PACT]: 0,
        [SKILL_NO_MERCY]: 0,
      },
      cooldowns: {
        [SKILL_TACTICAL_SURGE]: 0,
        [SKILL_BLOOD_PACT]: 0,
        [SKILL_NO_MERCY]: 0,
      },
    });
  });

  it('getLocationById returns city/acts for valid IDs and falls back to LOCATION_CITY', () => {
    expect(getLocationById(CITY_ID)).toBe(LOCATION_CITY);
    for (const act of ACTS) {
      expect(getLocationById(act.id)).toBe(act);
    }
    expect(getLocationById('nonexistent')).toBe(LOCATION_CITY);
  });

  it('getEnemyArchetype handles explicit archetype, enemyId lookup, and fallbacks', () => {
    expect(getEnemyArchetype('WILD_BOAR').id).toBe(ARCHETYPE_ARMORED);
    expect(getEnemyArchetype('WILD_BOAR', 'flurry').id).toBe('flurry');
    expect(getEnemyArchetype('UNKNOWN_ENEMY').id).toBe(ARCHETYPE_ARMORED);
    expect(getEnemyArchetype('WILD_BOAR', 'invalidArchetype').id).toBe(ARCHETYPE_ARMORED);
  });
});

describe('cross-module data integrity', () => {
  it('validates all 71 ENEMIES are frozen, typed, and mapped to valid archetypes and runAfterKeys', () => {
    const enemies = Object.values(ENEMIES);
    expect(enemies.length).toBe(71);
    expect(Object.isFrozen(ENEMIES)).toBe(true);

    for (const enemy of enemies) {
      expect(Object.isFrozen(enemy)).toBe(true);
      expect(ENEMIES[enemy.id]).toBe(enemy);
      expect(ENEMY_ARCHETYPE_BY_ID[enemy.id]).toBeDefined();
      expect(ENEMY_ARCHETYPE_META[enemy.archetype]).toBeDefined();
      expect(enemy.level).toBeGreaterThanOrEqual(1);
      expect(enemy.health).toBeGreaterThan(0);
      expect(enemy.attack).toBeGreaterThan(0);
      expect(enemy.attack_speed).toBeGreaterThan(0);
      expect(enemy.xp_reward).toBeGreaterThan(0);
      if (enemy.runAfterKey) {
        expect(typeof RUN_AFTER_ENEMY_REGISTRY[enemy.runAfterKey]).toBe('function');
      }
    }
  });

  it('validates every Act 10/15/20/25/30 gauntlet schedule, encounter references, boss IDs, and story onCloseKeys', () => {
    const expectedTotals = {
      act1: { total: 10, miniBossIndex: 5 },
      act2: { total: 15, miniBossIndex: 8 },
      act3: { total: 15, miniBossIndex: 8 },
      act4: { total: 20, miniBossIndex: 10 },
      act5: { total: 20, miniBossIndex: 10 },
      act6: { total: 25, miniBossIndex: 13 },
      act7: { total: 25, miniBossIndex: 13 },
      act8: { total: 30, miniBossIndex: 15 },
    };

    for (const act of ACTS) {
      const meta = ACT_GAUNTLET_META[act.id];
      const tables = ACT_ENCOUNTERS[act.id];
      expect(meta).toBeDefined();
      expect(meta.total).toBe(expectedTotals[act.id].total);
      expect(meta.miniBossIndex).toBe(expectedTotals[act.id].miniBossIndex);
      expect(meta.miniBossIndex).toBe(Math.ceil(meta.total / 2));
      expect(getActGauntletMeta(act.id)).toBe(meta);
      expect(tables).toBeDefined();
      expect(ENEMIES[meta.miniBossEnemyId]).toBeDefined();
      expect(ENEMIES[meta.bossEnemyId]).toBeDefined();

      for (const phase of [tables.phase1, tables.phase2]) {
        for (const entry of phase) {
          if (entry.category === 'combat') {
            expect(ENEMIES[entry.enemyId], `Missing enemy ${entry.enemyId} in ${act.id}`).toBeDefined();
          } else if (entry.category === 'story') {
            expect(STORIES[entry.storyId], `Missing story ${entry.storyId} in ${act.id}`).toBeDefined();
          }
        }
      }
    }

    // Fallback for unknown Act IDs
    expect(getActGauntletMeta('unknown')).toEqual({
      total: 10,
      miniBossIndex: 5,
      miniBossEnemyId: null,
      bossEnemyId: null,
      durabilityMult: 1,
    });

    // Initial tutorial queue story references
    const init = createInitialGameState();
    for (const entry of init.next_encounters) {
      if (entry.category === 'story') {
        expect(STORIES[entry.storyId]).toBeDefined();
      } else {
        expect(ENEMIES[entry.enemyId]).toBeDefined();
      }
    }

    // Every story has a valid onCloseKey registered in ON_CLOSE_STORY_REGISTRY
    for (const story of Object.values(STORIES)) {
      expect(typeof ON_CLOSE_STORY_REGISTRY[story.onCloseKey]).toBe('function');
    }
  });

  it('validates every Act 1-7 boss encounter ID passed to completeActBoss exists in phase2', () => {
    const expectedBossIds = {
      act1: 'The Cult Infiltrator',
      act2: 'THE ASHBINDER PRIESTESS',
      act3: 'THE BOUND MONK',
      act4: 'Kaelith s NIGHTMARE',
      act5: 'KEEPER OF THE ABYSS',
      act6: 'TYRANT KING',
      act7: 'SHROUDBOUND HIGH PRIEST',
    };
    for (const [actId, encounterId] of Object.entries(expectedBossIds)) {
      expect(
        ACT_ENCOUNTERS[actId].phase2.some((e) => e.id === encounterId),
        `Missing boss encounter id "${encounterId}" in ${actId}.phase2`,
      ).toBe(true);
    }
  });

  it('validates DROP_CHANCES ordering, rarity sums = 1.0, trimmed Rare+ rates, and stat range coverage', () => {
    for (let i = 1; i < DROP_CHANCES.length; i += 1) {
      expect(DROP_CHANCES[i].minLevel).toBeLessThan(DROP_CHANCES[i - 1].minLevel);
    }
    expect(DROP_CHANCES.at(-1).minLevel).toBe(1);

    const rarities = Object.keys(RARITY_META);
    for (const tier of DROP_CHANCES) {
      expect(tier.dropRate).toBeGreaterThan(0);
      expect(tier.dropRate).toBeLessThanOrEqual(1);
      const sum = Object.values(tier.rarity).reduce((acc, w) => acc + w, 0);
      expect(sum).toBeCloseTo(1, 5);
      for (const rarity of Object.keys(tier.rarity)) {
        expect(RARITY_META[rarity]).toBeDefined();
      }
    }

    // Verify ~20% relative reduction on Rare+ effective drop rates across tiers
    const byMin = Object.fromEntries(DROP_CHANCES.map((t) => [t.minLevel, t]));
    expect(byMin[61].dropRate).toBeCloseTo(0.28, 5);
    expect(byMin[61].dropRate * byMin[61].rarity.perfectLegendary).toBeCloseTo(0.0056, 5);
    expect(byMin[51].dropRate).toBeCloseTo(0.28, 5);
    expect(byMin[41].dropRate).toBeCloseTo(0.24, 5);
    expect(byMin[31].dropRate * byMin[31].rarity.rare).toBeCloseTo(0.08, 5);
    expect(byMin[31].dropRate * byMin[31].rarity.epic).toBeCloseTo(0.01, 5);
    expect(byMin[21].dropRate * byMin[21].rarity.rare).toBeCloseTo(0.04, 5);
    expect(byMin[11].dropRate * byMin[11].rarity.rare).toBeCloseTo(0.006, 5);

    for (const table of [
      ARMOR_STAT_RANGES,
      HELM_STAT_RANGES,
      BOOTS_STAT_RANGES,
      AMULET_STAT_RANGES,
      RING_STAT_RANGES,
      SWORD_STAT_RANGES,
    ]) {
      for (const rarity of rarities) {
        expect(table[rarity]).toBeDefined();
      }
    }
  });

  it('validates Vanguard/Duelist timing, Duelist early-game cushion (+5% HP, 230ms Parry), and safe MIN_PARRY_WINDOW_MS floor', () => {
    expect(MAX_HEALTH_INCREMENT).toBe(80);
    expect(HERO_ARCHETYPES[GENDER_MALE]).toMatchObject({
      base_health: 416,
      attack_speed: 1540,
      parry_window_ms: 265,
    });
    expect(HERO_ARCHETYPES[GENDER_FEMALE]).toMatchObject({
      base_health: 277,
      attack_speed: 1260,
      parry_window_ms: 230,
    });
    expect(TIMING.HEAVY_CHARGE_MS).toBe(240);
    expect(TIMING.MIN_PARRY_WINDOW_MS).toBe(130);
    expect(TIMING.MIN_PARRY_WINDOW_MS).toBeGreaterThanOrEqual(125);
    expect(TIMING.MIN_PARRY_WINDOW_MS).toBeLessThanOrEqual(135);
  });

  it('validates ACT_DURABILITY_MULT progression (Acts 1–4 1.00x, Acts 5–8 1.20x/1.50x/1.85x/2.25x) and full enemy-to-Act mapping', () => {
    expect(ACT_DURABILITY_MULT).toEqual({
      act1: 1,
      act2: 1,
      act3: 1,
      act4: 1,
      act5: 1.2,
      act6: 1.5,
      act7: 1.85,
      act8: 2.25,
    });
    for (const [actId, mult] of Object.entries(ACT_DURABILITY_MULT)) {
      expect(getActDurabilityMult(actId)).toBe(mult);
      expect(ACT_GAUNTLET_META[actId].durabilityMult).toBe(mult);
    }
    expect(getActDurabilityMult('unknown')).toBe(1);
    expect(getActDurabilityMult(null)).toBe(1);

    // Every non-placeholder enemy template maps deterministically to an Act 1–8
    for (const enemy of Object.values(ENEMIES)) {
      const actId = getEnemyActId(enemy.id);
      if (enemy.id === 'PLACEHOLDER') {
        expect(actId).toBeNull();
      } else {
        expect(actId, `Missing Act mapping for ${enemy.id}`).toMatch(/^act[1-8]$/);
      }
    }
    expect(getEnemyActId('UNKNOWN_ENEMY')).toBeNull();
    expect(getEnemyActId(null)).toBeNull();
  });
});
