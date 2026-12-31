/* Pure active-timing combat engine.
 * Handles dynamic shifting Perfect / Good / Miss sweet spots, 5x Combo Escalation,
 * Active Parry & Riposte Counter-Attacks, Vanguard Heavy Charge & Parry Shield,
 * Duelist Double-Beat follow-ups, all 5 Enemy Archetypes, 5-hit Elemental Rotation
 * (Chill -> Frostbit, Static -> Shocked, Burn -> Scorched with 6s non-refreshable payoffs),
 * Combo-Spending Skills, Trigger-Based Gear Affixes, and Mini-Boss Breather Heal. */
import {
  CAUSE_OF_DEATH,
  COMBO_MILESTONES,
  MIN_ATTACK_SPEED,
  MINI_BOSS_HEAL_PCT,
  RUN_OUTCOMES,
  STUN_RULES,
  TIMING,
  UPGRADE_PER_LEVELUP,
  isHardcoreMode,
} from '../data/constants.js';
import {
  ENCHANTMENT_RULES,
  ID_FIRE,
  ID_LIGHTNING,
  getEnchantment,
  getIceChillSlowPctForStacks,
} from '../data/enchantments.js';
import { getActGauntletMeta } from '../data/encounters.js';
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
  SKILL_BLOOD_PACT,
  SKILL_IDS,
  SKILL_NO_MERCY,
  SKILL_RULES,
  SKILL_TACTICAL_SURGE,
  createCleanSkillState,
} from '../data/skills.js';
import { computeHeroStats } from './gameStateFactory.js';
import { rollEnemyLoot } from './loot.js';
import { RESPEC_COMBO_THRESHOLD } from '../data/modifiers.js';
import {
  getActiveRunModifiers,
  getEnemyPowerDamageMult,
  getEnemyTempoSpeedMult,
  getRunHeat,
  getRunMode,
  isAssistedRun,
  recordActClearChallenge,
  recordValidComboChallenge,
} from './modifiers.js';
import {
  awardExperience,
  classifyEnemyStrikeCauseOfDeath,
  isActBossEnemy,
  isMiniBossEnemy,
  runAfterEnemy,
  stageRunSummary,
  syncActiveRun,
} from './progression.js';

export function normalizeSkillState(skills) {
  const clean = createCleanSkillState();
  if (!skills || typeof skills !== 'object') return clean;
  const active = skills.active && typeof skills.active === 'object' ? skills.active : {};
  const cooldowns = skills.cooldowns && typeof skills.cooldowns === 'object' ? skills.cooldowns : {};
  for (const id of SKILL_IDS) {
    const rawActive = Number(active[id]);
    const rawCd = Number(cooldowns[id]);
    clean.active[id] = Number.isFinite(rawActive) && rawActive > 0 ? rawActive : 0;
    clean.cooldowns[id] = Number.isFinite(rawCd) && rawCd > 0 ? rawCd : 0;
  }
  return clean;
}

export function getSkillActiveRemainingMs(state, skillId) {
  const val = Number(state?.skills?.active?.[skillId]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function getSkillCooldownRemainingMs(state, skillId) {
  const val = Number(state?.skills?.cooldowns?.[skillId]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function isSkillActive(state, skillId) {
  return getSkillActiveRemainingMs(state, skillId) > 0;
}

export function isSkillOnCooldown(state, skillId) {
  return getSkillCooldownRemainingMs(state, skillId) > 0;
}

export function isBloodPactActive(state) {
  return isSkillActive(state, SKILL_BLOOD_PACT);
}

export function isNoMercyActive(state) {
  return isSkillActive(state, SKILL_NO_MERCY);
}

export function canActivateSkill(state, skillId) {
  const skill = SKILLS[skillId];
  if (!skill || !state?.active_enemy || !state?.hero?.isInCombat) {
    return false;
  }
  if (isSkillActive(state, skillId) || isSkillOnCooldown(state, skillId)) {
    return false;
  }
  return (state.attack_combo || 0) >= skill.comboCost;
}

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

export function getEffectiveAttackSpeed(
  baseAttackSpeed,
  combo,
  isFollowup = false,
  { bloodPactActive = false } = {},
) {
  if (isFollowup) {
    return TIMING.FOLLOWUP_DURATION_MS;
  }
  const { speedMultiplier } = getComboEscalation(combo);
  const comboScaled = baseAttackSpeed / speedMultiplier;
  const buffMult = bloodPactActive ? (1 - SKILL_RULES.BLOOD_PACT_ATTACK_SPEED_PCT / 100) : 1;
  return Math.max(MIN_ATTACK_SPEED, Math.round(comboScaled * buffMult));
}

function preserveStrikeCooldownRatio(currentCooldown, prevSpeed, nextSpeed) {
  if (!(prevSpeed > 0)) return nextSpeed;
  const ratio = Math.max(0, Math.min(1, (currentCooldown || 0) / prevSpeed));
  return Math.max(1, Math.min(nextSpeed, Math.round(ratio * nextSpeed)));
}

function applyBloodPactLifesteal({
  currentHealth,
  currentShield,
  maxHealth,
  maxShield,
  damageDealt,
}) {
  if (!(damageDealt > 0)) {
    return {
      nextHealth: currentHealth,
      nextShield: currentShield,
      hpRestored: 0,
      shieldConverted: 0,
    };
  }
  const healAmount = Math.max(1, Math.round(damageDealt * SKILL_RULES.BLOOD_PACT_LIFESTEAL_RATIO));
  const nextHealth = Math.min(maxHealth, currentHealth + healAmount);
  const actualHpRestored = Math.max(0, nextHealth - currentHealth);
  const excessHeal = Math.max(0, healAmount - actualHpRestored);
  const nextShield = excessHeal > 0
    ? Math.min(maxShield, currentShield + excessHeal)
    : currentShield;
  const shieldConverted = Math.max(0, nextShield - currentShield);
  return {
    nextHealth,
    nextShield,
    hpRestored: actualHpRestored,
    shieldConverted,
  };
}

export function advanceHeroSkillTimers(state, dtMs) {
  if (!state?.hero?.isInCombat || !(dtMs > 0)) {
    return { nextState: state, events: [] };
  }
  const prevSkills = normalizeSkillState(state.skills);
  let hasAnyTimer = false;
  for (const id of SKILL_IDS) {
    if (prevSkills.active[id] > 0 || prevSkills.cooldowns[id] > 0) {
      hasAnyTimer = true;
      break;
    }
  }
  if (!hasAnyTimer) {
    return { nextState: state, events: [] };
  }

  const nextSkills = createCleanSkillState();
  const events = [];
  let bloodPactExpired = false;

  for (const id of SKILL_IDS) {
    const prevActive = prevSkills.active[id];
    const prevCd = prevSkills.cooldowns[id];
    const nextActive = prevActive > 0 ? Math.max(0, prevActive - dtMs) : 0;
    const nextCd = prevCd > 0 ? Math.max(0, prevCd - dtMs) : 0;

    nextSkills.active[id] = nextActive;
    nextSkills.cooldowns[id] = nextCd;

    if (prevActive > 0 && nextActive <= 0) {
      if (id === SKILL_BLOOD_PACT) {
        bloodPactExpired = true;
      }
      events.push({
        type: 'skillExpired',
        skillId: id,
        skillName: SKILLS[id].name,
      });
    }
    if (prevCd > 0 && nextCd <= 0) {
      events.push({
        type: 'skillCooldownReady',
        skillId: id,
        skillName: SKILLS[id].name,
      });
    }
  }

  let nextHero = state.hero;
  if (bloodPactExpired && !state.followup_active) {
    const stats = computeHeroStats(state.hero);
    const prevSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false, {
      bloodPactActive: true,
    });
    const nextSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false, {
      bloodPactActive: false,
    });
    nextHero = {
      ...state.hero,
      attack_cooldown: preserveStrikeCooldownRatio(state.hero.attack_cooldown, prevSpeed, nextSpeed),
    };
  }

  return {
    nextState: {
      ...state,
      skills: nextSkills,
      hero: nextHero,
    },
    events,
  };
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
  {
    isFollowup = false,
    disruptionType = null,
    enchantmentId = null,
    precisionWindowMult = 1,
  } = {},
) {
  const shrinkPerfect = disruptionType === 'shrink' ? 0.58 : 1;
  const shrinkGood = disruptionType === 'shrink' ? 0.78 : 1;
  const goodZoneMult = enchantmentId === ID_LIGHTNING ? TIMING.LIGHTNING_GOOD_ZONE_MULT : 1;
  const precisionMult = typeof precisionWindowMult === 'number'
    && Number.isFinite(precisionWindowMult)
    && precisionWindowMult > 0
    ? precisionWindowMult
    : 1;

  if (isFollowup) {
    const center = Math.round(attackSpeed * TIMING.FOLLOWUP_CENTER_RATIO);
    const goodHalf = Math.max(
      TIMING.MIN_GOOD_HALF_MS,
      Math.round(TIMING.FOLLOWUP_GOOD_HALF_MS * goodZoneMult * shrinkGood * precisionMult),
    );
    const perfectHalf = Math.max(
      TIMING.FOLLOWUP_MIN_PERFECT_HALF_MS,
      Math.round(TIMING.FOLLOWUP_PERFECT_HALF_MS * shrinkPerfect * precisionMult),
    );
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
  const rawGoodHalf = Math.min(
    Math.round(TIMING.GOOD_HALF_MS * goodZoneMult),
    Math.round(attackSpeed * TIMING.GOOD_SPEED_RATIO * goodZoneMult),
  );
  const rawPerfectHalf = Math.min(
    TIMING.PERFECT_HALF_MS,
    Math.round(attackSpeed * TIMING.PERFECT_SPEED_RATIO),
  );
  const goodHalf = Math.max(
    TIMING.MIN_GOOD_HALF_MS,
    Math.round(rawGoodHalf * shrinkGood * precisionMult),
  );
  const perfectHalf = Math.max(
    TIMING.MIN_PERFECT_HALF_MS,
    Math.round(rawPerfectHalf * shrinkPerfect * precisionMult),
  );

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

  return {
    nextCombo,
    bestCombo,
    tierUp: nextTier > prevTier ? nextTier : 0,
    comboMilestone,
  };
}

/* Miss or unparried Normal hit resets combo cleanly to 0. */
export function applyComboMiss() {
  return {
    nextCombo: 0,
  };
}

export function createCleanEnemyStatus() {
  return {
    slowed: 0,
    chillStacks: 0,
    chillRemainingMs: 0,
    frostbitRemainingMs: 0,
    staticStacks: 0,
    shockedRemainingMs: 0,
    scorchedRemainingMs: 0,
  };
}

function normalizeEnemyStatus(prevStatus) {
  const s = prevStatus || {};
  return {
    slowed: Math.max(0, s.slowed || 0),
    chillStacks: Math.max(0, s.chillStacks || 0),
    chillRemainingMs: Math.max(0, s.chillRemainingMs || 0),
    frostbitRemainingMs: Math.max(0, s.frostbitRemainingMs || 0),
    staticStacks: Math.max(0, s.staticStacks || 0),
    shockedRemainingMs: Math.max(0, s.shockedRemainingMs || 0),
    scorchedRemainingMs: Math.max(0, s.scorchedRemainingMs || 0),
  };
}

export function isEnemyFrostbit(enemy) {
  return Boolean(enemy && (enemy.status?.frostbitRemainingMs || 0) > 0);
}

export function isEnemyShocked(enemy) {
  return Boolean(enemy && (enemy.status?.shockedRemainingMs || 0) > 0);
}

export function isEnemyScorched(enemy) {
  return Boolean(enemy && (enemy.status?.scorchedRemainingMs || 0) > 0);
}

export function getEnemyChillSlowPct(enemy) {
  if (!enemy) return 0;
  if (isEnemyFrostbit(enemy)) {
    return ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT;
  }
  return getIceChillSlowPctForStacks(enemy.status?.chillStacks || 0);
}

export function getEnemyChillCooldownMult(chillStacks = 0, isFrostbit = false) {
  const slowPct = isFrostbit
    ? ENCHANTMENT_RULES.ICE_FROSTBIT_SLOW_PCT
    : getIceChillSlowPctForStacks(chillStacks);
  const slowFraction = Math.min(0.85, Math.max(0, slowPct / 100));
  return 1 / (1 - slowFraction);
}

export function getElementalPayoffDamageMult(enemy, damageElement) {
  if (!enemy) return 1;
  if (damageElement === ID_LIGHTNING) {
    let mult = 1;
    if (isEnemyFrostbit(enemy)) {
      mult = Math.max(mult, ENCHANTMENT_RULES.ICE_FROSTBIT_LIGHTNING_MULT);
    }
    if (isEnemyScorched(enemy)) {
      mult = Math.max(mult, ENCHANTMENT_RULES.FIRE_SCORCHED_LIGHTNING_MULT);
    }
    return mult;
  }
  if (damageElement === ID_FIRE && isEnemyShocked(enemy)) {
    return ENCHANTMENT_RULES.LIGHTNING_SHOCKED_FIRE_MULT;
  }
  return 1;
}

export function getHeavySlamWindupMs(attackSpeed) {
  const raw = Math.round(
    (attackSpeed || ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MIN_MS)
      * ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_SCALE,
  );
  return Math.min(
    ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MAX_MS,
    Math.max(ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MIN_MS, raw),
  );
}

export function isEnemyTelegraphChanneling(enemy) {
  return Boolean(
    enemy && (
      (enemy.archetype === ARCHETYPE_DISRUPTOR && enemy.casting)
      || enemy.heavy_attack_next
    ),
  );
}

export function resolveEnemyChillExpire(state) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat || isEnemyFrostbit(enemy)) {
    return { nextState: state, events: [] };
  }
  const prevStatus = normalizeEnemyStatus(enemy.status);
  const prevStacks = Math.min(ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS, prevStatus.chillStacks);
  if (prevStacks <= 0 && prevStatus.chillRemainingMs <= 0) {
    return { nextState: state, events: [] };
  }

  const prevMult = getEnemyChillCooldownMult(prevStacks, false);
  const unchilledMax = Math.max(200, Math.round((enemy.current_max_cd || enemy.attack_speed) / prevMult));
  const unchilledCd = Math.max(
    1,
    Math.min(unchilledMax, Math.round((enemy.attack_cooldown || 0) / prevMult)),
  );

  return {
    nextState: {
      ...state,
      active_enemy: {
        ...enemy,
        attack_cooldown: unchilledCd,
        current_max_cd: unchilledMax,
        status: {
          ...prevStatus,
          slowed: 0,
          chillStacks: 0,
          chillRemainingMs: 0,
        },
      },
    },
    events: [{ type: 'chillExpired' }],
  };
}

export function resolveEnemyFrostbitExpire(state) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  const prevStatus = normalizeEnemyStatus(enemy.status);
  const wasFrostbit = prevStatus.frostbitRemainingMs > 0
    || prevStatus.chillStacks >= ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS;
  if (!wasFrostbit) {
    return { nextState: state, events: [] };
  }

  const prevMult = getEnemyChillCooldownMult(ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS, true);
  const unchilledMax = Math.max(200, Math.round((enemy.current_max_cd || enemy.attack_speed) / prevMult));
  const unchilledCd = Math.max(
    1,
    Math.min(unchilledMax, Math.round((enemy.attack_cooldown || 0) / prevMult)),
  );

  return {
    nextState: {
      ...state,
      active_enemy: {
        ...enemy,
        attack_cooldown: unchilledCd,
        current_max_cd: unchilledMax,
        status: {
          ...prevStatus,
          slowed: 0,
          chillStacks: 0,
          chillRemainingMs: 0,
          frostbitRemainingMs: 0,
        },
      },
    },
    events: [{ type: 'frostbitExpired' }],
  };
}

export function resolveEnemyShockedExpire(state) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  const prevStatus = normalizeEnemyStatus(enemy.status);
  const wasShocked = prevStatus.shockedRemainingMs > 0
    || prevStatus.staticStacks >= ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS;
  if (!wasShocked) {
    return { nextState: state, events: [] };
  }

  return {
    nextState: {
      ...state,
      active_enemy: {
        ...enemy,
        status: {
          ...prevStatus,
          staticStacks: 0,
          shockedRemainingMs: 0,
        },
      },
    },
    events: [{ type: 'shockedExpired' }],
  };
}

export function resolveEnemyScorchedExpire(state) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  const prevStatus = normalizeEnemyStatus(enemy.status);
  const wasScorched = prevStatus.scorchedRemainingMs > 0;
  if (!wasScorched) {
    return { nextState: state, events: [] };
  }

  return {
    nextState: {
      ...state,
      active_enemy: {
        ...enemy,
        burn_ticks: 0,
        burn_stacks: 0,
        status: {
          ...prevStatus,
          scorchedRemainingMs: 0,
        },
      },
    },
    events: [{ type: 'scorchedExpired' }],
  };
}

export function advanceEnemyElementalTimers(state, dtMs) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat || !(dtMs > 0)) {
    return { nextState: state, events: [] };
  }

  const prevStatus = normalizeEnemyStatus(enemy.status);
  const chillActive = prevStatus.frostbitRemainingMs <= 0
    && prevStatus.chillStacks > 0
    && prevStatus.chillRemainingMs > 0;
  const frostbitActive = prevStatus.frostbitRemainingMs > 0;
  const shockedActive = prevStatus.shockedRemainingMs > 0;
  const scorchedActive = prevStatus.scorchedRemainingMs > 0;

  if (!chillActive && !frostbitActive && !shockedActive && !scorchedActive) {
    return { nextState: state, events: [] };
  }

  const nextChillMs = chillActive ? Math.max(0, prevStatus.chillRemainingMs - dtMs) : prevStatus.chillRemainingMs;
  const nextFrostbitMs = frostbitActive ? Math.max(0, prevStatus.frostbitRemainingMs - dtMs) : 0;
  const nextShockedMs = shockedActive ? Math.max(0, prevStatus.shockedRemainingMs - dtMs) : 0;
  const nextScorchedMs = scorchedActive ? Math.max(0, prevStatus.scorchedRemainingMs - dtMs) : 0;

  let curState = {
    ...state,
    active_enemy: {
      ...enemy,
      status: {
        ...prevStatus,
        chillRemainingMs: chillActive && nextChillMs === 0 ? prevStatus.chillRemainingMs : nextChillMs,
        frostbitRemainingMs: frostbitActive && nextFrostbitMs === 0 ? prevStatus.frostbitRemainingMs : nextFrostbitMs,
        shockedRemainingMs: shockedActive && nextShockedMs === 0 ? prevStatus.shockedRemainingMs : nextShockedMs,
        scorchedRemainingMs: scorchedActive && nextScorchedMs === 0 ? prevStatus.scorchedRemainingMs : nextScorchedMs,
      },
    },
  };
  const events = [];

  if (chillActive && nextChillMs <= 0) {
    const res = resolveEnemyChillExpire(curState);
    curState = res.nextState;
    events.push(...res.events);
  }
  if (frostbitActive && nextFrostbitMs <= 0) {
    const res = resolveEnemyFrostbitExpire(curState);
    curState = res.nextState;
    events.push(...res.events);
  }
  if (shockedActive && nextShockedMs <= 0) {
    const res = resolveEnemyShockedExpire(curState);
    curState = res.nextState;
    events.push(...res.events);
  }
  if (scorchedActive && nextScorchedMs <= 0) {
    const res = resolveEnemyScorchedExpire(curState);
    curState = res.nextState;
    events.push(...res.events);
  }

  return { nextState: curState, events };
}

/* Updates valid Combo challenge progress and awards at most 1 Respec Point at 50x Combo
 * during Story or Challenge runs (strictly blocked during Assisted runs). */
function applyComboChallengeAndRespec(state, nextCombo) {
  if (isAssistedRun(state)) {
    return { nextState: state, earnedRespecPoint: false };
  }
  const nextChallenges = recordValidComboChallenge(state.challenges, nextCombo, state.acts_progression);
  const alreadyEarned = Boolean(state.activeRun?.respecEarnedThisRun);
  const canEarn = nextCombo >= RESPEC_COMBO_THRESHOLD && !alreadyEarned;

  if (!canEarn) {
    if (nextChallenges === state.challenges) {
      return { nextState: state, earnedRespecPoint: false };
    }
    return {
      nextState: {
        ...state,
        challenges: nextChallenges,
      },
      earnedRespecPoint: false,
    };
  }

  const nextRespecPoints = Math.max(0, Math.floor(Number(state.respecPoints) || 0)) + 1;
  const nextActiveRun = state.activeRun
    ? { ...state.activeRun, respecEarnedThisRun: true }
    : state.activeRun;

  return {
    nextState: {
      ...state,
      respecPoints: nextRespecPoints,
      challenges: nextChallenges,
      activeRun: nextActiveRun,
    },
    earnedRespecPoint: true,
  };
}

function advanceEnemySwingCycle(enemy, { forceFullReset = false, tempoSpeedMult = 1 } = {}) {
  const frostbit = isEnemyFrostbit(enemy);
  const chillStacks = frostbit
    ? ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS
    : Math.min(
      ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS,
      Math.max(0, enemy.status?.chillStacks || 0),
    );
  const hasIceSlow = frostbit || chillStacks > 0;
  const chillMult = getEnemyChillCooldownMult(chillStacks, frostbit);
  const legacySlow = !hasIceSlow ? (enemy.status?.slowed || 0) : 0;

  if (
    !forceFullReset
    && enemy.archetype === ARCHETYPE_FLURRY
    && (enemy.flurry_beat || 0) + 1 < (enemy.flurry_max_beats || 2)
  ) {
    const nextBeat = (enemy.flurry_beat || 0) + 1;
    const baseFlurryGap = tempoSpeedMult !== 1
      ? Math.max(360, Math.round(ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS / tempoSpeedMult))
      : ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS;
    const flurryGap = hasIceSlow
      ? Math.round(baseFlurryGap * chillMult)
      : baseFlurryGap
        + Math.round(legacySlow * ENEMY_ARCHETYPE_TIMING.FLURRY_SLOW_BONUS_RATIO);
    return {
      ...enemy,
      flurry_beat: nextBeat,
      attack_cooldown: flurryGap,
      current_max_cd: flurryGap,
    };
  }

  const toggleHeavy = enemy.archetype === ARCHETYPE_ENRAGER && enemy.enraged
    ? !enemy.heavy_attack_next
    : false;
  const baseCd = toggleHeavy
    ? getHeavySlamWindupMs(enemy.attack_speed)
    : enemy.attack_speed;
  const fullCd = hasIceSlow
    ? Math.round(baseCd * chillMult)
    : baseCd + legacySlow;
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
    const heavyBase = getHeavySlamWindupMs(fasterSpeed);
    const frostbit = isEnemyFrostbit(enemy);
    const chillStacks = frostbit
      ? ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS
      : Math.min(
        ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS,
        Math.max(0, enemy.status?.chillStacks || 0),
      );
    const nextMax = (frostbit || chillStacks > 0)
      ? Math.round(heavyBase * getEnemyChillCooldownMult(chillStacks, frostbit))
      : heavyBase + (enemy.status?.slowed || 0);
    return {
      enemy: {
        ...enemy,
        enraged: true,
        heavy_attack_next: true,
        attack_speed: fasterSpeed,
        current_max_cd: nextMax,
        attack_cooldown: nextMax,
      },
      justEnraged: true,
    };
  }
  return { enemy, justEnraged: false };
}

function resolveEnemyDefeat(state, events) {
  const enemy = state.active_enemy;
  const lootLevel = enemy.isElite ? enemy.level + 5 : enemy.level;
  const assisted = isAssistedRun(state);
  const { loot, nextPity } = rollEnemyLoot(lootLevel, state.pity, { isAssisted: assisted });

  const { hero: heroAfterXp, levelsGained } = awardExperience(state.hero, enemy.xp_reward);
  const stats = computeHeroStats(heroAfterXp);
  const miniBossDefeated = isMiniBossEnemy(enemy.enemyId);
  let heroFinal = heroAfterXp;
  let miniBossHealed = 0;

  if (miniBossDefeated) {
    const rawHeal = Math.round(stats.health_full * MINI_BOSS_HEAL_PCT);
    const nextHealth = Math.min(stats.health_full, heroAfterXp.health + rawHeal);
    miniBossHealed = Math.max(0, Math.round(nextHealth - heroAfterXp.health));
    heroFinal = {
      ...heroAfterXp,
      health: nextHealth,
    };
  }

  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false, {
    bloodPactActive: isBloodPactActive(state),
  });
  const prevActsProgression = state.acts_progression;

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
        burn_stacks: 0,
        casting: false,
        heavy_attack_next: false,
        stance_state: 'idle',
        status: createCleanEnemyStatus(),
      },
      hero: {
        ...heroFinal,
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
    const clearedActId = nextState.activeRun?.actId || nextState.gauntlet?.actId || state.locationId;
    nextState = {
      ...nextState,
      challenges: recordActClearChallenge(
        nextState.challenges,
        clearedActId,
        { mode: getRunMode(nextState), heat: getRunHeat(nextState) },
        prevActsProgression,
      ),
    };
    nextState = syncActiveRun(nextState, {
      encounterStep: nextState.gauntlet?.total || getActGauntletMeta(nextState.locationId).total,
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
    miniBossDefeated,
    miniBossHealed,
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
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false, {
    bloodPactActive: isBloodPactActive(state),
  });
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

/* Counter-Stance expiry/clear resets hero strike progress cleanly to far left (progress = 0 -> full
 * effectiveAttackSpeed), clears any stale Duelist follow-up window, and preserves Combo so the cursor
 * is never stranded past the Good zone on expiry. */
export function resolveCounterStanceEnd(state) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat || enemy.stance_state !== 'active') {
    return { nextState: state, events: [] };
  }
  const stats = computeHeroStats(state.hero);
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false, {
    bloodPactActive: isBloodPactActive(state),
  });
  const nextTimingCenter = state.followup_active
    ? rollNextTimingCenter(state.timing_center)
    : state.timing_center;
  return {
    nextState: {
      ...state,
      followup_active: false,
      timing_center: nextTimingCenter,
      active_enemy: {
        ...enemy,
        stance_state: 'idle',
      },
      hero: {
        ...state.hero,
        attack_cooldown: effectiveSpeed,
      },
    },
    events: [{ type: 'counterStanceEnded' }],
  };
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
    const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, state.attack_combo, false, {
      bloodPactActive: isBloodPactActive(state),
    });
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
  const miss = applyComboMiss();
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, miss.nextCombo, false, {
    bloodPactActive: isBloodPactActive(state),
  });

  const nextState = {
    ...state,
    attack_combo: miss.nextCombo,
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
        combo: miss.nextCombo,
      },
    ],
  };
}

function resolveCounterStanceReflect(state) {
  const stats = computeHeroStats(state.hero);
  const enemy = state.active_enemy;
  const enemyPowerMult = getEnemyPowerDamageMult(getActiveRunModifiers(state));
  const noMercyTakenMult = isNoMercyActive(state)
    ? 1 + SKILL_RULES.NO_MERCY_DAMAGE_TAKEN_PCT / 100
    : 1;

  const rawReflect = Math.round(enemy.attack * 0.72);
  const finalDamage = Math.max(
    1,
    Math.round(rawReflect * (1 - stats.damage_reduction / 100) * enemyPowerMult * noMercyTakenMult),
  );

  const currentShield = Math.max(0, state.hero.shield || 0);
  const shieldAbsorbed = Math.min(currentShield, finalDamage);
  const hpDamage = finalDamage - shieldAbsorbed;
  const remainingShield = currentShield - shieldAbsorbed;
  const remainingHeroHp = Math.max(0, state.hero.health - hpDamage);

  const miss = applyComboMiss();
  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, miss.nextCombo, false, {
    bloodPactActive: isBloodPactActive(state),
  });

  let nextState = {
    ...state,
    attack_combo: miss.nextCombo,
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
      isHardcore: isHardcoreMode(nextState),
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
  isPerfectHit = false,
  shatterShield = false,
  allowHeavyInterrupt = true,
  chillSeconds = 0,
  extraStaticStacks = 0,
  burnSeconds = 0,
  staggerMs = 0,
  lightningBoltDmg = 0,
  hasActiveDisruption = false,
  noMercyActive = false,
}) {
  const payoffMult = getElementalPayoffDamageMult(enemyState, ench.id);
  const payoffBonusApplied = payoffMult > 1;
  const payoffBonusPct = payoffBonusApplied ? Math.round((payoffMult - 1) * 100) : 0;
  const noMercyMult = noMercyActive ? 1 + SKILL_RULES.NO_MERCY_DAMAGE_DEALT_PCT / 100 : 1;

  const comboPct = getComboMultiplierPercent(combo);
  const bonusDmgMult = 1 + stats.bonus_damage / 100;
  const baseDamage = stats.attack * bonusDmgMult * (comboPct / 100) * timingMult * payoffMult * noMercyMult;

  const effectiveCritChance = Math.min(100, stats.crit_chance + bonusCrit);
  const isCrit = Math.random() * 100 < effectiveCritChance;
  const unreducedDamage = Math.max(
    1,
    Math.floor(isCrit ? baseDamage * (1 + stats.crit_damage / 100) : baseDamage),
  );
  let finalDamage = unreducedDamage;

  let enemy = {
    ...enemyState,
    status: normalizeEnemyStatus(enemyState.status),
  };

  let appliedSlow = false;
  let appliedFrostbit = false;
  let appliedShocked = false;
  let appliedScorched = false;
  let appliedBurnStacks = 0;
  let appliedStun = false;
  let stunResisted = false;
  let shieldBroken = false;
  let castInterrupted = false;
  let heavyInterrupted = false;

  // Armored / Shielded Archetype:
  // - Heavy Strike shatters shield immediately.
  // - Fire enchantment pierces 30% directly to HP & deals 75% to the shield bar.
  // - Non-Fire: 50% HP reduction until shield broken by Perfect (Gold) or Good chip.
  if ((enemy.shield || 0) > 0) {
    if (shatterShield) {
      enemy.shield = 0;
      shieldBroken = true;
    } else if (ench.shieldDamageRatio > 0 && ench.shieldPierceHpRatio > 0) {
      const fireShieldDmg = Math.max(1, Math.round(unreducedDamage * ench.shieldDamageRatio));
      enemy.shield = Math.max(0, enemy.shield - fireShieldDmg);
      if (enemy.shield === 0) {
        shieldBroken = true;
      } else {
        finalDamage = Math.max(1, Math.round(unreducedDamage * ench.shieldPierceHpRatio));
      }
    } else if (isPerfectHit) {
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

  // Fire Rotation: Burn 1-4 buildup -> 5th hit triggers 6s non-refreshable Scorched (+45% Lightning dmg + full Burn DoT)
  const wasScorched = isEnemyScorched(enemy);
  const fireBurnGain = ench.burnMaxStacks > 0 || burnSeconds > 0 ? 1 : 0;
  if (fireBurnGain > 0) {
    if (wasScorched) {
      // Non-refreshable while active: preserve remaining Scorched window & full Burn strength
      enemy.burn_stacks = ENCHANTMENT_RULES.FIRE_BURN_MAX_STACKS;
    } else {
      const prevBurnStacks = (enemy.burn_ticks || 0) > 0
        ? Math.min(ENCHANTMENT_RULES.ELEMENTAL_BUILDUP_MAX_STACKS, Math.max(0, enemy.burn_stacks || 0))
        : 0;
      const nextBurnStacks = Math.min(
        ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS,
        prevBurnStacks + fireBurnGain,
      );
      if (nextBurnStacks >= ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS) {
        enemy.burn_stacks = ENCHANTMENT_RULES.FIRE_BURN_MAX_STACKS;
        enemy.burn_ticks = Math.max(
          enemy.burn_ticks || 0,
          burnSeconds,
          ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC,
        );
        enemy.status.scorchedRemainingMs = ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS;
        appliedScorched = true;
      } else {
        const baseBurnSec = ench.burnDurationSec > 0 ? ench.burnDurationSec : 0;
        enemy.burn_stacks = nextBurnStacks;
        enemy.burn_ticks = Math.max(enemy.burn_ticks || 0, burnSeconds, baseBurnSec);
      }
      appliedBurnStacks = enemy.burn_stacks;
    }
  }

  if (staggerMs > 0) {
    enemy.attack_cooldown += staggerMs;
    enemy.current_max_cd = Math.max(enemy.current_max_cd || enemy.attack_speed, enemy.attack_cooldown);
  }

  // Ice Rotation: Chill 1-4 (-10% to -25%, 4s) -> 5th hit triggers 6s non-refreshable Frostbit (-30% slow cap, +45% Lightning dmg)
  const wasFrostbit = isEnemyFrostbit(enemy);
  const chillGain = ench.chillMaxStacks > 0 || chillSeconds > 0 ? 1 : 0;
  if (chillGain > 0 && !wasFrostbit) {
    const prevStacks = Math.min(ENCHANTMENT_RULES.ICE_CHILL_MAX_STACKS, Math.max(0, enemy.status.chillStacks || 0));
    const nextStacks = Math.min(ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS, prevStacks + chillGain);
    const triggeredFrostbit = nextStacks >= ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS;
    const prevMult = getEnemyChillCooldownMult(prevStacks, false);
    const nextMult = getEnemyChillCooldownMult(nextStacks, triggeredFrostbit);

    if (nextMult > prevMult) {
      const ratio = nextMult / prevMult;
      enemy.attack_cooldown = Math.round(enemy.attack_cooldown * ratio);
      enemy.current_max_cd = Math.round((enemy.current_max_cd || enemy.attack_speed) * ratio);
      appliedSlow = true;
    }

    enemy.status.chillStacks = nextStacks;
    enemy.status.slowed = Math.max(0, Math.round(enemy.attack_speed * (nextMult - 1)));
    if (triggeredFrostbit) {
      enemy.status.chillRemainingMs = 0;
      enemy.status.frostbitRemainingMs = ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS;
      appliedFrostbit = true;
    } else {
      const baseChillMs = ench.chillDurationMs > 0 ? ench.chillDurationMs : 0;
      const chillAffixMs = chillSeconds > 0 ? chillSeconds * 1000 : 0;
      enemy.status.chillRemainingMs = Math.max(
        enemy.status.chillRemainingMs || 0,
        chillAffixMs,
        baseChillMs,
      );
    }
  }

  // Lightning Rotation: Static 1-4 -> 5th hit triggers 6s non-refreshable Shocked (+40% Fire strike & Burn DoT dmg)
  const wasShocked = isEnemyShocked(enemy);
  const staticGain = extraStaticStacks > 0
    ? extraStaticStacks
    : (ench.staticMaxStacks > 0 ? 1 : 0);
  if (staticGain > 0 && !wasShocked) {
    const prevStatic = Math.min(
      ENCHANTMENT_RULES.LIGHTNING_STATIC_MAX_STACKS,
      Math.max(0, enemy.status.staticStacks || 0),
    );
    const nextStatic = Math.min(
      ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS,
      prevStatic + staticGain,
    );
    enemy.status.staticStacks = nextStatic;
    if (nextStatic >= ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_TRIGGER_STACKS) {
      enemy.status.shockedRemainingMs = ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS;
      appliedShocked = true;
    }
  }

  // Lightning Reactive Telegraph Interrupt + Anti-Stunlock:
  // Striking during telegraphed Heavy Slam or Caster Hex triggers guaranteed Interrupt + Stun
  // (no RNG stun on normal non-channeling hits). Respects 1-cycle immunity, 3-stun cap, and 0.5x DR delay.
  const isCasterChanneling = enemy.archetype === ARCHETYPE_DISRUPTOR && Boolean(enemy.casting);
  const isHeavyChanneling = allowHeavyInterrupt && Boolean(enemy.heavy_attack_next);
  const lightningTelegraphInterrupt = Boolean(
    ench.interruptsTelegraphs && (isCasterChanneling || isHeavyChanneling),
  );

  const stunCount = enemy.stun_count || 0;
  const stunImmuneCycles = enemy.stun_immune_cycles || 0;
  const canBeStunned = stunCount < STUN_RULES.MAX_STUNS_PER_ENCOUNTER && stunImmuneCycles <= 0;

  if (lightningTelegraphInterrupt && canBeStunned) {
    const drMult = Math.pow(STUN_RULES.DR_DURATION_MULT_PER_STUN, stunCount);
    const chillMult = getEnemyChillCooldownMult(enemy.status.chillStacks || 0, isEnemyFrostbit(enemy));
    const resetCd = Math.round(enemy.attack_speed * chillMult)
      + Math.round(STUN_RULES.INTERRUPT_STUN_BONUS_MS * drMult);

    enemy.flurry_beat = 0;
    enemy.stance_state = 'idle';
    if (isHeavyChanneling) {
      enemy.heavy_attack_next = false;
      heavyInterrupted = true;
    }
    if (enemy.archetype === ARCHETYPE_DISRUPTOR && (enemy.casting || hasActiveDisruption)) {
      enemy.casting = false;
      castInterrupted = true;
    }
    enemy.attack_cooldown = resetCd;
    enemy.current_max_cd = resetCd;
    enemy.stun_count = stunCount + 1;
    enemy.stun_immune_cycles = STUN_RULES.IMMUNITY_TURNS_AFTER_STUN;
    appliedStun = true;
  } else if (lightningTelegraphInterrupt) {
    stunResisted = true;
  }

  // Trigger-based Combo Lightning Bolt also interrupts active Caster channel
  if (lightningBoltDmg > 0 && enemy.archetype === ARCHETYPE_DISRUPTOR && enemy.casting) {
    enemy.casting = false;
    castInterrupted = true;
  }

  // Armored shield mitigates Combo Lightning bolt if shield is still active; Frostbit/Scorched amplify it +45% (non-stacking)
  const lightningPayoffMult = getElementalPayoffDamageMult(enemyState, ID_LIGHTNING);
  const scaledLightningBolt = lightningBoltDmg > 0
    ? Math.max(1, Math.round(lightningBoltDmg * lightningPayoffMult * noMercyMult))
    : 0;
  const effectiveLightningDmg = (
    scaledLightningBolt > 0
    && enemy.archetype === ARCHETYPE_ARMORED
    && (enemy.shield || 0) > 0
  )
    ? Math.max(1, Math.round(scaledLightningBolt * ENEMY_ARCHETYPE_TIMING.ARMOR_DAMAGE_MULT))
    : scaledLightningBolt;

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
    appliedFrostbit,
    appliedShocked,
    appliedScorched,
    payoffBonusApplied,
    payoffBonusPct,
    chillStacks: enemy.status.chillStacks || 0,
    chillSlowPct: getEnemyChillSlowPct(enemy),
    staticStacks: enemy.status.staticStacks || 0,
    appliedBurnStacks,
    appliedStun,
    stunResisted,
    shieldBroken,
    castInterrupted,
    heavyInterrupted,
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
  const bloodPactActive = isBloodPactActive(state);
  const noMercyActive = isNoMercyActive(state);

  // Lightning neutral value: Perfect Lightning strikes grant +1 bonus Combo
  const lightningComboBonus = timingTier === 'perfect' && ench.perfectComboBonus > 0
    ? ench.perfectComboBonus
    : 0;
  let comboResult = applyComboHit(state, lightningComboBonus);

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
    appliedFrostbit,
    appliedShocked,
    appliedScorched,
    payoffBonusApplied,
    payoffBonusPct,
    chillStacks,
    chillSlowPct,
    staticStacks,
    appliedBurnStacks,
    appliedStun,
    stunResisted,
    shieldBroken,
    castInterrupted,
    heavyInterrupted,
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
    noMercyActive,
  });

  // Trigger Affix: Breaking an enemy shield grants +X Combo (preserve Lightning Perfect bonus)
  let shieldBreakComboBonus = 0;
  if (shieldBroken && affixes.shieldBreakCombo > 0) {
    shieldBreakComboBonus = affixes.shieldBreakCombo;
    comboResult = applyComboHit(state, lightningComboBonus + shieldBreakComboBonus);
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

  // Blood Pact active buff: +0.5% Lifesteal on hero direct strike damage; overheal converts to Shield (clamped to shield_max)
  let bloodPactHpHealed = 0;
  let bloodPactShieldGained = 0;
  if (bloodPactActive) {
    const lifesteal = applyBloodPactLifesteal({
      currentHealth: nextHeroHealth,
      currentShield: nextHeroShield,
      maxHealth: stats.health_full,
      maxShield: stats.shield_max,
      damageDealt: finalDamage + lightningBoltDmg,
    });
    nextHeroHealth = lifesteal.nextHealth;
    nextHeroShield = lifesteal.nextShield;
    bloodPactHpHealed = lifesteal.hpRestored;
    bloodPactShieldGained = lifesteal.shieldConverted;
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
    { bloodPactActive },
  );

  const syncedState = syncActiveRun(
    {
      ...state,
      attack_combo: comboResult.nextCombo,
      best_combo: comboResult.bestCombo,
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
  const { nextState, earnedRespecPoint } = applyComboChallengeAndRespec(
    syncedState,
    comboResult.nextCombo,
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
      lightningComboBonus,
      lightningBoltDmg,
      affixShieldGained,
      affixHpHealed,
      bloodPactHpHealed,
      bloodPactShieldGained,
      castInterrupted,
      heavyInterrupted,
      stunResisted,
      justEnraged,
      damage: finalDamage,
      isCrit,
      combo: comboResult.nextCombo,
      tierUp: comboResult.tierUp,
      comboMilestone: comboResult.comboMilestone,
      appliedSlow,
      appliedFrostbit,
      appliedShocked,
      appliedScorched,
      payoffBonusApplied,
      payoffBonusPct,
      chillStacks,
      chillSlowPct,
      staticStacks,
      appliedBurnStacks,
      appliedStun,
    },
  ];
  if (earnedRespecPoint) {
    events.push({
      type: 'respecEarned',
      combo: comboResult.nextCombo,
      respecPoints: nextState.respecPoints,
    });
  }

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
  const bloodPactActive = isBloodPactActive(state);
  const noMercyActive = isNoMercyActive(state);
  let comboResult = applyComboHit(state);

  const wasTightParry = Boolean(state.parry_tight_active);
  const parriedHeavy = Boolean(state.active_enemy.heavy_attack_next);
  const tempoSpeedMult = getEnemyTempoSpeedMult(getActiveRunModifiers(state));
  const enemyCycled = advanceEnemySwingCycle(state.active_enemy, { tempoSpeedMult });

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
    appliedFrostbit,
    appliedShocked,
    appliedScorched,
    payoffBonusApplied,
    payoffBonusPct,
    chillStacks,
    chillSlowPct,
    staticStacks,
    appliedBurnStacks,
    appliedStun,
    stunResisted,
    shieldBroken,
    castInterrupted,
    heavyInterrupted,
    justEnraged,
  } = applyHeroAttackDamageAndEffects({
    stats,
    ench,
    enemyState: enemyCycled,
    combo: comboResult.nextCombo,
    timingMult: baseCounterMult,
    bonusCrit: parriedHeavy ? 25 : 10,
    isPerfectHit: parriedHeavy,
    allowHeavyInterrupt: false,
    burnSeconds: affixes.parryBurnSec,
    chillSeconds: affixes.parryChillSec,
    extraStaticStacks: affixes.parryStaticStacks,
    staggerMs: affixes.parryStaggerMs,
    lightningBoltDmg: rawLightningBoltDmg,
    hasActiveDisruption: Boolean(state.disruption),
    noMercyActive,
  });

  let shieldBreakComboBonus = 0;
  if (shieldBroken && affixes.shieldBreakCombo > 0) {
    shieldBreakComboBonus = affixes.shieldBreakCombo;
    comboResult = applyComboHit(state, shieldBreakComboBonus);
  }

  // Male Vanguard Shield Synergy: every successful Parry generates Shield points!
  const prevShield = Math.max(0, state.hero.shield || 0);
  let nextShield = Math.min(stats.shield_max, prevShield + stats.parry_shield_gain);
  const shieldGained = Math.max(0, nextShield - prevShield);
  let nextHeroHealth = state.hero.health;
  let bloodPactHpHealed = 0;
  let bloodPactShieldGained = 0;

  if (bloodPactActive) {
    const lifesteal = applyBloodPactLifesteal({
      currentHealth: nextHeroHealth,
      currentShield: nextShield,
      maxHealth: stats.health_full,
      maxShield: stats.shield_max,
      damageDealt: finalDamage + lightningBoltDmg,
    });
    nextHeroHealth = lifesteal.nextHealth;
    nextShield = lifesteal.nextShield;
    bloodPactHpHealed = lifesteal.hpRestored;
    bloodPactShieldGained = lifesteal.shieldConverted;
  }

  const counterStanceCleared = state.active_enemy.stance_state === 'active'
    && enemy.stance_state !== 'active';
  const nextFollowup = counterStanceCleared ? false : Boolean(state.followup_active);
  const effectiveSpeed = getEffectiveAttackSpeed(
    stats.attack_speed,
    comboResult.nextCombo,
    nextFollowup,
    { bloodPactActive },
  );
  const nextHeroCooldown = counterStanceCleared
    ? effectiveSpeed
    : Math.min(state.hero.attack_cooldown, effectiveSpeed);

  // Two-state Parry: successful parry transitions Normal -> Tight (and stays Tight on consecutive parries)
  const syncedState = syncActiveRun(
    {
      ...state,
      attack_combo: comboResult.nextCombo,
      best_combo: comboResult.bestCombo,
      parry_tight_active: true,
      followup_active: nextFollowup,
      disruption: castInterrupted ? null : state.disruption,
      active_enemy: enemy,
      hero: {
        ...state.hero,
        health: nextHeroHealth,
        shield: nextShield,
        attack_cooldown: nextHeroCooldown,
      },
    },
    { combo: comboResult.nextCombo },
  );
  const { nextState, earnedRespecPoint } = applyComboChallengeAndRespec(
    syncedState,
    comboResult.nextCombo,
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
      appliedChillSec: affixes.parryChillSec,
      appliedStaticStacks: affixes.parryStaticStacks,
      appliedBurnStacks,
      lightningBoltDmg,
      shieldBreakComboBonus,
      flurryRemaining: enemy.archetype === ARCHETYPE_FLURRY && enemy.flurry_beat > 0
        ? (enemy.flurry_max_beats - enemy.flurry_beat)
        : 0,
      combo: comboResult.nextCombo,
      tierUp: comboResult.tierUp,
      comboMilestone: comboResult.comboMilestone,
      shieldGained,
      bloodPactHpHealed,
      bloodPactShieldGained,
      shieldBroken,
      castInterrupted,
      heavyInterrupted,
      stunResisted,
      justEnraged,
      appliedSlow,
      appliedFrostbit,
      appliedShocked,
      appliedScorched,
      payoffBonusApplied,
      payoffBonusPct,
      chillStacks,
      chillSlowPct,
      staticStacks,
      appliedStun,
    },
  ];
  if (earnedRespecPoint) {
    events.push({
      type: 'respecEarned',
      combo: comboResult.nextCombo,
      respecPoints: nextState.respecPoints,
    });
  }

  if (enemy.health <= 0) {
    return resolveEnemyDefeat(nextState, events);
  }

  return { nextState, events };
}

/* Reworked Combo-Spending Skills:
 * - TACTICAL_SURGE (5x, 5s CD): Interrupts active Caster Hex (channel + timing bar), Heavy Slam, & Counter-Stance.
 * - BLOOD_PACT (15x, 20s active): +0.5% Lifesteal (overheal -> Shield) & +5% Attack Speed.
 * - NO_MERCY (15x, 20s active): +10% Damage Dealt & +10% Damage Taken.
 * Different skills may run in parallel; activating while active or on cooldown is strictly blocked. */
export function resolveHeroSkill(state, skillId) {
  if (!canActivateSkill(state, skillId)) {
    return { nextState: state, events: [] };
  }

  const skill = SKILLS[skillId];
  const stats = computeHeroStats(state.hero);
  const affixes = stats.affixTotals;
  const preSpendCombo = state.attack_combo;
  const refunded = getEffectiveSkillRefund(affixes.skillRefund, skill.comboCost);
  const remainingCombo = Math.max(0, preSpendCombo - skill.comboCost + refunded);
  const nextSkills = normalizeSkillState(state.skills);

  if (skillId === SKILL_TACTICAL_SURGE) {
    const enemy = state.active_enemy;
    const castInterrupted = Boolean(enemy.casting);
    const hexCleansed = Boolean(state.disruption);
    const heavyInterrupted = Boolean(enemy.heavy_attack_next);
    const wasActiveCounterStance = enemy.stance_state === 'active';
    const stanceBroken = wasActiveCounterStance || enemy.stance_state === 'warn';

    const interruptedTypes = [];
    if (castInterrupted || hexCleansed) interruptedTypes.push('hex');
    if (heavyInterrupted) interruptedTypes.push('heavy');
    if (stanceBroken) interruptedTypes.push('stance');
    const didInterrupt = interruptedTypes.length > 0;

    nextSkills.cooldowns[SKILL_TACTICAL_SURGE] = skill.cooldownMs;

    let updatedEnemy = {
      ...enemy,
      casting: false,
      heavy_attack_next: false,
      stance_state: wasActiveCounterStance ? 'active' : 'idle',
    };

    if (heavyInterrupted) {
      const chillMult = getEnemyChillCooldownMult(
        enemy.status?.chillStacks || 0,
        isEnemyFrostbit(enemy),
      );
      const resetCd = Math.round(enemy.attack_speed * chillMult);
      updatedEnemy = {
        ...updatedEnemy,
        attack_cooldown: resetCd,
        current_max_cd: resetCd,
      };
    }

    let nextState;
    if (wasActiveCounterStance) {
      const preStanceReset = {
        ...state,
        attack_combo: remainingCombo,
        disruption: null,
        skills: nextSkills,
        active_enemy: updatedEnemy,
      };
      nextState = resolveCounterStanceEnd(preStanceReset).nextState;
    } else {
      const bloodPactActive = isBloodPactActive({ skills: nextSkills });
      const isFollowup = Boolean(state.followup_active);
      const prevSpeed = getEffectiveAttackSpeed(stats.attack_speed, preSpendCombo, isFollowup, {
        bloodPactActive,
      });
      const nextSpeed = getEffectiveAttackSpeed(stats.attack_speed, remainingCombo, isFollowup, {
        bloodPactActive,
      });
      nextState = {
        ...state,
        attack_combo: remainingCombo,
        disruption: null,
        skills: nextSkills,
        active_enemy: updatedEnemy,
        hero: {
          ...state.hero,
          attack_cooldown: preserveStrikeCooldownRatio(state.hero.attack_cooldown, prevSpeed, nextSpeed),
        },
      };
    }

    nextState = syncActiveRun(nextState, { combo: Math.max(preSpendCombo, remainingCombo) });

    return {
      nextState,
      events: [
        {
          type: 'heroSkill',
          skillId,
          skillName: skill.name,
          combo: remainingCombo,
          refunded,
          durationMs: 0,
          cooldownMs: skill.cooldownMs,
          didInterrupt,
          castInterrupted,
          hexCleansed,
          heavyInterrupted,
          stanceBroken,
          interruptedTypes,
        },
      ],
    };
  }

  // Timed self-buff skills: SKILL_BLOOD_PACT & SKILL_NO_MERCY (run in parallel, non-stacking)
  const wasBloodPactActive = isBloodPactActive(state);
  nextSkills.active[skillId] = skill.durationMs;
  const nowBloodPactActive = isBloodPactActive({ skills: nextSkills });

  const isFollowup = Boolean(state.followup_active);
  const prevSpeed = getEffectiveAttackSpeed(stats.attack_speed, preSpendCombo, isFollowup, {
    bloodPactActive: wasBloodPactActive,
  });
  const nextSpeed = getEffectiveAttackSpeed(stats.attack_speed, remainingCombo, isFollowup, {
    bloodPactActive: nowBloodPactActive,
  });

  const nextState = syncActiveRun(
    {
      ...state,
      attack_combo: remainingCombo,
      skills: nextSkills,
      hero: {
        ...state.hero,
        attack_cooldown: preserveStrikeCooldownRatio(state.hero.attack_cooldown, prevSpeed, nextSpeed),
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
        combo: remainingCombo,
        refunded,
        durationMs: skill.durationMs,
        cooldownMs: 0,
      },
    ],
  };
}

/* 1-second Burn DoT tick applied by Fire strikes (1-4 buildup, 5 during Scorched) or Parry Burn affix.
 * Ignores shields, scales with stacks + Shocked (+40%) + No Mercy (+10%), and ticks safely during Counter-Stance. */
export function resolveEnemyBurnTick(state) {
  const enemy = state.active_enemy;
  if (!enemy || !state.hero.isInCombat || (enemy.burn_ticks || 0) <= 0) {
    return { nextState: state, events: [] };
  }

  const stats = computeHeroStats(state.hero);
  const scorchedActive = isEnemyScorched(enemy);
  const stacks = scorchedActive
    ? ENCHANTMENT_RULES.FIRE_BURN_MAX_STACKS
    : Math.min(
      ENCHANTMENT_RULES.FIRE_BURN_MAX_STACKS,
      Math.max(1, enemy.burn_stacks || 1),
    );
  const shockedActive = isEnemyShocked(enemy);
  const shockedMult = shockedActive ? ENCHANTMENT_RULES.LIGHTNING_SHOCKED_FIRE_MULT : 1;
  const noMercyMult = isNoMercyActive(state)
    ? 1 + SKILL_RULES.NO_MERCY_DAMAGE_DEALT_PCT / 100
    : 1;

  const atkPart = stats.attack
    * (1 + stats.bonus_damage / 100)
    * ENCHANTMENT_RULES.FIRE_BURN_ATK_RATIO_PER_STACK
    * stacks;
  const hpPart = (enemy.health_full || 0)
    * ENCHANTMENT_RULES.FIRE_BURN_MAX_HP_RATIO_PER_STACK
    * stacks;
  const burnDamage = Math.max(2, Math.round((atkPart + hpPart) * shockedMult * noMercyMult));

  const nextTicks = Math.max(0, enemy.burn_ticks - 1);
  let updatedEnemy = {
    ...enemy,
    burn_ticks: nextTicks,
    burn_stacks: (nextTicks > 0 || scorchedActive) ? stacks : 0,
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
      burnStacks: stacks,
      shockedBonusApplied: shockedActive,
      payoffBonusPct: shockedActive ? Math.round((shockedMult - 1) * 100) : 0,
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
  const runModifiers = getActiveRunModifiers(state);
  const tempoSpeedMult = getEnemyTempoSpeedMult(runModifiers);
  const enemyPowerMult = getEnemyPowerDamageMult(runModifiers);
  const noMercyTakenMult = isNoMercyActive(state)
    ? 1 + SKILL_RULES.NO_MERCY_DAMAGE_TAKEN_PCT / 100
    : 1;
  const isHeavySwing = Boolean(enemy.heavy_attack_next);
  const isFlurry = enemy.archetype === ARCHETYPE_FLURRY;

  let baseAttack = enemy.attack;
  if (isFlurry) {
    baseAttack = Math.max(1, Math.round(enemy.attack * ((enemy.flurry_max_beats || 2) >= 3 ? 0.48 : 0.6)));
  } else if (isHeavySwing) {
    baseAttack = Math.round(enemy.attack * ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_DMG_MULT);
  }

  const isCrit = Math.random() * 100 < (enemy.crit_chance || 0);
  const rawDamage = Math.round(
    isCrit ? baseAttack * (1 + (enemy.crit_damage || 0) / 100) : baseAttack,
  );

  const updatedEnemy = advanceEnemySwingCycle(enemy, { tempoSpeedMult });
  const finalDamage = Math.max(
    1,
    Math.round(rawDamage * (1 - stats.damage_reduction / 100) * enemyPowerMult * noMercyTakenMult),
  );

  // Hero Shield absorbs incoming damage before HP is lost
  const currentShield = Math.max(0, state.hero.shield || 0);
  const shieldAbsorbed = Math.min(currentShield, finalDamage);
  const hpDamage = finalDamage - shieldAbsorbed;
  const remainingShield = currentShield - shieldAbsorbed;
  const remainingHeroHp = Math.max(0, state.hero.health - hpDamage);

  /* Two-state Parry miss rules:
   * - Missing a Tight (Shrunken) parry takes hit damage and resets the Parry window
   *   back to Normal WITHOUT resetting attack_combo to 0.
   * - Missing a Normal parry takes hit damage and resets attack_combo to 0. */
  const wasTightParry = Boolean(state.parry_tight_active);
  const hadCombo = state.attack_combo > 0;
  let nextCombo = state.attack_combo;
  let comboReset = false;

  if (!wasTightParry && hadCombo) {
    const miss = applyComboMiss();
    nextCombo = miss.nextCombo;
    comboReset = true;
  }

  const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, nextCombo, false, {
    bloodPactActive: isBloodPactActive(state),
  });

  let nextState = {
    ...state,
    attack_combo: nextCombo,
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
      reflected: 0,
      justEnraged: false,
      wasTightParry,
      parryResetToNormal: wasTightParry,
      comboReset,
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
      isHardcore: isHardcoreMode(nextState),
      summary: nextState.lastRunSummary,
    });
    return { nextState, events };
  }

  return { nextState, events };
}

export function selectHeroEnchantment(state, enchantmentId, { preserveCooldown = false } = {}) {
  if (state.hero.current_enchantment === enchantmentId) {
    return state;
  }

  const bloodPactActive = isBloodPactActive(state);
  const prevStats = computeHeroStats(state.hero);
  const prevEffectiveSpeed = getEffectiveAttackSpeed(prevStats.attack_speed, state.attack_combo, false, {
    bloodPactActive,
  });

  const updatedHero = {
    ...state.hero,
    current_enchantment: enchantmentId,
  };
  const nextStats = computeHeroStats(updatedHero);
  const nextEffectiveSpeed = getEffectiveAttackSpeed(nextStats.attack_speed, state.attack_combo, false, {
    bloodPactActive,
  });

  let nextCooldown = nextEffectiveSpeed;
  if (preserveCooldown && state.hero.isInCombat && !state.followup_active && prevEffectiveSpeed > 0) {
    const progressRatio = Math.max(0, Math.min(1, (state.hero.attack_cooldown || 0) / prevEffectiveSpeed));
    nextCooldown = Math.max(1, Math.min(nextEffectiveSpeed, Math.round(progressRatio * nextEffectiveSpeed)));
  }

  return {
    ...state,
    followup_active: false,
    hero: {
      ...updatedHero,
      shield: Math.min(updatedHero.shield || 0, nextStats.shield_max),
      attack_cooldown: nextCooldown,
    },
  };
}
