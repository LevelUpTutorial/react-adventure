import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AFFIX_CAPS,
  COMBO_MILESTONES,
  COMMON_SALVAGE_ESSENCE,
  CRIT_OVERFLOW_TO_DAMAGE_RATIO,
  EPIC_SALVAGE_ESSENCE,
  GENDER_FEMALE,
  GENDER_MALE,
  HERO_ARCHETYPES,
  LEGENDARY_SALVAGE_ESSENCE,
  LEVELUP_HEAL_RATIO,
  LEVELUP_JACKPOT_CHANCE,
  LEVELUP_JACKPOT_MULT,
  LEVELUP_PITY_INTERVAL,
  LEVELUP_PITY_MULT,
  LEVELUP_REROLLS_PER_ACT,
  MAX_CRIT_CHANCE,
  MAX_DAMAGE_REDUCTION,
  MAX_EVADE_CHANCE,
  MIN_ATTACK_SPEED,
  MINI_BOSS_HEAL_PCT,
  NORMAL_REFORGE_ESSENCE_COST,
  PERFECT_LEGENDARY_AFFIX_COUNT,
  PERFECT_LEGENDARY_SALVAGE_ESSENCE,
  RARE_SALVAGE_ESSENCE,
  REFORGE_ESSENCE_COST,
  RUN_OUTCOMES,
  RUN_SUMMARY_INPUT_GUARD_MS,
  SAVE_COMPATIBILITY,
  STUN_RULES,
  TIMING,
  UNCOMMON_SALVAGE_ESSENCE,
  UPGRADE_PER_LEVELUP,
} from '@/data/constants.js';
import { ENCHANTMENT_RULES } from '@/data/enchantments.js';
import { SKILL_LIST } from '@/data/skills.js';
import { RARITY_AFFIX_COUNT } from '@/data/affixes.js';
import { ACT_GAUNTLET_META } from '@/data/encounters.js';
import { ENEMY_ARCHETYPE_TIMING } from '@/data/enemyArchetypes.js';
import {
  GUIDE_TAB_IDS,
  buildMechanicsGuide,
  filterMechanicsGuide,
} from '@/data/mechanicsGuide.js';

function flattenGuide(tabs) {
  return tabs.flatMap((tab) => tab.items);
}

function findItem(tabs, id) {
  return flattenGuide(tabs).find((item) => item.id === id);
}

describe('mechanicsGuide (src/data/mechanicsGuide.js)', () => {
  const originalTiming = { ...TIMING };
  const originalMale = { ...HERO_ARCHETYPES[GENDER_MALE] };

  afterEach(() => {
    Object.assign(TIMING, originalTiming);
    Object.assign(HERO_ARCHETYPES[GENDER_MALE], originalMale);
    vi.doUnmock('@/data/constants.js');
    vi.doUnmock('@/data/enchantments.js');
    vi.doUnmock('@/data/encounters.js');
    vi.resetModules();
  });

  it('builds all 4 tabs covering every required combat, class, element, enemy, loot, and run mechanic with zero Aegis', () => {
    const tabs = buildMechanicsGuide();
    expect(tabs.map((tab) => tab.id)).toEqual([
      GUIDE_TAB_IDS.RHYTHM,
      GUIDE_TAB_IDS.ELEMENTS,
      GUIDE_TAB_IDS.ENEMIES,
      GUIDE_TAB_IDS.LOOT,
    ]);

    const itemIds = flattenGuide(tabs).map((item) => item.id);
    const requiredIds = [
      'strike-timing',
      'combo-escalation',
      'active-parry',
      'parry-lockout',
      'class-vanguard',
      'class-duelist',
      'enchant-swap',
      'enchant-fire',
      'enchant-ice',
      'enchant-lightning',
      'combo-skills',
      'anti-stunlock',
      'archetype-armored',
      'archetype-flurry',
      'archetype-disruptor',
      'archetype-counter',
      'archetype-enrager',
      'act-gauntlets',
      'gear-rarities',
      'normal-essence-reforge',
      'legendary-essence-reforge',
      'affix-caps',
      'crit-overflow',
      'stat-caps',
      'levelup-boons',
      'run-flow',
      'hardcore-mode',
    ];

    for (const id of requiredIds) {
      expect(itemIds).toContain(id);
    }
    expect(itemIds).not.toContain('combo-aegis');
    expect(new Set(itemIds).size).toBe(itemIds.length);
  });

  it('enforces strict 1-sentence scannable brevity across every entry', () => {
    const items = flattenGuide(buildMechanicsGuide());
    expect(items.length).toBeGreaterThanOrEqual(21);

    for (const item of items) {
      expect(item.badge).toBeTruthy();
      expect(item.title).toBeTruthy();
      expect(item.accent).toBeTruthy();
      expect(item.summary).not.toContain('\n');
      expect(item.summary.endsWith('.')).toBe(true);
      expect(item.summary.length).toBeLessThanOrEqual(280);
      // Must not contain a second sentence after a period
      expect(item.summary.slice(0, -1)).not.toMatch(/\.\s+[A-Z]/);
      expect(item.summary).not.toMatch(/NaN|undefined|null/);
      expect(item.summary.toLowerCase()).not.toContain('aegis');
    }
  });

  it('derives all displayed numbers directly from live game data constants', () => {
    const tabs = buildMechanicsGuide();

    const strike = findItem(tabs, 'strike-timing').summary;
    expect(strike).toContain(`±${TIMING.GOOD_HALF_MS}ms`);
    expect(strike).toContain(`+${Math.round((TIMING.LIGHTNING_GOOD_ZONE_MULT - 1) * 100)}% on Lightning`);
    expect(strike).toContain(`±${TIMING.PERFECT_HALF_MS}ms`);
    expect(strike).toContain(`+${Math.round((TIMING.PERFECT_DAMAGE_MULT - 1) * 100)}%`);
    expect(strike).toContain(`+${TIMING.PERFECT_CRIT_BONUS}%`);

    const escalation = findItem(tabs, 'combo-escalation').summary;
    expect(escalation).toContain(`${TIMING.ESCALATION_STEP_COMBO}x`);
    expect(escalation).toContain(`+${TIMING.ESCALATION_DMG_PER_TIER}%`);
    expect(escalation).toContain(COMBO_MILESTONES.map((m) => `${m}x`).join('/'));

    const parry = findItem(tabs, 'active-parry').summary;
    expect(parry).toContain(`${TIMING.COUNTER_DAMAGE_MULT}×`);
    expect(parry).toContain(`${Math.round(TIMING.TIGHT_PARRY_WINDOW_MULT * 100)}%`);
    expect(parry).toContain(`${TIMING.MIN_PARRY_WINDOW_MS}ms`);
    expect(parry).toMatch(/missing Tight.*keeping Combo/i);
    expect(parry).toMatch(/missing Normal resets Combo/i);
    expect(parry.toLowerCase()).not.toContain('aegis');

    expect(findItem(tabs, 'parry-lockout').summary).toContain(`${TIMING.PARRY_LOCKOUT_MS}ms`);

    const vanguard = findItem(tabs, 'class-vanguard').summary;
    expect(vanguard).toContain(`${HERO_ARCHETYPES[GENDER_MALE].base_health} HP`);
    expect(vanguard).toContain(`${TIMING.HEAVY_CHARGE_MS}ms`);
    expect(vanguard).toContain(`${TIMING.HEAVY_STAGGER_MS}ms`);

    const duelist = findItem(tabs, 'class-duelist').summary;
    expect(duelist).toContain(`${HERO_ARCHETYPES[GENDER_FEMALE].base_health} HP`);
    expect(duelist).toContain(`${HERO_ARCHETYPES[GENDER_FEMALE].parry_window_ms}ms Parry`);
    expect(duelist).toContain(`${TIMING.FOLLOWUP_DURATION_MS}ms`);

    const swap = findItem(tabs, 'enchant-swap').summary;
    expect(swap).toContain(`${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS}-hit`);
    expect(swap).toContain(`${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC}s`);
    expect(swap).toMatch(/non-refreshable/i);

    const fire = findItem(tabs, 'enchant-fire').summary;
    expect(fire).toContain(`${Math.round(ENCHANTMENT_RULES.FIRE_SHIELD_PIERCE_HP_RATIO * 100)}%`);
    expect(fire).toContain(`${Math.round(ENCHANTMENT_RULES.FIRE_SHIELD_DAMAGE_RATIO * 100)}%`);
    expect(fire).toContain(`1–${ENCHANTMENT_RULES.ELEMENTAL_BUILDUP_MAX_STACKS}×`);
    expect(fire).toContain(`${ENCHANTMENT_RULES.FIRE_BURN_DURATION_SEC}s`);
    expect(fire).toContain(`${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC}s Scorched`);
    expect(fire).toContain(`+${Math.round((ENCHANTMENT_RULES.FIRE_SCORCHED_LIGHTNING_MULT - 1) * 100)}% Lightning`);

    const ice = findItem(tabs, 'enchant-ice').summary;
    expect(ice).toContain(`-${ENCHANTMENT_RULES.ICE_CHILL_BASE_SLOW_PCT}%`);
    expect(ice).toContain(`+${ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK}%/hit`);
    expect(ice).toContain(
      `-${ENCHANTMENT_RULES.ICE_CHILL_BASE_SLOW_PCT + (ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS - 1) * ENCHANTMENT_RULES.ICE_CHILL_SLOW_PCT_PER_STACK}%`,
    );
    expect(ice).toContain(`${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC}s Frostbit`);
    expect(ice).toContain(`-${ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT}%`);
    expect(ice).toContain(`+${Math.round((ENCHANTMENT_RULES.ICE_FROSTBIT_LIGHTNING_MULT - 1) * 100)}% Lightning`);
    expect(ice.toLowerCase()).not.toContain('brittle');

    const lightning = findItem(tabs, 'enchant-lightning').summary;
    expect(lightning).toContain(`1–${ENCHANTMENT_RULES.LIGHTNING_STATIC_MAX_STACKS}×`);
    expect(lightning).toContain(`${ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC}s Shocked`);
    expect(lightning).toContain(`+${Math.round((ENCHANTMENT_RULES.LIGHTNING_SHOCKED_FIRE_MULT - 1) * 100)}% Fire/Burn`);
    expect(lightning).toContain(`-${ENCHANTMENT_RULES.LIGHTNING_ATTACK_SPEED_BONUS_MS}ms`);
    expect(lightning).toContain(`+${Math.round((TIMING.LIGHTNING_GOOD_ZONE_MULT - 1) * 100)}%`);
    expect(lightning).toContain(`+${ENCHANTMENT_RULES.LIGHTNING_PERFECT_COMBO_BONUS}`);
    expect(lightning).toContain(`+${STUN_RULES.INTERRUPT_STUN_BONUS_MS}ms`);

    const skills = findItem(tabs, 'combo-skills').summary;
    for (const skill of SKILL_LIST) {
      expect(skills).toContain(`${skill.name} (${skill.comboCost}x)`);
    }
    expect(skills).toContain('5s CD');
    expect(skills).toContain('+1% Lifesteal');
    expect(skills).toContain('+5% Speed (20s)');
    expect(skills).toContain('+10% DMG dealt/+10% taken (20s)');

    const antiStun = findItem(tabs, 'anti-stunlock').summary;
    expect(antiStun).toContain(`${STUN_RULES.MAX_STUNS_PER_ENCOUNTER} stuns`);
    expect(antiStun).toContain(`${STUN_RULES.IMMUNITY_TURNS_AFTER_STUN}-cycle`);

    expect(findItem(tabs, 'archetype-armored').summary).toContain(
      `${Math.round((1 - ENEMY_ARCHETYPE_TIMING.ARMOR_DAMAGE_MULT) * 100)}%`,
    );
    expect(findItem(tabs, 'archetype-flurry').summary).toContain(`${ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS}ms`);
    expect(findItem(tabs, 'archetype-flurry').summary).toContain(`-${ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT}%`);
    expect(findItem(tabs, 'archetype-disruptor').summary).toContain('1.45s');
    const counter = findItem(tabs, 'archetype-counter').summary;
    expect(counter).toContain('2s');
    expect(counter).toMatch(/Strike timer resets cleanly to the left/i);
    expect(findItem(tabs, 'archetype-enrager').summary).toContain(
      `${ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MIN_MS}–${ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MAX_MS}ms`,
    );

    const gauntlets = findItem(tabs, 'act-gauntlets').summary;
    expect(gauntlets).toContain('10 / 15 / 20 / 25 / 30');
    expect(gauntlets).toContain(`+${Math.round(MINI_BOSS_HEAL_PCT * 100)}% Max HP Mini-Boss breather heal`);
    expect(gauntlets).toContain(`${ACT_GAUNTLET_META.act1.miniBossIndex}/${ACT_GAUNTLET_META.act1.total}`);
    expect(gauntlets).toContain(`${ACT_GAUNTLET_META.act2.miniBossIndex}/${ACT_GAUNTLET_META.act2.total}`);
    expect(gauntlets).toContain(`${ACT_GAUNTLET_META.act4.miniBossIndex}/${ACT_GAUNTLET_META.act4.total}`);
    expect(gauntlets).toContain(`${ACT_GAUNTLET_META.act6.miniBossIndex}/${ACT_GAUNTLET_META.act6.total}`);
    expect(gauntlets).toContain(`${ACT_GAUNTLET_META.act8.miniBossIndex}/${ACT_GAUNTLET_META.act8.total}`);

    const rarities = findItem(tabs, 'gear-rarities').summary;
    expect(rarities).toContain(`${RARITY_AFFIX_COUNT.uncommon} trigger affix`);
    expect(rarities).toContain(`${RARITY_AFFIX_COUNT.epic}`);
    expect(rarities).toContain(`${PERFECT_LEGENDARY_AFFIX_COUNT} unique affixes`);

    const normalReforgeItem = findItem(tabs, 'normal-essence-reforge');
    expect(normalReforgeItem.badge).toBe(`${NORMAL_REFORGE_ESSENCE_COST} 💎 REFORGE`);
    expect(normalReforgeItem.summary).toContain(
      `+${COMMON_SALVAGE_ESSENCE}/+${UNCOMMON_SALVAGE_ESSENCE}/+${RARE_SALVAGE_ESSENCE}/+${EPIC_SALVAGE_ESSENCE} Normal Essence`,
    );
    expect(normalReforgeItem.summary).toContain(`spend ${NORMAL_REFORGE_ESSENCE_COST}`);

    const reforgeItem = findItem(tabs, 'legendary-essence-reforge');
    expect(reforgeItem.badge).toBe(`${REFORGE_ESSENCE_COST} ✨ REFORGE`);
    expect(reforgeItem.summary).toContain(`+${LEGENDARY_SALVAGE_ESSENCE} Legendary Essence`);
    expect(reforgeItem.summary).toContain(`+${PERFECT_LEGENDARY_SALVAGE_ESSENCE} for Perfect`);
    expect(reforgeItem.summary).toContain(`spend ${REFORGE_ESSENCE_COST} Legendary Essence`);

    const caps = findItem(tabs, 'affix-caps').summary;
    expect(caps).toContain(`${Math.round(AFFIX_CAPS.SKILL_REFUND_COST_RATIO * 100)}%`);
    expect(caps).toContain(`${AFFIX_CAPS.PARRY_STAGGER_MS}ms`);
    expect(caps).toContain(`${AFFIX_CAPS.COMBO_LIGHTNING_PCT}%`);
    expect(caps).toContain(`${AFFIX_CAPS.PARRY_BURN_SEC}s`);
    expect(caps).toContain(`${AFFIX_CAPS.PARRY_CHILL_SEC}s`);
    expect(caps).toContain(`${AFFIX_CAPS.PARRY_STATIC_STACKS}×`);

    const crit = findItem(tabs, 'crit-overflow').summary;
    expect(crit).toContain(`${MAX_CRIT_CHANCE}%`);
    expect(crit).toContain(CRIT_OVERFLOW_TO_DAMAGE_RATIO === 1 ? '1:1' : `1:${CRIT_OVERFLOW_TO_DAMAGE_RATIO}`);

    const statCaps = findItem(tabs, 'stat-caps').summary;
    expect(statCaps).toContain(`${MAX_EVADE_CHANCE}%`);
    expect(statCaps).toContain(`${MAX_DAMAGE_REDUCTION}%`);
    expect(statCaps).toContain(`${MIN_ATTACK_SPEED}ms`);

    const levelupBoonsItem = findItem(tabs, 'levelup-boons');
    const levelupBoons = levelupBoonsItem.summary;
    expect(levelupBoonsItem.badge).toBe(`${LEVELUP_PITY_MULT}× / ${LEVELUP_JACKPOT_MULT}× BOONS`);
    expect(levelupBoonsItem.badge).toBe('3× / 5× BOONS');
    expect(levelupBoons).toContain(`+${Math.round(LEVELUP_HEAL_RATIO * 100)}% Max HP`);
    expect(levelupBoons).toContain(`${LEVELUP_REROLLS_PER_ACT} free Act Reroll`);
    expect(levelupBoons).toContain(`${Math.round(LEVELUP_JACKPOT_CHANCE * 100)}% ${LEVELUP_JACKPOT_MULT}× Jackpot`);
    expect(levelupBoons).toContain(`${LEVELUP_PITY_MULT}× Empowered pillar on all ${UPGRADE_PER_LEVELUP} picks every ${LEVELUP_PITY_INTERVAL} levels`);

    const runFlow = findItem(tabs, 'run-flow').summary;
    expect(runFlow).toContain(RUN_OUTCOMES.VICTORY);
    expect(runFlow).toContain(RUN_OUTCOMES.DEFEAT);
    expect(runFlow).toContain(RUN_OUTCOMES.RETREAT);
    expect(runFlow).toContain(`${RUN_SUMMARY_INPUT_GUARD_MS}ms`);
  });

  it('reflects live mutations to mutable TIMING and HERO_ARCHETYPES objects immediately', () => {
    TIMING.PARRY_LOCKOUT_MS = 640;
    TIMING.TIGHT_PARRY_WINDOW_MULT = 0.55;
    TIMING.PERFECT_HALF_MS = 42;
    TIMING.LIGHTNING_GOOD_ZONE_MULT = 1.12;
    HERO_ARCHETYPES[GENDER_MALE].base_health = 520;

    const tabs = buildMechanicsGuide();
    expect(findItem(tabs, 'strike-timing').summary).toContain('±42ms');
    expect(findItem(tabs, 'strike-timing').summary).toContain('+12% on Lightning');
    expect(findItem(tabs, 'parry-lockout').summary).toContain('640ms');
    expect(findItem(tabs, 'active-parry').summary).toContain('55%');
    expect(findItem(tabs, 'class-vanguard').summary).toContain('520 HP');
  });

  it('reflects mocked module-level constant mutations (Mini-Boss Heal, Affix Caps, Essence/Reforge, Evade Cap, Level-Up Boons, Rotation, Gauntlets)', async () => {
    vi.resetModules();
    vi.doMock('@/data/constants.js', async (importOriginal) => {
      const orig = await importOriginal();
      return {
        ...orig,
        MINI_BOSS_HEAL_PCT: 0.35,
        MAX_EVADE_CHANCE: 65,
        MAX_CRIT_CHANCE: 90,
        CRIT_OVERFLOW_TO_DAMAGE_RATIO: 2,
        RUN_SUMMARY_INPUT_GUARD_MS: 800,
        LEVELUP_JACKPOT_CHANCE: 0.05,
        LEVELUP_JACKPOT_MULT: 6,
        LEVELUP_PITY_INTERVAL: 4,
        LEVELUP_PITY_MULT: 4,
        UPGRADE_PER_LEVELUP: 4,
        LEVELUP_REROLLS_PER_ACT: 2,
        LEVELUP_HEAL_RATIO: 0.25,
        PERFECT_LEGENDARY_AFFIX_COUNT: 4,
        COMMON_SALVAGE_ESSENCE: 2,
        UNCOMMON_SALVAGE_ESSENCE: 3,
        RARE_SALVAGE_ESSENCE: 5,
        EPIC_SALVAGE_ESSENCE: 7,
        NORMAL_REFORGE_ESSENCE_COST: 25,
        LEGENDARY_SALVAGE_ESSENCE: 2,
        PERFECT_LEGENDARY_SALVAGE_ESSENCE: 6,
        REFORGE_ESSENCE_COST: 8,
        AFFIX_CAPS: Object.freeze({
          ...orig.AFFIX_CAPS,
          SKILL_REFUND_COST_RATIO: 0.4,
          PARRY_STAGGER_MS: 1250,
          COMBO_LIGHTNING_PCT: 300,
          PARRY_BURN_SEC: 10,
          PARRY_CHILL_SEC: 9,
          PARRY_STATIC_STACKS: 3,
        }),
      };
    });
    vi.doMock('@/data/enchantments.js', async (importOriginal) => {
      const orig = await importOriginal();
      return {
        ...orig,
        ENCHANTMENT_RULES: Object.freeze({
          ...orig.ENCHANTMENT_RULES,
          ELEMENTAL_PAYOFF_TRIGGER_STACKS: 6,
          ELEMENTAL_PAYOFF_DURATION_MS: 7000,
          ELEMENTAL_PAYOFF_DURATION_SEC: 7,
          ICE_CHILL_BASE_SLOW_PCT: 12,
          ICE_FROSTBIT_SLOW_PCT: 35,
          ICE_FROSTBIT_LIGHTNING_MULT: 1.55,
          FIRE_SCORCHED_LIGHTNING_MULT: 1.5,
          LIGHTNING_SHOCKED_FIRE_MULT: 1.35,
        }),
      };
    });
    vi.doMock('@/data/skills.js', async (importOriginal) => {
      const orig = await importOriginal();
      return {
        ...orig,
        SKILLS: Object.freeze({
          ...orig.SKILLS,
          TACTICAL_SURGE: Object.freeze({
            ...orig.SKILLS.TACTICAL_SURGE,
            comboCost: 6,
            cooldownMs: 7000,
          }),
          BLOOD_PACT: Object.freeze({
            ...orig.SKILLS.BLOOD_PACT,
            comboCost: 18,
            durationMs: 25000,
            lifestealPct: 2,
            attackSpeedBonusPct: 8,
          }),
          NO_MERCY: Object.freeze({
            ...orig.SKILLS.NO_MERCY,
            comboCost: 16,
            durationMs: 22000,
            damageDealtBonusPct: 14,
            damageTakenPenaltyPct: 12,
          }),
        }),
      };
    });
    vi.doMock('@/data/encounters.js', async (importOriginal) => {
      const orig = await importOriginal();
      return {
        ...orig,
        ACT_GAUNTLET_META: Object.freeze({
          act1: Object.freeze({ total: 12, miniBossIndex: 6 }),
          act2: Object.freeze({ total: 18, miniBossIndex: 9 }),
        }),
      };
    });

    const { buildMechanicsGuide: buildMockedGuide } = await import('@/data/mechanicsGuide.js');
    const tabs = buildMockedGuide();

    expect(findItem(tabs, 'gear-rarities').summary).toContain('4 unique affixes');
    expect(findItem(tabs, 'normal-essence-reforge').badge).toBe('25 💎 REFORGE');
    expect(findItem(tabs, 'normal-essence-reforge').summary).toContain('+2/+3/+5/+7 Normal Essence');
    expect(findItem(tabs, 'normal-essence-reforge').summary).toContain('spend 25');
    expect(findItem(tabs, 'legendary-essence-reforge').badge).toBe('8 ✨ REFORGE');
    expect(findItem(tabs, 'legendary-essence-reforge').summary).toContain('+2 Legendary Essence (+6 for Perfect)');
    expect(findItem(tabs, 'legendary-essence-reforge').summary).toContain('spend 8 Legendary Essence');
    expect(findItem(tabs, 'affix-caps').summary).toContain('40% Skill Refund');
    expect(findItem(tabs, 'affix-caps').summary).toContain('1250ms Parry Stagger');
    expect(findItem(tabs, 'affix-caps').summary).toContain('300% Combo Lightning');
    expect(findItem(tabs, 'affix-caps').summary).toContain('10s Parry Burn');
    expect(findItem(tabs, 'affix-caps').summary).toContain('9s Parry Chill');
    expect(findItem(tabs, 'affix-caps').summary).toContain('3× Parry Static');
    expect(findItem(tabs, 'crit-overflow').summary).toContain('90%');
    expect(findItem(tabs, 'crit-overflow').summary).toContain('1:2');
    expect(findItem(tabs, 'stat-caps').summary).toContain('65%');
    expect(findItem(tabs, 'levelup-boons').badge).toBe('4× / 6× BOONS');
    expect(findItem(tabs, 'levelup-boons').summary).toContain('+25% Max HP');
    expect(findItem(tabs, 'levelup-boons').summary).toContain('2 free Act Reroll');
    expect(findItem(tabs, 'levelup-boons').summary).toContain('5% 6× Jackpot');
    expect(findItem(tabs, 'levelup-boons').summary).toContain('4× Empowered pillar on all 4 picks every 4 levels');
    expect(findItem(tabs, 'enchant-swap').summary).toContain('6-hit (7s)');
    expect(findItem(tabs, 'enchant-ice').summary).toContain('-12% to -27%');
    expect(findItem(tabs, 'enchant-ice').summary).toContain('7s Frostbit (-35% max slow, no freeze, and +55% Lightning');
    expect(findItem(tabs, 'enchant-fire').summary).toContain('7s Scorched (full Burn DoT and +50% Lightning');
    expect(findItem(tabs, 'enchant-lightning').summary).toContain('7s Shocked (+35% Fire/Burn');
    const mockedSkills = findItem(tabs, 'combo-skills').summary;
    expect(mockedSkills).toContain('Tactical Surge (6x)');
    expect(mockedSkills).toContain('7s CD');
    expect(mockedSkills).toContain('Blood Pact (18x)');
    expect(mockedSkills).toContain('+2% Lifesteal');
    expect(mockedSkills).toContain('+8% Speed (25s)');
    expect(mockedSkills).toContain('No Mercy (16x)');
    expect(mockedSkills).toContain('+14% DMG dealt/+12% taken (22s)');
    expect(findItem(tabs, 'run-flow').summary).toContain('800ms');
    expect(findItem(tabs, 'act-gauntlets').summary).toContain('12 / 18');
    expect(findItem(tabs, 'act-gauntlets').summary).toContain('+35% Max HP Mini-Boss breather heal');
    expect(findItem(tabs, 'act-gauntlets').summary).toContain('Mini-Bosses Act 1 6/12, Act 2 9/18');
    vi.doUnmock('@/data/skills.js');
  });

  it('handles partial or missing optional constants via safe fallbacks', () => {
    const tabs = buildMechanicsGuide({
      constants: {
        TIMING: {},
        HERO_ARCHETYPES: {},
        AFFIX_CAPS: {},
        STUN_RULES: {},
        RUN_OUTCOMES: {},
        COMBO_MILESTONES: [],
      },
      enchantments: {
        ENCHANTMENT_RULES: {},
        ENCHANTMENTS: {},
        COMBAT_ENCHANTMENT_LIST: [],
        DEFAULT_ENCHANTMENT: '',
      },
      skills: { SKILL_LIST: [] },
      affixes: { RARITY_AFFIX_COUNT: {} },
      encounters: {
        ACT_GAUNTLET_META: {},
        GAUNTLET_TOTAL_ENCOUNTERS: 12,
        GAUNTLET_MINIBOSS_INDEX: 6,
      },
      enemyArchetypes: { ENEMY_ARCHETYPE_META: {}, ENEMY_ARCHETYPE_TIMING: {} },
      items: { ITEM_SLOT_KEYS: {}, RARITY_META: {} },
    });

    const items = flattenGuide(tabs);
    expect(items.length).toBeGreaterThanOrEqual(22);
    for (const item of items) {
      expect(item.summary).not.toMatch(/NaN|undefined|null/);
    }
    expect(findItem(tabs, 'act-gauntlets').summary).toContain('12 fights');
    expect(findItem(tabs, 'act-gauntlets').summary).toContain('Mini-Boss 6/12');
    expect(findItem(tabs, 'act-gauntlets').summary).toContain('+40% Max HP Mini-Boss breather heal');
    expect(findItem(tabs, 'gear-rarities').summary).toContain('3 unique affixes');
    expect(findItem(tabs, 'normal-essence-reforge').summary).toContain('+1/+2/+3/+4 Normal Essence');
    expect(findItem(tabs, 'normal-essence-reforge').summary).toContain('spend 20');
    expect(findItem(tabs, 'legendary-essence-reforge').summary).toContain('spend 5 Legendary Essence');
  });

  it('filters mechanics across all tabs case-insensitively and returns null for empty queries', () => {
    const tabs = buildMechanicsGuide();
    expect(filterMechanicsGuide(tabs, '')).toBeNull();
    expect(filterMechanicsGuide(tabs, '   ')).toBeNull();

    const frostbitMatches = filterMechanicsGuide(tabs, 'FROSTBIT');
    expect(frostbitMatches.some((item) => item.id === 'enchant-ice')).toBe(true);
    expect(frostbitMatches.find((item) => item.id === 'enchant-ice').tabLabel).toBe('Elements');

    const scorchedMatches = filterMechanicsGuide(tabs, 'scorched');
    expect(scorchedMatches).toHaveLength(1);
    expect(scorchedMatches[0].id).toBe('enchant-fire');

    const shockedMatches = filterMechanicsGuide(tabs, 'SHOCKED');
    expect(shockedMatches).toHaveLength(1);
    expect(shockedMatches[0].id).toBe('enchant-lightning');

    const reforgeMatches = filterMechanicsGuide(tabs, 'reforge');
    expect(reforgeMatches).toHaveLength(2);
    expect(reforgeMatches.map((item) => item.id)).toEqual([
      'normal-essence-reforge',
      'legendary-essence-reforge',
    ]);
    expect(reforgeMatches.every((item) => item.tabLabel === 'Loot & Runs')).toBe(true);

    expect(filterMechanicsGuide(tabs, 'BRITTLE')).toEqual([]);
    expect(filterMechanicsGuide(tabs, 'AEGIS')).toEqual([]);

    const parryMatches = filterMechanicsGuide(tabs, 'parry');
    expect(parryMatches.length).toBeGreaterThanOrEqual(3);
    expect(parryMatches.some((item) => item.id === 'active-parry')).toBe(true);
    expect(parryMatches.some((item) => item.id === 'parry-lockout')).toBe(true);

    const hardcoreMatches = filterMechanicsGuide(tabs, 'hardcore');
    expect(hardcoreMatches).toHaveLength(1);
    expect(hardcoreMatches[0].id).toBe('hardcore-mode');
    expect(hardcoreMatches[0].tabLabel).toBe('Loot & Runs');
    expect(hardcoreMatches[0].summary).toContain('4 total');
    expect(hardcoreMatches[0].summary).toMatch(/Pause/);

    expect(filterMechanicsGuide(tabs, 'zzzz-no-match')).toEqual([]);
  });

  it('keeps SAVE_COMPATIBILITY unchanged at v3', () => {
    expect(SAVE_COMPATIBILITY).toBe(3);
  });
});
