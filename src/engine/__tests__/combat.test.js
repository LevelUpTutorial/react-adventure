import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as CONSTANTS from '@/data/constants.js';
import {
  CAUSE_OF_DEATH,
  COMBO_MILESTONES,
  GENDER_FEMALE,
  GENDER_MALE,
  MINI_BOSS_HEAL_PCT,
  MIN_ATTACK_SPEED,
  RUN_OUTCOMES,
  STUN_RULES,
  TIMING,
  UPGRADE_PER_LEVELUP,
} from '@/data/constants.js';
import { ENCHANTMENT_RULES, ID_FIRE, ID_ICE, ID_LIGHTNING, ID_NONE } from '@/data/enchantments.js';
import {
  ARCHETYPE_ARMORED,
  ARCHETYPE_COUNTER,
  ARCHETYPE_DISRUPTOR,
  ARCHETYPE_ENRAGER,
  ARCHETYPE_FLURRY,
  ENEMY_ARCHETYPE_TIMING,
} from '@/data/enemyArchetypes.js';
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
import {
  SKILL_BLOOD_PACT,
  SKILL_NO_MERCY,
  SKILL_RULES,
  SKILL_TACTICAL_SURGE,
} from '@/data/skills.js';
import { CITY_ID } from '@/data/locations.js';
import { createInitialGameState, computeHeroStats } from '@/engine/gameStateFactory.js';
import {
  createActiveEnemy,
  enterAct,
  retreatWithRunSummary,
  returnToCity,
} from '@/engine/progression.js';
import {
  advanceEnemyElementalTimers,
  advanceHeroSkillTimers,
  applyComboHit,
  applyComboMiss,
  canActivateSkill,
  createCleanEnemyStatus,
  evaluateTiming,
  getComboEscalation,
  getComboMultiplierPercent,
  getCrossedComboMilestone,
  getEffectiveAttackSpeed,
  getElementalPayoffDamageMult,
  getEnemyChillCooldownMult,
  getEnemyChillSlowPct,
  getHeavySlamWindupMs,
  getParryWindowMs,
  getTimingWindows,
  isBloodPactActive,
  isEnemyFrostbit,
  isEnemyScorched,
  isEnemyShocked,
  isEnemyTelegraphChanneling,
  isNoMercyActive,
  resolveCounterStanceEnd,
  resolveEnemyBurnTick,
  resolveEnemyChillExpire,
  resolveEnemyFrostbitExpire,
  resolveEnemyScorchedExpire,
  resolveEnemyShockedExpire,
  resolveEnemyStrike,
  resolveFollowupExpire,
  resolveHeroMiss,
  resolveHeroParry,
  resolveHeroSkill,
  resolveHeroStrike,
  resolveHeroTimeout,
  rollNextTimingCenter,
  selectHeroEnchantment,
} from '@/engine/combat.js';

function makeCombatState(gender = GENDER_MALE, enemyId = 'WILD_BOAR', overrides = {}) {
  const prevRandom = Math.random;
  Math.random = () => 0.0;
  const base = createInitialGameState('Hero', gender, 'act1');
  const enemy = createActiveEnemy(enemyId);
  Math.random = prevRandom;
  return {
    ...base,
    active_enemy: enemy,
    hero: {
      ...base.hero,
      isInCombat: true,
    },
    ...overrides,
  };
}

function withAffixes(state, affixes) {
  return {
    ...state,
    hero: {
      ...state.hero,
      sword: {
        ...state.hero.sword,
        affixes,
      },
    },
  };
}

describe('combo escalation & timing helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes combo escalation tiers, damage caps, and speed caps', () => {
    expect(getComboEscalation(0)).toEqual({ tier: 0, damageBonusPct: 0, speedMultiplier: 1 });
    expect(getComboEscalation(undefined)).toEqual({ tier: 0, damageBonusPct: 0, speedMultiplier: 1 });
    expect(getComboEscalation(-5)).toEqual({ tier: 0, damageBonusPct: 0, speedMultiplier: 1 });
    expect(getComboEscalation(4)).toEqual({ tier: 0, damageBonusPct: 0, speedMultiplier: 1 });
    expect(getComboEscalation(5)).toEqual({ tier: 1, damageBonusPct: 25, speedMultiplier: 1.07 });
    expect(getComboEscalation(50)).toEqual({ tier: 10, damageBonusPct: 250, speedMultiplier: 1.7 });
    expect(getComboEscalation(80)).toEqual({ tier: 16, damageBonusPct: 400, speedMultiplier: 1.7 });
    expect(getComboEscalation(100)).toEqual({ tier: 20, damageBonusPct: 400, speedMultiplier: 1.7 });

    expect(getComboMultiplierPercent(0)).toBe(100);
    expect(getComboMultiplierPercent(10)).toBe(150);
  });

  it('computes effective attack speed with follow-up override and MIN_ATTACK_SPEED floor', () => {
    expect(getEffectiveAttackSpeed(1540, 0)).toBe(1540);
    expect(getEffectiveAttackSpeed(1540, 5)).toBe(Math.round(1540 / 1.07));
    expect(getEffectiveAttackSpeed(400, 50)).toBe(MIN_ATTACK_SPEED);
    expect(getEffectiveAttackSpeed(1540, 50, true)).toBe(TIMING.FOLLOWUP_DURATION_MS);
  });

  it('rolls next timing center within bounds and bounces off edges', () => {
    const rand = vi.spyOn(Math, 'random');

    // Default / non-number prevCenter, shift right (dir = +1)
    rand.mockReturnValueOnce(0.0).mockReturnValueOnce(0.8);
    expect(rollNextTimingCenter('bad')).toBe(0.35);

    // Middle, shift left (dir = -1)
    rand.mockReturnValueOnce(0.0).mockReturnValueOnce(0.1);
    expect(rollNextTimingCenter(0.35)).toBe(0.28);

    // Near lower edge -> forced bounce right even when dir roll < 0.5
    rand.mockReturnValueOnce(1.0).mockReturnValueOnce(0.1);
    expect(rollNextTimingCenter(TIMING.CENTER_MIN_RATIO)).toBe(0.35);

    // Near upper edge -> forced bounce left even when dir roll >= 0.5
    rand.mockReturnValueOnce(1.0).mockReturnValueOnce(0.9);
    expect(rollNextTimingCenter(TIMING.CENTER_MAX_RATIO)).toBe(0.33);
  });

  it('calculates timing windows (-5% global Perfect, +5% Lightning Good) and evaluates Perfect / Good / Miss boundaries', () => {
    const normal = getTimingWindows(1000, 0.3);
    expect(normal).toEqual({
      center: 300,
      goodMin: 165,
      goodMax: 435,
      perfectMin: 254,
      perfectMax: 346,
    });
    expect(getTimingWindows(1000, null).center).toBe(Math.round(1000 * TIMING.DEFAULT_CENTER_RATIO));

    // Speed-scaled Perfect zone uses -5% ratio (0.057 -> round(600 * 0.057) = 34ms half vs old 36ms)
    const fast = getTimingWindows(600, 0.3, { enchantmentId: ID_FIRE });
    expect(fast).toEqual({
      center: 180,
      goodMin: 84,
      goodMax: 276,
      perfectMin: 146,
      perfectMax: 214,
    });

    // Lightning widens Good zone by +5% relative WITHOUT widening Perfect zone
    const lightning = getTimingWindows(1000, 0.3, { enchantmentId: ID_LIGHTNING });
    expect(lightning).toEqual({
      center: 300,
      goodMin: 158,
      goodMax: 442,
      perfectMin: 254,
      perfectMax: 346,
    });
    expect(lightning.perfectMax - lightning.perfectMin).toBe(normal.perfectMax - normal.perfectMin);
    expect(lightning.goodMax - lightning.goodMin).toBeGreaterThan(normal.goodMax - normal.goodMin);

    const fastLightning = getTimingWindows(600, 0.3, { enchantmentId: ID_LIGHTNING });
    expect(fastLightning).toEqual({
      center: 180,
      goodMin: 79,
      goodMax: 281,
      perfectMin: 146,
      perfectMax: 214,
    });

    const shrunk = getTimingWindows(1000, 0.3, { disruptionType: 'shrink' });
    expect(shrunk.perfectMax - shrunk.perfectMin).toBeLessThan(normal.perfectMax - normal.perfectMin);
    expect(shrunk.goodMax - shrunk.goodMin).toBeLessThan(normal.goodMax - normal.goodMin);

    const followup = getTimingWindows(TIMING.FOLLOWUP_DURATION_MS, 0.3, { isFollowup: true });
    expect(followup.center).toBe(Math.round(TIMING.FOLLOWUP_DURATION_MS * TIMING.FOLLOWUP_CENTER_RATIO));
    expect(followup.perfectMax - followup.perfectMin).toBe(TIMING.FOLLOWUP_PERFECT_HALF_MS * 2);

    const followupLightning = getTimingWindows(TIMING.FOLLOWUP_DURATION_MS, 0.3, {
      isFollowup: true,
      enchantmentId: ID_LIGHTNING,
    });
    expect(followupLightning.goodMax - followupLightning.goodMin).toBeGreaterThan(
      followup.goodMax - followup.goodMin,
    );
    expect(followupLightning.perfectMax - followupLightning.perfectMin).toBe(
      followup.perfectMax - followup.perfectMin,
    );

    const followupShrink = getTimingWindows(TIMING.FOLLOWUP_DURATION_MS, 0.3, {
      isFollowup: true,
      disruptionType: 'shrink',
    });
    expect(followupShrink.perfectMax - followupShrink.perfectMin).toBeLessThan(
      followup.perfectMax - followup.perfectMin,
    );

    // Very short attack speed triggers half-window floors (good >= 36, perfect >= 20)
    const tiny = getTimingWindows(100, 0.3);
    expect(tiny.goodMin).toBe(0);
    expect(tiny.goodMax).toBe(66);
    expect(tiny.perfectMin).toBe(10);
    expect(tiny.perfectMax).toBe(50);

    // Exact boundaries for normal (Fire/Ice) vs Lightning
    expect(evaluateTiming(254, 1000, 0.3)).toBe('perfect');
    expect(evaluateTiming(346, 1000, 0.3)).toBe('perfect');
    expect(evaluateTiming(253, 1000, 0.3)).toBe('good');
    expect(evaluateTiming(347, 1000, 0.3)).toBe('good');
    expect(evaluateTiming(165, 1000, 0.3)).toBe('good');
    expect(evaluateTiming(435, 1000, 0.3)).toBe('good');
    expect(evaluateTiming(164, 1000, 0.3)).toBe('miss');
    expect(evaluateTiming(436, 1000, 0.3)).toBe('miss');
    expect(evaluateTiming(158, 1000, 0.3, { enchantmentId: ID_LIGHTNING })).toBe('good');
    expect(evaluateTiming(442, 1000, 0.3, { enchantmentId: ID_LIGHTNING })).toBe('good');
    expect(evaluateTiming(157, 1000, 0.3, { enchantmentId: ID_LIGHTNING })).toBe('miss');
    expect(evaluateTiming(443, 1000, 0.3, { enchantmentId: ID_LIGHTNING })).toBe('miss');
    expect(evaluateTiming(253, 1000, 0.3, { enchantmentId: ID_LIGHTNING })).toBe('good');
  });

  it('clamps parry window relative to Vanguard/Duelist stats, enemy speed, and MIN_PARRY_WINDOW_MS = 130', () => {
    expect(getParryWindowMs({ parry_window_ms: 265 }, 1500)).toBe(265);
    expect(getParryWindowMs({ parry_window_ms: 265 }, 1500, true)).toBe(
      Math.round(265 * TIMING.TIGHT_PARRY_WINDOW_MULT), // 159ms
    );
    expect(getParryWindowMs({ parry_window_ms: 230 }, 1500)).toBe(230);
    expect(getParryWindowMs({ parry_window_ms: 230 }, 1500, true)).toBe(
      Math.round(230 * TIMING.TIGHT_PARRY_WINDOW_MULT), // 138ms
    );
    expect(getParryWindowMs({ parry_window_ms: 215 }, 1500, true)).toBe(
      TIMING.MIN_PARRY_WINDOW_MS, // round(215 * 0.6) = 129 -> safely floored to 130ms
    );
    expect(getParryWindowMs(null, 0)).toBe(TIMING.BASE_PARRY_WINDOW_MS);
    expect(getParryWindowMs({ parry_window_ms: 265 }, 350)).toBe(Math.round(350 * 0.65));
    expect(getParryWindowMs({ parry_window_ms: 265 }, 100)).toBe(TIMING.MIN_PARRY_WINDOW_MS);
    expect(getParryWindowMs({ parry_window_ms: 180 }, 1500, true)).toBe(TIMING.MIN_PARRY_WINDOW_MS);
  });

  it('computes Chill/Frostbit slow %, payoff flags/multipliers, Heavy Slam windup, and telegraph channeling helpers', () => {
    expect(getEnemyChillSlowPct(null)).toBe(0);
    expect(getEnemyChillSlowPct({ status: { chillStacks: 1 } })).toBe(10);
    expect(getEnemyChillSlowPct({ status: { chillStacks: 2 } })).toBe(15);
    expect(getEnemyChillSlowPct({ status: { chillStacks: 3 } })).toBe(20);
    expect(getEnemyChillSlowPct({ status: { chillStacks: 4 } })).toBe(25);
    expect(getEnemyChillSlowPct({ status: { chillStacks: 9 } })).toBe(25);
    expect(getEnemyChillSlowPct({ status: { chillStacks: 5, frostbitRemainingMs: 6000 } })).toBe(30);

    expect(getEnemyChillCooldownMult(0, false)).toBe(1);
    expect(getEnemyChillCooldownMult(1, false)).toBeCloseTo(1 / 0.9, 5);
    expect(getEnemyChillCooldownMult(2, false)).toBeCloseTo(1 / 0.85, 5);
    expect(getEnemyChillCooldownMult(3, false)).toBeCloseTo(1 / 0.8, 5);
    expect(getEnemyChillCooldownMult(4, false)).toBeCloseTo(1 / 0.75, 5);
    expect(getEnemyChillCooldownMult(5, true)).toBeCloseTo(1 / 0.7, 5);

    expect(isEnemyFrostbit(null)).toBe(false);
    expect(isEnemyFrostbit({ status: { chillStacks: 4, frostbitRemainingMs: 0 } })).toBe(false);
    expect(isEnemyFrostbit({ status: { chillStacks: 5, frostbitRemainingMs: 6000 } })).toBe(true);
    expect(isEnemyShocked(null)).toBe(false);
    expect(isEnemyShocked({ status: { shockedRemainingMs: 6000 } })).toBe(true);
    expect(isEnemyScorched(null)).toBe(false);
    expect(isEnemyScorched({ status: { scorchedRemainingMs: 6000 } })).toBe(true);

    // Elemental payoff multipliers (non-stacking max when both Frostbit & Scorched are active)
    expect(getElementalPayoffDamageMult(null, ID_LIGHTNING)).toBe(1);
    expect(getElementalPayoffDamageMult({ status: { frostbitRemainingMs: 5000 } }, ID_LIGHTNING)).toBe(1.45);
    expect(getElementalPayoffDamageMult({ status: { scorchedRemainingMs: 5000 } }, ID_LIGHTNING)).toBe(1.45);
    expect(
      getElementalPayoffDamageMult(
        { status: { frostbitRemainingMs: 5000, scorchedRemainingMs: 5000 } },
        ID_LIGHTNING,
      ),
    ).toBe(1.45);
    expect(getElementalPayoffDamageMult({ status: { shockedRemainingMs: 5000 } }, ID_FIRE)).toBe(1.4);
    expect(getElementalPayoffDamageMult({ status: { shockedRemainingMs: 5000 } }, ID_ICE)).toBe(1);
    expect(getElementalPayoffDamageMult({ status: { frostbitRemainingMs: 5000 } }, ID_FIRE)).toBe(1);

    expect(getHeavySlamWindupMs(920)).toBe(ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MIN_MS); // 1450ms
    expect(getHeavySlamWindupMs(1400)).toBe(Math.round(1400 * ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_SCALE));
    expect(getHeavySlamWindupMs(2200)).toBe(ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MAX_MS); // 1800ms
    expect(getHeavySlamWindupMs(0)).toBeGreaterThanOrEqual(ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MIN_MS);

    expect(isEnemyTelegraphChanneling(null)).toBe(false);
    expect(isEnemyTelegraphChanneling({ archetype: ARCHETYPE_DISRUPTOR, casting: true })).toBe(true);
    expect(isEnemyTelegraphChanneling({ archetype: ARCHETYPE_ENRAGER, heavy_attack_next: true })).toBe(true);
    expect(isEnemyTelegraphChanneling({ archetype: ARCHETYPE_ARMORED, casting: false, heavy_attack_next: false })).toBe(false);
  });

  it('tracks combo hits, tier ups, and 15x/25x/50x milestones with Combo Aegis completely removed', () => {
    expect('COMBO_AEGIS_THRESHOLD' in CONSTANTS).toBe(false);
    expect('SHIELD_CHARGE_HITS' in TIMING).toBe(false);
    expect(COMBO_MILESTONES).toEqual([15, 25, 50]);

    const start = { attack_combo: 4, best_combo: 4 };
    const hit5 = applyComboHit(start);
    expect(hit5).toEqual({
      nextCombo: 5,
      bestCombo: 5,
      tierUp: 1,
      comboMilestone: 0,
    });

    // 49 hits does not cross 50x yet
    const hit49 = applyComboHit({ attack_combo: 48, best_combo: 48 });
    expect(hit49).toEqual({
      nextCombo: 49,
      bestCombo: 49,
      tierUp: 0,
      comboMilestone: 0,
    });

    // 50th consecutive hit crosses pure 50x milestone with zero Aegis state
    const hit50 = applyComboHit({ attack_combo: 49, best_combo: 49 });
    expect(hit50).toEqual({
      nextCombo: 50,
      bestCombo: 50,
      tierUp: 10,
      comboMilestone: 50,
    });
    expect('comboShield' in hit50).toBe(false);
    expect('shieldCharge' in hit50).toBe(false);
    expect('shieldJustCharged' in hit50).toBe(false);

    // 15x and 25x milestone crossing checks (including multi-combo jumps)
    expect(getCrossedComboMilestone(14, 15)).toBe(15);
    expect(getCrossedComboMilestone(23, 27)).toBe(25);
    expect(getCrossedComboMilestone(10, 52)).toBe(50);
    expect(getCrossedComboMilestone(15, 16)).toBe(0);
    expect(getCrossedComboMilestone(undefined, 0)).toBe(0);
    expect(applyComboHit({ attack_combo: 14, best_combo: 14 }).comboMilestone).toBe(15);
    expect(applyComboHit({ attack_combo: 24, best_combo: 24 }).comboMilestone).toBe(25);

    // Extra combo parameter
    expect(applyComboHit({ attack_combo: 1, best_combo: 1 }, 3).nextCombo).toBe(5);

    // Miss resets combo directly to 0 (no Aegis protection)
    expect(applyComboMiss()).toEqual({ nextCombo: 0 });
    expect(applyComboMiss({ attack_combo: 25 })).toEqual({ nextCombo: 0 });
  });
});

describe('resolveFollowupExpire, resolveHeroTimeout & resolveHeroMiss', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('no-ops outside combat', () => {
    const idle = createInitialGameState();
    expect(resolveFollowupExpire(idle)).toEqual({ nextState: idle, events: [] });
    expect(resolveHeroTimeout(idle)).toEqual({ nextState: idle, events: [] });
    expect(resolveHeroMiss(idle)).toEqual({ nextState: idle, events: [] });
  });

  it('expires Duelist follow-up without breaking combo', () => {
    const state = makeCombatState(GENDER_FEMALE, 'WILD_BOAR', {
      attack_combo: 7,
      followup_active: true,
    });
    const { nextState, events } = resolveHeroTimeout(state);
    expect(nextState.followup_active).toBe(false);
    expect(nextState.attack_combo).toBe(7);
    expect(events).toEqual([]);
  });

  it('preserves combo with heldFire event when timing out during Counter-Stance', () => {
    const state = makeCombatState(GENDER_MALE, 'BANDIT_CAPTAIN', { attack_combo: 6 });
    state.active_enemy.stance_state = 'active';
    const { nextState, events } = resolveHeroTimeout(state);
    expect(nextState.attack_combo).toBe(6);
    expect(events).toEqual([{ type: 'heldFire' }]);
  });

  it('delegates normal timeout to miss with reason timeout and resets combo directly to 0', () => {
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 10 });
    const res = resolveHeroTimeout(state);
    expect(res.nextState.attack_combo).toBe(0);
    expect('combo_shield' in res.nextState).toBe(false);
    expect(res.events).toEqual([{ type: 'heroMiss', reason: 'timeout', combo: 0 }]);

    const missed = resolveHeroMiss(state);
    expect(missed.nextState.attack_combo).toBe(0);
    expect(missed.events).toEqual([{ type: 'heroMiss', reason: 'timing', combo: 0 }]);
  });
});

describe('resolveHeroStrike', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('no-ops outside combat and delegates miss timing tier', () => {
    const idle = createInitialGameState();
    expect(resolveHeroStrike(idle, { timingTier: 'perfect' })).toEqual({ nextState: idle, events: [] });

    Math.random.mockReturnValue(0.5);
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 4 });
    const missed = resolveHeroStrike(state, { timingTier: 'miss' });
    expect(missed.nextState.attack_combo).toBe(0);
    expect(missed.events[0]).toEqual({ type: 'heroMiss', reason: 'timing', combo: 0 });
  });

  it('reflects damage during Counter-Stance, absorbs via shield, and defeats hero at 0 HP', () => {
    Math.random.mockReturnValue(0.5);
    const state = makeCombatState(GENDER_MALE, 'BANDIT_CAPTAIN', { attack_combo: 5 });
    state.active_enemy.stance_state = 'active';
    state.active_enemy.attack = 100;
    state.hero.shield = 30;
    state.hero.health = 200;

    const reflected = resolveHeroStrike(state, { timingTier: 'perfect' });
    expect(reflected.events[0]).toMatchObject({
      type: 'counterReflected',
      damage: 72,
      shieldAbsorbed: 30,
      hpDamage: 42,
      combo: 0,
    });
    expect(reflected.nextState.hero.shield).toBe(0);
    expect(reflected.nextState.hero.health).toBe(158);

    // Lethal reflection stages defeat Run Summary with Counter-Stance Reflect cause of death
    const lowHp = { ...state, hero: { ...state.hero, shield: 0, health: 10 } };
    const defeated = resolveHeroStrike(lowHp, { timingTier: 'good' });
    expect(defeated.events.map((e) => e.type)).toEqual(['counterReflected', 'heroDefeated']);
    expect(defeated.nextState.hero.isInCombat).toBe(false);
    expect(defeated.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.DEFEAT,
      causeOfDeath: CAUSE_OF_DEATH.COUNTER_STANCE_REFLECT,
      enemyId: 'BANDIT_CAPTAIN',
    });
    expect(returnToCity(defeated.nextState).locationId).toBe(CITY_ID);
  });

  it('handles Vanguard Heavy Charge (shield shatter + stagger) and Duelist Double-Beat follow-up', () => {
    // Non-crit roll
    Math.random.mockReturnValue(0.99);

    // Vanguard Heavy Good shatters Armored shield instantly & staggers
    const vanguard = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    vanguard.active_enemy.health = 500;
    vanguard.active_enemy.health_full = 500;
    vanguard.active_enemy.shield = 100;
    vanguard.active_enemy.shield_full = 100;
    const prevEnemyCd = vanguard.active_enemy.attack_cooldown;

    const heavyGood = resolveHeroStrike(vanguard, { timingTier: 'good', isHeavy: true });
    expect(heavyGood.events[0]).toMatchObject({
      type: 'heroHit',
      isHeavy: true,
      shieldBroken: true,
      staggered: true,
    });
    expect(heavyGood.nextState.active_enemy.shield).toBe(0);
    expect(heavyGood.nextState.active_enemy.attack_cooldown).toBe(prevEnemyCd + TIMING.HEAVY_STAGGER_MS);

    // Vanguard Heavy Perfect
    const heavyPerfect = resolveHeroStrike(vanguard, { timingTier: 'perfect', isHeavy: true });
    expect(heavyPerfect.events[0].damage).toBeGreaterThan(heavyGood.events[0].damage);

    // Duelist ignores isHeavy and spawns Double-Beat on primary Perfect when enemy survives
    const duelist = makeCombatState(GENDER_FEMALE, 'WILD_BOAR');
    duelist.active_enemy.health = 500;
    duelist.active_enemy.shield = 0;

    const perfect = resolveHeroStrike(duelist, { timingTier: 'perfect', isHeavy: true });
    expect(perfect.events[0].isHeavy).toBe(false);
    expect(perfect.events[0].spawnedFollowup).toBe(true);
    expect(perfect.nextState.followup_active).toBe(true);
    expect(perfect.nextState.timing_center).toBe(TIMING.FOLLOWUP_CENTER_RATIO);
    expect(perfect.nextState.hero.attack_cooldown).toBe(TIMING.FOLLOWUP_DURATION_MS);

    // Follow-up Good and Perfect strikes clear followup_active
    const fuGood = resolveHeroStrike(perfect.nextState, { timingTier: 'good' });
    expect(fuGood.events[0].isFollowup).toBe(true);
    expect(fuGood.nextState.followup_active).toBe(false);

    const fuPerfect = resolveHeroStrike(perfect.nextState, { timingTier: 'perfect' });
    expect(fuPerfect.events[0].isFollowup).toBe(true);
    expect(fuPerfect.events[0].spawnedFollowup).toBe(false);
    expect(fuPerfect.events[0].damage).toBeGreaterThan(fuGood.events[0].damage);
  });

  it('handles non-Fire Armored shield partial chip, breaking chip, partial perfect, and breaking perfect', () => {
    Math.random.mockReturnValue(0.99); // no crit
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    state.hero.current_enchantment = ID_NONE;
    state.active_enemy.health = 500;
    state.active_enemy.health_full = 500;
    state.active_enemy.shield = 100;
    state.active_enemy.shield_full = 100;

    // Good hit chips 22% (min 1) and applies 50% HP reduction
    const goodPartial = resolveHeroStrike(state, { timingTier: 'good' });
    expect(goodPartial.events[0].shieldBroken).toBe(false);
    expect(goodPartial.nextState.active_enemy.shield).toBe(99);
    expect(goodPartial.events[0].damage).toBe(Math.max(1, Math.round(5 * ENEMY_ARCHETYPE_TIMING.ARMOR_DAMAGE_MULT)));

    // Good hit breaking last 1 shield HP deals full unreduced HP damage (consistent with Perfect break)
    const lowShield = { ...state, active_enemy: { ...state.active_enemy, shield: 1 } };
    const goodBreak = resolveHeroStrike(lowShield, { timingTier: 'good' });
    expect(goodBreak.events[0].shieldBroken).toBe(true);
    expect(goodBreak.nextState.active_enemy.shield).toBe(0);
    expect(goodBreak.events[0].damage).toBe(5);

    // Perfect hit partial (shield_full 100 -> epsilon-safe ceil(55) = 55, leaves exact 45)
    const perfectPartial = resolveHeroStrike(state, { timingTier: 'perfect' });
    expect(perfectPartial.events[0].shieldBroken).toBe(false);
    expect(perfectPartial.nextState.active_enemy.shield).toBe(45);

    // Perfect hit breaking shield deals full unreduced HP damage
    const midShield = { ...state, active_enemy: { ...state.active_enemy, shield: 40 } };
    const perfectBreak = resolveHeroStrike(midShield, { timingTier: 'perfect' });
    expect(perfectBreak.events[0].shieldBroken).toBe(true);
    expect(perfectBreak.nextState.active_enemy.shield).toBe(0);
    expect(perfectBreak.events[0].damage).toBe(Math.floor(5 * TIMING.PERFECT_DAMAGE_MULT));
  });

  it('Fire deals 30% HP pierce & 75% shield damage vs Armored, breaks shield cleanly, builds Burn 1-4x, and triggers 6s Scorched on hit 5', () => {
    Math.random.mockReturnValue(0.99); // no crit
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    state.hero.current_enchantment = ID_FIRE;
    state.hero.sword = { ...state.hero.sword, itemStats: { attack: 95, bonus_damage: 0, attack_speed: 0 } }; // total atk = 100
    state.active_enemy.health = 1000;
    state.active_enemy.health_full = 1000;
    state.active_enemy.shield = 200;
    state.active_enemy.shield_full = 200;

    // 1st Fire Good strike: 100 base dmg -> 75 shield damage (200 -> 125) & 30 HP pierce (1000 -> 970) + Burn 1x (4s)
    const hit1 = resolveHeroStrike(state, { timingTier: 'good' });
    expect(hit1.events[0].shieldBroken).toBe(false);
    expect(hit1.events[0].damage).toBe(30);
    expect(hit1.events[0].appliedBurnStacks).toBe(1);
    expect(hit1.events[0].appliedScorched).toBe(false);
    expect(hit1.nextState.active_enemy.shield).toBe(125);
    expect(hit1.nextState.active_enemy.health).toBe(970);
    expect(hit1.nextState.active_enemy.burn_stacks).toBe(1);
    expect(hit1.nextState.active_enemy.burn_ticks).toBe(ENCHANTMENT_RULES.FIRE_BURN_DURATION_SEC);
    expect(isEnemyScorched(hit1.nextState.active_enemy)).toBe(false);

    // Hits 2-4 build Burn 2 -> 3 -> 4 (4s), hit 5 triggers 6s Scorched (5 stacks, 6s)
    let cur = {
      ...hit1.nextState,
      active_enemy: { ...hit1.nextState.active_enemy, shield: 1000, shield_full: 1000, burn_ticks: 1 },
    };
    for (let s = 2; s <= 5; s += 1) {
      const res = resolveHeroStrike(cur, { timingTier: 'good' });
      cur = res.nextState;
      expect(cur.active_enemy.burn_stacks).toBe(s);
      expect(res.events[0].appliedScorched).toBe(s === 5);
      expect(cur.active_enemy.burn_ticks).toBe(
        s === 5 ? ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_SEC : ENCHANTMENT_RULES.FIRE_BURN_DURATION_SEC,
      );
      expect(cur.active_enemy.status.scorchedRemainingMs).toBe(
        s === 5 ? ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS : 0,
      );
    }

    // Fire strike that breaks remaining shield deals full unreduced HP damage
    const breakReady = {
      ...state,
      active_enemy: { ...state.active_enemy, shield: 50, shield_full: 200 },
    };
    const hitBreak = resolveHeroStrike(breakReady, { timingTier: 'good' });
    expect(hitBreak.events[0].shieldBroken).toBe(true);
    expect(hitBreak.nextState.active_enemy.shield).toBe(0);
    expect(hitBreak.events[0].damage).toBe(100);
  });

  it('Ice ramps Chill (-10%/-15%/-20%/-25% up to 4x), triggers 6s Frostbit on hit 5 (-30% cap, no freeze, +45% Lightning), and expires smoothly', () => {
    Math.random.mockReturnValue(0.99); // no crit
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    state.hero.current_enchantment = ID_ICE;
    state.hero.sword = { ...state.hero.sword, itemStats: { attack: 95, bonus_damage: 0, attack_speed: 0 } }; // total atk = 100
    state.active_enemy.health = 5000;
    state.active_enemy.health_full = 5000;
    state.active_enemy.shield = 0;
    state.active_enemy.attack_speed = 1500;
    state.active_enemy.attack_cooldown = 1500;
    state.active_enemy.current_max_cd = 1500;

    // Hits 1-4 ramp Chill (-10%, -15%, -20%, -25%) with 4s buildup timer
    for (let i = 1; i <= 4; i += 1) {
      const res = resolveHeroStrike(state, { timingTier: 'good' });
      state = res.nextState;
      expect(res.events[0].appliedSlow).toBe(true);
      expect(res.events[0].chillStacks).toBe(i);
      expect(getEnemyChillSlowPct(state.active_enemy)).toBe(10 + (i - 1) * 5);
      expect(state.active_enemy.status.chillRemainingMs).toBe(ENCHANTMENT_RULES.ICE_CHILL_DURATION_MS);
      expect(res.events[0].appliedFrostbit).toBe(false);
      expect(isEnemyFrostbit(state.active_enemy)).toBe(false);
    }

    // At 4 stacks (-25% speed), cooldown multiplier is 1 / 0.75 = 1.3333x (1500 -> 2000ms)
    expect(state.active_enemy.current_max_cd).toBeCloseTo(2000, -1);

    // Expire Chill during buildup -> smoothly rescales enemy cooldown back to unchilled tempo
    const chillExpired = resolveEnemyChillExpire(state);
    expect(chillExpired.events).toEqual([{ type: 'chillExpired' }]);
    expect(chillExpired.nextState.active_enemy.status).toEqual(createCleanEnemyStatus());
    expect(chillExpired.nextState.active_enemy.current_max_cd).toBeCloseTo(1500, -1);
    expect(resolveEnemyChillExpire(chillExpired.nextState)).toEqual({
      nextState: chillExpired.nextState,
      events: [],
    });
    expect(resolveEnemyChillExpire(createInitialGameState())).toEqual({
      nextState: createInitialGameState(),
      events: [],
    });

    // Hit 5 triggers 6s Frostbit (-30% slow cap, no hard freeze: enemy cooldown stays finite at 2143ms)
    const hit5 = resolveHeroStrike(state, { timingTier: 'good' });
    state = hit5.nextState;
    expect(hit5.events[0].appliedFrostbit).toBe(true);
    expect(isEnemyFrostbit(state.active_enemy)).toBe(true);
    expect(getEnemyChillSlowPct(state.active_enemy)).toBe(30);
    expect(state.active_enemy.status.frostbitRemainingMs).toBe(ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS);
    expect(state.active_enemy.status.chillRemainingMs).toBe(0);
    expect(state.active_enemy.current_max_cd).toBeCloseTo(Math.round(1500 / 0.7), -1); // 2143ms (never halted)
    expect(state.active_enemy.attack_cooldown).toBeGreaterThan(0);

    // Swapping to Lightning cashes in Frostbit for +45% damage!
    const nextComboMult = getComboMultiplierPercent(6) / 100; // nextCombo = 6 -> 1.25x
    const lightningCashIn = resolveHeroStrike(
      { ...state, hero: { ...state.hero, current_enchantment: ID_LIGHTNING } },
      { timingTier: 'good' },
    );
    expect(lightningCashIn.events[0].payoffBonusApplied).toBe(true);
    expect(lightningCashIn.events[0].payoffBonusPct).toBe(45);
    expect(lightningCashIn.events[0].damage).toBe(Math.floor(100 * nextComboMult * 1.45));

    // Expire Frostbit -> clears chillStacks to 0 & rescales enemy cooldown smoothly back to 1500ms
    const frostbitExpired = resolveEnemyFrostbitExpire(state);
    expect(frostbitExpired.events).toEqual([{ type: 'frostbitExpired' }]);
    expect(frostbitExpired.nextState.active_enemy.status).toEqual(createCleanEnemyStatus());
    expect(frostbitExpired.nextState.active_enemy.current_max_cd).toBeCloseTo(1500, -1);
  });

  it('Lightning triggers guaranteed Telegraph Interrupt + Stun on Heavy Slam and Caster Hex, zero RNG stun on normal hits, and +1 Perfect Combo', () => {
    // Even with Math.random() = 0.0 (would have always triggered old 30% RNG stun), normal hit does NOT stun!
    Math.random.mockReturnValue(0.0);
    const normal = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    normal.hero.current_enchantment = ID_LIGHTNING;
    normal.active_enemy.health = 5000;
    normal.active_enemy.health_full = 5000;
    normal.active_enemy.shield = 0;

    const normalGood = resolveHeroStrike(normal, { timingTier: 'good' });
    expect(normalGood.events[0].appliedStun).toBe(false);
    expect(normalGood.events[0].lightningComboBonus).toBe(0);
    expect(normalGood.nextState.attack_combo).toBe(1);
    expect(normalGood.nextState.active_enemy.stun_count).toBe(0);

    // Perfect Lightning hit grants +1 bonus Combo (total +2 Combo per Perfect)
    const normalPerfect = resolveHeroStrike(normalGood.nextState, { timingTier: 'perfect' });
    expect(normalPerfect.events[0].appliedStun).toBe(false);
    expect(normalPerfect.events[0].lightningComboBonus).toBe(1);
    expect(normalPerfect.nextState.attack_combo).toBe(3); // 1 + (1 + 1)

    // Perfect Lightning hit that ALSO breaks shield preserves BOTH Lightning +1 and AFFIX_SHIELD_BREAK_COMBO
    const shieldComboState = withAffixes(
      { ...normal, active_enemy: { ...normal.active_enemy, shield: 1, shield_full: 20 } },
      [{ id: AFFIX_SHIELD_BREAK_COMBO, value: 3 }],
    );
    const comboStack = resolveHeroStrike(shieldComboState, { timingTier: 'perfect' });
    expect(comboStack.events[0].shieldBroken).toBe(true);
    expect(comboStack.events[0].lightningComboBonus).toBe(1);
    expect(comboStack.events[0].shieldBreakComboBonus).toBe(3);
    expect(comboStack.nextState.attack_combo).toBe(5); // 0 + 1 + 1 (Lightning) + 3 (Shield Break)

    // Guaranteed Interrupt + Stun on Caster Hex channel (even with Math.random() = 0.99)
    Math.random.mockReturnValue(0.99);
    const disruptor = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      disruption: { type: 'shrink' },
    });
    disruptor.hero.current_enchantment = ID_LIGHTNING;
    disruptor.active_enemy.archetype = ARCHETYPE_DISRUPTOR;
    disruptor.active_enemy.casting = true;

    const hexInterrupt = resolveHeroStrike(disruptor, { timingTier: 'good' });
    expect(hexInterrupt.events[0].appliedStun).toBe(true);
    expect(hexInterrupt.events[0].castInterrupted).toBe(true);
    expect(hexInterrupt.nextState.active_enemy.casting).toBe(false);
    expect(hexInterrupt.nextState.disruption).toBeNull();
    expect(hexInterrupt.nextState.active_enemy.stun_count).toBe(1);
    expect(hexInterrupt.nextState.active_enemy.stun_immune_cycles).toBe(1);

    // Guaranteed Interrupt + Stun on Enrager Heavy Slam channel (cancels slam & delays cooldown)
    const enrager = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    enrager.hero.current_enchantment = ID_LIGHTNING;
    enrager.active_enemy.health = 5000;
    enrager.active_enemy.health_full = 5000;
    enrager.active_enemy.enraged = true;
    enrager.active_enemy.heavy_attack_next = true;
    enrager.active_enemy.attack_speed = 1000;

    const heavyInterrupt = resolveHeroStrike(enrager, { timingTier: 'good' });
    expect(heavyInterrupt.events[0].appliedStun).toBe(true);
    expect(heavyInterrupt.events[0].heavyInterrupted).toBe(true);
    expect(heavyInterrupt.nextState.active_enemy.heavy_attack_next).toBe(false);
    expect(heavyInterrupt.nextState.active_enemy.attack_cooldown).toBe(
      1000 + STUN_RULES.INTERRUPT_STUN_BONUS_MS,
    );
  });

  it('triggers Combo Lightning (including Disruptor interrupt), Shield Break Combo, Perfect Shield/Heal, and Enrage', () => {
    Math.random.mockReturnValue(0.99);
    let state = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', { attack_combo: 2 });
    state = withAffixes(state, [
      { id: AFFIX_COMBO_LIGHTNING, value: 100 },
      { id: AFFIX_SHIELD_BREAK_COMBO, value: 4 },
      { id: AFFIX_PERFECT_SHIELD, value: 25 },
      { id: AFFIX_PERFECT_HEAL, value: 20 },
    ]);
    state.hero.health = 200;
    state.hero.shield = 10;
    state.active_enemy.health = 500;
    state.active_enemy.health_full = 500;
    state.active_enemy.shield = 1;
    state.active_enemy.shield_full = 100;
    state.active_enemy.casting = true;

    const hit = resolveHeroStrike(state, { timingTier: 'perfect', isHeavy: true });
    expect(hit.events[0].lightningBoltDmg).toBe(5);
    expect(hit.events[0].castInterrupted).toBe(true);
    expect(hit.events[0].shieldBroken).toBe(true);
    expect(hit.events[0].shieldBreakComboBonus).toBe(4);
    expect(hit.events[0].combo).toBe(7); // 2 + 1 + 4
    expect(hit.events[0].affixShieldGained).toBe(25);
    expect(hit.events[0].affixHpHealed).toBe(20);
    expect(hit.nextState.hero.shield).toBe(35);
    expect(hit.nextState.hero.health).toBe(220);

    // Enrager triggers phase 2 at <= 50% HP, clamps speed >= 920, and channels Heavy Slam for 1450–1800ms
    const enrager = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    enrager.active_enemy.archetype = ARCHETYPE_ENRAGER;
    enrager.active_enemy.health_full = 100;
    enrager.active_enemy.health = 52;
    enrager.active_enemy.attack_speed = 1200; // 1200 * 0.76 = 912 -> clamped to 920

    const enraged = resolveHeroStrike(enrager, { timingTier: 'good' });
    expect(enraged.events[0].justEnraged).toBe(true);
    expect(enraged.nextState.active_enemy.enraged).toBe(true);
    expect(enraged.nextState.active_enemy.heavy_attack_next).toBe(true);
    expect(enraged.nextState.active_enemy.attack_speed).toBe(920);
    expect(enraged.nextState.active_enemy.current_max_cd).toBe(ENEMY_ARCHETYPE_TIMING.ENRAGER_HEAVY_WINDUP_MIN_MS);
  });

  it('defeats normal and elite enemies, awards XP/level-up, runs runAfterKey, and stages victory Run Summary on Act Boss', () => {
    Math.random.mockReturnValue(0.01); // crit + loot drop
    const state = makeCombatState(GENDER_MALE, 'A1B2_THE_CULT_INFILTRATOR');
    state.active_enemy.health = 1;
    state.hero.sword = { ...state.hero.sword, itemStats: { attack: 50, bonus_damage: 0, attack_speed: 0 } };

    const res = resolveHeroStrike(state, { timingTier: 'perfect' });
    expect(res.nextState.hero.isInCombat).toBe(false);
    expect(res.nextState.active_enemy.health).toBe(0);
    expect(res.nextState.acts_progression).toBe(2);
    expect(res.nextState.locationId).toBe('act1');
    expect(res.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.VICTORY,
      actId: 'act1',
      reachedEncounter: 10,
      totalEncounters: 10,
      enemyId: 'A1B2_THE_CULT_INFILTRATOR',
      causeOfDeath: null,
    });
    const defeatEvent = res.events.find((e) => e.type === 'enemyDefeated');
    expect(defeatEvent).toBeDefined();
    expect(defeatEvent.actChanged).toBe(true);
    expect(defeatEvent.actBossDefeated).toBe(true);
    expect(defeatEvent.nextActUnlocked).toBe(true);
    expect(defeatEvent.nextLocationId).toBe('act1');
    expect(defeatEvent.levelsGained).toBeGreaterThanOrEqual(1);
    expect(defeatEvent.upgradesEarned).toBe(defeatEvent.levelsGained * UPGRADE_PER_LEVELUP);
  });
});

describe('resolveHeroParry', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('no-ops outside combat and returns whiff when outside parry window', () => {
    const idle = createInitialGameState();
    expect(resolveHeroParry(idle, { inWindow: true })).toEqual({ nextState: idle, events: [] });

    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    expect(resolveHeroParry(state, { inWindow: false })).toEqual({
      nextState: state,
      events: [{ type: 'heroParryWhiff' }],
    });
  });

  it('handles Vanguard parry shield gain, affixes (riposte, burn, stagger, lightning, shieldBreakCombo), and heavy parry', () => {
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 2 });
    state = withAffixes(state, [
      { id: AFFIX_PARRY_RIPOSTE, value: 50 },
      { id: AFFIX_PARRY_BURN, value: 4 },
      { id: AFFIX_PARRY_STAGGER, value: 300 },
      { id: AFFIX_COMBO_LIGHTNING, value: 100 },
      { id: AFFIX_SHIELD_BREAK_COMBO, value: 3 },
    ]);
    state.active_enemy.health = 500;
    state.active_enemy.health_full = 500;
    state.active_enemy.shield = 5;
    state.active_enemy.shield_full = 100;
    state.active_enemy.heavy_attack_next = true;

    const stats = computeHeroStats(state.hero);
    const res = resolveHeroParry(state, { inWindow: true });
    expect(res.events[0]).toMatchObject({
      type: 'heroParry',
      parriedHeavy: true,
      appliedBurnSec: 4,
      lightningBoltDmg: 5,
      shieldBroken: true,
      shieldBreakComboBonus: 3,
      shieldGained: stats.parry_shield_gain,
      combo: 6, // 2 + 1 + 3
    });
    expect(res.nextState.active_enemy.burn_ticks).toBe(4);
    expect(res.nextState.active_enemy.attack_cooldown).toBe(state.active_enemy.attack_speed + 300);
  });

  it('advances Flurry multi-beat cycle (with Chill/Frostbit multiplier and legacy slow), protects freshly primed Heavy Slam on Parry, and can defeat enemy', () => {
    // Chilled Flurry (2 stacks = -10% speed -> 1 / 0.9 gap)
    const flurry = makeCombatState(GENDER_FEMALE, 'PLAGUE_CROW');
    flurry.active_enemy.health = 500;
    flurry.active_enemy.status = { ...createCleanEnemyStatus(), chillStacks: 2, chillRemainingMs: 4000 };

    const beat1 = resolveHeroParry(flurry, { inWindow: true });
    expect(beat1.events[0].shieldGained).toBe(0);
    expect(beat1.events[0].flurryRemaining).toBe(1);
    expect(beat1.nextState.active_enemy.flurry_beat).toBe(1);
    expect(beat1.nextState.active_enemy.attack_cooldown).toBe(
      Math.round(ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS * getEnemyChillCooldownMult(2, false)),
    );

    const beat2 = resolveHeroParry(beat1.nextState, { inWindow: true });
    expect(beat2.events[0].flurryRemaining).toBe(0);
    expect(beat2.nextState.active_enemy.flurry_beat).toBe(0);

    // Frostbit Flurry (-25% slow cap -> 1 / 0.75 gap)
    const frostbitFlurry = makeCombatState(GENDER_FEMALE, 'PLAGUE_CROW');
    frostbitFlurry.active_enemy.health = 500;
    frostbitFlurry.active_enemy.status = {
      ...createCleanEnemyStatus(),
      chillStacks: 5,
      frostbitRemainingMs: 5000,
    };
    const frostbitBeat = resolveHeroParry(frostbitFlurry, { inWindow: true });
    expect(frostbitBeat.nextState.active_enemy.attack_cooldown).toBe(
      Math.round(ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS * getEnemyChillCooldownMult(5, true)),
    );

    // Legacy slowed Flurry (0 chillStacks, slowed: 600) still extends gap safely
    const legacyFlurry = makeCombatState(GENDER_FEMALE, 'PLAGUE_CROW');
    legacyFlurry.active_enemy.health = 500;
    legacyFlurry.active_enemy.status = { ...createCleanEnemyStatus(), slowed: 600 };
    const legacyBeat = resolveHeroParry(legacyFlurry, { inWindow: true });
    expect(legacyBeat.nextState.active_enemy.attack_cooldown).toBe(
      ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS + Math.round(600 * ENEMY_ARCHETYPE_TIMING.FLURRY_SLOW_BONUS_RATIO),
    );

    // Enraged enrager toggles heavy_attack_next on full cycle reset;
    // Lightning Parry Riposte of a normal swing must NOT prematurely cancel the newly primed Heavy Slam
    const enrager = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    enrager.hero.current_enchantment = ID_LIGHTNING;
    enrager.active_enemy.enraged = true;
    enrager.active_enemy.heavy_attack_next = false;
    enrager.active_enemy.health = 500;
    const primed = resolveHeroParry(enrager, { inWindow: true });
    expect(primed.events[0].heavyInterrupted).toBe(false);
    expect(primed.nextState.active_enemy.heavy_attack_next).toBe(true);
    expect(primed.nextState.active_enemy.current_max_cd).toBe(
      getHeavySlamWindupMs(enrager.active_enemy.attack_speed),
    );

    const cleared = resolveHeroParry(primed.nextState, { inWindow: true });
    expect(cleared.nextState.active_enemy.heavy_attack_next).toBe(false);

    // Lethal parry triggers enemyDefeated
    const low = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    low.active_enemy.shield = 0;
    low.active_enemy.health = 1;
    const win = resolveHeroParry(low, { inWindow: true });
    expect(win.events.map((e) => e.type)).toEqual(['heroParry', 'enemyDefeated']);
  });

  it('without parry elemental affixes, strictly applies only 1 stack of the selected element', () => {
    const makeClean = (enchId) => {
      const s = makeCombatState(GENDER_MALE, 'WILD_BOAR');
      s.hero.current_enchantment = enchId;
      s.active_enemy.health = 5000;
      s.active_enemy.health_full = 5000;
      s.active_enemy.shield = 0;
      return s;
    };

    const fireRes = resolveHeroParry(makeClean(ID_FIRE), { inWindow: true });
    expect(fireRes.nextState.active_enemy.burn_stacks).toBe(1);
    expect(fireRes.nextState.active_enemy.burn_ticks).toBe(ENCHANTMENT_RULES.FIRE_BURN_DURATION_SEC);
    expect(fireRes.nextState.active_enemy.status.chillStacks).toBe(0);
    expect(fireRes.nextState.active_enemy.status.staticStacks).toBe(0);

    const iceRes = resolveHeroParry(makeClean(ID_ICE), { inWindow: true });
    expect(iceRes.nextState.active_enemy.burn_stacks).toBe(0);
    expect(iceRes.nextState.active_enemy.burn_ticks).toBe(0);
    expect(iceRes.nextState.active_enemy.status.chillStacks).toBe(1);
    expect(iceRes.nextState.active_enemy.status.chillRemainingMs).toBe(ENCHANTMENT_RULES.ICE_CHILL_DURATION_MS);
    expect(iceRes.nextState.active_enemy.status.staticStacks).toBe(0);

    const boltRes = resolveHeroParry(makeClean(ID_LIGHTNING), { inWindow: true });
    expect(boltRes.nextState.active_enemy.burn_stacks).toBe(0);
    expect(boltRes.nextState.active_enemy.burn_ticks).toBe(0);
    expect(boltRes.nextState.active_enemy.status.chillStacks).toBe(0);
    expect(boltRes.nextState.active_enemy.status.staticStacks).toBe(1);
  });

  it('supports AFFIX_PARRY_CHILL and AFFIX_PARRY_STATIC alongside AFFIX_PARRY_BURN (including payoffs and same-element stacking)', () => {
    // 1. Fire + PARRY_CHILL (5s) + PARRY_STATIC (1) applies 1 Burn, 1 Chill (5000ms), and 1 Static
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    state.hero.current_enchantment = ID_FIRE;
    state.active_enemy.health = 5000;
    state.active_enemy.health_full = 5000;
    state.active_enemy.shield = 0;
    state = withAffixes(state, [
      { id: AFFIX_PARRY_CHILL, value: 5 },
      { id: AFFIX_PARRY_STATIC, value: 1 },
    ]);

    const res1 = resolveHeroParry(state, { inWindow: true });
    expect(res1.events[0]).toMatchObject({
      type: 'heroParry',
      appliedBurnSec: 0,
      appliedChillSec: 5,
      appliedStaticStacks: 1,
      appliedSlow: true,
      chillStacks: 1,
      staticStacks: 1,
    });
    expect(res1.nextState.active_enemy.burn_stacks).toBe(1);
    expect(res1.nextState.active_enemy.status.chillStacks).toBe(1);
    expect(res1.nextState.active_enemy.status.chillRemainingMs).toBe(5000);
    expect(res1.nextState.active_enemy.status.staticStacks).toBe(1);

    // 2. Ice + PARRY_CHILL (5s) still adds strictly 1 Chill stack (not 2) with 5000ms duration
    let iceSame = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    iceSame.hero.current_enchantment = ID_ICE;
    iceSame.active_enemy.health = 5000;
    iceSame.active_enemy.shield = 0;
    iceSame = withAffixes(iceSame, [{ id: AFFIX_PARRY_CHILL, value: 5 }]);
    const iceSameRes = resolveHeroParry(iceSame, { inWindow: true });
    expect(iceSameRes.nextState.active_enemy.status.chillStacks).toBe(1);
    expect(iceSameRes.nextState.active_enemy.status.chillRemainingMs).toBe(5000);
    expect(iceSameRes.nextState.active_enemy.burn_stacks).toBe(0);
    expect(iceSameRes.nextState.active_enemy.status.staticStacks).toBe(0);

    // 3. Lightning + PARRY_STATIC (1) stays at 1 Static stack; Legendary PARRY_STATIC (2) applies 2 stacks
    let bolt1 = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    bolt1.hero.current_enchantment = ID_LIGHTNING;
    bolt1.active_enemy.health = 5000;
    bolt1.active_enemy.shield = 0;
    bolt1 = withAffixes(bolt1, [{ id: AFFIX_PARRY_STATIC, value: 1 }]);
    expect(resolveHeroParry(bolt1, { inWindow: true }).nextState.active_enemy.status.staticStacks).toBe(1);

    let bolt2 = withAffixes(bolt1, [{ id: AFFIX_PARRY_STATIC, value: 2 }]);
    const bolt2Res = resolveHeroParry(bolt2, { inWindow: true });
    expect(bolt2Res.nextState.active_enemy.status.staticStacks).toBe(2);

    // 4. Crossing 5 stacks via PARRY_CHILL / PARRY_STATIC triggers non-refreshable 6s Frostbit / Shocked
    let payoffState = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    payoffState.hero.current_enchantment = ID_FIRE;
    payoffState.active_enemy.health = 5000;
    payoffState.active_enemy.shield = 0;
    payoffState.active_enemy.status = {
      ...createCleanEnemyStatus(),
      chillStacks: 4,
      chillRemainingMs: 2000,
      staticStacks: 3,
    };
    payoffState = withAffixes(payoffState, [
      { id: AFFIX_PARRY_CHILL, value: 4 },
      { id: AFFIX_PARRY_STATIC, value: 2 },
    ]);
    const triggerRes = resolveHeroParry(payoffState, { inWindow: true });
    expect(triggerRes.events[0].appliedFrostbit).toBe(true);
    expect(triggerRes.events[0].appliedShocked).toBe(true);
    expect(triggerRes.nextState.active_enemy.status.frostbitRemainingMs).toBe(
      ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS,
    );
    expect(triggerRes.nextState.active_enemy.status.shockedRemainingMs).toBe(
      ENCHANTMENT_RULES.ELEMENTAL_PAYOFF_DURATION_MS,
    );

    // Subsequent parry during active Frostbit/Shocked does NOT refresh the 6s payoff windows
    const midWindow = {
      ...triggerRes.nextState,
      active_enemy: {
        ...triggerRes.nextState.active_enemy,
        status: {
          ...triggerRes.nextState.active_enemy.status,
          frostbitRemainingMs: 3200,
          shockedRemainingMs: 3200,
        },
      },
    };
    const noRefresh = resolveHeroParry(midWindow, { inWindow: true });
    expect(noRefresh.events[0].appliedFrostbit).toBe(false);
    expect(noRefresh.events[0].appliedShocked).toBe(false);
    expect(noRefresh.nextState.active_enemy.status.frostbitRemainingMs).toBe(3200);
    expect(noRefresh.nextState.active_enemy.status.shockedRemainingMs).toBe(3200);

    // 5. Existing PARRY_BURN keeps working across non-Fire elements as before
    let burnOnIce = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    burnOnIce.hero.current_enchantment = ID_ICE;
    burnOnIce.active_enemy.health = 5000;
    burnOnIce.active_enemy.shield = 0;
    burnOnIce = withAffixes(burnOnIce, [{ id: AFFIX_PARRY_BURN, value: 4 }]);
    const burnOnIceRes = resolveHeroParry(burnOnIce, { inWindow: true });
    expect(burnOnIceRes.nextState.active_enemy.status.chillStacks).toBe(1);
    expect(burnOnIceRes.nextState.active_enemy.burn_stacks).toBe(1);
    expect(burnOnIceRes.nextState.active_enemy.burn_ticks).toBe(4);
  });
});

describe('resolveHeroSkill (Tactical Surge, Blood Pact, No Mercy)', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('guards against unknown skill, out-of-combat, insufficient combo, active skill, and cooldown', () => {
    const idle = createInitialGameState();
    expect(canActivateSkill(idle, SKILL_TACTICAL_SURGE)).toBe(false);
    expect(resolveHeroSkill(idle, SKILL_TACTICAL_SURGE)).toEqual({ nextState: idle, events: [] });

    const combat = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 4 });
    expect(canActivateSkill(combat, 'UNKNOWN')).toBe(false);
    expect(resolveHeroSkill(combat, 'UNKNOWN')).toEqual({ nextState: combat, events: [] });
    expect(canActivateSkill(combat, SKILL_TACTICAL_SURGE)).toBe(false);
    expect(resolveHeroSkill(combat, SKILL_TACTICAL_SURGE)).toEqual({ nextState: combat, events: [] });

    const rich = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 50 });
    expect(canActivateSkill(rich, SKILL_TACTICAL_SURGE)).toBe(true);
    expect(canActivateSkill(rich, SKILL_BLOOD_PACT)).toBe(true);
    expect(canActivateSkill(rich, SKILL_NO_MERCY)).toBe(true);
  });

  it('TACTICAL_SURGE (5x, 5s CD) interrupts Caster Hex, Heavy Slam, and Counter-Stance (preserving far-left strike reset) and enforces 5s cooldown', () => {
    // 1. Interrupts both channeling Caster Hex AND active Timing Bar Hex, respects capped 2x refund
    let hexState = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      attack_combo: 10,
      disruption: { type: 'shrink' },
    });
    hexState = withAffixes(hexState, [{ id: AFFIX_SKILL_REFUND, value: 99 }]); // capped at floor(5 * 0.5) = 2
    hexState.active_enemy.casting = true;

    const hexRes = resolveHeroSkill(hexState, SKILL_TACTICAL_SURGE);
    expect(hexRes.events[0]).toMatchObject({
      type: 'heroSkill',
      skillId: SKILL_TACTICAL_SURGE,
      didInterrupt: true,
      castInterrupted: true,
      hexCleansed: true,
      heavyInterrupted: false,
      stanceBroken: false,
      interruptedTypes: ['hex'],
      cooldownMs: SKILL_RULES.TACTICAL_SURGE_COOLDOWN_MS,
      refunded: 2,
      combo: 7, // 10 - 5 + 2
    });
    expect(hexRes.nextState.active_enemy.casting).toBe(false);
    expect(hexRes.nextState.disruption).toBeNull();
    expect(hexRes.nextState.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(5000);

    // Blocked while on cooldown even with 50x Combo
    const onCd = { ...hexRes.nextState, attack_combo: 50 };
    expect(canActivateSkill(onCd, SKILL_TACTICAL_SURGE)).toBe(false);
    expect(resolveHeroSkill(onCd, SKILL_TACTICAL_SURGE)).toEqual({ nextState: onCd, events: [] });

    // Partial timer tick (3000ms) keeps cooldown active at 2000ms; remaining 2000ms clears cooldown cleanly
    const partialCd = advanceHeroSkillTimers(onCd, 3000);
    expect(partialCd.nextState.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(2000);
    expect(canActivateSkill(partialCd.nextState, SKILL_TACTICAL_SURGE)).toBe(false);
    const doneCd = advanceHeroSkillTimers(partialCd.nextState, 2000);
    expect(doneCd.nextState.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(0);
    expect(doneCd.events).toEqual([
      { type: 'skillCooldownReady', skillId: SKILL_TACTICAL_SURGE, skillName: 'Tactical Surge' },
    ]);
    expect(canActivateSkill(doneCd.nextState, SKILL_TACTICAL_SURGE)).toBe(true);

    // 2. Interrupts Heavy Slam channel and resets heavy swing cooldown to normal chilled cycle
    const heavyState = makeCombatState(GENDER_MALE, 'WILD_WOLF', { attack_combo: 5 });
    heavyState.active_enemy.attack_speed = 1400;
    heavyState.active_enemy.heavy_attack_next = true;
    heavyState.active_enemy.attack_cooldown = 350;
    heavyState.active_enemy.current_max_cd = 1800;

    const heavyRes = resolveHeroSkill(heavyState, SKILL_TACTICAL_SURGE);
    expect(heavyRes.events[0]).toMatchObject({
      didInterrupt: true,
      heavyInterrupted: true,
      interruptedTypes: ['heavy'],
      combo: 0,
    });
    expect(heavyRes.nextState.active_enemy.heavy_attack_next).toBe(false);
    expect(heavyRes.nextState.active_enemy.attack_cooldown).toBe(1400);
    expect(heavyRes.nextState.active_enemy.current_max_cd).toBe(1400);

    // 3. Breaks active Counter-Stance preserving exact resolveCounterStanceEnd() far-left reset invariant
    const counterState = makeCombatState(GENDER_FEMALE, 'BANDIT_CAPTAIN', {
      attack_combo: 12,
      followup_active: true,
    });
    counterState.active_enemy.stance_state = 'active';
    counterState.hero.attack_cooldown = 15; // stranded near center

    const counterRes = resolveHeroSkill(counterState, SKILL_TACTICAL_SURGE);
    expect(counterRes.events[0]).toMatchObject({
      didInterrupt: true,
      stanceBroken: true,
      interruptedTypes: ['stance'],
      combo: 7,
    });
    expect(counterRes.nextState.active_enemy.stance_state).toBe('idle');
    expect(counterRes.nextState.followup_active).toBe(false);
    const duelistStats = computeHeroStats(counterRes.nextState.hero);
    expect(counterRes.nextState.hero.attack_cooldown).toBe(
      getEffectiveAttackSpeed(duelistStats.attack_speed, 7, false),
    );

    // 4. Casting with no active telegraph still activates cleanly with didInterrupt: false & starts 5s CD
    const calmState = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 5 });
    const calmRes = resolveHeroSkill(calmState, SKILL_TACTICAL_SURGE);
    expect(calmRes.events[0]).toMatchObject({
      skillId: SKILL_TACTICAL_SURGE,
      didInterrupt: false,
      interruptedTypes: [],
      cooldownMs: 5000,
    });
    expect(calmRes.nextState.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(5000);
  });

  it('BLOOD_PACT (15x, 20s) grants +1% Lifesteal, converts overheal to Shield clamped to shield_max, and gives +5% Attack Speed respecting MIN_ATTACK_SPEED', () => {
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 18 });
    state = withAffixes(state, [{ id: AFFIX_SKILL_REFUND, value: 12 }]); // capped at floor(15 * 0.5) = 7
    state.hero.sword = { ...state.hero.sword, itemStats: { attack: 995, bonus_damage: 0, attack_speed: 0 } }; // total atk = 1000
    state.active_enemy.health = 50000;
    state.active_enemy.health_full = 50000;
    state.active_enemy.shield = 0;

    const stats = computeHeroStats(state.hero);
    const maxHp = stats.health_full; // 416
    const shieldMax = stats.shield_max; // 270

    // Activate Blood Pact
    const castRes = resolveHeroSkill(state, SKILL_BLOOD_PACT);
    expect(castRes.events[0]).toMatchObject({
      type: 'heroSkill',
      skillId: SKILL_BLOOD_PACT,
      durationMs: 20000,
      refunded: 7,
      combo: 10, // 18 - 15 + 7
    });
    expect(isBloodPactActive(castRes.nextState)).toBe(true);
    expect(castRes.nextState.skills.active[SKILL_BLOOD_PACT]).toBe(20000);

    // +5% Attack Speed in getEffectiveAttackSpeed() and respects MIN_ATTACK_SPEED = 350
    const baseSpeed = getEffectiveAttackSpeed(1540, 10, false, { bloodPactActive: false });
    const boostedSpeed = getEffectiveAttackSpeed(1540, 10, false, { bloodPactActive: true });
    expect(boostedSpeed).toBe(Math.max(MIN_ATTACK_SPEED, Math.round(baseSpeed * 0.95)));
    expect(getEffectiveAttackSpeed(360, 0, false, { bloodPactActive: true })).toBe(MIN_ATTACK_SPEED);

    // 1. Injured hero heals HP directly (+1% lifesteal on 1500 dmg = 15 HP), zero overheal shield
    const injuredState = {
      ...castRes.nextState,
      hero: { ...castRes.nextState.hero, health: 200, shield: 0 },
    };
    const hit1 = resolveHeroStrike(injuredState, { timingTier: 'good' });
    const expectedLifesteal1 = Math.max(1, Math.round(hit1.events[0].damage * 0.01));
    expect(hit1.events[0].bloodPactHpHealed).toBe(expectedLifesteal1);
    expect(hit1.events[0].bloodPactShieldGained).toBe(0);
    expect(hit1.nextState.hero.health).toBe(200 + expectedLifesteal1);
    expect(hit1.nextState.hero.shield).toBe(0);
    // Next cooldown uses Blood Pact +5% attack speed automatically
    expect(hit1.nextState.hero.attack_cooldown).toBe(
      getEffectiveAttackSpeed(stats.attack_speed, hit1.nextState.attack_combo, false, { bloodPactActive: true }),
    );

    // 2. Partial overheal splits cleanly between missing HP and Shield
    const nearFullState = {
      ...castRes.nextState,
      hero: { ...castRes.nextState.hero, health: maxHp - 4, shield: 10 },
    };
    const hit2 = resolveHeroStrike(nearFullState, { timingTier: 'good' });
    const expectedLifesteal2 = Math.max(1, Math.round(hit2.events[0].damage * 0.01));
    expect(expectedLifesteal2).toBeGreaterThan(4);
    expect(hit2.events[0].bloodPactHpHealed).toBe(4);
    expect(hit2.events[0].bloodPactShieldGained).toBe(expectedLifesteal2 - 4);
    expect(hit2.nextState.hero.health).toBe(maxHp);
    expect(hit2.nextState.hero.shield).toBe(10 + (expectedLifesteal2 - 4));

    // 3. Full HP + near-capped Shield clamps converted overheal strictly to shield_max
    const nearCapShield = {
      ...castRes.nextState,
      hero: { ...castRes.nextState.hero, health: maxHp, shield: shieldMax - 3 },
    };
    const hit3 = resolveHeroStrike(nearCapShield, { timingTier: 'good' });
    expect(hit3.events[0].bloodPactHpHealed).toBe(0);
    expect(hit3.events[0].bloodPactShieldGained).toBe(3);
    expect(hit3.nextState.hero.shield).toBe(shieldMax);

    // 4. Parry Riposte also triggers Blood Pact lifesteal & overheal -> shield
    const parryState = {
      ...castRes.nextState,
      hero: { ...castRes.nextState.hero, health: maxHp - 2, shield: 0 },
    };
    const parryRes = resolveHeroParry(parryState, { inWindow: true });
    expect(parryRes.events[0].bloodPactHpHealed).toBe(2);
    expect(parryRes.events[0].bloodPactShieldGained).toBeGreaterThan(0);

    // 5. Expires cleanly after 20000ms
    const expired = advanceHeroSkillTimers(castRes.nextState, 20000);
    expect(isBloodPactActive(expired.nextState)).toBe(false);
    expect(expired.events).toEqual([
      { type: 'skillExpired', skillId: SKILL_BLOOD_PACT, skillName: 'Blood Pact' },
    ]);
  });

  it('NO_MERCY (15x, 20s) applies +10% Damage Dealt and +10% Damage Taken without breaking shield order or death-cause classification', () => {
    let base = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 15 });
    base.hero.sword = { ...base.hero.sword, itemStats: { attack: 995, bonus_damage: 0, attack_speed: 0 } }; // total atk = 1000
    base.hero.current_enchantment = ID_FIRE;
    base.active_enemy.health = 50000;
    base.active_enemy.health_full = 50000;
    base.active_enemy.shield = 0;
    base.active_enemy.attack = 100;

    // Baseline strike without No Mercy (at combo 0)
    const controlHit = resolveHeroStrike({ ...base, attack_combo: 0 }, { timingTier: 'good' });
    expect(controlHit.events[0].damage).toBe(1000);

    // Activate No Mercy (15x -> 0x combo, 20s duration)
    const castRes = resolveHeroSkill(base, SKILL_NO_MERCY);
    expect(castRes.events[0]).toMatchObject({
      type: 'heroSkill',
      skillId: SKILL_NO_MERCY,
      durationMs: 20000,
      combo: 0,
    });
    expect(isNoMercyActive(castRes.nextState)).toBe(true);
    expect(castRes.nextState.skills.active[SKILL_NO_MERCY]).toBe(20000);

    // 1. +10% Damage Dealt on hero direct strikes (1000 -> 1100)
    const mercyHit = resolveHeroStrike(castRes.nextState, { timingTier: 'good' });
    expect(mercyHit.events[0].damage).toBe(1100);

    // 2. +10% Damage Dealt on Fire Burn DoT ticks
    const controlBurn = resolveEnemyBurnTick(controlHit.nextState);
    const mercyBurn = resolveEnemyBurnTick(mercyHit.nextState);
    expect(mercyBurn.events[0].damage).toBe(Math.round(controlBurn.events[0].damage * 1.1));

    // 3. +10% Damage Taken on incoming enemy strike, keeping Shield-before-HP absorption order
    const shieldedHero = {
      ...castRes.nextState,
      hero: { ...castRes.nextState.hero, health: 300, shield: 40 },
    };
    const enemyStrike = resolveEnemyStrike(shieldedHero);
    expect(enemyStrike.events[0].damage).toBe(110); // 100 * 1.10
    expect(enemyStrike.events[0].shieldAbsorbed).toBe(40);
    expect(enemyStrike.events[0].hpDamage).toBe(70);
    expect(enemyStrike.nextState.hero.shield).toBe(0);
    expect(enemyStrike.nextState.hero.health).toBe(230);

    // 4. Preserves exact causeOfDeath classification when No Mercy +10% makes an enemy strike lethal
    const lethalState = {
      ...castRes.nextState,
      parry_tight_active: true,
      hero: { ...castRes.nextState.hero, health: 105, shield: 0 }, // survives 100, dies to 110!
    };
    const lethalRes = resolveEnemyStrike(lethalState);
    expect(lethalRes.nextState.hero.health).toBe(0);
    expect(lethalRes.nextState.lastRunSummary.causeOfDeath).toBe(CAUSE_OF_DEATH.MISSED_TIGHT_PARRY);
    // Hero defeat resets active skill timers cleanly
    expect(isNoMercyActive(lethalRes.nextState)).toBe(false);

    // 5. +10% Damage Taken on Counter-Stance reflection
    const controlCounterState = {
      ...base,
      attack_combo: 0,
      hero: { ...base.hero, health: 300, shield: 0 },
      active_enemy: {
        ...base.active_enemy,
        archetype: ARCHETYPE_COUNTER,
        stance_state: 'active',
      },
    };
    const controlReflect = resolveHeroStrike(controlCounterState, { timingTier: 'good' });
    const mercyCounterState = {
      ...castRes.nextState,
      hero: { ...castRes.nextState.hero, health: 300, shield: 0 },
      active_enemy: {
        ...castRes.nextState.active_enemy,
        archetype: ARCHETYPE_COUNTER,
        stance_state: 'active',
      },
    };
    const reflectRes = resolveHeroStrike(mercyCounterState, { timingTier: 'good' });
    expect(reflectRes.events[0].type).toBe('counterReflected');
    expect(reflectRes.events[0].damage).toBe(Math.round(controlReflect.events[0].damage * 1.1));

    // 6. Expires cleanly after 20000ms
    const expired = advanceHeroSkillTimers(castRes.nextState, 20000);
    expect(isNoMercyActive(expired.nextState)).toBe(false);
    expect(expired.events).toEqual([
      { type: 'skillExpired', skillId: SKILL_NO_MERCY, skillName: 'No Mercy' },
    ]);
  });

  it('supports parallel activation of different skills, blocks self-stacking/refresh, and resets timers on City/Act/Retreat', () => {
    let state = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', { attack_combo: 40 });
    state.hero.sword = { ...state.hero.sword, itemStats: { attack: 995, bonus_damage: 0, attack_speed: 0 } };
    state.active_enemy.health = 50000;
    state.active_enemy.health_full = 50000;
    state.active_enemy.shield = 0;
    state.active_enemy.casting = true;

    // Activate Blood Pact (15x), No Mercy (15x), and Tactical Surge (5x) all in parallel!
    state = resolveHeroSkill(state, SKILL_BLOOD_PACT).nextState;
    expect(state.attack_combo).toBe(25);
    expect(isBloodPactActive(state)).toBe(true);
    expect(canActivateSkill(state, SKILL_NO_MERCY)).toBe(true);
    expect(canActivateSkill(state, SKILL_TACTICAL_SURGE)).toBe(true);

    state = resolveHeroSkill(state, SKILL_NO_MERCY).nextState;
    expect(state.attack_combo).toBe(10);
    expect(isBloodPactActive(state)).toBe(true);
    expect(isNoMercyActive(state)).toBe(true);
    expect(canActivateSkill(state, SKILL_TACTICAL_SURGE)).toBe(true);

    const surgeRes = resolveHeroSkill(state, SKILL_TACTICAL_SURGE);
    state = surgeRes.nextState;
    expect(state.attack_combo).toBe(5);
    expect(surgeRes.events[0].castInterrupted).toBe(true);
    expect(state.skills.active[SKILL_BLOOD_PACT]).toBe(20000);
    expect(state.skills.active[SKILL_NO_MERCY]).toBe(20000);
    expect(state.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(5000);

    // Advance 4s -> strictly block re-casting/refreshing active Blood Pact, active No Mercy, AND cooling Tactical Surge even with 50x Combo
    state = { ...advanceHeroSkillTimers(state, 4000).nextState, attack_combo: 50 };
    expect(state.skills.active[SKILL_BLOOD_PACT]).toBe(16000);
    expect(state.skills.active[SKILL_NO_MERCY]).toBe(16000);
    expect(state.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(1000);

    expect(canActivateSkill(state, SKILL_BLOOD_PACT)).toBe(false);
    expect(canActivateSkill(state, SKILL_NO_MERCY)).toBe(false);
    expect(canActivateSkill(state, SKILL_TACTICAL_SURGE)).toBe(false);
    expect(resolveHeroSkill(state, SKILL_BLOOD_PACT)).toEqual({ nextState: state, events: [] });
    expect(resolveHeroSkill(state, SKILL_NO_MERCY)).toEqual({ nextState: state, events: [] });
    expect(resolveHeroSkill(state, SKILL_TACTICAL_SURGE)).toEqual({ nextState: state, events: [] });

    // Striking while BOTH Blood Pact & No Mercy run in parallel applies +10% DMG AND +1% lifesteal on the amplified hit
    const comboHit = resolveHeroStrike(
      { ...state, attack_combo: 0, hero: { ...state.hero, health: 200, shield: 0 } },
      { timingTier: 'good' },
    );
    expect(comboHit.events[0].damage).toBe(1100);
    expect(comboHit.events[0].bloodPactHpHealed).toBe(11);

    // Timers reset cleanly on returnToCity(), enterAct(), and retreatWithRunSummary()
    const inCity = returnToCity(state);
    expect(inCity.skills.active[SKILL_BLOOD_PACT]).toBe(0);
    expect(inCity.skills.active[SKILL_NO_MERCY]).toBe(0);
    expect(inCity.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(0);

    const reEntered = enterAct(state, 'act1');
    expect(reEntered.skills.active[SKILL_BLOOD_PACT]).toBe(0);
    expect(reEntered.skills.active[SKILL_NO_MERCY]).toBe(0);
    expect(reEntered.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(0);

    const retreated = retreatWithRunSummary(state);
    expect(retreated.skills.active[SKILL_BLOOD_PACT]).toBe(0);
    expect(retreated.skills.active[SKILL_NO_MERCY]).toBe(0);
    expect(retreated.skills.cooldowns[SKILL_TACTICAL_SURGE]).toBe(0);
  });
});

describe('resolveEnemyBurnTick', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('no-ops without enemy, outside combat, or with 0 burn ticks', () => {
    const idle = createInitialGameState();
    expect(resolveEnemyBurnTick(idle)).toEqual({ nextState: idle, events: [] });

    const combat = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    expect(resolveEnemyBurnTick(combat)).toEqual({ nextState: combat, events: [] });
  });

  it('scales stacking Burn DoT (up to 5x) with Shocked (+40%), ignores shields, ticks safely during Counter-Stance, triggers enrage, and defeats enemy', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);

    // 1. Shield-ignoring Burn ticking safely during active Counter-Stance while hero holds fire
    const counterState = makeCombatState(GENDER_MALE, 'BANDIT_CAPTAIN');
    counterState.hero.sword = { ...counterState.hero.sword, itemStats: { attack: 45, bonus_damage: 0, attack_speed: 0 } }; // total atk = 50
    counterState.active_enemy.stance_state = 'active';
    counterState.active_enemy.shield = 250;
    counterState.active_enemy.shield_full = 250;
    counterState.active_enemy.health_full = 1000;
    counterState.active_enemy.health = 1000;
    counterState.active_enemy.burn_ticks = 3;
    counterState.active_enemy.burn_stacks = 5;

    const expectedBase = Math.round(
      (50 * ENCHANTMENT_RULES.FIRE_BURN_ATK_RATIO_PER_STACK * 5)
      + (1000 * ENCHANTMENT_RULES.FIRE_BURN_MAX_HP_RATIO_PER_STACK * 5),
    );
    const counterTick = resolveEnemyBurnTick(counterState);
    expect(counterTick.events[0]).toEqual({
      type: 'burnTick',
      damage: expectedBase,
      burnStacks: 5,
      shockedBonusApplied: false,
      payoffBonusPct: 0,
      justEnraged: false,
    });
    expect(counterTick.nextState.active_enemy.shield).toBe(250); // ignores shield completely
    expect(counterTick.nextState.active_enemy.health).toBe(1000 - expectedBase);
    expect(counterTick.nextState.hero.health).toBe(counterState.hero.health); // zero reflect!

    // 2. Shocked (+40%) amplifies Burn DoT (even if hero swapped to Ice/Lightning!) & final tick clears burn_stacks to 0
    const shockedBurn = {
      ...counterState,
      hero: { ...counterState.hero, current_enchantment: ID_LIGHTNING },
      active_enemy: {
        ...counterState.active_enemy,
        burn_ticks: 1,
        burn_stacks: 5,
        status: { ...createCleanEnemyStatus(), staticStacks: 5, shockedRemainingMs: 4200 },
      },
    };
    const shockedTick = resolveEnemyBurnTick(shockedBurn);
    expect(shockedTick.events[0].shockedBonusApplied).toBe(true);
    expect(shockedTick.events[0].payoffBonusPct).toBe(40);
    expect(shockedTick.events[0].damage).toBe(Math.round(
      ((50 * ENCHANTMENT_RULES.FIRE_BURN_ATK_RATIO_PER_STACK * 5)
        + (1000 * ENCHANTMENT_RULES.FIRE_BURN_MAX_HP_RATIO_PER_STACK * 5))
      * ENCHANTMENT_RULES.LIGHTNING_SHOCKED_FIRE_MULT,
    ));
    expect(shockedTick.nextState.active_enemy.burn_ticks).toBe(0);
    expect(shockedTick.nextState.active_enemy.burn_stacks).toBe(0);

    // 3. Burn can trigger Enrage and defeat enemy at 0 HP
    const wolf = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    wolf.active_enemy.burn_ticks = 3;
    wolf.active_enemy.burn_stacks = 1;
    wolf.active_enemy.health_full = 100;
    wolf.active_enemy.health = 51;

    const enrageTick = resolveEnemyBurnTick(wolf);
    expect(enrageTick.events[0]).toMatchObject({
      type: 'burnTick',
      burnStacks: 1,
      justEnraged: true,
    });
    expect(enrageTick.nextState.active_enemy.burn_ticks).toBe(2);
    expect(enrageTick.nextState.active_enemy.enraged).toBe(true);

    const lethal = resolveEnemyBurnTick({
      ...wolf,
      active_enemy: { ...wolf.active_enemy, health: 1, burn_ticks: 1, burn_stacks: 1 },
    });
    expect(lethal.events.map((e) => e.type)).toEqual(['burnTick', 'enemyDefeated']);
  });
});

describe('resolveEnemyStrike', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('no-ops outside combat', () => {
    const idle = createInitialGameState();
    expect(resolveEnemyStrike(idle)).toEqual({ nextState: idle, events: [] });
  });

  it('applies Flurry 2-beat/3-beat multipliers, Enrager heavy slam, crits, and shield absorption', () => {
    // 2-beat flurry (0.6x)
    Math.random.mockReturnValue(0.99);
    const flurry2 = makeCombatState(GENDER_MALE, 'PLAGUE_CROW', {
      attack_combo: 4,
      followup_active: true,
    });
    flurry2.active_enemy.attack = 20;
    flurry2.active_enemy.flurry_max_beats = 2;
    flurry2.hero.shield = 5;

    const f2Res = resolveEnemyStrike(flurry2);
    expect(f2Res.events[0]).toMatchObject({
      type: 'enemyHit',
      damage: 12,
      shieldAbsorbed: 5,
      hpDamage: 7,
      isCrit: false,
      reflected: 0,
      comboReset: true,
      combo: 0,
    });
    expect(f2Res.nextState.followup_active).toBe(false);
    expect(f2Res.nextState.hero.attack_cooldown).toBe(1540);

    // 3-beat flurry (0.48x) with enemy crit
    Math.random.mockReturnValue(0.0);
    const flurry3 = makeCombatState(GENDER_MALE, 'ECLIPSE_SHARDLINGS', {
      attack_combo: 0,
    });
    flurry3.active_enemy.attack = 100;
    flurry3.active_enemy.flurry_max_beats = 3;
    flurry3.active_enemy.crit_chance = 50;
    flurry3.active_enemy.crit_damage = 50;
    flurry3.hero.health = 500;

    const f3Res = resolveEnemyStrike(flurry3);
    expect(f3Res.events[0].damage).toBe(72); // 100 * 0.48 * 1.5
    expect(f3Res.events[0].isCrit).toBe(true);
    expect(f3Res.events[0].comboReset).toBe(false);

    // Enrager heavy swing (1.6x) resets Normal combo directly to 0
    Math.random.mockReturnValue(0.99);
    const enrager = makeCombatState(GENDER_MALE, 'WILD_WOLF', {
      attack_combo: 12,
    });
    enrager.active_enemy.archetype = ARCHETYPE_ENRAGER;
    enrager.active_enemy.attack = 50;
    enrager.active_enemy.heavy_attack_next = true;
    enrager.hero.health = 200;

    const heavyRes = resolveEnemyStrike(enrager);
    expect(heavyRes.events[0]).toMatchObject({
      damage: 80,
      isHeavySwing: true,
      comboReset: true,
      combo: 0,
    });
  });

  it('does not reflect passive Fire damage on enemy strikes and stages defeat Run Summary at 0 HP', () => {
    Math.random.mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    state.hero.current_enchantment = ID_FIRE;
    state.hero.health = 500;
    state.active_enemy.attack = 20;
    state.active_enemy.health = 10;

    const survive = resolveEnemyStrike(state);
    expect(survive.events[0].reflected).toBe(0);
    expect(survive.nextState.active_enemy.health).toBe(10); // Fire reflect crutch removed

    // Hero defeat stages defeat Run Summary cleanly
    const lethalState = {
      ...state,
      hero: { ...state.hero, health: 1 },
    };
    const koRes = resolveEnemyStrike(lethalState);
    expect(koRes.events.map((e) => e.type)).toEqual(['enemyHit', 'heroDefeated']);
    expect(koRes.nextState.hero.isInCombat).toBe(false);
    expect(koRes.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.DEFEAT,
      causeOfDeath: CAUSE_OF_DEATH.MISSED_NORMAL_PARRY,
      enemyId: 'WILD_WOLF',
    });
    expect(returnToCity(koRes.nextState).locationId).toBe(CITY_ID);
  });
});

describe('selectHeroEnchantment', () => {
  it('switches enchantment, is idempotent, supports preserveCooldown mid-rhythm swaps, and clamps shield', () => {
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      followup_active: true,
      attack_combo: 5,
    });
    state.hero.shield = 500;

    // Idempotent no-op when selecting already active element
    expect(selectHeroEnchantment(state, ID_FIRE)).toBe(state);

    // Full reset swap (default): Lightning trims cooldown by -150ms (1540 -> 1390)
    const next = selectHeroEnchantment(state, ID_LIGHTNING);
    expect(next.hero.current_enchantment).toBe(ID_LIGHTNING);
    expect(next.followup_active).toBe(false);
    expect(next.hero.shield).toBe(270);
    expect(next.hero.attack_cooldown).toBe(getEffectiveAttackSpeed(1390, 5, false));

    // Zero-pause 1-tap mid-combat swap with preserveCooldown scales Strike progress proportionally
    const midBeat = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 0 });
    midBeat.hero.current_enchantment = ID_FIRE;
    midBeat.hero.attack_cooldown = 770; // 50% of 1540ms
    const swapped = selectHeroEnchantment(midBeat, ID_LIGHTNING, { preserveCooldown: true });
    expect(swapped.hero.current_enchantment).toBe(ID_LIGHTNING);
    expect(swapped.hero.attack_cooldown).toBe(Math.round(0.5 * 1390)); // 695ms (50% preserved!)

    // Zero shield fallback
    const noShield = selectHeroEnchantment(
      { ...state, hero: { ...state.hero, current_enchantment: ID_ICE, shield: undefined } },
      ID_FIRE,
    );
    expect(noShield.hero.shield).toBe(0);
  });
});

describe('edge-case interrupts and optional state fallbacks', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Lightning parry interrupts active Disruptor cast and clears active disruption deterministically', () => {
    Math.random.mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      disruption: { type: 'reverse' },
    });
    state.hero.current_enchantment = ID_LIGHTNING;
    state.active_enemy.casting = true;

    const res = resolveHeroParry(state, { inWindow: true });
    expect(res.events[0].appliedStun).toBe(true);
    expect(res.events[0].castInterrupted).toBe(true);
    expect(res.nextState.disruption).toBeNull();
    expect(res.nextState.active_enemy.casting).toBe(false);
  });

  it('normal Lightning strike does not RNG-stun or clear disruption when Disruptor is not channeling', () => {
    Math.random.mockReturnValue(0.0);
    const state = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      disruption: { type: 'shrink' },
    });
    state.hero.current_enchantment = ID_LIGHTNING;
    state.active_enemy.casting = false;

    const res = resolveHeroStrike(state, { timingTier: 'good' });
    expect(res.events[0].appliedStun).toBe(false);
    expect(res.events[0].castInterrupted).toBe(false);
    expect(res.nextState.disruption).toEqual({ type: 'shrink' });
  });

  it('SKILL_TACTICAL_SURGE interrupts Caster Hex, Heavy Slam, and Counter-Stance regardless of equipped enchantment', () => {
    Math.random.mockReturnValue(0.99);
    const caster = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      attack_combo: 6,
      disruption: { type: 'shrink' },
    });
    caster.hero.current_enchantment = ID_FIRE;
    caster.active_enemy.casting = true;

    const res = resolveHeroSkill(caster, SKILL_TACTICAL_SURGE);
    expect(res.events[0].didInterrupt).toBe(true);
    expect(res.events[0].castInterrupted).toBe(true);
    expect(res.events[0].hexCleansed).toBe(true);
    expect(res.nextState.active_enemy.casting).toBe(false);
    expect(res.nextState.disruption).toBeNull();

    const enrager = makeCombatState(GENDER_MALE, 'WILD_WOLF', { attack_combo: 6 });
    enrager.hero.current_enchantment = ID_ICE;
    enrager.active_enemy.health = 5000;
    enrager.active_enemy.heavy_attack_next = true;
    const heavyRes = resolveHeroSkill(enrager, SKILL_TACTICAL_SURGE);
    expect(heavyRes.events[0].didInterrupt).toBe(true);
    expect(heavyRes.events[0].heavyInterrupted).toBe(true);
    expect(heavyRes.nextState.active_enemy.heavy_attack_next).toBe(false);
  });

  it('handles minimal legacy enemy and hero shapes safely across strike, skill, and enemy strike', () => {
    Math.random.mockReturnValue(0.0); // trigger crit on enemy strike
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 15 });
    state.hero.current_enchantment = ID_ICE;
    state.hero.shield = undefined;
    state.skills = undefined;
    state.active_enemy = {
      ...state.active_enemy,
      status: undefined,
      shield: 40,
      shield_full: undefined,
      current_max_cd: undefined,
      flurry_max_beats: undefined,
      crit_chance: undefined,
      crit_damage: undefined,
    };

    const hit = resolveHeroStrike(state, { timingTier: 'perfect', isHeavy: true });
    expect(hit.events[0].appliedSlow).toBe(true);

    // Non-heavy Ice strike on minimal enemy without current_max_cd applies 1st Chill stack (-10% speed)
    const nonHeavySlow = resolveHeroStrike(state, { timingTier: 'good', isHeavy: false });
    expect(nonHeavySlow.events[0].appliedSlow).toBe(true);
    expect(nonHeavySlow.events[0].chillStacks).toBe(1);
    expect(nonHeavySlow.nextState.active_enemy.current_max_cd).toBe(
      Math.round(state.active_enemy.attack_speed * getEnemyChillCooldownMult(1)),
    );

    // Perfect hit on minimal shielded enemy without shield_full
    const partialPerf = resolveHeroStrike(
      {
        ...state,
        hero: { ...state.hero, current_enchantment: ID_NONE },
        active_enemy: { ...state.active_enemy, shield: 100, shield_full: undefined },
      },
      { timingTier: 'perfect' },
    );
    expect(partialPerf.nextState.active_enemy.shield).toBeLessThan(100);

    // BLOOD_PACT activation with undefined state.skills & overheal conversion with undefined hero.shield
    const pact = resolveHeroSkill(state, SKILL_BLOOD_PACT);
    expect(isBloodPactActive(pact.nextState)).toBe(true);
    const fullHpStrike = resolveHeroStrike(
      {
        ...pact.nextState,
        hero: { ...pact.nextState.hero, health: computeHeroStats(pact.nextState.hero).health_full, shield: undefined },
        active_enemy: { ...pact.nextState.active_enemy, health: 5000, shield: 0 },
      },
      { timingTier: 'good' },
    );
    expect(fullHpStrike.events[0].bloodPactShieldGained).toBeGreaterThanOrEqual(1);
    expect(fullHpStrike.nextState.hero.shield).toBeGreaterThanOrEqual(1);

    // Flurry enemy strike without flurry_max_beats, crit_chance, or crit_damage
    const flurryRes = resolveEnemyStrike({
      ...state,
      active_enemy: {
        ...state.active_enemy,
        archetype: ARCHETYPE_FLURRY,
        flurry_max_beats: undefined,
        crit_chance: undefined,
        crit_damage: undefined,
        attack: 20,
      },
    });
    expect(flurryRes.events[0].isCrit).toBe(false);
    expect(flurryRes.events[0].damage).toBe(12); // 20 * 0.6

    // Crit with undefined crit_damage
    const critNoBonus = resolveEnemyStrike({
      ...state,
      active_enemy: {
        ...state.active_enemy,
        archetype: ARCHETYPE_ARMORED,
        crit_chance: 100,
        crit_damage: undefined,
        attack: 20,
      },
    });
    expect(critNoBonus.events[0].isCrit).toBe(true);
    expect(critNoBonus.events[0].damage).toBe(20);
  });
});

describe('audit fixes & balance mechanics regressions', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caps AFFIX_SKILL_REFUND at floor(cost * 0.5) across 5x and 15x skills with zero Combo Aegis state', () => {
    Math.random.mockReturnValue(0.99);
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      attack_combo: 20,
    });
    state = withAffixes(state, [
      { id: AFFIX_SKILL_REFUND, value: 99 }, // capped at 2x for 5x Surge, 7x for 15x Blood Pact / No Mercy
    ]);

    const surgeRes = resolveHeroSkill(state, SKILL_TACTICAL_SURGE);
    expect(surgeRes.events[0].refunded).toBe(2);
    expect(surgeRes.events[0].combo).toBe(17); // 20 - 5 + 2

    const pactRes = resolveHeroSkill(surgeRes.nextState, SKILL_BLOOD_PACT);
    expect(pactRes.events[0].refunded).toBe(7);
    expect(pactRes.events[0].combo).toBe(9); // 17 - 15 + 7
    expect('combo_shield' in pactRes.nextState).toBe(false);
    expect('shield_charge' in pactRes.nextState).toBe(false);
  });

  it('applies ARMOR_DAMAGE_MULT and non-stacking Frostbit/Scorched +45% to COMBO_LIGHTNING on Armored enemies', () => {
    Math.random.mockReturnValue(0.99);
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 2 });
    state = withAffixes(state, [{ id: AFFIX_COMBO_LIGHTNING, value: 200 }]);
    state.hero.current_enchantment = ID_NONE;
    state.hero.sword.itemStats = { attack: 15, bonus_damage: 0, attack_speed: 0 }; // total atk = 20, raw bolt = 40
    state.active_enemy.archetype = ARCHETYPE_ARMORED;
    state.active_enemy.health = 500;
    state.active_enemy.health_full = 500;
    state.active_enemy.shield = 200;
    state.active_enemy.shield_full = 200;

    // Good hit does not break shield -> lightning bolt reduced by 50% (40 -> 20)
    const shieldedHit = resolveHeroStrike(state, { timingTier: 'good' });
    expect(shieldedHit.events[0].shieldBroken).toBe(false);
    expect(shieldedHit.events[0].lightningBoltDmg).toBe(20);

    // Heavy hit shatters shield first -> lightning bolt deals full 40
    const brokenHit = resolveHeroStrike(state, { timingTier: 'good', isHeavy: true });
    expect(brokenHit.events[0].shieldBroken).toBe(true);
    expect(brokenHit.events[0].lightningBoltDmg).toBe(40);

    // Frostbit (+45%) amplifies Combo Lightning bolt (40 -> 58)
    const frostbitBroken = resolveHeroStrike(
      {
        ...state,
        active_enemy: {
          ...state.active_enemy,
          status: { ...createCleanEnemyStatus(), chillStacks: 5, frostbitRemainingMs: 5000 },
        },
      },
      { timingTier: 'good', isHeavy: true },
    );
    expect(frostbitBroken.events[0].lightningBoltDmg).toBe(58);

    // Overlapping Frostbit + Scorched applies +45% ONCE (non-stacking max -> still 58, never 84)
    const dualPayoffBroken = resolveHeroStrike(
      {
        ...state,
        active_enemy: {
          ...state.active_enemy,
          status: {
            ...createCleanEnemyStatus(),
            chillStacks: 5,
            frostbitRemainingMs: 5000,
            scorchedRemainingMs: 4500,
          },
        },
      },
      { timingTier: 'good', isHeavy: true },
    );
    expect(dualPayoffBroken.events[0].lightningBoltDmg).toBe(58);
  });

  it('enforces anti-stunlock rules (1-cycle immunity, 0.5x DR delay, 3-stun cap) on Lightning Telegraph Interrupts', () => {
    Math.random.mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'WILD_WOLF', { attack_combo: 15 });
    state.hero.current_enchantment = ID_LIGHTNING;
    state.active_enemy.health = 5000;
    state.active_enemy.health_full = 5000;
    state.active_enemy.shield = 0;
    state.active_enemy.attack_speed = 1000;
    state.active_enemy.enraged = true;
    state.active_enemy.heavy_attack_next = true;

    // 1st stun via Lightning Heavy Interrupt: full INTERRUPT_STUN_BONUS_MS (750ms)
    const stun1 = resolveHeroStrike(state, { timingTier: 'good' });
    expect(stun1.events[0].appliedStun).toBe(true);
    expect(stun1.events[0].heavyInterrupted).toBe(true);
    expect(stun1.nextState.active_enemy.stun_count).toBe(1);
    expect(stun1.nextState.active_enemy.stun_immune_cycles).toBe(STUN_RULES.IMMUNITY_TURNS_AFTER_STUN);
    expect(stun1.nextState.active_enemy.attack_cooldown).toBe(1000 + STUN_RULES.INTERRUPT_STUN_BONUS_MS);

    // Immediate follow-up interrupt while stun_immune_cycles > 0 is resisted
    const blockedLightning = resolveHeroStrike(
      { ...stun1.nextState, active_enemy: { ...stun1.nextState.active_enemy, heavy_attack_next: true } },
      { timingTier: 'good' },
    );
    expect(blockedLightning.events[0].appliedStun).toBe(false);
    expect(blockedLightning.events[0].stunResisted).toBe(true);
    expect(blockedLightning.nextState.active_enemy.stun_count).toBe(1);

    // Enemy completes a full swing (parried) -> immunity cycle clears back to 0 and next Heavy primes
    const afterSwing = resolveHeroParry(stun1.nextState, { inWindow: true });
    expect(afterSwing.nextState.active_enemy.stun_immune_cycles).toBe(0);
    expect(afterSwing.nextState.active_enemy.heavy_attack_next).toBe(true);

    // 2nd stun via Lightning Heavy Interrupt has 0.5x diminishing return on stun bonus delay (750 * 0.5 = 375ms)
    const stun2 = resolveHeroStrike(afterSwing.nextState, { timingTier: 'good' });
    expect(stun2.events[0].appliedStun).toBe(true);
    expect(stun2.events[0].heavyInterrupted).toBe(true);
    expect(stun2.nextState.active_enemy.stun_count).toBe(2);
    expect(stun2.nextState.active_enemy.attack_cooldown).toBe(
      1000 + Math.round(STUN_RULES.INTERRUPT_STUN_BONUS_MS * 0.5),
    );

    // Clear immunity via enemy strike, then land 3rd stun via Lightning Heavy Interrupt (reaches MAX_STUNS_PER_ENCOUNTER = 3)
    const afterSwing2 = resolveEnemyStrike(stun2.nextState);
    expect(afterSwing2.nextState.active_enemy.stun_immune_cycles).toBe(0);

    const stun3 = resolveHeroStrike(
      { ...afterSwing2.nextState, active_enemy: { ...afterSwing2.nextState.active_enemy, heavy_attack_next: true } },
      { timingTier: 'good' },
    );
    expect(stun3.events[0].appliedStun).toBe(true);
    expect(stun3.nextState.active_enemy.stun_count).toBe(STUN_RULES.MAX_STUNS_PER_ENCOUNTER);
    expect(stun3.nextState.active_enemy.attack_cooldown).toBe(
      1000 + Math.round(STUN_RULES.INTERRUPT_STUN_BONUS_MS * 0.25),
    );

    // Clear immunity again — 4th stun must still be blocked by hard encounter cap
    const afterSwing3 = resolveEnemyStrike(stun3.nextState);
    expect(afterSwing3.nextState.active_enemy.stun_immune_cycles).toBe(0);

    const cappedInterrupt = resolveHeroStrike(
      { ...afterSwing3.nextState, active_enemy: { ...afterSwing3.nextState.active_enemy, heavy_attack_next: true } },
      { timingTier: 'good' },
    );
    expect(cappedInterrupt.events[0].appliedStun).toBe(false);
    expect(cappedInterrupt.events[0].stunResisted).toBe(true);
  });

  it('implements two-state Normal/Tight Parry transitions, combo-safe Tight misses, and resets without Combo Aegis', () => {
    Math.random.mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 8 });
    state.active_enemy.health = 500;
    state.active_enemy.shield = 0;
    state.active_enemy.attack = 20;

    // 1. Successful Normal Parry -> transitions to Tight state
    expect(state.parry_tight_active).toBe(false);
    const parry1 = resolveHeroParry(state, { inWindow: true });
    expect(parry1.nextState.parry_tight_active).toBe(true);
    expect(parry1.events[0].wasTightParry).toBe(false);
    expect(parry1.nextState.attack_combo).toBe(9);

    // 2. Consecutive Tight Parry -> stays Tight (single step, no further compounding) & advances combo
    const parry2 = resolveHeroParry(parry1.nextState, { inWindow: true });
    expect(parry2.nextState.parry_tight_active).toBe(true);
    expect(parry2.events[0].wasTightParry).toBe(true);
    expect(parry2.nextState.attack_combo).toBe(10);

    // 3. Missing a Tight Parry: takes damage (absorbed by Vanguard parry shield), resets to Normal, PRESERVES attack_combo
    const missedTight = resolveEnemyStrike(parry2.nextState);
    expect(missedTight.events[0]).toMatchObject({
      type: 'enemyHit',
      damage: 20,
      shieldAbsorbed: 20,
      wasTightParry: true,
      parryResetToNormal: true,
      comboReset: false,
      combo: 10,
    });
    expect('aegisBroken' in missedTight.events[0]).toBe(false);
    expect(missedTight.nextState.hero.shield).toBe(parry2.nextState.hero.shield - 20);
    expect(missedTight.nextState.parry_tight_active).toBe(false);
    expect(missedTight.nextState.attack_combo).toBe(10);

    // 4. Missing a Tight Parry with 0 shield deals direct HP damage, resets to Normal, PRESERVES combo
    const missedTightHp = resolveEnemyStrike({
      ...parry2.nextState,
      hero: { ...parry2.nextState.hero, shield: 0, health: 200 },
    });
    expect(missedTightHp.events[0]).toMatchObject({
      type: 'enemyHit',
      damage: 20,
      hpDamage: 20,
      wasTightParry: true,
      parryResetToNormal: true,
      comboReset: false,
      combo: 10,
    });
    expect(missedTightHp.nextState.hero.health).toBe(180);
    expect(missedTightHp.nextState.parry_tight_active).toBe(false);
    expect(missedTightHp.nextState.attack_combo).toBe(10);

    // 5. Missing a NORMAL Parry resets attack_combo directly to 0
    const missedNormal = resolveEnemyStrike(missedTight.nextState);
    expect(missedNormal.events[0]).toMatchObject({
      type: 'enemyHit',
      wasTightParry: false,
      comboReset: true,
      combo: 0,
    });
    expect(missedNormal.nextState.attack_combo).toBe(0);

    // 6. Enemy defeat resets parry_tight_active back to Normal
    const lethalTight = resolveHeroParry(
      { ...parry2.nextState, active_enemy: { ...parry2.nextState.active_enemy, health: 1 } },
      { inWindow: true },
    );
    expect(lethalTight.events.some((e) => e.type === 'enemyDefeated')).toBe(true);
    expect(lethalTight.nextState.parry_tight_active).toBe(false);

    // 7. Hero defeat resets parry_tight_active back to Normal
    const heroDeath = resolveEnemyStrike({
      ...parry2.nextState,
      hero: { ...parry2.nextState.hero, shield: 0, health: 1 },
    });
    expect(heroDeath.events.some((e) => e.type === 'heroDefeated')).toBe(true);
    expect(heroDeath.nextState.parry_tight_active).toBe(false);
  });
});

describe('Run Summary combat tracking & causeOfDeath specificity', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('classifies Missed Normal Parry, Missed Tight Parry, Unparried Heavy Slam, and Counter-Stance Reflect on hero death', () => {
    const base = makeCombatState(GENDER_MALE, 'WILD_WOLF', {
      gauntlet: { actId: 'act1', step: 4, total: 10 },
      activeRun: { actId: 'act1', highestEncounter: 4, peakCombo: 11, equippedUpgradesBySlot: {} },
    });
    base.hero.health = 1;
    base.hero.shield = 0;

    // 1. Missed Normal Parry
    const normalDeath = resolveEnemyStrike({ ...base, parry_tight_active: false });
    expect(normalDeath.events[1]).toMatchObject({
      type: 'heroDefeated',
      causeOfDeath: CAUSE_OF_DEATH.MISSED_NORMAL_PARRY,
      enemyName: base.active_enemy.name,
      enemyId: 'WILD_WOLF',
    });
    expect(normalDeath.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.DEFEAT,
      causeOfDeath: CAUSE_OF_DEATH.MISSED_NORMAL_PARRY,
      enemyName: base.active_enemy.name,
      encounterContext: 'Act 1 · Encounter 4/10',
      peakCombo: 11,
    });

    // 2. Missed Tight Parry
    const tightDeath = resolveEnemyStrike({ ...base, parry_tight_active: true });
    expect(tightDeath.nextState.lastRunSummary.causeOfDeath).toBe(CAUSE_OF_DEATH.MISSED_TIGHT_PARRY);
    expect(tightDeath.nextState.parry_tight_active).toBe(false);

    // 3. Unparried Heavy Slam (takes precedence over Tight Parry)
    const heavyDeath = resolveEnemyStrike({
      ...base,
      parry_tight_active: true,
      active_enemy: { ...base.active_enemy, heavy_attack_next: true },
    });
    expect(heavyDeath.nextState.lastRunSummary.causeOfDeath).toBe(CAUSE_OF_DEATH.UNPARRIED_HEAVY_SLAM);

    // 4. Counter-Stance Reflect
    const counterDeath = resolveHeroStrike(
      {
        ...base,
        active_enemy: {
          ...base.active_enemy,
          archetype: ARCHETYPE_COUNTER,
          stance_state: 'active',
        },
      },
      { timingTier: 'perfect' },
    );
    expect(counterDeath.nextState.lastRunSummary.causeOfDeath).toBe(CAUSE_OF_DEATH.COUNTER_STANCE_REFLECT);
  });

  it('tracks peakCombo across strikes, parries, and skills, and preserves it after combo breaks', () => {
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    state.active_enemy.health = 5000;
    state.active_enemy.shield = 0;

    // Build combo via strikes and parries
    for (let i = 0; i < 4; i += 1) {
      state = resolveHeroStrike(state, { timingTier: 'good' }).nextState;
    }
    state = resolveHeroParry(state, { inWindow: true }).nextState; // combo = 5
    expect(state.attack_combo).toBe(5);
    expect(state.activeRun.peakCombo).toBe(5);

    // Spend combo on skill -> attack_combo drops, peakCombo stays 5
    state = resolveHeroSkill(state, SKILL_TACTICAL_SURGE).nextState;
    expect(state.attack_combo).toBe(0);
    expect(state.activeRun.peakCombo).toBe(5);

    // Build up to 2 then miss -> peakCombo remains 5
    state = resolveHeroStrike(state, { timingTier: 'good' }).nextState;
    state = resolveHeroStrike(state, { timingTier: 'good' }).nextState;
    state = resolveHeroMiss(state, 'timing').nextState;
    expect(state.attack_combo).toBe(0);
    expect(state.activeRun.peakCombo).toBe(5);
  });

  it('stages victory Run Summary on Act 8 Boss defeat (30/30) while preserving queued ACT8_ENDING story', () => {
    const state = makeCombatState(GENDER_MALE, 'A8B2_THE_ECLIPSE_AVATAR', {
      locationId: 'act8',
      gauntlet: { actId: 'act8', step: 30, total: 30 },
      activeRun: { actId: 'act8', highestEncounter: 30, peakCombo: 42, equippedUpgradesBySlot: {} },
      next_encounters: [],
    });
    state.active_enemy.health = 1;
    state.hero.sword = { ...state.hero.sword, itemStats: { attack: 120, bonus_damage: 0, attack_speed: 0 } };

    const res = resolveHeroStrike(state, { timingTier: 'perfect' });
    expect(res.nextState.acts_progression).toBe(9);
    expect(res.nextState.next_encounters).toEqual([
      expect.objectContaining({ category: 'story', id: 'STORY_ACT8_ENDING', storyId: 'ACT8_ENDING' }),
    ]);
    expect(res.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.VICTORY,
      actId: 'act8',
      reachedEncounter: 30,
      totalEncounters: 30,
      peakCombo: 42,
      enemyId: 'A8B2_THE_ECLIPSE_AVATAR',
      causeOfDeath: null,
    });
    const defeatedEvent = res.events.find((e) => e.type === 'enemyDefeated');
    expect(defeatedEvent.miniBossDefeated).toBe(false);
    expect(defeatedEvent.miniBossHealed).toBe(0);
  });

  it('restores +40% Max HP (clamped to maxHp) on Mini-Boss defeat and skips breather heal on regular enemies and Act Bosses', () => {
    expect(MINI_BOSS_HEAL_PCT).toBe(0.4);

    // 1. Defeating a Mini-Boss when hurt restores exact Math.round(maxHp * 0.40) without leveling up
    const miniState = makeCombatState(GENDER_MALE, 'A1B1_THE_CORRUPTED_CHIEFTAIN', {
      locationId: 'act1',
      gauntlet: { actId: 'act1', step: 5, total: 10 },
    });
    // High hero level so Mini-Boss XP does not trigger a level-up second-wind heal
    miniState.hero.level = 20;
    miniState.hero.xp = 0;
    miniState.hero.xp_to_levelup = 999999;
    miniState.hero.health = 100;
    miniState.active_enemy.health = 1;
    miniState.hero.sword = { ...miniState.hero.sword, itemStats: { attack: 120, bonus_damage: 0, attack_speed: 0 } };
    const maxHp = computeHeroStats(miniState.hero).health_full; // 416
    const expectedHeal = Math.round(maxHp * MINI_BOSS_HEAL_PCT); // 166

    const miniRes = resolveHeroStrike(miniState, { timingTier: 'good' });
    const miniDefeated = miniRes.events.find((e) => e.type === 'enemyDefeated');
    expect(miniDefeated.miniBossDefeated).toBe(true);
    expect(miniDefeated.miniBossHealed).toBe(expectedHeal);
    expect(miniRes.nextState.hero.health).toBe(100 + expectedHeal);

    // 2. Defeating a Mini-Boss when missing < 40% HP clamps cleanly to maxHp
    const nearFullMini = {
      ...miniState,
      hero: { ...miniState.hero, health: maxHp - 30 },
    };
    const clampedRes = resolveHeroStrike(nearFullMini, { timingTier: 'good' });
    const clampedEvent = clampedRes.events.find((e) => e.type === 'enemyDefeated');
    expect(clampedEvent.miniBossDefeated).toBe(true);
    expect(clampedEvent.miniBossHealed).toBe(30);
    expect(clampedRes.nextState.hero.health).toBe(maxHp);

    // 3. Defeating a Mini-Boss at already full HP emits miniBossDefeated: true and miniBossHealed: 0
    const fullMini = {
      ...miniState,
      hero: { ...miniState.hero, health: maxHp },
    };
    const fullRes = resolveHeroStrike(fullMini, { timingTier: 'good' });
    const fullEvent = fullRes.events.find((e) => e.type === 'enemyDefeated');
    expect(fullEvent.miniBossDefeated).toBe(true);
    expect(fullEvent.miniBossHealed).toBe(0);
    expect(fullRes.nextState.hero.health).toBe(maxHp);

    // 4. Defeating a regular enemy does NOT trigger Mini-Boss breather heal
    const regularState = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    regularState.hero.level = 20;
    regularState.hero.xp_to_levelup = 999999;
    regularState.hero.health = 100;
    regularState.active_enemy.health = 1;
    regularState.hero.sword = { ...regularState.hero.sword, itemStats: { attack: 120, bonus_damage: 0, attack_speed: 0 } };
    const regularRes = resolveHeroStrike(regularState, { timingTier: 'good' });
    const regularEvent = regularRes.events.find((e) => e.type === 'enemyDefeated');
    expect(regularEvent.miniBossDefeated).toBe(false);
    expect(regularEvent.miniBossHealed).toBe(0);
    expect(regularRes.nextState.hero.health).toBe(100);
  });

  it('emits pure 15x, 25x, and 50x comboMilestone events on heroHit and heroParry with zero Combo Aegis state', () => {
    const base = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      attack_combo: 14,
    });
    base.active_enemy.health = 5000;
    base.active_enemy.health_full = 5000;

    const hit15 = resolveHeroStrike(base, { timingTier: 'good' });
    expect(hit15.events[0].combo).toBe(15);
    expect(hit15.events[0].comboMilestone).toBe(15);
    expect('shieldJustCharged' in hit15.events[0]).toBe(false);

    const parry25 = resolveHeroParry(
      { ...base, attack_combo: 24 },
      { inWindow: true },
    );
    expect(parry25.events[0].combo).toBe(25);
    expect(parry25.events[0].comboMilestone).toBe(25);
    expect('shieldJustCharged' in parry25.events[0]).toBe(false);

    const hit50 = resolveHeroStrike(
      { ...base, attack_combo: 49 },
      { timingTier: 'perfect' },
    );
    expect(hit50.events[0].combo).toBe(50);
    expect(hit50.events[0].comboMilestone).toBe(50);
    expect('shieldJustCharged' in hit50.events[0]).toBe(false);
    expect('combo_shield' in hit50.nextState).toBe(false);
    expect('shield_charge' in hit50.nextState).toBe(false);
  });
});

describe('5-hit Elemental Rotation & Payoffs (Frostbit, Shocked, Scorched)', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces strictly 1 hit = 1 stack on BOTH Good and Perfect strikes across Ice, Lightning, and Fire', () => {
    const setupEnemy = (enchantmentId) => {
      const s = makeCombatState(GENDER_MALE, 'WILD_BOAR');
      s.hero.current_enchantment = enchantmentId;
      s.hero.sword = { ...s.hero.sword, itemStats: { attack: 45, bonus_damage: 0, attack_speed: 0 } };
      s.active_enemy.health = 10000;
      s.active_enemy.health_full = 10000;
      s.active_enemy.shield = 0;
      return s;
    };

    // Alternate Perfect and Good hits -> strictly +1 stack per hit (never +2 on Perfect)
    const tiers = ['perfect', 'good', 'perfect', 'good', 'perfect'];

    // Ice: Chill 1 (-10%) -> 2 (-15%) -> 3 (-20%) -> 4 (-25%) -> Frostbit 5 (-30%)
    let iceState = setupEnemy(ID_ICE);
    const expectedIceSlows = [10, 15, 20, 25, 30];
    tiers.forEach((tier, idx) => {
      const res = resolveHeroStrike(iceState, { timingTier: tier });
      iceState = res.nextState;
      expect(iceState.active_enemy.status.chillStacks).toBe(idx + 1);
      expect(getEnemyChillSlowPct(iceState.active_enemy)).toBe(expectedIceSlows[idx]);
      expect(isEnemyFrostbit(iceState.active_enemy)).toBe(idx === 4);
    });

    // Lightning: Static 1 -> 2 -> 3 -> 4 -> Shocked (5)
    let boltState = setupEnemy(ID_LIGHTNING);
    tiers.forEach((tier, idx) => {
      const res = resolveHeroStrike(boltState, { timingTier: tier });
      boltState = res.nextState;
      expect(boltState.active_enemy.status.staticStacks).toBe(idx + 1);
      expect(res.events[0].appliedShocked).toBe(idx === 4);
      expect(isEnemyShocked(boltState.active_enemy)).toBe(idx === 4);
    });

    // Fire: Burn 1 -> 2 -> 3 -> 4 -> Scorched (5)
    let fireState = setupEnemy(ID_FIRE);
    tiers.forEach((tier, idx) => {
      const res = resolveHeroStrike(fireState, { timingTier: tier });
      fireState = res.nextState;
      expect(fireState.active_enemy.burn_stacks).toBe(idx + 1);
      expect(res.events[0].appliedScorched).toBe(idx === 4);
      expect(isEnemyScorched(fireState.active_enemy)).toBe(idx === 4);
    });
  });

  it('enforces non-refreshable 6000ms payoff windows and cleanly resets stacks back to 0 on expiry', () => {
    const base = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    base.hero.sword = { ...base.hero.sword, itemStats: { attack: 45, bonus_damage: 0, attack_speed: 0 } };
    base.active_enemy.health = 10000;
    base.active_enemy.health_full = 10000;
    base.active_enemy.shield = 0;
    base.active_enemy.attack_speed = 1600;
    base.active_enemy.attack_cooldown = 1600;
    base.active_enemy.current_max_cd = 1600;

    // Trigger Frostbit (6000ms), advance 2500ms -> 3500ms left
    let iceState = { ...base, hero: { ...base.hero, current_enchantment: ID_ICE } };
    for (let i = 0; i < 5; i += 1) {
      iceState = resolveHeroStrike(iceState, { timingTier: 'good' }).nextState;
    }
    expect(iceState.active_enemy.status.frostbitRemainingMs).toBe(6000);
    iceState = advanceEnemyElementalTimers(iceState, 2500).nextState;
    expect(iceState.active_enemy.status.frostbitRemainingMs).toBe(3500);

    // Extra Ice Good, Perfect, and Parry hits do NOT refresh the 6s Frostbit window
    const extraIceGood = resolveHeroStrike(iceState, { timingTier: 'good' });
    expect(extraIceGood.events[0].appliedFrostbit).toBe(false);
    expect(extraIceGood.nextState.active_enemy.status.frostbitRemainingMs).toBe(3500);
    const extraIcePerfect = resolveHeroStrike(extraIceGood.nextState, { timingTier: 'perfect' });
    expect(extraIcePerfect.nextState.active_enemy.status.frostbitRemainingMs).toBe(3500);
    const extraIceParry = resolveHeroParry(extraIcePerfect.nextState, { inWindow: true });
    expect(extraIceParry.nextState.active_enemy.status.frostbitRemainingMs).toBe(3500);

    // Advance remaining 3500ms -> Frostbit expires cleanly, stacks reset to 0, slow clears
    const iceExpired = advanceEnemyElementalTimers(extraIceParry.nextState, 3500);
    expect(iceExpired.events).toEqual([{ type: 'frostbitExpired' }]);
    expect(iceExpired.nextState.active_enemy.status.frostbitRemainingMs).toBe(0);
    expect(iceExpired.nextState.active_enemy.status.chillStacks).toBe(0);
    expect(getEnemyChillSlowPct(iceExpired.nextState.active_enemy)).toBe(0);
    expect(iceExpired.nextState.active_enemy.current_max_cd).toBeCloseTo(1600, -1);

    // Trigger Shocked (6000ms), advance 2200ms -> extra Lightning hit does NOT refresh, expiry resets staticStacks to 0
    let boltState = { ...base, hero: { ...base.hero, current_enchantment: ID_LIGHTNING } };
    for (let i = 0; i < 5; i += 1) {
      boltState = resolveHeroStrike(boltState, { timingTier: 'good' }).nextState;
    }
    expect(boltState.active_enemy.status.shockedRemainingMs).toBe(6000);
    boltState = advanceEnemyElementalTimers(boltState, 2200).nextState;
    expect(boltState.active_enemy.status.shockedRemainingMs).toBe(3800);
    const extraBolt = resolveHeroStrike(boltState, { timingTier: 'perfect' });
    expect(extraBolt.events[0].appliedShocked).toBe(false);
    expect(extraBolt.nextState.active_enemy.status.shockedRemainingMs).toBe(3800);
    const boltExpired = advanceEnemyElementalTimers(extraBolt.nextState, 3800);
    expect(boltExpired.events).toEqual([{ type: 'shockedExpired' }]);
    expect(boltExpired.nextState.active_enemy.status.shockedRemainingMs).toBe(0);
    expect(boltExpired.nextState.active_enemy.status.staticStacks).toBe(0);

    // Trigger Scorched (6000ms), advance 3000ms -> extra Fire hit does NOT refresh, expiry resets Burn stacks/ticks to 0
    let fireState = { ...base, hero: { ...base.hero, current_enchantment: ID_FIRE } };
    for (let i = 0; i < 5; i += 1) {
      fireState = resolveHeroStrike(fireState, { timingTier: 'good' }).nextState;
    }
    expect(fireState.active_enemy.status.scorchedRemainingMs).toBe(6000);
    fireState = advanceEnemyElementalTimers(fireState, 3000).nextState;
    expect(fireState.active_enemy.status.scorchedRemainingMs).toBe(3000);
    const extraFire = resolveHeroStrike(fireState, { timingTier: 'good' });
    expect(extraFire.events[0].appliedScorched).toBe(false);
    expect(extraFire.nextState.active_enemy.status.scorchedRemainingMs).toBe(3000);
    const fireExpired = advanceEnemyElementalTimers(extraFire.nextState, 3000);
    expect(fireExpired.events).toEqual([{ type: 'scorchedExpired' }]);
    expect(fireExpired.nextState.active_enemy.status.scorchedRemainingMs).toBe(0);
    expect(fireExpired.nextState.active_enemy.burn_stacks).toBe(0);
    expect(fireExpired.nextState.active_enemy.burn_ticks).toBe(0);

    // No-op guards for expiry helpers and timer advancement
    const idle = createInitialGameState();
    expect(resolveEnemyFrostbitExpire(idle)).toEqual({ nextState: idle, events: [] });
    expect(resolveEnemyShockedExpire(idle)).toEqual({ nextState: idle, events: [] });
    expect(resolveEnemyScorchedExpire(idle)).toEqual({ nextState: idle, events: [] });
    expect(resolveEnemyFrostbitExpire(base)).toEqual({ nextState: base, events: [] });
    expect(resolveEnemyShockedExpire(base)).toEqual({ nextState: base, events: [] });
    expect(resolveEnemyScorchedExpire(base)).toEqual({ nextState: base, events: [] });
    expect(advanceEnemyElementalTimers(base, 0)).toEqual({ nextState: base, events: [] });
    expect(advanceEnemyElementalTimers(base, 1000)).toEqual({ nextState: base, events: [] });
  });

  it('applies non-stacking +45% Lightning on Frostbit/Scorched overlap and +40% Fire strikes + Burn DoT on Shocked', () => {
    const base = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    base.hero.sword = { ...base.hero.sword, itemStats: { attack: 95, bonus_damage: 0, attack_speed: 0 } }; // total atk = 100
    base.active_enemy.health = 10000;
    base.active_enemy.health_full = 10000;
    base.active_enemy.shield = 0;

    // 1. Scorched alone -> +45% Lightning strike
    const scorchedOnly = {
      ...base,
      hero: { ...base.hero, current_enchantment: ID_LIGHTNING },
      active_enemy: {
        ...base.active_enemy,
        burn_stacks: 5,
        burn_ticks: 6,
        status: { ...createCleanEnemyStatus(), scorchedRemainingMs: 5000 },
      },
    };
    const scorchedLightning = resolveHeroStrike(scorchedOnly, { timingTier: 'good' });
    expect(scorchedLightning.events[0].payoffBonusApplied).toBe(true);
    expect(scorchedLightning.events[0].payoffBonusPct).toBe(45);
    expect(scorchedLightning.events[0].damage).toBe(145);

    // 2. Both Frostbit AND Scorched overlapping -> +45% Lightning applied ONCE (still 145, NOT 210)
    const dualOverlap = {
      ...scorchedOnly,
      active_enemy: {
        ...scorchedOnly.active_enemy,
        status: {
          ...createCleanEnemyStatus(),
          chillStacks: 5,
          frostbitRemainingMs: 4500,
          scorchedRemainingMs: 5000,
        },
      },
    };
    const dualLightning = resolveHeroStrike(dualOverlap, { timingTier: 'good' });
    expect(dualLightning.events[0].payoffBonusApplied).toBe(true);
    expect(dualLightning.events[0].payoffBonusPct).toBe(45);
    expect(dualLightning.events[0].damage).toBe(145);

    // Parry Riposte with Lightning also applies non-stacking +45% once (100 * 1.3 * 1.45 = 188)
    const dualParry = resolveHeroParry(dualOverlap, { inWindow: true });
    expect(dualParry.events[0].payoffBonusApplied).toBe(true);
    expect(dualParry.events[0].payoffBonusPct).toBe(45);
    expect(dualParry.events[0].damage).toBe(Math.floor(100 * TIMING.COUNTER_DAMAGE_MULT * 1.45));

    // 3. Shocked -> +40% direct Fire strike AND +40% Fire Burn DoT tick
    const shockedFire = {
      ...base,
      hero: { ...base.hero, current_enchantment: ID_FIRE },
      active_enemy: {
        ...base.active_enemy,
        status: { ...createCleanEnemyStatus(), staticStacks: 5, shockedRemainingMs: 5500 },
      },
    };
    const fireHit = resolveHeroStrike(shockedFire, { timingTier: 'good' });
    expect(fireHit.events[0].payoffBonusApplied).toBe(true);
    expect(fireHit.events[0].payoffBonusPct).toBe(40);
    expect(fireHit.events[0].damage).toBe(140);

    const burnTick = resolveEnemyBurnTick(fireHit.nextState);
    const expectedRawBurn = (100 * ENCHANTMENT_RULES.FIRE_BURN_ATK_RATIO_PER_STACK)
      + (10000 * ENCHANTMENT_RULES.FIRE_BURN_MAX_HP_RATIO_PER_STACK);
    expect(burnTick.events[0].shockedBonusApplied).toBe(true);
    expect(burnTick.events[0].damage).toBe(Math.round(expectedRawBurn * 1.4));
  });

  it('expires multiple simultaneous timers in one advanceEnemyElementalTimers call', () => {
    const base = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    base.active_enemy.health = 5000;
    base.active_enemy.attack_speed = 1500;
    base.active_enemy.attack_cooldown = 1500;
    base.active_enemy.current_max_cd = 2000;
    base.active_enemy.burn_stacks = 5;
    base.active_enemy.burn_ticks = 2;
    base.active_enemy.status = {
      slowed: 500,
      chillStacks: 5,
      chillRemainingMs: 0,
      frostbitRemainingMs: 100,
      staticStacks: 5,
      shockedRemainingMs: 100,
      scorchedRemainingMs: 100,
    };

    const res = advanceEnemyElementalTimers(base, 150);
    expect(res.events.map((e) => e.type)).toEqual([
      'frostbitExpired',
      'shockedExpired',
      'scorchedExpired',
    ]);
    expect(res.nextState.active_enemy.status).toEqual(createCleanEnemyStatus());
    expect(res.nextState.active_enemy.burn_stacks).toBe(0);
    expect(res.nextState.active_enemy.burn_ticks).toBe(0);

    // Also covers Chill buildup expiration inside advanceEnemyElementalTimers
    const chillState = {
      ...base,
      active_enemy: {
        ...base.active_enemy,
        current_max_cd: 1875,
        status: { ...createCleanEnemyStatus(), chillStacks: 4, chillRemainingMs: 100 },
      },
    };
    const chillRes = advanceEnemyElementalTimers(chillState, 120);
    expect(chillRes.events).toEqual([{ type: 'chillExpired' }]);
    expect(chillRes.nextState.active_enemy.status.chillStacks).toBe(0);
  });
});

describe('Counter-Stance expiry strike timer reset', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resets Vanguard strike progress cleanly to far left (0) when Counter-Stance ends with cursor past the Good zone, preserving Combo', () => {
    const state = makeCombatState(GENDER_MALE, 'BANDIT_CAPTAIN', {
      attack_combo: 12,
      timing_center: 0.3,
    });
    state.active_enemy.archetype = ARCHETYPE_COUNTER;
    state.active_enemy.stance_state = 'active';
    // Simulate cursor stranded past goodMin (just 12ms before clash center!) when Counter-Stance expires
    const stats = computeHeroStats(state.hero);
    const effectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, 12, false);
    const windows = getTimingWindows(effectiveSpeed, 0.3, { enchantmentId: state.hero.current_enchantment });
    expect(12).toBeLessThan(windows.goodMin);
    state.hero.attack_cooldown = 12;

    const { nextState, events } = resolveCounterStanceEnd(state);
    expect(events).toEqual([{ type: 'counterStanceEnded' }]);
    expect(nextState.active_enemy.stance_state).toBe('idle');
    // Progress = 1 - cooldown/effectiveSpeed === 0 (exact far left)
    expect(nextState.hero.attack_cooldown).toBe(effectiveSpeed);
    expect(nextState.attack_combo).toBe(12);
    expect(nextState.followup_active).toBe(false);
  });

  it('clears stale Duelist Double-Beat follow-up and resets to full primary strike progress (0) on Counter-Stance expiry', () => {
    const state = makeCombatState(GENDER_FEMALE, 'BANDIT_CAPTAIN', {
      attack_combo: 18,
      followup_active: true,
      timing_center: TIMING.FOLLOWUP_CENTER_RATIO,
    });
    state.active_enemy.archetype = ARCHETYPE_COUNTER;
    state.active_enemy.stance_state = 'active';
    state.hero.attack_cooldown = 15; // stranded past follow-up Good zone

    const stats = computeHeroStats(state.hero);
    const primaryEffectiveSpeed = getEffectiveAttackSpeed(stats.attack_speed, 18, false);
    const { nextState, events } = resolveCounterStanceEnd(state);

    expect(events).toEqual([{ type: 'counterStanceEnded' }]);
    expect(nextState.active_enemy.stance_state).toBe('idle');
    expect(nextState.followup_active).toBe(false);
    expect(nextState.hero.attack_cooldown).toBe(primaryEffectiveSpeed);
    expect(nextState.attack_combo).toBe(18);
  });

  it('resets strike progress to far left when Counter-Stance is broken by skills or a stunning parry, and no-ops when inactive', () => {
    const idle = createInitialGameState();
    expect(resolveCounterStanceEnd(idle)).toEqual({ nextState: idle, events: [] });

    const notActive = makeCombatState(GENDER_MALE, 'BANDIT_CAPTAIN');
    notActive.active_enemy.stance_state = 'warn';
    expect(resolveCounterStanceEnd(notActive)).toEqual({ nextState: notActive, events: [] });

    // Breaking Counter-Stance via TACTICAL_SURGE preserves resolveCounterStanceEnd() far-left reset invariant
    const skillState = makeCombatState(GENDER_MALE, 'BANDIT_CAPTAIN', {
      attack_combo: 10,
      followup_active: true,
    });
    skillState.active_enemy.stance_state = 'active';
    skillState.active_enemy.health = 500;
    skillState.hero.attack_cooldown = 10;
    const skillRes = resolveHeroSkill(skillState, SKILL_TACTICAL_SURGE);
    expect(skillRes.nextState.active_enemy.stance_state).toBe('idle');
    expect(skillRes.nextState.followup_active).toBe(false);
    expect(skillRes.nextState.attack_combo).toBe(5);
    expect(skillRes.events[0].stanceBroken).toBe(true);
    const skillStats = computeHeroStats(skillRes.nextState.hero);
    expect(skillRes.nextState.hero.attack_cooldown).toBe(
      getEffectiveAttackSpeed(skillStats.attack_speed, skillRes.nextState.attack_combo, false),
    );

    // Clearing active Counter-Stance via a Lightning Parry Interrupt also resets hero strike timer to far left
    const parryState = makeCombatState(GENDER_FEMALE, 'DARK_ACOLYTE', {
      attack_combo: 7,
      followup_active: true,
    });
    parryState.hero.current_enchantment = ID_LIGHTNING;
    parryState.active_enemy.archetype = ARCHETYPE_DISRUPTOR;
    parryState.active_enemy.casting = true;
    parryState.active_enemy.stance_state = 'active';
    parryState.active_enemy.health = 500;
    parryState.hero.attack_cooldown = 18;
    const parryRes = resolveHeroParry(parryState, { inWindow: true });
    expect(parryRes.events[0].appliedStun).toBe(true);
    expect(parryRes.nextState.active_enemy.stance_state).toBe('idle');
    expect(parryRes.nextState.followup_active).toBe(false);
    const parryStats = computeHeroStats(parryRes.nextState.hero);
    expect(parryRes.nextState.hero.attack_cooldown).toBe(
      getEffectiveAttackSpeed(parryStats.attack_speed, parryRes.nextState.attack_combo, false),
    );
  });
});

describe('archetype constant sanity in combat', () => {
  it('covers all 5 archetype constants used by combat engine', () => {
    expect([
      ARCHETYPE_ARMORED,
      ARCHETYPE_FLURRY,
      ARCHETYPE_DISRUPTOR,
      ARCHETYPE_COUNTER,
      ARCHETYPE_ENRAGER,
    ]).toHaveLength(5);
  });
});

describe('Run Modifiers, Respec Points, Challenge Tracking & Act 8 One-Time Ending', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('scales Good and Perfect timing windows by Precision Trial (-15% forgiving vs +15% stricter) on normal and follow-up hits', () => {
    const baseNormal = getTimingWindows(1500, 0.5, { precisionWindowMult: 1 });
    const forgivingNormal = getTimingWindows(1500, 0.5, { precisionWindowMult: 1.15 });
    const stricterNormal = getTimingWindows(1500, 0.5, { precisionWindowMult: 0.85 });

    const baseGoodSpan = baseNormal.goodMax - baseNormal.goodMin;
    const basePerfSpan = baseNormal.perfectMax - baseNormal.perfectMin;
    expect(forgivingNormal.goodMax - forgivingNormal.goodMin).toBeGreaterThan(baseGoodSpan);
    expect(forgivingNormal.perfectMax - forgivingNormal.perfectMin).toBeGreaterThan(basePerfSpan);
    expect(stricterNormal.goodMax - stricterNormal.goodMin).toBeLessThan(baseGoodSpan);
    expect(stricterNormal.perfectMax - stricterNormal.perfectMin).toBeLessThan(basePerfSpan);

    // A timestamp just outside stricter perfectMin is 'good' under stricter (+15%), but 'perfect' at baseline
    const edgeMs = baseNormal.perfectMin;
    expect(evaluateTiming(edgeMs, 1500, 0.5, { precisionWindowMult: 1 })).toBe('perfect');
    expect(evaluateTiming(edgeMs, 1500, 0.5, { precisionWindowMult: 0.85 })).toBe('good');

    // Follow-up Double-Beat windows also scale cleanly
    const baseFollow = getTimingWindows(TIMING.FOLLOWUP_DURATION_MS, TIMING.FOLLOWUP_CENTER_RATIO, {
      isFollowup: true,
      precisionWindowMult: 1,
    });
    const stricterFollow = getTimingWindows(TIMING.FOLLOWUP_DURATION_MS, TIMING.FOLLOWUP_CENTER_RATIO, {
      isFollowup: true,
      precisionWindowMult: 0.85,
    });
    const forgivingFollow = getTimingWindows(TIMING.FOLLOWUP_DURATION_MS, TIMING.FOLLOWUP_CENTER_RATIO, {
      isFollowup: true,
      precisionWindowMult: 1.15,
    });
    expect(stricterFollow.goodMax - stricterFollow.goodMin).toBeLessThan(baseFollow.goodMax - baseFollow.goodMin);
    expect(stricterFollow.perfectMax - stricterFollow.perfectMin).toBeLessThan(
      baseFollow.perfectMax - baseFollow.perfectMin,
    );
    expect(forgivingFollow.goodMax - forgivingFollow.goodMin).toBeGreaterThan(
      baseFollow.goodMax - baseFollow.goodMin,
    );
  });

  it('scales incoming Enemy Strike and Counter-Stance Reflect damage via Enemy Power without altering Hero Max HP', () => {
    const makeStateWithPower = (enemyPower) => {
      const s = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
        activeRun: {
          actId: 'act1',
          highestEncounter: 1,
          peakCombo: 0,
          equippedUpgradesBySlot: {},
          levelupRerollsLeft: 1,
          mode: enemyPower < 0 ? 'assisted' : enemyPower > 0 ? 'challenge' : 'story',
          heat: enemyPower > 0 ? enemyPower : 0,
          modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower },
          respecEarnedThisRun: false,
        },
      });
      s.hero.shield = 0;
      s.hero.health = 400;
      s.active_enemy.attack = 100;
      s.active_enemy.crit_chance = 0;
      return s;
    };

    const neutral = makeStateWithPower(0);
    const boosted = makeStateWithPower(3); // +15% Damage Taken
    const eased = makeStateWithPower(-3); // -15% Damage Taken

    // Hero Max HP is identical regardless of Enemy Power
    expect(computeHeroStats(boosted.hero).health_full).toBe(computeHeroStats(neutral.hero).health_full);
    expect(computeHeroStats(eased.hero).health_full).toBe(computeHeroStats(neutral.hero).health_full);

    // Enemy Strike scaling
    const hitNeutral = resolveEnemyStrike(neutral);
    const hitBoosted = resolveEnemyStrike(boosted);
    const hitEased = resolveEnemyStrike(eased);
    expect(hitNeutral.events[0].damage).toBe(100);
    expect(hitBoosted.events[0].damage).toBe(115);
    expect(hitEased.events[0].damage).toBe(85);

    // Counter-Stance Reflect scaling
    const makeCounter = (base) => ({
      ...base,
      active_enemy: {
        ...base.active_enemy,
        archetype: ARCHETYPE_COUNTER,
        stance_state: 'active',
      },
    });
    const refNeutral = resolveHeroStrike(makeCounter(neutral), { timingTier: 'good' });
    const refBoosted = resolveHeroStrike(makeCounter(boosted), { timingTier: 'good' });
    const refEased = resolveHeroStrike(makeCounter(eased), { timingTier: 'good' });
    expect(refNeutral.events[0].damage).toBe(72);
    expect(refBoosted.events[0].damage).toBe(Math.round(72 * 1.15));
    expect(refEased.events[0].damage).toBe(Math.round(72 * 0.85));
  });

  it('awards +1 Respec Point once per non-Assisted run at 50x Combo and blocks Respec & Combo challenges in Assisted Mode', () => {
    const baseStory = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      attack_combo: 49,
      respecPoints: 0,
      activeRun: {
        actId: 'act1',
        highestEncounter: 2,
        peakCombo: 49,
        equippedUpgradesBySlot: {},
        levelupRerollsLeft: 1,
        mode: 'story',
        heat: 0,
        modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
        respecEarnedThisRun: false,
      },
    });
    baseStory.active_enemy.health = 50000;
    baseStory.active_enemy.health_full = 50000;

    // 1. Crossing 50x in Story Mode grants +1 Respec Point, sets flag, emits respecEarned, and updates bestComboValid
    const hit50 = resolveHeroStrike(baseStory, { timingTier: 'good' });
    expect(hit50.nextState.attack_combo).toBe(50);
    expect(hit50.nextState.respecPoints).toBe(1);
    expect(hit50.nextState.activeRun.respecEarnedThisRun).toBe(true);
    expect(hit50.nextState.challenges.bestComboValid).toBe(50);
    expect(hit50.events).toContainEqual({
      type: 'respecEarned',
      combo: 50,
      respecPoints: 1,
    });

    // 2. Reaching 100x in the same run updates bestComboValid but awards NO additional Respec Point
    const at99 = { ...hit50.nextState, attack_combo: 99 };
    const hit100 = resolveHeroParry(at99, { inWindow: true });
    expect(hit100.nextState.attack_combo).toBe(100);
    expect(hit100.nextState.respecPoints).toBe(1);
    expect(hit100.nextState.challenges.bestComboValid).toBe(100);
    expect(hit100.events.some((e) => e.type === 'respecEarned')).toBe(false);

    // 3. Dropping combo to 0 and reaching 50x again in the same run awards NO additional Respec Point
    const dropped = resolveHeroMiss(hit100.nextState, 'timing').nextState;
    expect(dropped.attack_combo).toBe(0);
    expect(dropped.activeRun.respecEarnedThisRun).toBe(true);
    const second50 = resolveHeroStrike({ ...dropped, attack_combo: 49 }, { timingTier: 'good' });
    expect(second50.nextState.attack_combo).toBe(50);
    expect(second50.nextState.respecPoints).toBe(1);
    expect(second50.events.some((e) => e.type === 'respecEarned')).toBe(false);

    // 4. Assisted Mode reaching 50x awards 0 Respec Points and does NOT update bestComboValid
    const assistedAt49 = {
      ...baseStory,
      respecPoints: 0,
      activeRun: {
        ...baseStory.activeRun,
        mode: 'assisted',
        heat: 0,
        modifiers: { enemyTempo: -1, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
        respecEarnedThisRun: false,
      },
    };
    const assistedHit50 = resolveHeroStrike(assistedAt49, { timingTier: 'good' });
    expect(assistedHit50.nextState.attack_combo).toBe(50);
    expect(assistedHit50.nextState.respecPoints).toBe(0);
    expect(assistedHit50.nextState.activeRun.respecEarnedThisRun).toBe(false);
    expect(assistedHit50.nextState.challenges.bestComboValid).toBe(0);
    expect(assistedHit50.events.some((e) => e.type === 'respecEarned')).toBe(false);
  });

  it('records Story vs Challenge Heat act clears accurately and blocks Assisted clears & Legendary drops on Act Boss defeat', () => {
    const makeBossState = ({ mode, heat, modifiers }) => {
      const s = makeCombatState(GENDER_MALE, 'A1B2_THE_CULT_INFILTRATOR', {
        locationId: 'act1',
        acts_progression: 1,
        gauntlet: { actId: 'act1', step: 10, total: 10 },
        activeRun: {
          actId: 'act1',
          highestEncounter: 10,
          peakCombo: 20,
          equippedUpgradesBySlot: {},
          levelupRerollsLeft: 1,
          mode,
          heat,
          modifiers,
          respecEarnedThisRun: false,
        },
      });
      s.active_enemy.health = 1;
      s.hero.sword = { ...s.hero.sword, itemStats: { attack: 120, bonus_damage: 0, attack_speed: 0 } };
      return s;
    };

    // 1. Challenge clear at Heat 11 marks maxHeatCleared = 9 (capped) and does NOT retroactively mark storyCleared
    const challengeRes = resolveHeroStrike(
      makeBossState({
        mode: 'challenge',
        heat: 11,
        modifiers: { enemyTempo: 3, enemyVitality: 3, precisionTrial: 3, enemyPower: 2 },
      }),
      { timingTier: 'good' },
    );
    expect(challengeRes.nextState.challenges.acts.act1).toEqual({
      storyCleared: false,
      maxHeatCleared: 9,
    });
    expect(challengeRes.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.VICTORY,
      mode: 'challenge',
      heat: 11,
    });

    // 2. Story clear marks storyCleared = true with maxHeatCleared preserved
    const storyRes = resolveHeroStrike(
      makeBossState({
        mode: 'story',
        heat: 0,
        modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
      }),
      { timingTier: 'good' },
    );
    expect(storyRes.nextState.challenges.acts.act1).toEqual({
      storyCleared: true,
      maxHeatCleared: 0,
    });

    // 3. Assisted clear updates NEITHER storyCleared NOR maxHeatCleared, and blocks Legendary/Perfect drops
    // Use item pity >= 10 to guarantee a drop and 0.999 roll to hit the ceiling rarity (Epic in Assisted Mode)
    Math.random.mockReturnValue(0.999);
    const assistedBoss = makeBossState({
      mode: 'assisted',
      heat: 0,
      modifiers: { enemyTempo: -2, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
    });
    assistedBoss.active_enemy.level = 70;
    assistedBoss.pity = { item: 10, legendary: 5 };
    const assistedRes = resolveHeroStrike(assistedBoss, { timingTier: 'good' });
    expect(assistedRes.nextState.challenges.acts.act1).toEqual({
      storyCleared: false,
      maxHeatCleared: 0,
    });
    const defeatEvent = assistedRes.events.find((e) => e.type === 'enemyDefeated');
    expect(defeatEvent.loot?.itemRarity).toBe('epic');
    expect(assistedRes.nextState.pity.legendary).toBe(5);
  });

  it('triggers the Act 8 ending dialog strictly once per playthrough on non-Assisted clear and skips on repeats or Assisted Mode', () => {
    const makeAct8BossState = ({ mode = 'story', heat = 0, hasSeenAct8Ending = false } = {}) => {
      const s = makeCombatState(GENDER_MALE, 'A8B2_THE_ECLIPSE_AVATAR', {
        locationId: 'act8',
        acts_progression: 8,
        hasSeenAct8Ending,
        gauntlet: { actId: 'act8', step: 30, total: 30 },
        activeRun: {
          actId: 'act8',
          highestEncounter: 30,
          peakCombo: 45,
          equippedUpgradesBySlot: {},
          levelupRerollsLeft: 1,
          mode,
          heat,
          modifiers:
            mode === 'assisted'
              ? { enemyTempo: -1, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 }
              : mode === 'challenge'
                ? { enemyTempo: 1, enemyVitality: 1, precisionTrial: 0, enemyPower: 0 }
                : { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
          respecEarnedThisRun: false,
        },
        next_encounters: [],
      });
      s.active_enemy.health = 1;
      s.hero.sword = { ...s.hero.sword, itemStats: { attack: 120, bonus_damage: 0, attack_speed: 0 } };
      return s;
    };

    // 1. Assisted clear skips ACT8_ENDING and keeps hasSeenAct8Ending = false
    const assistedClear = resolveHeroStrike(makeAct8BossState({ mode: 'assisted' }), { timingTier: 'good' });
    expect(assistedClear.nextState.hasSeenAct8Ending).toBe(false);
    expect(assistedClear.nextState.next_encounters).toEqual([]);

    // 2. First non-Assisted clear queues ACT8_ENDING and immediately flips hasSeenAct8Ending = true
    const firstClear = resolveHeroStrike(makeAct8BossState({ mode: 'story' }), { timingTier: 'good' });
    expect(firstClear.nextState.hasSeenAct8Ending).toBe(true);
    expect(firstClear.nextState.next_encounters).toEqual([
      expect.objectContaining({ category: 'story', id: 'STORY_ACT8_ENDING', storyId: 'ACT8_ENDING' }),
    ]);

    // 3. Subsequent non-Assisted clear skips ACT8_ENDING and goes straight to standard victory summary
    const secondClear = resolveHeroStrike(
      makeAct8BossState({ mode: 'challenge', heat: 2, hasSeenAct8Ending: true }),
      { timingTier: 'good' },
    );
    expect(secondClear.nextState.hasSeenAct8Ending).toBe(true);
    expect(secondClear.nextState.next_encounters).toEqual([]);
    expect(secondClear.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.VICTORY,
      mode: 'challenge',
      heat: 2,
    });
  });

  it('marks Hardcore heroDefeated events and sets hardcoreDead on both Enemy Strike and Counter-Stance Reflect', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    // 1. Lethal Enemy Strike in Hardcore mode
    const hcEnemyStrikeState = {
      ...createInitialGameState('Grim', GENDER_MALE, 'act1', CONSTANTS.GAME_MODES.HARDCORE),
      active_enemy: { ...createActiveEnemy('WILD_BOAR'), attack: 999 },
      gauntlet: { actId: 'act1', step: 3, total: 10 },
      hero: {
        ...createInitialGameState('Grim', GENDER_MALE, 'act1', CONSTANTS.GAME_MODES.HARDCORE).hero,
        health: 10,
        shield: 0,
        isInCombat: true,
      },
    };
    const enemyStrikeRes = resolveEnemyStrike(hcEnemyStrikeState);
    const enemyDefeatEv = enemyStrikeRes.events.find((e) => e.type === 'heroDefeated');
    expect(enemyDefeatEv).toBeDefined();
    expect(enemyDefeatEv.isHardcore).toBe(true);
    expect(enemyStrikeRes.nextState.hardcoreDead).toBe(true);
    expect(enemyStrikeRes.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.DEFEAT,
      gameMode: CONSTANTS.GAME_MODES.HARDCORE,
      isHardcore: true,
      heroName: 'Grim',
      causeOfDeath: CAUSE_OF_DEATH.MISSED_NORMAL_PARRY,
    });

    // 2. Lethal Counter-Stance Reflect in Hardcore mode
    const hcReflectBase = createInitialGameState('Vex', GENDER_FEMALE, 'act1', CONSTANTS.GAME_MODES.HARDCORE);
    const hcReflectState = {
      ...hcReflectBase,
      active_enemy: {
        ...createActiveEnemy('WILD_BOAR'),
        archetype: ARCHETYPE_COUNTER,
        stance_state: 'active',
        attack: 999,
      },
      gauntlet: { actId: 'act1', step: 4, total: 10 },
      hero: {
        ...hcReflectBase.hero,
        health: 5,
        shield: 0,
        isInCombat: true,
      },
    };
    const reflectRes = resolveHeroStrike(hcReflectState, { timingTier: 'good' });
    const reflectDefeatEv = reflectRes.events.find((e) => e.type === 'heroDefeated');
    expect(reflectDefeatEv).toBeDefined();
    expect(reflectDefeatEv.isHardcore).toBe(true);
    expect(reflectDefeatEv.causeOfDeath).toBe(CAUSE_OF_DEATH.COUNTER_STANCE_REFLECT);
    expect(reflectRes.nextState.hardcoreDead).toBe(true);
    expect(reflectRes.nextState.lastRunSummary).toMatchObject({
      outcome: RUN_OUTCOMES.DEFEAT,
      gameMode: CONSTANTS.GAME_MODES.HARDCORE,
      isHardcore: true,
      heroName: 'Vex',
      causeOfDeath: CAUSE_OF_DEATH.COUNTER_STANCE_REFLECT,
    });
  });
});

