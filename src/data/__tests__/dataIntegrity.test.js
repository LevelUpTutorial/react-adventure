import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AFFIX_CAPS } from '@/data/constants.js';
import {
  AFFIX_COMBO_LIGHTNING,
  AFFIX_PARRY_BURN,
  AFFIX_PARRY_RIPOSTE,
  AFFIX_PARRY_STAGGER,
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
import { ID_FIRE, ID_ICE, ID_LIGHTNING, ID_NONE, getEnchantment } from '@/data/enchantments.js';
import { ENEMIES, getEnemyImage } from '@/data/enemies.js';
import {
  ARCHETYPE_ARMORED,
  ENEMY_ARCHETYPE_BY_ID,
  ENEMY_ARCHETYPE_META,
  getEnemyArchetype,
} from '@/data/enemyArchetypes.js';
import { ACT_ENCOUNTERS, ACT_GAUNTLET_META } from '@/data/encounters.js';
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
  SKILL_ASTRAL_OVERDRIVE,
  SKILL_ELEMENTAL_BURST,
  SKILL_GUARD_RECOVER,
  SKILL_SHATTER_STUN,
  getSkillEnchantmentNote,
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

  it('rollItemAffixes returns right count per rarity and formats every affix in AFFIX_POOL', () => {
    expect(rollItemAffixes('common')).toEqual([]);
    expect(rollItemAffixes('unknownRarity')).toEqual([]);

    // Fixed shuffle order so we can deterministically inspect all 8 affixes
    Math.random.mockReturnValue(0.99);
    const uncommon = rollItemAffixes('uncommon');
    const rare = rollItemAffixes('rare');
    const epic = rollItemAffixes('epic');
    const legendary = rollItemAffixes('legendary');
    const perfect = rollItemAffixes('perfectLegendary');

    expect(uncommon).toHaveLength(RARITY_AFFIX_COUNT.uncommon);
    expect(rare).toHaveLength(RARITY_AFFIX_COUNT.rare);
    expect(epic).toHaveLength(RARITY_AFFIX_COUNT.epic);
    expect(legendary).toHaveLength(RARITY_AFFIX_COUNT.legendary);
    expect(perfect).toHaveLength(RARITY_AFFIX_COUNT.perfectLegendary);

    // Exercise every formatter in AFFIX_POOL explicitly
    for (const def of AFFIX_POOL) {
      const text = def.format(def.values.uncommon);
      expect(typeof text).toBe('string');
      expect(text.length).toBeGreaterThan(5);
    }

    // Exercise non-identity shuffle branch
    Math.random.mockReturnValue(0.1);
    const shuffled = rollItemAffixes('epic');
    expect(shuffled).toHaveLength(2);
    expect(shuffled[0].id).not.toBe(shuffled[1].id);
  });

  it('getEffectiveSkillRefund caps refunds at Math.floor(comboCost * 0.5)', () => {
    expect(getEffectiveSkillRefund(10, 5)).toBe(2); // 5x -> min net 3x
    expect(getEffectiveSkillRefund(10, 8)).toBe(4); // 8x -> min net 4x
    expect(getEffectiveSkillRefund(10, 10)).toBe(5); // 10x -> min net 5x
    expect(getEffectiveSkillRefund(1, 5)).toBe(1);
    expect(getEffectiveSkillRefund(0, 5)).toBe(0);
    expect(getEffectiveSkillRefund(-3, 5)).toBe(0);
    expect(getEffectiveSkillRefund(3, 0)).toBe(0);
  });

  it('aggregateEquippedAffixes enforces caps (PARRY_BURN +1s/piece <= 8s, PARRY_STAGGER <= 1000ms, COMBO_LIGHTNING <= 250%)', () => {
    expect(aggregateEquippedAffixes(null)).toEqual({
      perfectShield: 0,
      parryBurnSec: 0,
      comboLightningPct: 0,
      shieldBreakCombo: 0,
      perfectHeal: 0,
      parryRipostePct: 0,
      skillRefund: 0,
      parryStaggerMs: 0,
    });

    const hero = {
      helm: {
        affixes: [
          { id: AFFIX_PERFECT_SHIELD, value: 15 },
          { id: AFFIX_PARRY_BURN, value: 3 },
        ],
      },
      armor: {
        affixes: [
          { id: AFFIX_PERFECT_SHIELD, value: 22 },
          { id: AFFIX_PARRY_BURN, value: 5 },
        ],
      },
      boots: {
        affixes: [
          { id: AFFIX_COMBO_LIGHTNING, value: 70 },
          { id: AFFIX_PARRY_STAGGER, value: 240 },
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
      comboLightningPct: 70,
      shieldBreakCombo: 4,
      perfectHeal: 14,
      parryRipostePct: 35,
      skillRefund: 2,
      parryStaggerMs: 240,
    });

    // Stack past every cap across 6 slots
    const overCappedHero = {
      helm: { affixes: [{ id: AFFIX_PARRY_BURN, value: 6 }, { id: AFFIX_PARRY_STAGGER, value: 600 }] },
      armor: { affixes: [{ id: AFFIX_PARRY_BURN, value: 5 }, { id: AFFIX_PARRY_STAGGER, value: 600 }] },
      boots: { affixes: [{ id: AFFIX_PARRY_BURN, value: 4 }, { id: AFFIX_COMBO_LIGHTNING, value: 125 }] },
      amulet: { affixes: [{ id: AFFIX_PARRY_BURN, value: 4 }, { id: AFFIX_COMBO_LIGHTNING, value: 125 }] },
      ring: { affixes: [{ id: AFFIX_COMBO_LIGHTNING, value: 125 }, { id: AFFIX_SKILL_REFUND, value: 4 }] },
      sword: { affixes: [{ id: AFFIX_SKILL_REFUND, value: 4 }] },
    };

    const cappedTotals = aggregateEquippedAffixes(overCappedHero);
    expect(cappedTotals.parryBurnSec).toBe(AFFIX_CAPS.PARRY_BURN_SEC); // min(8, 6 + 3) = 8
    expect(cappedTotals.parryStaggerMs).toBe(AFFIX_CAPS.PARRY_STAGGER_MS); // min(1000, 1200) = 1000
    expect(cappedTotals.comboLightningPct).toBe(AFFIX_CAPS.COMBO_LIGHTNING_PCT); // min(250, 375) = 250
    expect(cappedTotals.skillRefund).toBe(8);

    // summarizeEquippedAffixes emits one line per active trigger with MAX flags on capped entries
    const summaries = summarizeEquippedAffixes(overCappedHero);
    expect(summaries.map((s) => s.id)).toEqual([
      AFFIX_PARRY_BURN,
      AFFIX_PARRY_STAGGER,
      AFFIX_COMBO_LIGHTNING,
      AFFIX_SKILL_REFUND,
    ]);
    expect(summaries.every((s) => s.isCapped)).toBe(true);
    expect(summaries.find((s) => s.id === AFFIX_SKILL_REFUND).label).toContain('max 50% cost');
    expect(summaries.find((s) => s.id === AFFIX_SKILL_REFUND).value).toBe(AFFIX_CAPS.MAX_SKILL_REFUND_DISPLAY);

    // Uncapped triggers report isCapped: false
    const uncappedSummaries = summarizeEquippedAffixes(hero);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PERFECT_SHIELD).isCapped).toBe(false);
    expect(uncappedSummaries.find((s) => s.id === AFFIX_PARRY_BURN).isCapped).toBe(false);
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

  it('getEnchantment returns matching enchantment or falls back to none', () => {
    expect(getEnchantment(ID_FIRE).id).toBe(ID_FIRE);
    expect(getEnchantment(ID_ICE).id).toBe(ID_ICE);
    expect(getEnchantment(ID_LIGHTNING).id).toBe(ID_LIGHTNING);
    expect(getEnchantment(ID_NONE).id).toBe(ID_NONE);
    expect(getEnchantment('invalid').id).toBe(ID_NONE);
  });

  it('getSkillEnchantmentNote returns bonus notes for Elemental Surge only', () => {
    expect(getSkillEnchantmentNote(SKILL_ELEMENTAL_BURST, ID_FIRE)).toContain('Fire Bonus');
    expect(getSkillEnchantmentNote(SKILL_ELEMENTAL_BURST, ID_ICE)).toContain('Ice Bonus');
    expect(getSkillEnchantmentNote(SKILL_ELEMENTAL_BURST, ID_LIGHTNING)).toContain('Lightning Bonus');
    expect(getSkillEnchantmentNote(SKILL_ELEMENTAL_BURST, ID_NONE)).toContain('Kinetic Bonus');
    expect(getSkillEnchantmentNote(SKILL_GUARD_RECOVER, ID_FIRE)).toBeNull();
    expect(getSkillEnchantmentNote(SKILL_ASTRAL_OVERDRIVE, ID_ICE)).toBeNull();
    expect(getSkillEnchantmentNote(SKILL_SHATTER_STUN, ID_LIGHTNING)).toBeNull();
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

  it('validates every Act, encounter reference, boss ID, and story onCloseKey', () => {
    for (const act of ACTS) {
      const meta = ACT_GAUNTLET_META[act.id];
      const tables = ACT_ENCOUNTERS[act.id];
      expect(meta).toBeDefined();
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

  it('validates DROP_CHANCES ordering and rarity coverage across all item stat range tables', () => {
    for (let i = 1; i < DROP_CHANCES.length; i += 1) {
      expect(DROP_CHANCES[i].minLevel).toBeLessThan(DROP_CHANCES[i - 1].minLevel);
    }
    expect(DROP_CHANCES.at(-1).minLevel).toBe(1);

    const rarities = Object.keys(RARITY_META);
    for (const tier of DROP_CHANCES) {
      for (const rarity of Object.keys(tier.rarity)) {
        expect(RARITY_META[rarity]).toBeDefined();
      }
    }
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
});
