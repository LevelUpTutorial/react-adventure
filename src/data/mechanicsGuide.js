/* Constant-driven, ultra-brief Mechanics Guide builder.
 * Derives every displayed balance value directly from src/data/* constants at call time
 * so guide copy never drifts from live combat, affix, skill, or gauntlet rules. */

import {
  AFFIX_CAPS,
  COMBO_MILESTONES,
  COMMON_SALVAGE_ESSENCE,
  CRIT_OVERFLOW_TO_DAMAGE_RATIO,
  EPIC_SALVAGE_ESSENCE,
  GAME_MODES,
  GAME_MODE_META,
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
  STUN_RULES,
  TIMING,
  UNCOMMON_SALVAGE_ESSENCE,
  UPGRADE_PER_LEVELUP,
} from '@/data/constants.js';
import {
  COMBAT_ENCHANTMENT_LIST,
  DEFAULT_ENCHANTMENT,
  ENCHANTMENTS,
  ENCHANTMENT_RULES,
  ID_FIRE,
  ID_ICE,
  ID_LIGHTNING,
  getIceChillSlowPctForStacks,
} from '@/data/enchantments.js';
import {
  SKILLS,
  SKILL_BLOOD_PACT,
  SKILL_LIST,
  SKILL_NO_MERCY,
  SKILL_RULES,
  SKILL_TACTICAL_SURGE,
} from '@/data/skills.js';
import { RARITY_AFFIX_COUNT } from '@/data/affixes.js';
import {
  ACT_GAUNTLET_META,
  GAUNTLET_MINIBOSS_INDEX,
  GAUNTLET_TOTAL_ENCOUNTERS,
} from '@/data/encounters.js';
import {
  ARCHETYPE_ARMORED,
  ARCHETYPE_COUNTER,
  ARCHETYPE_DISRUPTOR,
  ARCHETYPE_ENRAGER,
  ARCHETYPE_FLURRY,
  ENEMY_ARCHETYPE_META,
  ENEMY_ARCHETYPE_TIMING,
} from '@/data/enemyArchetypes.js';
import { ITEM_SLOT_KEYS, RARITY_META } from '@/data/items.js';

export const GUIDE_TAB_IDS = Object.freeze({
  RHYTHM: 'rhythm',
  ELEMENTS: 'elements',
  ENEMIES: 'enemies',
  LOOT: 'loot',
});

function numOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function formatMsToSec(ms) {
  const sec = Number((ms / 1000).toFixed(2));
  return `${sec}s`;
}

function formatMult(mult) {
  return `${Number(mult.toFixed(2))}×`;
}

function formatRatio(ratio) {
  const clean = Number(ratio.toFixed(2));
  return clean === 1 ? '1:1' : `1:${clean}`;
}

function formatActRange(startNum, endNum) {
  return startNum === endNum ? `Act ${startNum}` : `Acts ${startNum}–${endNum}`;
}

function summarizeGauntlets(actGauntletMeta, fallbackTotal, fallbackMiniBoss) {
  const entries = Object.entries(actGauntletMeta || {})
    .map(([actId, meta]) => {
      const match = /^act(\d+)$/i.exec(actId);
      const actNum = match ? Number(match[1]) : 0;
      return {
        actNum,
        total: numOr(meta?.total, fallbackTotal),
        miniBossIndex: numOr(meta?.miniBossIndex, fallbackMiniBoss),
      };
    })
    .filter((item) => item.actNum > 0)
    .sort((a, b) => a.actNum - b.actNum);

  if (entries.length === 0) {
    const total = numOr(fallbackTotal, 10);
    const mini = numOr(fallbackMiniBoss, 5);
    return {
      lengthsLabel: `${total}`,
      breakdownLabel: `Mini-Boss ${mini}/${total}, Boss ${total}/${total}`,
    };
  }

  const distinctTotals = [...new Set(entries.map((entry) => entry.total))];
  const groups = [];
  for (const entry of entries) {
    const prev = groups[groups.length - 1];
    if (
      prev
      && prev.total === entry.total
      && prev.miniBossIndex === entry.miniBossIndex
      && prev.endNum + 1 === entry.actNum
    ) {
      prev.endNum = entry.actNum;
    } else {
      groups.push({
        startNum: entry.actNum,
        endNum: entry.actNum,
        total: entry.total,
        miniBossIndex: entry.miniBossIndex,
      });
    }
  }

  const breakdownLabel = `Mini-Bosses ${groups
    .map((group) => `${formatActRange(group.startNum, group.endNum)} ${group.miniBossIndex}/${group.total}`)
    .join(', ')}`;

  return {
    lengthsLabel: distinctTotals.join(' / '),
    breakdownLabel,
  };
}

/**
 * Builds the tabbed Mechanics Guide purely from live game constants.
 * Optional `sources` overrides allow deterministic testing of custom or partial constant sets.
 */
export function buildMechanicsGuide(sources = {}) {
  const c = sources.constants || null;
  const timing = c?.TIMING ?? TIMING;
  const archetypes = c?.HERO_ARCHETYPES ?? HERO_ARCHETYPES;
  const affixCaps = c?.AFFIX_CAPS ?? AFFIX_CAPS;
  const stunRules = c?.STUN_RULES ?? STUN_RULES;
  const runOutcomes = c?.RUN_OUTCOMES ?? RUN_OUTCOMES;
  const gameModes = c?.GAME_MODES ?? GAME_MODES;
  const gameModeMeta = c?.GAME_MODE_META ?? GAME_MODE_META;
  const comboMilestones = Array.isArray(c?.COMBO_MILESTONES) ? c.COMBO_MILESTONES : COMBO_MILESTONES;

  const enchRules = sources.enchantments?.ENCHANTMENT_RULES ?? ENCHANTMENT_RULES;
  const enchMap = sources.enchantments?.ENCHANTMENTS ?? ENCHANTMENTS;
  const enchList = sources.enchantments?.COMBAT_ENCHANTMENT_LIST ?? COMBAT_ENCHANTMENT_LIST;
  const defaultEnchId = sources.enchantments?.DEFAULT_ENCHANTMENT ?? DEFAULT_ENCHANTMENT;

  const skillList = sources.skills?.SKILL_LIST ?? SKILL_LIST;
  const skillsMap = sources.skills?.SKILLS ?? SKILLS;
  const skillRules = sources.skills?.SKILL_RULES ?? SKILL_RULES;
  const rarityAffixCount = sources.affixes?.RARITY_AFFIX_COUNT ?? RARITY_AFFIX_COUNT;
  const actGauntletMeta = sources.encounters?.ACT_GAUNTLET_META ?? ACT_GAUNTLET_META;
  const fallbackTotal = sources.encounters?.GAUNTLET_TOTAL_ENCOUNTERS ?? GAUNTLET_TOTAL_ENCOUNTERS;
  const fallbackMiniBoss = sources.encounters?.GAUNTLET_MINIBOSS_INDEX ?? GAUNTLET_MINIBOSS_INDEX;

  const enemyMeta = sources.enemyArchetypes?.ENEMY_ARCHETYPE_META ?? ENEMY_ARCHETYPE_META;
  const enemyTiming = sources.enemyArchetypes?.ENEMY_ARCHETYPE_TIMING ?? ENEMY_ARCHETYPE_TIMING;
  const itemSlotKeys = sources.items?.ITEM_SLOT_KEYS ?? ITEM_SLOT_KEYS;
  const rarityMeta = sources.items?.RARITY_META ?? RARITY_META;

  // --- Rhythm & Classes constants ---
  const goodHalfMs = numOr(timing?.GOOD_HALF_MS, 135);
  const perfectHalfMs = numOr(timing?.PERFECT_HALF_MS, 46);
  const lightningGoodBonusPct = Math.round((numOr(timing?.LIGHTNING_GOOD_ZONE_MULT, 1.05) - 1) * 100);
  const perfectDmgPct = Math.round((numOr(timing?.PERFECT_DAMAGE_MULT, 1.35) - 1) * 100);
  const perfectCritBonus = numOr(timing?.PERFECT_CRIT_BONUS, 15);

  const escalationStep = numOr(timing?.ESCALATION_STEP_COMBO, 5);
  const escalationDmgPct = numOr(timing?.ESCALATION_DMG_PER_TIER, 25);
  const escalationSpeedPct = Math.round(numOr(timing?.ESCALATION_SPEED_PER_TIER, 0.07) * 100);
  const milestonesLabel = (comboMilestones && comboMilestones.length > 0 ? comboMilestones : [15, 25, 50])
    .map((m) => `${m}x`)
    .join('/');

  const counterMult = formatMult(numOr(timing?.COUNTER_DAMAGE_MULT, 1.3));
  const tightPct = Math.round(numOr(timing?.TIGHT_PARRY_WINDOW_MULT, 0.6) * 100);
  const minParryMs = numOr(timing?.MIN_PARRY_WINDOW_MS, 130);
  const parryLockoutMs = numOr(timing?.PARRY_LOCKOUT_MS, 550);

  const vanguard = archetypes?.[GENDER_MALE] || {};
  const duelist = archetypes?.[GENDER_FEMALE] || {};
  const vanguardTitle = vanguard.title || 'Vanguard';
  const vanguardRole = vanguard.roleTag || 'Breaker';
  const vanguardHp = numOr(vanguard.base_health, 416);
  const vanguardCd = numOr(vanguard.attack_speed, 1540);
  const vanguardParry = numOr(vanguard.parry_window_ms, 265);
  const heavyChargeMs = numOr(timing?.HEAVY_CHARGE_MS, 240);
  const heavyStaggerMs = numOr(timing?.HEAVY_STAGGER_MS, 480);

  const duelistTitle = duelist.title || 'Duelist';
  const duelistRole = duelist.roleTag || 'Striker';
  const duelistHp = numOr(duelist.base_health, 264);
  const duelistCd = numOr(duelist.attack_speed, 1260);
  const duelistParry = numOr(duelist.parry_window_ms, 215);
  const followupMs = numOr(timing?.FOLLOWUP_DURATION_MS, 680);

  // --- Enchantments & Skills constants ---
  const enchantStrip = (Array.isArray(enchList) && enchList.length > 0 ? enchList : [])
    .map((entry) => entry.icon || entry.label)
    .join(' | ') || '🔥 | ❄️ | ⚡';
  const defaultEnchLabel = enchMap?.[defaultEnchId]?.label || defaultEnchId || 'Fire';

  const buildupMax = numOr(enchRules?.ELEMENTAL_BUILDUP_MAX_STACKS, 4);
  const payoffTrigger = numOr(enchRules?.ELEMENTAL_PAYOFF_TRIGGER_STACKS, 5);
  const payoffSec = formatMsToSec(numOr(enchRules?.ELEMENTAL_PAYOFF_DURATION_MS, 6000));

  const firePiercePct = Math.round(numOr(enchRules?.FIRE_SHIELD_PIERCE_HP_RATIO, 0.3) * 100);
  const fireShieldPct = Math.round(numOr(enchRules?.FIRE_SHIELD_DAMAGE_RATIO, 0.75) * 100);
  const fireBurnSec = numOr(enchRules?.FIRE_BURN_DURATION_SEC, 4);
  const scorchedLightningPct = Math.round((numOr(enchRules?.FIRE_SCORCHED_LIGHTNING_MULT, 1.45) - 1) * 100);

  const iceBaseSlowPct = numOr(enchRules?.ICE_CHILL_BASE_SLOW_PCT, 10);
  const iceSlowPerStack = numOr(enchRules?.ICE_CHILL_SLOW_PCT_PER_STACK, 5);
  const iceMaxStacks = numOr(enchRules?.ICE_CHILL_MAX_STACKS, 4);
  const iceBuildupMaxSlowPct = getIceChillSlowPctForStacks(iceMaxStacks, {
    ICE_CHILL_BASE_SLOW_PCT: iceBaseSlowPct,
    ICE_CHILL_SLOW_PCT_PER_STACK: iceSlowPerStack,
    ICE_CHILL_MAX_STACKS: iceMaxStacks,
  });
  const iceChillSec = formatMsToSec(numOr(enchRules?.ICE_CHILL_DURATION_MS, 4000));
  const iceFrostbitSlowPct = numOr(enchRules?.ICE_FROSTBIT_SLOW_PCT, 30);
  const frostbitLightningPct = Math.round((numOr(enchRules?.ICE_FROSTBIT_LIGHTNING_MULT, 1.45) - 1) * 100);

  const staticMax = numOr(enchRules?.LIGHTNING_STATIC_MAX_STACKS, 4);
  const shockedFirePct = Math.round((numOr(enchRules?.LIGHTNING_SHOCKED_FIRE_MULT, 1.4) - 1) * 100);
  const lightningCdMs = numOr(enchRules?.LIGHTNING_ATTACK_SPEED_BONUS_MS, 150);
  const lightningPerfectCombo = numOr(enchRules?.LIGHTNING_PERFECT_COMBO_BONUS, 1);
  const interruptStunMs = numOr(stunRules?.INTERRUPT_STUN_BONUS_MS, 750);

  const surgeSkill = skillsMap?.[SKILL_TACTICAL_SURGE]
    || (Array.isArray(skillList) ? skillList.find((s) => s.id === SKILL_TACTICAL_SURGE) : null)
    || {};
  const bloodSkill = skillsMap?.[SKILL_BLOOD_PACT]
    || (Array.isArray(skillList) ? skillList.find((s) => s.id === SKILL_BLOOD_PACT) : null)
    || {};
  const mercySkill = skillsMap?.[SKILL_NO_MERCY]
    || (Array.isArray(skillList) ? skillList.find((s) => s.id === SKILL_NO_MERCY) : null)
    || {};

  const surgeName = surgeSkill.name || 'Tactical Surge';
  const surgeCost = numOr(surgeSkill.comboCost, numOr(skillRules?.TACTICAL_SURGE_COST, 5));
  const surgeCdSec = formatMsToSec(
    numOr(surgeSkill.cooldownMs, numOr(skillRules?.TACTICAL_SURGE_COOLDOWN_MS, 5000)),
  );

  const bloodName = bloodSkill.name || 'Blood Pact';
  const bloodCost = numOr(bloodSkill.comboCost, numOr(skillRules?.BLOOD_PACT_COST, 15));
  const bloodDurSec = formatMsToSec(
    numOr(bloodSkill.durationMs, numOr(skillRules?.BLOOD_PACT_DURATION_MS, 20000)),
  );
  const bloodLifestealPct = numOr(
    bloodSkill.lifestealPct,
    numOr(skillRules?.BLOOD_PACT_LIFESTEAL_PCT, 0.5),
  );
  const bloodSpeedPct = numOr(
    bloodSkill.attackSpeedBonusPct,
    numOr(skillRules?.BLOOD_PACT_ATTACK_SPEED_PCT, 5),
  );

  const mercyName = mercySkill.name || 'No Mercy';
  const mercyCost = numOr(mercySkill.comboCost, numOr(skillRules?.NO_MERCY_COST, 15));
  const mercyDurSec = formatMsToSec(
    numOr(mercySkill.durationMs, numOr(skillRules?.NO_MERCY_DURATION_MS, 20000)),
  );
  const mercyDealtPct = numOr(
    mercySkill.damageDealtBonusPct,
    numOr(skillRules?.NO_MERCY_DAMAGE_DEALT_PCT, 10),
  );
  const mercyTakenPct = numOr(
    mercySkill.damageTakenPenaltyPct,
    numOr(skillRules?.NO_MERCY_DAMAGE_TAKEN_PCT, 10),
  );

  const maxStuns = numOr(stunRules?.MAX_STUNS_PER_ENCOUNTER, 3);
  const stunImmunityTurns = numOr(stunRules?.IMMUNITY_TURNS_AFTER_STUN, 1);
  const stunDrPct = Math.round(numOr(stunRules?.DR_DURATION_MULT_PER_STUN, 0.5) * 100);

  // --- Enemies & Gauntlets constants ---
  const armorRedPct = Math.round((1 - numOr(enemyTiming?.ARMOR_DAMAGE_MULT, 0.5)) * 100);
  const flurryGapMs = numOr(enemyTiming?.FLURRY_GAP_MS, 540);
  const disruptorCastSec = formatMsToSec(numOr(enemyTiming?.DISRUPTOR_CAST_MS, 1450));
  const disruptorHexSec = formatMsToSec(numOr(enemyTiming?.DISRUPTOR_HEX_DURATION_MS, 4800));
  const counterActiveSec = formatMsToSec(numOr(enemyTiming?.COUNTER_ACTIVE_MS, 2000));
  const enragerFasterPct = Math.round((1 - numOr(enemyTiming?.ENRAGER_SPEED_MULT, 0.76)) * 100);
  const enragerHeavyMinMs = numOr(enemyTiming?.ENRAGER_HEAVY_WINDUP_MIN_MS, 1450);
  const enragerHeavyMaxMs = numOr(enemyTiming?.ENRAGER_HEAVY_WINDUP_MAX_MS, 1800);
  const enragerHeavyMult = formatMult(numOr(enemyTiming?.ENRAGER_HEAVY_DMG_MULT, 1.6));

  const gauntletSummary = summarizeGauntlets(actGauntletMeta, fallbackTotal, fallbackMiniBoss);
  const miniBossHealPct = Math.round(
    numOr(c ? c.MINI_BOSS_HEAL_PCT : MINI_BOSS_HEAL_PCT, 0.4) * 100,
  );

  // --- Loot, Caps & Run Flow constants ---
  const slotCount = Object.keys(itemSlotKeys || {}).length || 6;
  const rarityCount = Object.keys(rarityMeta || {}).length || 6;
  const uncommonAffixes = numOr(rarityAffixCount?.uncommon, 1);
  const epicAffixes = numOr(rarityAffixCount?.epic, 2);
  const perfectAffixes = numOr(
    c ? c.PERFECT_LEGENDARY_AFFIX_COUNT : rarityAffixCount?.perfectLegendary,
    numOr(PERFECT_LEGENDARY_AFFIX_COUNT, 3),
  );
  const commonSalvage = numOr(
    c ? c.COMMON_SALVAGE_ESSENCE : COMMON_SALVAGE_ESSENCE,
    1,
  );
  const uncommonSalvage = numOr(
    c ? c.UNCOMMON_SALVAGE_ESSENCE : UNCOMMON_SALVAGE_ESSENCE,
    2,
  );
  const rareSalvage = numOr(
    c ? c.RARE_SALVAGE_ESSENCE : RARE_SALVAGE_ESSENCE,
    3,
  );
  const epicSalvage = numOr(
    c ? c.EPIC_SALVAGE_ESSENCE : EPIC_SALVAGE_ESSENCE,
    4,
  );
  const normalReforgeCost = numOr(
    c ? c.NORMAL_REFORGE_ESSENCE_COST : NORMAL_REFORGE_ESSENCE_COST,
    20,
  );
  const legendarySalvage = numOr(
    c ? c.LEGENDARY_SALVAGE_ESSENCE : LEGENDARY_SALVAGE_ESSENCE,
    1,
  );
  const perfectSalvage = numOr(
    c ? c.PERFECT_LEGENDARY_SALVAGE_ESSENCE : PERFECT_LEGENDARY_SALVAGE_ESSENCE,
    3,
  );
  const reforgeCost = numOr(
    c ? c.REFORGE_ESSENCE_COST : REFORGE_ESSENCE_COST,
    5,
  );

  const skillRefundPct = Math.round(numOr(affixCaps?.SKILL_REFUND_COST_RATIO, 0.5) * 100);
  const parryStaggerMs = numOr(affixCaps?.PARRY_STAGGER_MS, 1000);
  const comboLightningPct = numOr(affixCaps?.COMBO_LIGHTNING_PCT, 250);
  const parryBurnSec = numOr(affixCaps?.PARRY_BURN_SEC, 8);
  const parryChillSec = numOr(affixCaps?.PARRY_CHILL_SEC, 8);
  const parryStaticStacks = numOr(affixCaps?.PARRY_STATIC_STACKS, 2);

  const maxCritPct = numOr(c ? c.MAX_CRIT_CHANCE : MAX_CRIT_CHANCE, 100);
  const critOverflowLabel = formatRatio(
    numOr(c ? c.CRIT_OVERFLOW_TO_DAMAGE_RATIO : CRIT_OVERFLOW_TO_DAMAGE_RATIO, 1),
  );
  const maxEvadePct = numOr(c ? c.MAX_EVADE_CHANCE : MAX_EVADE_CHANCE, 50);
  const maxDrPct = numOr(c ? c.MAX_DAMAGE_REDUCTION : MAX_DAMAGE_REDUCTION, 85);
  const minAttackSpeedMs = numOr(c ? c.MIN_ATTACK_SPEED : MIN_ATTACK_SPEED, 350);

  const outcomeList = [
    runOutcomes?.VICTORY || 'victory',
    runOutcomes?.DEFEAT || 'defeat',
    runOutcomes?.RETREAT || 'retreat',
  ].join(' / ');
  const inputGuardMs = numOr(c ? c.RUN_SUMMARY_INPUT_GUARD_MS : RUN_SUMMARY_INPUT_GUARD_MS, 600);

  const jackpotChancePct = Math.round(
    numOr(c ? c.LEVELUP_JACKPOT_CHANCE : LEVELUP_JACKPOT_CHANCE, 0.01) * 100,
  );
  const jackpotMult = numOr(
    c ? c.LEVELUP_JACKPOT_MULT : LEVELUP_JACKPOT_MULT,
    5,
  );
  const pityInterval = numOr(
    c ? c.LEVELUP_PITY_INTERVAL : LEVELUP_PITY_INTERVAL,
    5,
  );
  const pityMult = numOr(
    c ? c.LEVELUP_PITY_MULT : LEVELUP_PITY_MULT,
    3,
  );
  const picksPerLevelUp = numOr(
    c ? c.UPGRADE_PER_LEVELUP : UPGRADE_PER_LEVELUP,
    3,
  );
  const rerollsPerAct = numOr(
    c ? c.LEVELUP_REROLLS_PER_ACT : LEVELUP_REROLLS_PER_ACT,
    1,
  );
  const levelUpHealPct = Math.round(
    numOr(c ? c.LEVELUP_HEAL_RATIO : LEVELUP_HEAL_RATIO, 0.2) * 100,
  );

  const fireMeta = enchMap?.[ID_FIRE] || { icon: '🔥', label: 'Fire', accent: '#f97316' };
  const iceMeta = enchMap?.[ID_ICE] || { icon: '❄️', label: 'Ice', accent: '#38bdf8' };
  const lightningMeta = enchMap?.[ID_LIGHTNING] || { icon: '⚡', label: 'Lightning', accent: '#facc15' };

  return [
    {
      id: GUIDE_TAB_IDS.RHYTHM,
      label: 'Rhythm',
      icon: '⚔',
      items: [
        {
          id: 'strike-timing',
          badge: 'STRIKE',
          title: 'Sweet Spots',
          accent: '#facc15',
          summary: `Tap STRIKE in Good (±${goodHalfMs}ms, +${lightningGoodBonusPct}% on Lightning) or Perfect (±${perfectHalfMs}ms) for +${perfectDmgPct}% damage and +${perfectCritBonus}% Crit as the zone shifts.`,
        },
        {
          id: 'combo-escalation',
          badge: `${escalationStep}x TIER`,
          title: 'Combo Escalation',
          accent: '#fb923c',
          summary: `Every ${escalationStep}x Combo adds +${escalationDmgPct}% damage and +${escalationSpeedPct}% cursor tempo, with surge milestones at ${milestonesLabel}.`,
        },
        {
          id: 'active-parry',
          badge: 'PARRY',
          title: 'Normal → Tight Parry',
          accent: '#facc15',
          summary: `Parrying deals a ${counterMult} Riposte and narrows the next window to Tight (${tightPct}%, min ${minParryMs}ms); missing Tight deals damage and resets to Normal keeping Combo, while missing Normal resets Combo.`,
        },
        {
          id: 'parry-lockout',
          badge: `${parryLockoutMs}ms`,
          title: 'Parry Lockout',
          accent: '#f87171',
          summary: `Tapping COUNTER too early triggers a ${parryLockoutMs}ms lockout before you can parry again.`,
        },
        {
          id: 'class-vanguard',
          badge: vanguardRole.toUpperCase(),
          title: vanguardTitle,
          accent: '#60a5fa',
          summary: `${vanguardTitle} (${vanguardHp} HP, ${vanguardCd}ms CD, ${vanguardParry}ms Parry): hold STRIKE ${heavyChargeMs}ms for a shield-breaking Heavy (+${heavyStaggerMs}ms stagger) and gain Parry Shield.`,
        },
        {
          id: 'class-duelist',
          badge: duelistRole.toUpperCase(),
          title: duelistTitle,
          accent: '#e879f9',
          summary: `${duelistTitle} (${duelistHp} HP, ${duelistCd}ms CD, ${duelistParry}ms Parry): Perfect hits open a ${followupMs}ms Double-Beat bonus strike that never breaks Combo if skipped.`,
        },
      ],
    },
    {
      id: GUIDE_TAB_IDS.ELEMENTS,
      label: 'Elements',
      icon: '🔥',
      items: [
        {
          id: 'enchant-swap',
          badge: `${payoffTrigger}-HIT ROTATE`,
          title: 'Live Element Rotation',
          accent: '#94a3b8',
          summary: `Tap ${enchantStrip} (or Q/W/E) mid-fight without pausing (starts on ${defaultEnchLabel}) to build 1 stack/hit into ${payoffTrigger}-hit (${payoffSec}) non-refreshable payoffs that reset stacks on expiry.`,
        },
        {
          id: 'enchant-fire',
          badge: `${fireMeta.icon} ${fireMeta.label.toUpperCase()}`,
          title: 'Fire (Burn → Scorched)',
          accent: fireMeta.accent || '#f97316',
          summary: `Pierces ${firePiercePct}% HP and deals ${fireShieldPct}% shield damage, stacking Burn (1–${buildupMax}×, ${fireBurnSec}s) until hit ${payoffTrigger} triggers ${payoffSec} Scorched (full Burn DoT and +${scorchedLightningPct}% Lightning damage).`,
        },
        {
          id: 'enchant-ice',
          badge: `${iceMeta.icon} ${iceMeta.label.toUpperCase()}`,
          title: 'Ice (Chill → Frostbit)',
          accent: iceMeta.accent || '#38bdf8',
          summary: `Stacks Chill (-${iceBaseSlowPct}% to -${iceBuildupMaxSlowPct}%, +${iceSlowPerStack}%/hit for ${iceChillSec}) until hit ${payoffTrigger} triggers ${payoffSec} Frostbit (-${iceFrostbitSlowPct}% max slow, no freeze, and +${frostbitLightningPct}% Lightning damage).`,
        },
        {
          id: 'enchant-lightning',
          badge: `${lightningMeta.icon} ${lightningMeta.label.toUpperCase()}`,
          title: 'Lightning (Static → Shocked)',
          accent: lightningMeta.accent || '#facc15',
          summary: `Stacks Static (1–${staticMax}×) until hit ${payoffTrigger} triggers ${payoffSec} Shocked (+${shockedFirePct}% Fire/Burn damage), interrupts Heavy/Hex (+${interruptStunMs}ms), trims -${lightningCdMs}ms CD, widens Good +${lightningGoodBonusPct}%, and adds +${lightningPerfectCombo} Perfect Combo.`,
        },
        {
          id: 'combo-skills',
          badge: 'SKILLS',
          title: 'Combo Skills',
          accent: '#22c55e',
          summary: `Spend Combo in parallel (no self-stacking): ${surgeName} (${surgeCost}x) interrupts Hex/Heavy/Stance (${surgeCdSec} CD), ${bloodName} (${bloodCost}x) grants +${bloodLifestealPct}% Lifesteal (overheal→Shield) & +${bloodSpeedPct}% Speed (${bloodDurSec}), and ${mercyName} (${mercyCost}x) adds +${mercyDealtPct}% DMG dealt/+${mercyTakenPct}% taken (${mercyDurSec}).`,
        },
        {
          id: 'anti-stunlock',
          badge: `MAX ${maxStuns}`,
          title: 'Anti-Stunlock',
          accent: '#c084fc',
          summary: `Enemies cap at ${maxStuns} stuns per fight, gain ${stunImmunityTurns}-cycle immunity after each stun, and scale extra stun delay by ${stunDrPct}% DR.`,
        },
      ],
    },
    {
      id: GUIDE_TAB_IDS.ENEMIES,
      label: 'Enemies',
      icon: '🛡',
      items: [
        {
          id: 'archetype-armored',
          badge: enemyMeta?.[ARCHETYPE_ARMORED]?.badge || '🛡 ARMORED',
          title: 'Armored',
          accent: enemyMeta?.[ARCHETYPE_ARMORED]?.color || '#fbbf24',
          summary: `Cuts non-Fire HP damage by ${armorRedPct}% until its Armor Shield breaks via Fire or Heavy/Perfect hits.`,
        },
        {
          id: 'archetype-flurry',
          badge: enemyMeta?.[ARCHETYPE_FLURRY]?.badge || '⚔ FLURRY',
          title: 'Flurry',
          accent: enemyMeta?.[ARCHETYPE_FLURRY]?.color || '#38bdf8',
          summary: `Unleashes rapid multi-beat bursts (${flurryGapMs}ms gap) needing chained Parries, slowed up to -${iceFrostbitSlowPct}% by Ice Chill/Frostbit.`,
        },
        {
          id: 'archetype-disruptor',
          badge: enemyMeta?.[ARCHETYPE_DISRUPTOR]?.badge || '🔮 CASTER',
          title: 'Disruptor / Caster',
          accent: enemyMeta?.[ARCHETYPE_DISRUPTOR]?.color || '#c084fc',
          summary: `Channels a ${disruptorCastSec} Hex that shrinks your Perfect zone for ${disruptorHexSec} unless interrupted by Lightning or ${surgeName}.`,
        },
        {
          id: 'archetype-counter',
          badge: enemyMeta?.[ARCHETYPE_COUNTER]?.badge || '👁 COUNTER',
          title: 'Counter-Stance',
          accent: enemyMeta?.[ARCHETYPE_COUNTER]?.color || '#fb7185',
          summary: `Enters a ${counterActiveSec} reflective stance punishing STRIKE taps; hold fire while Burn ticks or break it with ${surgeName}, and your Strike timer resets cleanly to the left.`,
        },
        {
          id: 'archetype-enrager',
          badge: enemyMeta?.[ARCHETYPE_ENRAGER]?.badge || '🔥 ENRAGER',
          title: 'Enrager',
          accent: enemyMeta?.[ARCHETYPE_ENRAGER]?.color || '#fb923c',
          summary: `Accelerates ${enragerFasterPct}% when enraged and channels ${enragerHeavyMinMs}–${enragerHeavyMaxMs}ms Heavy Slams (${enragerHeavyMult} dmg) interruptible with Lightning or ${surgeName}.`,
        },
        {
          id: 'act-gauntlets',
          badge: gauntletSummary.lengthsLabel,
          title: 'Act Gauntlets & Mini-Boss Heal',
          accent: '#facc15',
          summary: `Gauntlets span ${gauntletSummary.lengthsLabel} fights with persistent HP and a +${miniBossHealPct}% Max HP Mini-Boss breather heal (${gauntletSummary.breakdownLabel}).`,
        },
      ],
    },
    {
      id: GUIDE_TAB_IDS.LOOT,
      label: 'Loot & Runs',
      icon: '💎',
      items: [
        {
          id: 'gear-rarities',
          badge: `${slotCount} SLOTS`,
          title: 'Rarities & Affixes',
          accent: '#c084fc',
          summary: `${slotCount} gear slots roll across ${rarityCount} rarities: Uncommon/Rare carry ${uncommonAffixes} trigger affix, Epic/Legendary carry ${epicAffixes}, and Perfect Legendaries carry ${perfectAffixes} unique affixes.`,
        },
        {
          id: 'normal-essence-reforge',
          badge: `${normalReforgeCost} 💎 REFORGE`,
          title: 'Normal Essence & Reforge',
          accent: '#38bdf8',
          summary: `Salvaging Common/Uncommon/Rare/Epic gear grants +${commonSalvage}/+${uncommonSalvage}/+${rareSalvage}/+${epicSalvage} Normal Essence; spend ${normalReforgeCost} to re-roll same-slot drops at their rarity or higher up to Epic.`,
        },
        {
          id: 'legendary-essence-reforge',
          badge: `${reforgeCost} ✨ REFORGE`,
          title: 'Legendary Essence & Reforge',
          accent: '#facc15',
          summary: `Discarding or replacing Legendaries grants +${legendarySalvage} Legendary Essence (+${perfectSalvage} for Perfect); spend ${reforgeCost} Legendary Essence to repeatedly Reforge Legendary+ drops in the same slot (Perfects stay Perfect).`,
        },
        {
          id: 'affix-caps',
          badge: 'CAPS',
          title: 'Affix Stacking Caps',
          accent: '#fb923c',
          summary: `Affix totals cap at ${skillRefundPct}% Skill Refund, ${parryStaggerMs}ms Parry Stagger, ${comboLightningPct}% Combo Lightning, ${parryBurnSec}s Parry Burn, ${parryChillSec}s Parry Chill, and ${parryStaticStacks}× Parry Static.`,
        },
        {
          id: 'crit-overflow',
          badge: `${maxCritPct}%+`,
          title: 'Crit Overflow',
          accent: '#facc15',
          summary: `Crit Chance caps at ${maxCritPct}% and converts every excess point ${critOverflowLabel} into bonus Crit Damage.`,
        },
        {
          id: 'stat-caps',
          badge: 'LIMITS',
          title: 'Evade & Stat Caps',
          accent: '#38bdf8',
          summary: `Evade (Parry Agility) caps at ${maxEvadePct}%, Damage Reduction caps at ${maxDrPct}%, and Hero Cooldown floors at ${minAttackSpeedMs}ms.`,
        },
        {
          id: 'levelup-boons',
          badge: `${pityMult}× / ${jackpotMult}× BOONS`,
          title: 'Level-Up Boons & Reroll',
          accent: '#facc15',
          summary: `Level-ups restore +${levelUpHealPct}% Max HP, grant ${rerollsPerAct} free Act Reroll, roll a ${jackpotChancePct}% ${jackpotMult}× Jackpot per pick, and guarantee a ${pityMult}× Empowered pillar on all ${picksPerLevelUp} picks every ${pityInterval} levels.`,
        },
        {
          id: 'run-flow',
          badge: 'RUNS',
          title: 'Run Summary & City Retreat',
          accent: '#22c55e',
          summary: `Every ${outcomeList} opens Run Summary (${inputGuardMs}ms guard), and tapping City pauses for retreat confirmation before restoring full HP and resetting gauntlet progress.`,
        },
        {
          id: 'hardcore-mode',
          badge: `${(gameModeMeta?.[gameModes?.HARDCORE || 'hardcore']?.icon || '💀')} ${(gameModeMeta?.[gameModes?.HARDCORE || 'hardcore']?.label || 'Hardcore').toUpperCase()}`,
          title: `${gameModeMeta?.[gameModes?.HARDCORE || 'hardcore']?.label || 'Hardcore'} Mode`,
          accent: '#f87171',
          summary: `${gameModeMeta?.[gameModes?.HARDCORE || 'hardcore']?.label || 'Hardcore'} uses dedicated save slots per class (${Object.keys(gameModes || { SOFTCORE: 'softcore', HARDCORE: 'hardcore' }).length * Object.keys(archetypes || { male: {}, female: {} }).length} total), erases the hero save immediately on defeat, and replaces mid-run City retreat with Pause until the Act Boss falls.`,
        },
      ],
    },
  ];
}

/**
 * Lightweight case-insensitive search across all guide tabs.
 * Returns null when query is blank so callers render standard tabbed view.
 */
export function filterMechanicsGuide(tabs, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return null;

  const matches = [];
  for (const tab of tabs || []) {
    for (const item of tab.items || []) {
      const haystack = `${tab.label} ${item.badge} ${item.title} ${item.summary}`.toLowerCase();
      if (haystack.includes(needle)) {
        matches.push({ ...item, tabLabel: tab.label });
      }
    }
  }
  return matches;
}
