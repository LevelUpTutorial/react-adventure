/* Pure active-timing combat engine.
 * Handles dynamic shifting Perfect / Good / Miss sweet spots, 5x Combo Escalation,
 * Active Parry & Riposte Counter-Attacks, Vanguard Heavy Charge & Parry Shield,
 * Duelist Double-Beat follow-ups, all 5 Enemy Archetypes, Combo-Spending Skills,
 * Trigger-Based Gear Affixes, Burn DoT ticks, and 50-hit Combo Aegis. */
import {
  CAUSE_OF_DEATH,
  COMBO_MILESTONES,
  MIN_ATTACK_SPEED,
  RUN_OUTCOMES,
  STUN_RULES,
  TIMING,
  UPGRADE_PER_LEVELUP,
} from '../data/constants.js';
import { ID_FIRE, ID_ICE, ID_LIGHTNING, getEnchantment } from '../data/enchantments.js';
import {
  ARCHETYPE_ARMORED,
  ARCHETYPE_COUNTER,
  ARCHETYPE_DISRUPTOR,
  ARCHETYPE_ENRAGER,
  ARCHETYPE_FLURRY,
  ENEMY_ARCHETYPE_TIMING,
} from '../data/enemyArchetypes.js';
import { getEffectiveSkillRefund } from '../data/affixes.js';
import {
  SKILLS,
  SKILL_ASTRAL_OVERDRIVE,
  SKILL_ELEMENTAL_BURST,
  SKILL_GUARD_RECOVER,
} from '../data/skills.js';
import { computeHeroStats } from './gameStateFactory.js';
import { rollEnemyLoot } from './loot.js';
import {
  awardExperience,
  classifyEnemyStrikeCauseOfDeath,
  isActBossEnemy,
  runAfterEnemy,
  stageRunSummary,
  syncActiveRun,
} from './progression.js';

export function getComboEscalation(combo) {
  const rawTier = Math.floor(Math.max(0, combo || 0) / TIMING.ESCALATION_STEP_COMBO);
  const damageTier = Math.min(rawTier, TIMING.MAX_ESCALATION_DMG_TIERS);
  const speedTier = Math.min(rawTier, TIMING.MAX_ESCALATION_SPEED_TIERS);
  const damageBonusPct = damageTier * TIMING.ESCALATION_DMG_PER_TIER;
  const speedMultiplier = Math.round((1 + speedTier * TIMING.ESCALATION_SPEED_PER_TIER) * 100) / 100;

  return {
    tier: rawTier,
    damageBonusPct,
    speedMultiplier,
  };
}

export function getComboMultiplierPercent(combo) {
  return 100 + getComboEscalation(combo).damageBonusPct;
}

export function getEffectiveAttackSpeed(baseAttackSpeed, combo, isFollowup = false) {
  if (isFollowup) {
    return TIMING.FOLLOWUP_DURATION_MS;
  }
  const { speedMultiplier } = getComboEscalation(combo);
  return Math.max(MIN_ATTACK_SPEED, Math.round(baseAttackSpeed / speedMultiplier));
}

export function rollNextTimingCenter(prevCenter = TIMING.DEFAULT_CENTER_RATIO) {
  const cur = typeof prevCenter === 'number' ? prevCenter : TIMING.DEFAULT_CENTER_RATIO;
  const delta = TIMING.CENTER_SHIFT_MIN
    + Math.random() * (TIMING.CENTER_SHIFT_MAX - TIMING.CENTER_SHIFT_MIN);

  let dir = Math.random() < 0.5 ? -1 : 1;
  if (cur - delta < TIMING.CENTER_MIN_RATIO + 0.02) {
    dir = 1;
  } else if (cur + delta > TIMING.CENTER_MAX_RATIO - 0.02) {
    dir = -1;
  }

  const next = Math.min(
    TIMING.CENTER_MAX_RATIO,
    Math.max(TIMING.CENTER_MIN_RATIO, cur + dir * delta),
  );
  return Math.round(next * 1000) / 1000;
}

export function getTimingWindows(
  attackSpeed,
  centerRatio = TIMING.DEFAULT_CENTER_RATIO,
  { isFollowup = false, disruptionType = null } = {},
) {
  const shrinkPerfect = disruptionType === 'shrink' ? 0.58 : 1;
  const shrinkGood = disruptionType === 'shrink' ? 0.78 : 1;

  if (isFollowup) {
    const center = Math.round(attackSpeed * TIMING.FOLLOWUP_CENTER_RATIO);
    const goodHalf = Math.round(TIMING.FOLLOWUP_GOOD_HALF_MS * shrinkGood);
    const perfectHalf = Math.max(22, Math.round(TIMING.FOLLOWUP_PERFECT_HALF_MS * shrinkPerfect));
    const goodMin = Math.max(0, center - goodHalf);
    const goodMax = Math.min(attackSpeed, center + goodHalf);
    const perfectMin = Math.max(goodMin, center - perfectHalf);
    const perfectMax = Math.min(goodMax, center + perfectHalf);
    return { center, goodMin, goodMax, perfectMin, perfectMax };
  }

  const clampedRatio = Math.min(
    TIMING.CENTER_MAX_RATIO,
    Math.max(TIMING.CENTER_MIN_RATIO, centerRatio ?? TIMING.DEFAULT_CENTER_RATIO),
  );
  const center = Math.round(attackSpeed * clampedRatio);
  const rawGoodHalf = Math.min(TIMING.GOOD_HALF_MS, Math.round(attackSpeed * 0.16));
  const rawPerfectHalf = Math.min(TIMING.PERFECT_HALF_MS, Math.round(attackSpeed * 0.06));
  const goodHalf = Math.max(36, Math.round(rawGoodHalf * shrinkGood));
  const perfectHalf = Math.max(20, Math.round(rawPerfectHalf * shrinkPerfect));

  const goodMin = Math.max(0, center - goodHalf);
  const goodMax = Math.min(attackSpeed, center + goodHalf);
  const perfectMin = Math.max(goodMin, center - perfectHalf);
  const perfectMax = Math.min(goodMax, center + perfectHalf);

  return { center, goodMin, goodMax, perfectMin, perfectMax };
}

export function evaluateTiming(
  cooldownMs,
  attackSpeed,
  centerRatio = TIMING.DEFAULT_CENTER_RATIO,
  options = {},
) {
  const { goodMin, goodMax, perfectMin, perfectMax } = getTimingWindows(
    attackSpeed,
    centerRatio,
    options,
  );
  if (cooldownMs >= perfectMin && cooldownMs <= perfectMax) return 'perfect';
  if (cooldownMs >= goodMin && cooldownMs <= goodMax) return 'good';
  return 'miss';
}

export function getParryWindowMs(heroStats, enemyTotalSpeed, isTight = false) {
  const baseWindow = heroStats?.parry_window_ms || TIMING.BASE_PARRY_WINDOW_MS;
  const targetWindow = isTight
    ? Math.round(baseWindow * TIMING.TIGHT_PARRY_WINDOW_MULT)
    : baseWindow;
  const maxForEnemy = enemyTotalSpeed > 0 ? Math.round(enemyTotalSpeed * 0.65) : targetWindow;
  return Math.max(TIMING.MIN_PARRY_WINDOW_MS, Math.min(targetWindow, maxForEnemy));
}

export function getCrossedComboMilestone(prevCombo, nextCombo) {
  const prev = Math.max(0, prevCombo || 0);
  const next = Math.max(0, nextCombo || 0);
  for (let i = COMBO_MILESTONES.length - 1; i >= 0; i -= 1) {
    const milestone = COMBO_MILESTONES[i];
    if (prev < milestone && next >= milestone) {
      return milestone;
    }
  }
  return 0;
}

export function applyComboHit(state, extraCombo = 0) {
  const prevCombo = state.attack_combo || 0;
  const prevTier = getComboEscalation(prevCombo).tier;
  const gain = 1 + Math.max(0, extraCombo || 0);
  const nextCombo = prevCombo + gain;
  const nextTier = getComboEscalation(nextCombo).tier;
  const bestCombo = Math.max(state.best_combo || 0, nextCombo);
  const comboMilestone = getCrossedComboMilestone(prevCombo, nextCombo);

  let comboShield = Boolean(state.combo_shield);
  let shieldCharge = state.shield_charge || 0;
  let shieldJustCharged = false;

  if (!comboShield) {
    shieldCharge += gain;
    if (shieldCharge >= TIMING.SHIELD_CHARGE_HITS) {
      comboShield = true;
      shieldCharge = 0;
      shieldJustCharged = true;
    }
  }

  return {
    nextCombo,
    bestCombo,
    comboShield,
    shieldCharge,
    shieldJustCharged,
    tierUp: nextTier > prevTier ? nextTier : 0,
    comboMilestone,
  };
}

/* Miss or unparried hit resets combo to 0 UNLESS a Combo Aegis is stored (absorbs break once). */
export function applyComboMiss(state) {
  if (state.combo_shield) {
    return {
      nextCombo: state.attack_combo,
      comboShield: false,
      shieldCharge: 0,
      shielded: true,
    };
  }
  return {
    nextCombo: 0,
    comboShield: false,
    shieldCharge: 0,
    shielded: false,
  };
}

function advanceEnemySwingCycle(enemy, { forceFullReset = false } = {}) {
  const slowed = enemy.status?.slowed || 0;

  if (
    !forceFullReset
    && enemy.archetype === ARCHETYPE_FLURRY
    && (enemy.flurry_beat || 0) + 1 < (enemy.flurry_max_beats || 2)
  ) {
    const nextBeat = (enemy.flurry_beat || 0) + 1;
    const flurryGap = ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS
      + Math.round(slowed * ENEMY_ARCHETYPE_TIMING.FLURRY_SLOW_BONUS_RATIO);
    return {
      ...enemy,
      flurry_beat: nextBeat,
      attack_cooldown: flurryGap,
      current_max_cd: flurryGap,
    };
  }

  const fullCd = enemy.attack_speed + slowed;
  const toggleHeavy = enemy.archetype === ARCHETYPE_ENRAGER && enemy.enraged
    ? !enemy.heavy_attack_next
    : false;
  const nextStunImmune = Math.max(0, (enemy.stun_immune_cycles || 0) - 1);

  return {
    ...enemy,
    flurry_beat: 0,
    heavy_attack_next: toggleHeavy,
    stun_immune_cycles: nextStunImmune,
    attack_cooldown: fullCd,
    current_max_cd: fullCd,
  };
}

function checkEnemyEnrage(enemy) {
  if (
    enemy.archetype === ARCHETYPE_ENRAGER
    && !enemy.enraged
    && enemy.health > 0
    && enemy.health <= enemy.health_full * 0.5
  ) {
    const fasterSpeed = Math.max(
      920,
      Math.round(enemy.attack_speed * ENEMY_ARCHETYPE_TIMING.ENRAGER_SPEED_MULT),
    );
    const nextMax = fasterSpeed + (enemy.status?.slowed || 0);
    return {
      enemy: {
        ...enemy,
        enraged: true,
        heavy_attack_next: true,
        attack_speed: fasterSpeed,
        current_max_cd: nextMax,
        attack_cooldown: Math.min(enemy.attack_cooldown, nextMax),
      },
      justEnraged: true,
    };
  }
  return { enemy, justEnraged: false };
}

function resolveEnemyDefeat(state, events) {
  const enemy = state.active_enemy;
  const lootLevel = enemy.isElite ? enemy.level + 5 : enemy.level;
  const { loot, nextPity } = rollEnemyLoot(lootLevel, state.pity);

  const { hero: heroAfterXp, levelsGained } = awardExperience(state.hero, enemy.xp_reward);
  const stats = computeHeroStats(heroAfterXp);
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false);

  let nextState = syncActiveRun(
    {
      ...state,
      pity: nextPity,
      parry_tight_active: false,
      followup_active: false,
      disruption: null,
      active_enemy: {
        ...enemy,
        health: 0,
        burn_ticks: 0,
        casting: false,
        stance_state: 'idle',
      },
      hero: {
        ...heroAfterXp,
        isInCombat: false,
        attack_cooldown: effectiveSpeed,
      },
    },
    { combo: state.attack_combo },
  );

  if (enemy.runAfterKey) {
    nextState = runAfterEnemy(nextState, enemy.runAfterKey);
  }

  const actBossDefeated = isActBossEnemy(enemy.enemyId);
  const nextActUnlocked = nextState.acts_progression > state.acts_progression;
  if (actBossDefeated) {
    nextState = syncActiveRun(nextState, {
      encounterStep: nextState.gauntlet?.total || 10,
      combo: nextState.attack_combo,
    });
    nextState = stageRunSummary(nextState, {
      outcome: RUN_OUTCOMES.VICTORY,
      enemyName: enemy.name,
      enemyId: enemy.enemyId,
      causeOfDeath: null,
    });
  }

  events.push({
    type: 'enemyDefeated',
    enemyName: enemy.name,
    enemyId: enemy.enemyId,
    xpGained: enemy.xp_reward,
    levelsGained,
    upgradesEarned: levelsGained * UPGRADE_PER_LEVELUP,
    loot,
    actChanged: nextActUnlocked || nextState.locationId !== state.locationId,
    actBossDefeated,
    nextActUnlocked,
    nextLocationId: nextState.locationId,
  });

  return { nextState, events };
}

/* Letting the Female Duelist's optional Double-Beat bonus window pass transitions safely to next beat. */
export function resolveFollowupExpire(state) {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  const stats = computeHeroStats(state.hero);
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false);
  const nextState = {
    ...state,
    followup_active: false,
    timing_center: rollNextTimingCenter(state.timing_center),
    hero: {
      ...state.hero,
      attack_cooldown: effectiveSpeed,
    },
  };
  return { nextState, events: [] };
}

/* Holding fire while an enemy is in reflective Counter-Stance preserves Combo cleanly. */
export function resolveHeroTimeout(state) {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  if (state.followup_active) {
    return resolveFollowupExpire(state);
  }
  if (state.active_enemy.stance_state === 'active') {
    const stats = computeHeroStats(state.hero);
    const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false);
    return {
      nextState: {
        ...state,
        timing_center: rollNextTimingCenter(state.timing_center),
        hero: {
          ...state.hero,
          attack_cooldown: effectiveSpeed,
        },
      },
      events: [{ type: 'heldFire' }],
    };
  }
  return resolveHeroMiss(state, 'timeout');
}

export function resolveHeroMiss(state, reason = 'timing') {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  const stats = computeHeroStats(state.hero);
  const miss = applyComboMiss(state);
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, miss.nextCombo, false);

  const nextState = {
    ...state,
    attack_combo: miss.nextCombo,
    combo_shield: miss.comboShield,
    shield_charge: miss.shieldCharge,
    followup_active: false,
    timing_center: rollNextTimingCenter(state.timing_center),
    hero: {
      ...state.hero,
      attack_cooldown: effectiveSpeed,
    },
  };

  return {
    nextState,
    events: [
      {
        type: 'heroMiss',
        reason,
        shielded: miss.shielded,
        combo: miss.nextCombo,
      },
    ],
  };
}

function resolveCounterStanceReflect(state) {
  const stats = computeHeroStats(state.hero);
  const enemy = state.active_enemy;

  const rawReflect = Math.round(enemy.attack * 0.72);
  const finalDamage = Math.max(1, Math.round(rawReflect * (1 - stats.damage_reduction / 100)));

  const currentShield = Math.max(0, state.hero.shield || 0);
  const shieldAbsorbed = Math.min(currentShield, finalDamage);
  const hpDamage = finalDamage - shieldAbsorbed;
  const remainingShield = currentShield - shieldAbsorbed;
  const remainingHeroHp = Math.max(0, state.hero.health - hpDamage);

  const miss = applyComboMiss(state);
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, miss.nextCombo, false);

  let nextState = {
    ...state,
    attack_combo: miss.nextCombo,
    combo_shield: miss.comboShield,
    shield_charge: miss.shieldCharge,
    followup_active: false,
    timing_center: rollNextTimingCenter(state.timing_center),
    hero: {
      ...state.hero,
      health: remainingHeroHp,
      shield: remainingShield,
      attack_cooldown: effectiveSpeed,
    },
  };

  const events = [
    {
      type: 'counterReflected',
      damage: finalDamage,
      hpDamage,
      shieldAbsorbed,
      shielded: miss.shielded,
      combo: miss.nextCombo,
    },
  ];

  if (remainingHeroHp <= 0) {
    const causeOfDeath = CAUSE_OF_DEATH.COUNTER_STANCE_REFLECT;
    nextState = syncActiveRun(nextState, { combo: Math.max(state.attack_combo || 0, miss.nextCombo) });
    nextState = stageRunSummary(nextState, {
      outcome: RUN_OUTCOMES.DEFEAT,
      enemyName: enemy.name,
      enemyId: enemy.enemyId,
      causeOfDeath,
    });
    events.push({
      type: 'heroDefeated',
      causeOfDeath,
      enemyName: enemy.name,
      enemyId: enemy.enemyId,
      summary: nextState.lastRunSummary,
    });
  }

  return { nextState, events };
}

function applyHeroAttackDamageAndEffects({
  stats,
  ench,
  enemyState,
  combo,
  timingMult,
  bonusCrit = 0,
  forceCrit = false,
  ignoreArmorShield = false,
  isPerfectHit = false,
  shatterShield = false,
  forceStun = false,
  extraSlowMs = 0,
  burnSeconds = 0,
  staggerMs = 0,
  lightningBoltDmg = 0,
  hasActiveDisruption = false,
}) {
  const comboPct = getComboMultiplierPercent(combo);
  const bonusDmgMult = 1 + stats.bonus_damage / 100;
  const baseDamage = stats.attack * bonusDmgMult * (comboPct / 100) * timingMult;

  const effectiveCritChance = forceCrit ? 100 : Math.min(100, stats.crit_chance + bonusCrit);
  const isCrit = forceCrit || Math.random() * 100 < effectiveCritChance;
  const unreducedDamage = Math.max(
    1,
    Math.floor(isCrit ? baseDamage * (1 + stats.crit_damage / 100) : baseDamage),
  );
  let finalDamage = unreducedDamage;

  let enemy = {
    ...enemyState,
    status: { ...(enemyState.status || { slowed: 0 }) },
  };
  let appliedSlow = false;
  let appliedStun = false;
  let stunResisted = false;
  let shieldBroken = false;
  let castInterrupted = false;

  // Armored / Shielded Archetype: 50% HP dmg reduction until shield broken by Gold (Perfect), Heavy Strike, or Breaker Skill
  if ((enemy.shield || 0) > 0) {
    if (shatterShield) {
      enemy.shield = 0;
      shieldBroken = true;
    } else if (!ignoreArmorShield) {
      if (isPerfectHit) {
        const maxShield = enemy.shield_full || enemy.shield;
        const shieldBreakDmg = Math.max(
          Math.ceil(Number((maxShield * 0.55).toFixed(6))),
          unreducedDamage,
        );
        enemy.shield = Math.max(0, enemy.shield - shieldBreakDmg);
        if (enemy.shield === 0) {
          shieldBroken = true;
        } else {
          finalDamage = Math.max(1, Math.round(unreducedDamage * ENEMY_ARCHETYPE_TIMING.ARMOR_DAMAGE_MULT));
        }
      } else {
        const chip = Math.max(1, Math.round(unreducedDamage * 0.22));
        enemy.shield = Math.max(0, enemy.shield - chip);
        if (enemy.shield === 0) {
          shieldBroken = true;
        } else {
          finalDamage = Math.max(1, Math.round(unreducedDamage * ENEMY_ARCHETYPE_TIMING.ARMOR_DAMAGE_MULT));
        }
      }
    }
  }

  if (burnSeconds > 0) {
    enemy.burn_ticks = Math.max(enemy.burn_ticks || 0, burnSeconds);
  }

  if (staggerMs > 0) {
    enemy.attack_cooldown += staggerMs;
    enemy.current_max_cd = Math.max(enemy.current_max_cd || enemy.attack_speed, enemy.attack_cooldown);
  }

  const desiredSlow = Math.max(ench.iceSlowMs || 0, extraSlowMs);
  if (desiredSlow > 0 && enemy.status.slowed < desiredSlow) {
    const deltaSlow = desiredSlow - enemy.status.slowed;
    enemy.status.slowed = desiredSlow;
    enemy.attack_cooldown += deltaSlow;
    enemy.current_max_cd = (enemy.current_max_cd || enemy.attack_speed) + deltaSlow;
    appliedSlow = true;
  }

  // Anti-stunlock: diminishing returns per stun, 1 full enemy swing immunity after stun, hard cap per encounter
  const stunCount = enemy.stun_count || 0;
  const stunImmuneCycles = enemy.stun_immune_cycles || 0;
  const canBeStunned = stunCount < STUN_RULES.MAX_STUNS_PER_ENCOUNTER && stunImmuneCycles <= 0;
  const effectiveStunChance = ench.stunChance > 0
    ? ench.stunChance * Math.pow(STUN_RULES.DR_CHANCE_MULT_PER_STUN, stunCount)
    : 0;
  const stunTriggered = forceStun
    ? canBeStunned
    : (canBeStunned && effectiveStunChance > 0 && Math.random() * 100 < effectiveStunChance);

  if (stunTriggered) {
    const resetCd = enemy.attack_speed + enemy.status.slowed + (forceStun ? STUN_RULES.SKILL_STUN_BONUS_MS : 0);
    enemy.flurry_beat = 0;
    enemy.stance_state = 'idle';
    enemy.attack_cooldown = resetCd;
    enemy.current_max_cd = resetCd;
    enemy.stun_count = stunCount + 1;
    enemy.stun_immune_cycles = STUN_RULES.IMMUNITY_TURNS_AFTER_STUN;
    appliedStun = true;

    if (enemy.archetype === ARCHETYPE_DISRUPTOR && (enemy.casting || hasActiveDisruption)) {
      enemy.casting = false;
      castInterrupted = true;
    }
  } else if (forceStun) {
    stunResisted = true;
  }

  // Trigger-based Combo Lightning Bolt also interrupts active Caster channel
  if (lightningBoltDmg > 0 && enemy.archetype === ARCHETYPE_DISRUPTOR && enemy.casting) {
    enemy.casting = false;
    castInterrupted = true;
  }

  // Armored shield also mitigates Combo Lightning bolt if shield is still active
  const effectiveLightningDmg = (
    lightningBoltDmg > 0
    && enemy.archetype === ARCHETYPE_ARMORED
    && (enemy.shield || 0) > 0
  )
    ? Math.max(1, Math.round(lightningBoltDmg * ENEMY_ARCHETYPE_TIMING.ARMOR_DAMAGE_MULT))
    : Math.max(0, lightningBoltDmg);

  const totalHpLoss = finalDamage + effectiveLightningDmg;
  enemy.health = Math.max(0, enemy.health - totalHpLoss);

  // Enrager / Boss Archetype: enters Phase 2 at <= 50% HP
  const enrageCheck = checkEnemyEnrage(enemy);
  enemy = enrageCheck.enemy;

  return {
    enemy,
    finalDamage,
    lightningBoltDmg: effectiveLightningDmg,
    isCrit,
    appliedSlow,
    appliedStun,
    stunResisted,
    shieldBroken,
    castInterrupted,
    justEnraged: enrageCheck.justEnraged,
  };
}

export function resolveHeroStrike(state, { timingTier, isHeavy = false }) {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }

  // Counter-Stance Archetype: striking while reflective stance is active damages the player!
  if (
    state.active_enemy.archetype === ARCHETYPE_COUNTER
    && state.active_enemy.stance_state === 'active'
  ) {
    return resolveCounterStanceReflect(state);
  }

  if (timingTier === 'miss') {
    return resolveHeroMiss(state, 'timing');
  }

  const stats = computeHeroStats(state.hero);
  const affixes = stats.affixTotals;
  const ench = getEnchantment(state.hero.current_enchantment);
  const isFollowup = Boolean(state.followup_active);
  const effectiveHeavy = Boolean(isHeavy && stats.mechanicId === 'heavy_charge' && !isFollowup);

  let comboResult = applyComboHit(state);

  let timingMult = TIMING.GOOD_DAMAGE_MULT;
  let bonusCrit = 0;

  if (isFollowup) {
    timingMult = timingTier === 'perfect' ? TIMING.FOLLOWUP_PERFECT_MULT : TIMING.FOLLOWUP_GOOD_MULT;
    bonusCrit = timingTier === 'perfect' ? TIMING.PERFECT_CRIT_BONUS : 5;
  } else if (effectiveHeavy) {
    timingMult = timingTier === 'perfect' ? TIMING.HEAVY_PERFECT_MULT : TIMING.HEAVY_GOOD_MULT;
    bonusCrit = timingTier === 'perfect' ? TIMING.HEAVY_CRIT_BONUS : 10;
  } else if (timingTier === 'perfect') {
    timingMult = TIMING.PERFECT_DAMAGE_MULT;
    bonusCrit = TIMING.PERFECT_CRIT_BONUS;
  }

  const staggerMs = effectiveHeavy ? TIMING.HEAVY_STAGGER_MS : 0;

  // Trigger Affix: Every 3rd Combo hit triggers a free Lightning bolt
  const rawLightningBoltDmg = (affixes.comboLightningPct > 0 && comboResult.nextCombo % 3 === 0)
    ? Math.max(1, Math.round(stats.attack * (1 + stats.bonus_damage / 100) * (affixes.comboLightningPct / 100)))
    : 0;

  const {
    enemy,
    finalDamage,
    lightningBoltDmg,
    isCrit,
    appliedSlow,
    appliedStun,
    shieldBroken,
    castInterrupted,
    justEnraged,
  } = applyHeroAttackDamageAndEffects({
    stats,
    ench,
    enemyState: state.active_enemy,
    combo: comboResult.nextCombo,
    timingMult,
    bonusCrit,
    isPerfectHit: timingTier === 'perfect',
    shatterShield: effectiveHeavy,
    staggerMs,
    lightningBoltDmg: rawLightningBoltDmg,
    hasActiveDisruption: Boolean(state.disruption),
  });

  // Trigger Affix: Breaking an enemy shield grants +X Combo
  let shieldBreakComboBonus = 0;
  if (shieldBroken && affixes.shieldBreakCombo > 0) {
    shieldBreakComboBonus = affixes.shieldBreakCombo;
    comboResult = applyComboHit(state, shieldBreakComboBonus);
  }

  // Trigger Affixes on Perfect Strike: restore Shield / restore HP
  let nextHeroShield = Math.max(0, state.hero.shield || 0);
  let nextHeroHealth = state.hero.health;
  let affixShieldGained = 0;
  let affixHpHealed = 0;

  if (timingTier === 'perfect') {
    if (affixes.perfectShield > 0) {
      const updated = Math.min(stats.shield_max, nextHeroShield + affixes.perfectShield);
      affixShieldGained = Math.max(0, updated - nextHeroShield);
      nextHeroShield = updated;
    }
    if (affixes.perfectHeal > 0) {
      const updated = Math.min(stats.health_full, nextHeroHealth + affixes.perfectHeal);
      affixHpHealed = Math.max(0, Math.round(updated - nextHeroHealth));
      nextHeroHealth = updated;
    }
  }

  // Female Duelist spawns a rapid Double-Beat mini-sweet-spot after a primary Perfect strike
  const spawnFollowup = Boolean(
    !isFollowup
    && stats.mechanicId === 'double_beat'
    && timingTier === 'perfect'
    && enemy.health > 0,
  );

  const nextTimingCenter = spawnFollowup
    ? TIMING.FOLLOWUP_CENTER_RATIO
    : rollNextTimingCenter(state.timing_center);
  const nextCooldown = getEffectiveAttackSpeed(
    stats.attack_speed,
    comboResult.nextCombo,
    spawnFollowup,
  );

  const nextState = syncActiveRun(
    {
      ...state,
      attack_combo: comboResult.nextCombo,
      best_combo: comboResult.bestCombo,
      combo_shield: comboResult.comboShield,
      shield_charge: comboResult.shieldCharge,
      followup_active: spawnFollowup,
      disruption: castInterrupted ? null : state.disruption,
      timing_center: nextTimingCenter,
      active_enemy: enemy,
      hero: {
        ...state.hero,
        health: nextHeroHealth,
        shield: nextHeroShield,
        attack_cooldown: nextCooldown,
      },
    },
    { combo: comboResult.nextCombo },
  );

  const events = [
    {
      type: 'heroHit',
      tier: timingTier,
      isHeavy: effectiveHeavy,
      isFollowup,
      spawnedFollowup: spawnFollowup,
      staggered: staggerMs > 0,
      shieldBroken,
      shieldBreakComboBonus,
      lightningBoltDmg,
      affixShieldGained,
      affixHpHealed,
      castInterrupted,
      justEnraged,
      damage: finalDamage,
      isCrit,
      combo: comboResult.nextCombo,
      tierUp: comboResult.tierUp,
      comboMilestone: comboResult.comboMilestone,
      appliedSlow,
      appliedStun,
      shieldJustCharged: comboResult.shieldJustCharged,
    },
  ];

  if (enemy.health <= 0) {
    return resolveEnemyDefeat(nextState, events);
  }

  return { nextState, events };
}

export function resolveHeroParry(state, { inWindow }) {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }

  if (!inWindow) {
    return {
      nextState: state,
      events: [{ type: 'heroParryWhiff' }],
    };
  }

  const stats = computeHeroStats(state.hero);
  const affixes = stats.affixTotals;
  const ench = getEnchantment(state.hero.current_enchantment);
  let comboResult = applyComboHit(state);

  const wasTightParry = Boolean(state.parry_tight_active);
  const parriedHeavy = Boolean(state.active_enemy.heavy_attack_next);
  const enemyCycled = advanceEnemySwingCycle(state.active_enemy);

  const riposteBoostMult = 1 + affixes.parryRipostePct / 100;
  const baseCounterMult = (parriedHeavy ? TIMING.COUNTER_DAMAGE_MULT * 1.35 : TIMING.COUNTER_DAMAGE_MULT) * riposteBoostMult;

  const rawLightningBoltDmg = (affixes.comboLightningPct > 0 && comboResult.nextCombo % 3 === 0)
    ? Math.max(1, Math.round(stats.attack * (1 + stats.bonus_damage / 100) * (affixes.comboLightningPct / 100)))
    : 0;

  const {
    enemy,
    finalDamage,
    lightningBoltDmg,
    isCrit,
    appliedSlow,
    appliedStun,
    shieldBroken,
    castInterrupted,
    justEnraged,
  } = applyHeroAttackDamageAndEffects({
    stats,
    ench,
    enemyState: enemyCycled,
    combo: comboResult.nextCombo,
    timingMult: baseCounterMult,
    bonusCrit: parriedHeavy ? 25 : 10,
    isPerfectHit: parriedHeavy,
    burnSeconds: affixes.parryBurnSec,
    staggerMs: affixes.parryStaggerMs,
    lightningBoltDmg: rawLightningBoltDmg,
    hasActiveDisruption: Boolean(state.disruption),
  });

  let shieldBreakComboBonus = 0;
  if (shieldBroken && affixes.shieldBreakCombo > 0) {
    shieldBreakComboBonus = affixes.shieldBreakCombo;
    comboResult = applyComboHit(state, shieldBreakComboBonus);
  }

  // Male Vanguard Shield Synergy: every successful Parry generates Shield points!
  const prevShield = Math.max(0, state.hero.shield || 0);
  const nextShield = Math.min(stats.shield_max, prevShield + stats.parry_shield_gain);
  const shieldGained = Math.max(0, nextShield - prevShield);

  const effectiveSpeed = getEffectiveAttackSpeed(
    stats.attack_speed,
    comboResult.nextCombo,
    Boolean(state.followup_active),
  );

  // Two-state Parry: successful parry transitions Normal -> Tight (and stays Tight on consecutive parries)
  const nextState = syncActiveRun(
    {
      ...state,
      attack_combo: comboResult.nextCombo,
      best_combo: comboResult.bestCombo,
      combo_shield: comboResult.comboShield,
      shield_charge: comboResult.shieldCharge,
      parry_tight_active: true,
      disruption: castInterrupted ? null : state.disruption,
      active_enemy: enemy,
      hero: {
        ...state.hero,
        shield: nextShield,
        attack_cooldown: Math.min(state.hero.attack_cooldown, effectiveSpeed),
      },
    },
    { combo: comboResult.nextCombo },
  );

  const events = [
    {
      type: 'heroParry',
      damage: finalDamage,
      isCrit,
      parriedHeavy,
      wasTightParry,
      parryTightActive: true,
      appliedBurnSec: affixes.parryBurnSec,
      lightningBoltDmg,
      shieldBreakComboBonus,
      flurryRemaining: enemy.archetype === ARCHETYPE_FLURRY && enemy.flurry_beat > 0
        ? (enemy.flurry_max_beats - enemy.flurry_beat)
        : 0,
      combo: comboResult.nextCombo,
      tierUp: comboResult.tierUp,
      comboMilestone: comboResult.comboMilestone,
      shieldGained,
      shieldBroken,
      castInterrupted,
      justEnraged,
      appliedSlow,
      appliedStun,
      shieldJustCharged: comboResult.shieldJustCharged,
    },
  ];

  if (enemy.health <= 0) {
    return resolveEnemyDefeat(nextState, events);
  }

  return { nextState, events };
}

/* Active Combo-Spending Skills (pierce Counter-Stance safely & spend Combo tactically). */
export function resolveHeroSkill(state, skillId) {
  const skill = SKILLS[skillId];
  if (!skill || !state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  if (state.attack_combo < skill.comboCost) {
    return { nextState: state, events: [] };
  }

  const stats = computeHeroStats(state.hero);
  const affixes = stats.affixTotals;
  const ench = getEnchantment(state.hero.current_enchantment);
  const preSpendCombo = state.attack_combo;
  const refunded = getEffectiveSkillRefund(affixes.skillRefund, skill.comboCost);
  let remainingCombo = Math.max(0, preSpendCombo - skill.comboCost + refunded);

  if (skillId === SKILL_GUARD_RECOVER) {
    const healAmount = Math.max(15, Math.round(stats.health_full * 0.22));
    const shieldAmount = Math.max(20, Math.round(stats.shield_max * 0.35));
    const nextHealth = Math.min(stats.health_full, state.hero.health + healAmount);
    const nextShield = Math.min(stats.shield_max, (state.hero.shield || 0) + shieldAmount);
    const actualHealed = Math.max(0, Math.round(nextHealth - state.hero.health));
    const actualShielded = Math.max(0, Math.round(nextShield - (state.hero.shield || 0)));
    const nextSpeed = getEffectiveAttackSpeed(stats.attack_speed, remainingCombo, false);

    const nextState = syncActiveRun(
      {
        ...state,
        attack_combo: remainingCombo,
        followup_active: false,
        disruption: null,
        hero: {
          ...state.hero,
          health: nextHealth,
          shield: nextShield,
          attack_cooldown: nextSpeed,
        },
      },
      { combo: Math.max(preSpendCombo, remainingCombo) },
    );

    return {
      nextState,
      events: [
        {
          type: 'heroSkill',
          skillId,
          skillName: skill.name,
          isHeal: true,
          healed: actualHealed,
          shieldGained: actualShielded,
          combo: remainingCombo,
          refunded,
        },
      ],
    };
  }

  let timingMult = 2.8;
  let forceCrit = false;
  let ignoreArmorShield = false;
  let shatterShield = false;
  let forceStun = false;
  let extraSlowMs = 0;
  let burnSeconds = 0;
  let clearHexAndCast = false;

  if (skillId === SKILL_ELEMENTAL_BURST) {
    if (ench.id === ID_FIRE) {
      timingMult = 2.8 * 1.35;
      burnSeconds = 4;
    } else if (ench.id === ID_ICE) {
      timingMult = 2.8;
      extraSlowMs = 900;
    } else if (ench.id === ID_LIGHTNING) {
      timingMult = 2.8 * 1.25;
      clearHexAndCast = true;
    } else {
      timingMult = 3.2;
      ignoreArmorShield = true;
    }
  } else if (skillId === SKILL_ASTRAL_OVERDRIVE) {
    timingMult = 3.2;
    forceCrit = true;
    ignoreArmorShield = true;
  } else {
    // SKILL_SHATTER_STUN
    timingMult = 2.3;
    shatterShield = true;
    forceStun = true;
    clearHexAndCast = true;
  }

  const enemyPrepared = clearHexAndCast
    ? { ...state.active_enemy, casting: false, stance_state: 'idle' }
    : state.active_enemy;

  const {
    enemy,
    finalDamage,
    isCrit,
    appliedSlow,
    appliedStun,
    stunResisted,
    shieldBroken,
    castInterrupted,
    justEnraged,
  } = applyHeroAttackDamageAndEffects({
    stats,
    ench,
    enemyState: enemyPrepared,
    combo: preSpendCombo,
    timingMult,
    bonusCrit: 20,
    forceCrit,
    ignoreArmorShield,
    shatterShield,
    forceStun,
    extraSlowMs,
    burnSeconds,
    hasActiveDisruption: Boolean(state.disruption),
  });

  let shieldBreakComboBonus = 0;
  let nextBestCombo = Math.max(state.best_combo || 0, remainingCombo);
  let nextComboShield = Boolean(state.combo_shield);
  let nextShieldCharge = state.shield_charge || 0;
  let shieldJustCharged = false;
  let comboMilestone = 0;

  if (shieldBroken && affixes.shieldBreakCombo > 0) {
    shieldBreakComboBonus = affixes.shieldBreakCombo;
    const bonusComboResult = applyComboHit(
      {
        ...state,
        attack_combo: remainingCombo,
        best_combo: nextBestCombo,
      },
      shieldBreakComboBonus - 1,
    );
    remainingCombo = bonusComboResult.nextCombo;
    nextBestCombo = bonusComboResult.bestCombo;
    nextComboShield = bonusComboResult.comboShield;
    nextShieldCharge = bonusComboResult.shieldCharge;
    shieldJustCharged = bonusComboResult.shieldJustCharged;
    comboMilestone = bonusComboResult.comboMilestone;
  }

  const nextSpeed = getEffectiveAttackSpeed(stats.attack_speed, remainingCombo, false);
  const hexCleared = clearHexAndCast || castInterrupted;

  const nextState = syncActiveRun(
    {
      ...state,
      attack_combo: remainingCombo,
      best_combo: nextBestCombo,
      combo_shield: nextComboShield,
      shield_charge: nextShieldCharge,
      followup_active: false,
      disruption: hexCleared ? null : state.disruption,
      active_enemy: enemy,
      hero: {
        ...state.hero,
        attack_cooldown: nextSpeed,
      },
    },
    { combo: Math.max(preSpendCombo, remainingCombo) },
  );

  const events = [
    {
      type: 'heroSkill',
      skillId,
      skillName: skill.name,
      isHeal: false,
      damage: finalDamage,
      isCrit,
      shieldBroken,
      shieldBreakComboBonus,
      appliedStun,
      stunResisted,
      appliedSlow,
      burnSeconds,
      castInterrupted: hexCleared && (Boolean(state.disruption) || Boolean(state.active_enemy.casting)),
      justEnraged,
      combo: remainingCombo,
      comboMilestone,
      refunded,
      shieldJustCharged,
    },
  ];

  if (enemy.health <= 0) {
    return resolveEnemyDefeat(nextState, events);
  }

  return { nextState, events };
}

/* 1-second Burn DoT tick applied by Parry Burn affix or Fire Elemental Surge skill. */
export function resolveEnemyBurnTick(state) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat || (enemy.burn_ticks || 0) <= 0) {
    return { nextState: state, events: [] };
  }

  const stats = computeHeroStats(state.hero);
  const burnDamage = Math.max(2, Math.round(stats.attack * (1 + stats.bonus_damage / 100) * 0.45));
  let updatedEnemy = {
    ...enemy,
    burn_ticks: enemy.burn_ticks - 1,
    health: Math.max(0, enemy.health - burnDamage),
  };

  const enrageCheck = checkEnemyEnrage(updatedEnemy);
  updatedEnemy = enrageCheck.enemy;

  const nextState = {
    ...state,
    active_enemy: updatedEnemy,
  };

  const events = [
    {
      type: 'burnTick',
      damage: burnDamage,
      justEnraged: enrageCheck.justEnraged,
    },
  ];

  if (updatedEnemy.health <= 0) {
    return resolveEnemyDefeat(nextState, events);
  }

  return { nextState, events };
}

export function resolveEnemyStrike(state) {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }

  const stats = computeHeroStats(state.hero);
  const enemy = state.active_enemy;
  const isHeavySwing = Boolean(enemy.heavy_attack_next);
  const isFlurry = enemy.archetype === ARCHETYPE_FLURRY;

  let baseAttack = enemy.attack;
  if (isFlurry) {
    baseAttack = Math.max(1, Math.round(enemy.attack * ((enemy.flurry_max_beats || 2) >= 3 ? 0.48 : 0.6)));
  } else if (isHeavySwing) {
    baseAttack = Math.round(enemy.attack * ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_DMG_MULT);
  }

  const isCrit = Math.random() * 100 < (enemy.crit_chance || 0);
  let rawDamage = Math.round(
    isCrit ? baseAttack * (1 + (enemy.crit_damage || 0) / 100) : baseAttack,
  );

  let reflected = 0;
  let justEnraged = false;
  let updatedEnemy = advanceEnemySwingCycle(enemy);

  if (stats.reflect_damage > 0) {
    reflected = Math.ceil((rawDamage * stats.reflect_damage) / 100);
    rawDamage = Math.max(0, rawDamage - reflected);
    updatedEnemy = {
      ...updatedEnemy,
      health: Math.max(0, updatedEnemy.health - reflected),
    };
    const enrageCheck = checkEnemyEnrage(updatedEnemy);
    updatedEnemy = enrageCheck.enemy;
    justEnraged = enrageCheck.justEnraged;
  }

  const finalDamage = Math.max(1, Math.round(rawDamage * (1 - stats.damage_reduction / 100)));

  // Hero Shield absorbs incoming damage before HP is lost
  const currentShield = Math.max(0, state.hero.shield || 0);
  const shieldAbsorbed = Math.min(currentShield, finalDamage);
  const hpDamage = finalDamage - shieldAbsorbed;
  const remainingShield = currentShield - shieldAbsorbed;
  const remainingHeroHp = Math.max(0, state.hero.health - hpDamage);

  /* Two-state Parry miss rules:
   * - Missing a Tight (Shrunken) parry takes hit damage, consumes any active Combo Aegis,
   *   and resets the Parry window back to Normal WITHOUT resetting attack_combo to 0.
   * - Missing a Normal parry resets attack_combo to 0 (unless Combo Aegis saves it). */
  const wasTightParry = Boolean(state.parry_tight_active);
  const hadCombo = state.attack_combo > 0;
  let nextCombo = state.attack_combo;
  let nextComboShield = Boolean(state.combo_shield);
  let nextShieldCharge = state.shield_charge || 0;
  let comboReset = false;
  let shielded = false;
  let aegisBroken = false;

  if (wasTightParry) {
    aegisBroken = Boolean(state.combo_shield);
    nextComboShield = false;
    if (aegisBroken) {
      nextShieldCharge = 0;
    }
  } else if (hadCombo) {
    const miss = applyComboMiss(state);
    nextCombo = miss.nextCombo;
    nextComboShield = miss.comboShield;
    nextShieldCharge = miss.shieldCharge;
    comboReset = !miss.shielded;
    shielded = miss.shielded;
  }

  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, nextCombo, false);

  let nextState = {
    ...state,
    attack_combo: nextCombo,
    combo_shield: nextComboShield,
    shield_charge: nextShieldCharge,
    parry_tight_active: false,
    followup_active: false,
    active_enemy: updatedEnemy,
    hero: {
      ...state.hero,
      health: remainingHeroHp,
      shield: remainingShield,
      attack_cooldown: state.followup_active
        ? effectiveSpeed
        : Math.min(state.hero.attack_cooldown, effectiveSpeed),
    },
  };

  const events = [
    {
      type: 'enemyHit',
      damage: finalDamage,
      hpDamage,
      shieldAbsorbed,
      isCrit,
      isHeavySwing,
      reflected,
      justEnraged,
      wasTightParry,
      aegisBroken,
      parryResetToNormal: wasTightParry,
      comboReset,
      shielded,
      combo: nextCombo,
    },
  ];

  if (remainingHeroHp <= 0) {
    const causeOfDeath = classifyEnemyStrikeCauseOfDeath({ isHeavySwing, wasTightParry });
    nextState = syncActiveRun(nextState, { combo: Math.max(state.attack_combo || 0, nextCombo) });
    nextState = stageRunSummary(nextState, {
      outcome: RUN_OUTCOMES.DEFEAT,
      enemyName: enemy.name,
      enemyId: enemy.enemyId,
      causeOfDeath,
    });
    events.push({
      type: 'heroDefeated',
      causeOfDeath,
      enemyName: enemy.name,
      enemyId: enemy.enemyId,
      summary: nextState.lastRunSummary,
    });
    return { nextState, events };
  }

  if (updatedEnemy.health <= 0) {
    return resolveEnemyDefeat(nextState, events);
  }

  return { nextState, events };
}

export function selectHeroEnchantment(state, enchantmentId) {
  const updatedHero = {
    ...state.hero,
    current_enchantment: enchantmentId,
  };
  const stats = computeHeroStats(updatedHero);
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false);
  return {
    ...state,
    followup_active: false,
    hero: {
      ...updatedHero,
      shield: Math.min(updatedHero.shield || 0, stats.shield_max),
      // Reset attack cooldown when switching mid-combat so player doesn't lose combo
      attack_cooldown: effectiveSpeed,
    },
  };
}
