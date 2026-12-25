import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CAUSE_OF_DEATH,
  COMBO_AEGIS_THRESHOLD,
  GENDER_FEMALE,
  GENDER_MALE,
  MIN_ATTACK_SPEED,
  RUN_OUTCOMES,
  STUN_RULES,
  TIMING,
  UPGRADE_PER_LEVELUP,
} from '@/data/constants.js';
import { ID_FIRE, ID_ICE, ID_LIGHTNING, ID_NONE } from '@/data/enchantments.js';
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
  AFFIX_PARRY_RIPOSTE,
  AFFIX_PARRY_STAGGER,
  AFFIX_PERFECT_HEAL,
  AFFIX_PERFECT_SHIELD,
  AFFIX_SHIELD_BREAK_COMBO,
  AFFIX_SKILL_REFUND,
} from '@/data/affixes.js';
import {
  SKILL_ASTRAL_OVERDRIVE,
  SKILL_ELEMENTAL_BURST,
  SKILL_GUARD_RECOVER,
  SKILL_SHATTER_STUN,
} from '@/data/skills.js';
import { CITY_ID } from '@/data/locations.js';
import { createInitialGameState, computeHeroStats } from '@/engine/gameStateFactory.js';
import { createActiveEnemy, returnToCity } from '@/engine/progression.js';
import {
  applyComboHit,
  applyComboMiss,
  evaluateTiming,
  getComboEscalation,
  getComboMultiplierPercent,
  getCrossedComboMilestone,
  getEffectiveAttackSpeed,
  getParryWindowMs,
  getTimingWindows,
  resolveEnemyBurnTick,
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
    expect(getEffectiveAttackSpeed(1760, 0)).toBe(1760);
    expect(getEffectiveAttackSpeed(1760, 5)).toBe(Math.round(1760 / 1.07));
    expect(getEffectiveAttackSpeed(400, 50)).toBe(MIN_ATTACK_SPEED);
    expect(getEffectiveAttackSpeed(1760, 50, true)).toBe(TIMING.FOLLOWUP_DURATION_MS);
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

  it('calculates timing windows and evaluates Perfect / Good / Miss boundaries', () => {
    const normal = getTimingWindows(1000, 0.3);
    expect(normal).toEqual({
      center: 300,
      goodMin: 165,
      goodMax: 435,
      perfectMin: 252,
      perfectMax: 348,
    });
    expect(getTimingWindows(1000, null).center).toBe(Math.round(1000 * TIMING.DEFAULT_CENTER_RATIO));

    const shrunk = getTimingWindows(1000, 0.3, { disruptionType: 'shrink' });
    expect(shrunk.perfectMax - shrunk.perfectMin).toBeLessThan(normal.perfectMax - normal.perfectMin);
    expect(shrunk.goodMax - shrunk.goodMin).toBeLessThan(normal.goodMax - normal.goodMin);

    const followup = getTimingWindows(TIMING.FOLLOWUP_DURATION_MS, 0.3, { isFollowup: true });
    expect(followup.center).toBe(Math.round(TIMING.FOLLOWUP_DURATION_MS * TIMING.FOLLOWUP_CENTER_RATIO));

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

    expect(evaluateTiming(252, 1000, 0.3)).toBe('perfect');
    expect(evaluateTiming(348, 1000, 0.3)).toBe('perfect');
    expect(evaluateTiming(165, 1000, 0.3)).toBe('good');
    expect(evaluateTiming(435, 1000, 0.3)).toBe('good');
    expect(evaluateTiming(164, 1000, 0.3)).toBe('miss');
    expect(evaluateTiming(436, 1000, 0.3)).toBe('miss');
  });

  it('clamps parry window relative to hero stats, enemy speed, and Normal/Tight state', () => {
    expect(getParryWindowMs({ parry_window_ms: 320 }, 1500)).toBe(320);
    expect(getParryWindowMs({ parry_window_ms: 320 }, 1500, true)).toBe(
      Math.round(320 * TIMING.TIGHT_PARRY_WINDOW_MULT),
    );
    expect(getParryWindowMs({ parry_window_ms: 235 }, 1500, true)).toBe(
      Math.round(235 * TIMING.TIGHT_PARRY_WINDOW_MULT),
    );
    expect(getParryWindowMs(null, 0)).toBe(TIMING.BASE_PARRY_WINDOW_MS);
    expect(getParryWindowMs({ parry_window_ms: 320 }, 400)).toBe(260);
    expect(getParryWindowMs({ parry_window_ms: 320 }, 100)).toBe(TIMING.MIN_PARRY_WINDOW_MS);
    expect(getParryWindowMs({ parry_window_ms: 180 }, 1500, true)).toBe(TIMING.MIN_PARRY_WINDOW_MS);
  });

  it('tracks combo hits, tier ups, 50-hit Combo Aegis charge, 15x/25x/50x milestones, and miss protection', () => {
    expect(COMBO_AEGIS_THRESHOLD).toBe(50);
    expect(TIMING.SHIELD_CHARGE_HITS).toBe(50);

    const start = { attack_combo: 4, best_combo: 4, combo_shield: false, shield_charge: 4 };
    const hit5 = applyComboHit(start);
    expect(hit5).toEqual({
      nextCombo: 5,
      bestCombo: 5,
      comboShield: false,
      shieldCharge: 5,
      shieldJustCharged: false,
      tierUp: 1,
      comboMilestone: 0,
    });

    // 49 hits does NOT charge Combo Aegis yet
    const hit49 = applyComboHit({
      attack_combo: 48,
      best_combo: 48,
      combo_shield: false,
      shield_charge: 48,
    });
    expect(hit49).toEqual({
      nextCombo: 49,
      bestCombo: 49,
      comboShield: false,
      shieldCharge: 49,
      shieldJustCharged: false,
      tierUp: 0,
      comboMilestone: 0,
    });

    // 50th consecutive hit charges Combo Aegis and crosses 50x milestone
    const charge = applyComboHit({
      attack_combo: 49,
      best_combo: 49,
      combo_shield: false,
      shield_charge: 49,
    });
    expect(charge).toEqual({
      nextCombo: 50,
      bestCombo: 50,
      comboShield: true,
      shieldCharge: 0,
      shieldJustCharged: true,
      tierUp: 10,
      comboMilestone: 50,
    });

    // 15x and 25x milestone crossing checks (including multi-combo jumps)
    expect(getCrossedComboMilestone(14, 15)).toBe(15);
    expect(getCrossedComboMilestone(23, 27)).toBe(25);
    expect(getCrossedComboMilestone(10, 52)).toBe(50);
    expect(getCrossedComboMilestone(15, 16)).toBe(0);
    expect(getCrossedComboMilestone(undefined, 0)).toBe(0);
    expect(applyComboHit({ attack_combo: 14, best_combo: 14, combo_shield: false, shield_charge: 14 }).comboMilestone).toBe(15);
    expect(applyComboHit({ attack_combo: 24, best_combo: 24, combo_shield: false, shield_charge: 24 }).comboMilestone).toBe(25);

    // When shield already charged, shieldCharge stays at 0
    const shieldedHit = applyComboHit({
      attack_combo: 50,
      best_combo: 50,
      combo_shield: true,
      shield_charge: 0,
    });
    expect(shieldedHit.comboShield).toBe(true);
    expect(shieldedHit.shieldCharge).toBe(0);
    expect(shieldedHit.shieldJustCharged).toBe(false);
    expect(shieldedHit.comboMilestone).toBe(0);

    // Extra combo parameter
    expect(applyComboHit({ attack_combo: 1, best_combo: 1, combo_shield: false, shield_charge: 1 }, 3).nextCombo).toBe(5);

    // Miss with and without Combo Aegis
    expect(applyComboMiss({ attack_combo: 25, combo_shield: true })).toEqual({
      nextCombo: 25,
      comboShield: false,
      shieldCharge: 0,
      shielded: true,
    });
    expect(applyComboMiss({ attack_combo: 25, combo_shield: false })).toEqual({
      nextCombo: 0,
      comboShield: false,
      shieldCharge: 0,
      shielded: false,
    });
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

  it('delegates normal timeout to miss with reason timeout and supports Combo Aegis', () => {
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 10, combo_shield: false });
    const res = resolveHeroTimeout(state);
    expect(res.nextState.attack_combo).toBe(0);
    expect(res.events).toEqual([{ type: 'heroMiss', reason: 'timeout', shielded: false, combo: 0 }]);

    const saved = resolveHeroMiss({ ...state, combo_shield: true });
    expect(saved.nextState.attack_combo).toBe(10);
    expect(saved.nextState.combo_shield).toBe(false);
    expect(saved.events).toEqual([{ type: 'heroMiss', reason: 'timing', shielded: true, combo: 10 }]);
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
    expect(missed.events[0]).toEqual({ type: 'heroMiss', reason: 'timing', shielded: false, combo: 0 });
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

  it('handles Armored shield partial chip, breaking chip, partial perfect, and breaking perfect', () => {
    Math.random.mockReturnValue(0.99); // no crit
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR');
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

  it('applies Ice slow without double-stacking and Lightning stun interrupting Disruptor cast', () => {
    Math.random.mockReturnValue(0.99);
    const iceState = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    iceState.hero.current_enchantment = ID_ICE;
    iceState.active_enemy.health = 500;
    iceState.active_enemy.shield = 0;

    const slowed1 = resolveHeroStrike(iceState, { timingTier: 'good' });
    expect(slowed1.events[0].appliedSlow).toBe(true);
    expect(slowed1.nextState.active_enemy.status.slowed).toBe(600);

    const slowed2 = resolveHeroStrike(slowed1.nextState, { timingTier: 'good' });
    expect(slowed2.events[0].appliedSlow).toBe(false);
    expect(slowed2.nextState.active_enemy.status.slowed).toBe(600);

    // Lightning stun interrupts Disruptor active casting and clears disruption
    Math.random.mockReset();
    Math.random
      .mockReturnValueOnce(0.99) // crit miss
      .mockReturnValueOnce(0.1) // stun triggers (< 30%)
      .mockReturnValue(0.5);
    const disruptor = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      disruption: { type: 'shrink' },
    });
    disruptor.hero.current_enchantment = ID_LIGHTNING;
    disruptor.active_enemy.archetype = ARCHETYPE_DISRUPTOR;
    disruptor.active_enemy.casting = true;

    const stunned = resolveHeroStrike(disruptor, { timingTier: 'good' });
    expect(stunned.events[0].appliedStun).toBe(true);
    expect(stunned.events[0].castInterrupted).toBe(true);
    expect(stunned.nextState.active_enemy.casting).toBe(false);
    expect(stunned.nextState.disruption).toBeNull();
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

    // Enrager triggers phase 2 at <= 50% HP and clamps faster speed >= 920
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

  it('advances Flurry multi-beat cycle (with Ice slow bonus) and Duelist 0 shield gain, and can defeat enemy', () => {
    const flurry = makeCombatState(GENDER_FEMALE, 'PLAGUE_CROW');
    flurry.active_enemy.health = 500;
    flurry.active_enemy.status = { slowed: 600 };

    const beat1 = resolveHeroParry(flurry, { inWindow: true });
    expect(beat1.events[0].shieldGained).toBe(0);
    expect(beat1.events[0].flurryRemaining).toBe(1);
    expect(beat1.nextState.active_enemy.flurry_beat).toBe(1);
    expect(beat1.nextState.active_enemy.attack_cooldown).toBe(
      ENEMY_ARCHETYPE_TIMING.FLURRY_GAP_MS + Math.round(600 * ENEMY_ARCHETYPE_TIMING.FLURRY_SLOW_BONUS_RATIO),
    );

    const beat2 = resolveHeroParry(beat1.nextState, { inWindow: true });
    expect(beat2.events[0].flurryRemaining).toBe(0);
    expect(beat2.nextState.active_enemy.flurry_beat).toBe(0);

    // Enraged enrager toggles heavy_attack_next on full cycle reset
    const enrager = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    enrager.active_enemy.enraged = true;
    enrager.active_enemy.heavy_attack_next = true;
    enrager.active_enemy.health = 500;
    const toggled = resolveHeroParry(enrager, { inWindow: true });
    expect(toggled.nextState.active_enemy.heavy_attack_next).toBe(false);

    // Lethal parry triggers enemyDefeated
    const low = makeCombatState(GENDER_MALE, 'WILD_BOAR');
    low.active_enemy.shield = 0;
    low.active_enemy.health = 1;
    const win = resolveHeroParry(low, { inWindow: true });
    expect(win.events.map((e) => e.type)).toEqual(['heroParry', 'enemyDefeated']);
  });
});

describe('resolveHeroSkill', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('guards against unknown skill, out-of-combat, and insufficient combo', () => {
    const idle = createInitialGameState();
    expect(resolveHeroSkill(idle, SKILL_ELEMENTAL_BURST)).toEqual({ nextState: idle, events: [] });

    const combat = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 2 });
    expect(resolveHeroSkill(combat, 'UNKNOWN')).toEqual({ nextState: combat, events: [] });
    expect(resolveHeroSkill(combat, SKILL_ELEMENTAL_BURST)).toEqual({ nextState: combat, events: [] });
  });

  it('executes GUARD_RECOVER with heal/shield, hex cleanse, and capped skill refund', () => {
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      attack_combo: 10,
      disruption: { type: 'shrink' },
      followup_active: true,
    });
    state = withAffixes(state, [{ id: AFFIX_SKILL_REFUND, value: 99 }]); // capped at floor(5 * 0.5) = 2
    state.hero.health = 100;
    state.hero.shield = 10;

    const res = resolveHeroSkill(state, SKILL_GUARD_RECOVER);
    expect(res.events[0]).toMatchObject({
      type: 'heroSkill',
      skillId: SKILL_GUARD_RECOVER,
      isHeal: true,
      healed: Math.round(260 * 0.22),
      shieldGained: Math.round(169 * 0.35),
      refunded: 2,
      combo: 7,
    });
    expect(res.nextState.disruption).toBeNull();
    expect(res.nextState.followup_active).toBe(false);
  });

  it('executes ELEMENTAL_BURST across all 4 enchantments (none, Fire, Ice, Lightning)', () => {
    const base = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      attack_combo: 6,
      disruption: { type: 'reverse' },
    });
    base.active_enemy.health = 500;
    base.active_enemy.shield = 80;
    base.active_enemy.casting = true;

    const fire = resolveHeroSkill(
      { ...base, hero: { ...base.hero, current_enchantment: ID_FIRE } },
      SKILL_ELEMENTAL_BURST,
    );
    expect(fire.events[0].burnSeconds).toBe(4);
    expect(fire.nextState.active_enemy.burn_ticks).toBe(4);

    const ice = resolveHeroSkill(
      { ...base, hero: { ...base.hero, current_enchantment: ID_ICE } },
      SKILL_ELEMENTAL_BURST,
    );
    expect(ice.events[0].appliedSlow).toBe(true);
    expect(ice.nextState.active_enemy.status.slowed).toBe(900);

    const lightning = resolveHeroSkill(
      { ...base, hero: { ...base.hero, current_enchantment: ID_LIGHTNING } },
      SKILL_ELEMENTAL_BURST,
    );
    expect(lightning.events[0].castInterrupted).toBe(true);
    expect(lightning.nextState.disruption).toBeNull();

    const kinetic = resolveHeroSkill(
      { ...base, hero: { ...base.hero, current_enchantment: ID_NONE } },
      SKILL_ELEMENTAL_BURST,
    );
    expect(kinetic.events[0].damage).toBe(Math.floor(5 * (1 + 25 / 100) * 3.2));
    expect(kinetic.nextState.active_enemy.shield).toBe(80); // ignored, not reduced
  });

  it('executes ASTRAL_OVERDRIVE (forced crit + armor pierce) and SHATTER_STUN (full break + stun + combo affix)', () => {
    let state = makeCombatState(GENDER_MALE, 'BANDIT_CAPTAIN', {
      attack_combo: 12,
      disruption: { type: 'shrink' },
    });
    state = withAffixes(state, [{ id: AFFIX_SHIELD_BREAK_COMBO, value: 5 }]);
    state.active_enemy.stance_state = 'active';
    state.active_enemy.health = 500;
    state.active_enemy.shield = 100;
    state.active_enemy.shield_full = 100;

    const overdrive = resolveHeroSkill(state, SKILL_ASTRAL_OVERDRIVE);
    expect(overdrive.events[0].isCrit).toBe(true);
    expect(overdrive.nextState.active_enemy.shield).toBe(100); // bypassed

    const shatter = resolveHeroSkill(state, SKILL_SHATTER_STUN);
    expect(shatter.events[0]).toMatchObject({
      skillId: SKILL_SHATTER_STUN,
      shieldBroken: true,
      shieldBreakComboBonus: 5,
      appliedStun: true,
      castInterrupted: true,
      combo: 7, // 12 - 10 + 5
    });
    expect(shatter.nextState.active_enemy.shield).toBe(0);
    expect(shatter.nextState.active_enemy.stance_state).toBe('idle');
    expect(shatter.nextState.disruption).toBeNull();

    // Lethal skill triggers enemyDefeated
    const low = { ...state, active_enemy: { ...state.active_enemy, health: 1 } };
    const win = resolveHeroSkill(low, SKILL_ASTRAL_OVERDRIVE);
    expect(win.events.map((e) => e.type)).toEqual(['heroSkill', 'enemyDefeated']);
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

  it('ticks burn damage, can trigger enrage, and defeats enemy at 0 HP', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    state.active_enemy.burn_ticks = 3;
    state.active_enemy.health_full = 100;
    state.active_enemy.health = 51;

    const tick = resolveEnemyBurnTick(state);
    expect(tick.events[0]).toEqual({ type: 'burnTick', damage: 2, justEnraged: true });
    expect(tick.nextState.active_enemy.burn_ticks).toBe(2);
    expect(tick.nextState.active_enemy.enraged).toBe(true);

    const lethal = resolveEnemyBurnTick({
      ...state,
      active_enemy: { ...state.active_enemy, health: 1, burn_ticks: 1 },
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
      comboReset: true,
      combo: 0,
    });
    expect(f2Res.nextState.followup_active).toBe(false);
    expect(f2Res.nextState.hero.attack_cooldown).toBe(1760);

    // 3-beat flurry (0.48x) with enemy crit
    Math.random.mockReturnValue(0.0);
    const flurry3 = makeCombatState(GENDER_MALE, 'ECLIPSE_SHARDLINGS', {
      attack_combo: 0,
      combo_shield: true,
      shield_charge: 0,
    });
    flurry3.active_enemy.attack = 100;
    flurry3.active_enemy.flurry_max_beats = 3;
    flurry3.active_enemy.crit_chance = 50;
    flurry3.active_enemy.crit_damage = 50;
    flurry3.hero.health = 500;

    const f3Res = resolveEnemyStrike(flurry3);
    expect(f3Res.events[0].damage).toBe(72); // 100 * 0.48 * 1.5
    expect(f3Res.events[0].isCrit).toBe(true);
    expect(f3Res.nextState.combo_shield).toBe(true); // preserved because hadCombo was false

    // Enrager heavy swing (1.6x) saved by Combo Aegis
    Math.random.mockReturnValue(0.99);
    const enrager = makeCombatState(GENDER_MALE, 'WILD_WOLF', {
      attack_combo: 12,
      combo_shield: true,
    });
    enrager.active_enemy.archetype = ARCHETYPE_ENRAGER;
    enrager.active_enemy.attack = 50;
    enrager.active_enemy.heavy_attack_next = true;
    enrager.hero.health = 200;

    const heavyRes = resolveEnemyStrike(enrager);
    expect(heavyRes.events[0]).toMatchObject({
      damage: 80,
      isHeavySwing: true,
      shielded: true,
      comboReset: false,
      combo: 12,
    });
  });

  it('handles Fire reflect damage (including silent enrage and lethal reflect) and hero defeat precedence', () => {
    Math.random.mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    state.hero.current_enchantment = ID_FIRE;
    state.hero.health = 500;
    state.active_enemy.attack = 20;
    state.active_enemy.health = 2;

    const reflectWin = resolveEnemyStrike(state);
    expect(reflectWin.events[0].reflected).toBe(2);
    expect(reflectWin.events.map((e) => e.type)).toEqual(['enemyHit', 'enemyDefeated']);

    // Hero defeat takes precedence when both drop to 0 HP and stages defeat Run Summary
    const mutualKO = {
      ...state,
      hero: { ...state.hero, health: 1 },
      active_enemy: { ...state.active_enemy, health: 1 },
    };
    const koRes = resolveEnemyStrike(mutualKO);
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
  it('switches enchantment, clears followup_active, clamps shield, and resets attack cooldown', () => {
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      followup_active: true,
      attack_combo: 5,
    });
    state.hero.shield = 500;
    const next = selectHeroEnchantment(state, ID_LIGHTNING);
    expect(next.hero.current_enchantment).toBe(ID_LIGHTNING);
    expect(next.followup_active).toBe(false);
    expect(next.hero.shield).toBe(169);
    expect(next.hero.attack_cooldown).toBe(getEffectiveAttackSpeed(1460, 5, false));

    // Zero shield fallback
    const noShield = selectHeroEnchantment({ ...state, hero: { ...state.hero, shield: undefined } }, ID_FIRE);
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

  it('parry interrupts Disruptor cast and clears active disruption', () => {
    Math.random
      .mockReturnValueOnce(0.99) // no crit
      .mockReturnValueOnce(0.1) // Lightning stun triggers
      .mockReturnValue(0.5);
    const state = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      disruption: { type: 'reverse' },
    });
    state.hero.current_enchantment = ID_LIGHTNING;
    state.active_enemy.casting = true;

    const res = resolveHeroParry(state, { inWindow: true });
    expect(res.events[0].castInterrupted).toBe(true);
    expect(res.nextState.disruption).toBeNull();
    expect(res.nextState.active_enemy.casting).toBe(false);
  });

  it('Lightning stun clears disruption even when Disruptor is not actively casting', () => {
    Math.random
      .mockReturnValueOnce(0.99) // no crit
      .mockReturnValueOnce(0.1) // stun triggers
      .mockReturnValue(0.5);
    const state = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      disruption: { type: 'shrink' },
    });
    state.hero.current_enchantment = ID_LIGHTNING;
    state.active_enemy.casting = false;

    const res = resolveHeroStrike(state, { timingTier: 'good' });
    expect(res.events[0].castInterrupted).toBe(true);
    expect(res.nextState.disruption).toBeNull();
  });

  it('SKILL_ELEMENTAL_BURST with Lightning reports castInterrupted when casting without active disruption', () => {
    Math.random.mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'DARK_ACOLYTE', {
      attack_combo: 6,
      disruption: null,
    });
    state.hero.current_enchantment = ID_LIGHTNING;
    state.active_enemy.casting = true;

    const res = resolveHeroSkill(state, SKILL_ELEMENTAL_BURST);
    expect(res.events[0].castInterrupted).toBe(true);
    expect(res.nextState.active_enemy.casting).toBe(false);
  });

  it('handles minimal legacy enemy and hero shapes safely across strike, skill, and enemy strike', () => {
    Math.random.mockReturnValue(0.0); // trigger crit on enemy strike
    const state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 6 });
    state.hero.current_enchantment = ID_ICE;
    state.hero.shield = undefined;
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

    // Non-heavy Ice strike on minimal enemy without current_max_cd
    const nonHeavySlow = resolveHeroStrike(state, { timingTier: 'good', isHeavy: false });
    expect(nonHeavySlow.events[0].appliedSlow).toBe(true);
    expect(nonHeavySlow.nextState.active_enemy.current_max_cd).toBe(state.active_enemy.attack_speed + 600);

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

    // GUARD_RECOVER with undefined hero shield
    const recover = resolveHeroSkill(state, SKILL_GUARD_RECOVER);
    expect(recover.events[0].shieldGained).toBeGreaterThan(0);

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

  it('emits justEnraged on enemyHit when Fire reflect pushes an Enrager to <= 50% HP', () => {
    Math.random.mockReturnValue(0.99);
    const state = makeCombatState(GENDER_MALE, 'WILD_WOLF');
    state.hero.current_enchantment = ID_FIRE;
    state.hero.health = 500;
    state.active_enemy.archetype = ARCHETYPE_ENRAGER;
    state.active_enemy.health_full = 100;
    state.active_enemy.health = 52;
    state.active_enemy.attack = 30; // reflect = ceil(30 * 0.1) = 3 -> HP 49 <= 50

    const res = resolveEnemyStrike(state);
    expect(res.events[0].reflected).toBe(3);
    expect(res.events[0].justEnraged).toBe(true);
    expect(res.nextState.active_enemy.enraged).toBe(true);
  });

  it('routes Skill shield-break combo through applyComboHit to advance shield_charge and charge 50-hit Combo Aegis', () => {
    Math.random.mockReturnValue(0.99);
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      attack_combo: 10,
      shield_charge: 47,
      combo_shield: false,
    });
    state = withAffixes(state, [
      { id: AFFIX_SHIELD_BREAK_COMBO, value: 5 },
      { id: AFFIX_SKILL_REFUND, value: 99 }, // capped at floor(10 * 0.5) = 5
    ]);
    state.active_enemy.health = 500;
    state.active_enemy.shield = 60;
    state.active_enemy.shield_full = 60;

    const res = resolveHeroSkill(state, SKILL_SHATTER_STUN);
    expect(res.events[0].refunded).toBe(5); // 10 - 10 + 5 = 5, then +5 shieldBreakCombo = 10
    expect(res.events[0].shieldBreakComboBonus).toBe(5);
    expect(res.events[0].combo).toBe(10);
    expect(res.events[0].shieldJustCharged).toBe(true);
    expect(res.nextState.combo_shield).toBe(true);
    expect(res.nextState.shield_charge).toBe(0);
  });

  it('applies ARMOR_DAMAGE_MULT to COMBO_LIGHTNING when Armored enemy still has active shield', () => {
    Math.random.mockReturnValue(0.99);
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 2 });
    state = withAffixes(state, [{ id: AFFIX_COMBO_LIGHTNING, value: 200 }]);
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
  });

  it('prevents Lightning stunlocking via post-stun cycle immunity, diminishing returns, and encounter stun cap', () => {
    let state = makeCombatState(GENDER_MALE, 'WILD_BOAR', { attack_combo: 15 });
    state.hero.current_enchantment = ID_LIGHTNING;
    state.active_enemy.health = 5000;
    state.active_enemy.health_full = 5000;
    state.active_enemy.shield = 0;

    // 1st stun (30% chance): roll 0.25 (< 0.30) succeeds
    Math.random.mockReturnValueOnce(0.99).mockReturnValueOnce(0.25).mockReturnValue(0.5);
    const stun1 = resolveHeroStrike(state, { timingTier: 'good' });
    expect(stun1.events[0].appliedStun).toBe(true);
    expect(stun1.nextState.active_enemy.stun_count).toBe(1);
    expect(stun1.nextState.active_enemy.stun_immune_cycles).toBe(STUN_RULES.IMMUNITY_TURNS_AFTER_STUN);

    // Immediate follow-up Lightning hit AND SHATTER_STUN while stun_immune_cycles > 0 are blocked
    Math.random.mockReturnValue(0.0);
    const blockedLightning = resolveHeroStrike(stun1.nextState, { timingTier: 'good' });
    expect(blockedLightning.events[0].appliedStun).toBe(false);
    expect(blockedLightning.nextState.active_enemy.stun_count).toBe(1);

    const blockedSkill = resolveHeroSkill(
      { ...stun1.nextState, attack_combo: 12 },
      SKILL_SHATTER_STUN,
    );
    expect(blockedSkill.events[0].appliedStun).toBe(false);
    expect(blockedSkill.events[0].stunResisted).toBe(true);

    // Enemy completes a full swing (parried) -> immunity cycle clears back to 0
    Math.random.mockReturnValue(0.99);
    const afterSwing = resolveHeroParry(stun1.nextState, { inWindow: true });
    expect(afterSwing.nextState.active_enemy.stun_immune_cycles).toBe(0);

    // 2nd stun has halved chance (15%): roll 0.20 fails, roll 0.10 succeeds
    Math.random.mockReturnValueOnce(0.99).mockReturnValueOnce(0.20).mockReturnValue(0.5);
    const missDR = resolveHeroStrike(afterSwing.nextState, { timingTier: 'good' });
    expect(missDR.events[0].appliedStun).toBe(false);

    Math.random.mockReturnValueOnce(0.99).mockReturnValueOnce(0.10).mockReturnValue(0.5);
    const stun2 = resolveHeroStrike(afterSwing.nextState, { timingTier: 'good' });
    expect(stun2.events[0].appliedStun).toBe(true);
    expect(stun2.nextState.active_enemy.stun_count).toBe(2);

    // Clear immunity via enemy strike, then land 3rd stun via SHATTER_STUN (reaches MAX_STUNS_PER_ENCOUNTER = 3)
    Math.random.mockReturnValue(0.99);
    const afterSwing2 = resolveEnemyStrike(stun2.nextState);
    expect(afterSwing2.nextState.active_enemy.stun_immune_cycles).toBe(0);

    const stun3 = resolveHeroSkill(
      { ...afterSwing2.nextState, attack_combo: 12 },
      SKILL_SHATTER_STUN,
    );
    expect(stun3.events[0].appliedStun).toBe(true);
    expect(stun3.nextState.active_enemy.stun_count).toBe(STUN_RULES.MAX_STUNS_PER_ENCOUNTER);

    // Clear immunity again — 4th stun must still be blocked by hard encounter cap
    const afterSwing3 = resolveEnemyStrike(stun3.nextState);
    expect(afterSwing3.nextState.active_enemy.stun_immune_cycles).toBe(0);

    const cappedSkill = resolveHeroSkill(
      { ...afterSwing3.nextState, attack_combo: 12 },
      SKILL_SHATTER_STUN,
    );
    expect(cappedSkill.events[0].appliedStun).toBe(false);
    expect(cappedSkill.events[0].stunResisted).toBe(true);
  });

  it('implements two-state Normal/Tight Parry transitions, combo-safe Tight misses, Aegis consumption, and resets', () => {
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

    // 3. Missing a Tight Parry WITHOUT Combo Aegis: takes damage (absorbed by Vanguard parry shield), resets to Normal, PRESERVES attack_combo
    const missedTight = resolveEnemyStrike(parry2.nextState);
    expect(missedTight.events[0]).toMatchObject({
      type: 'enemyHit',
      damage: 20,
      shieldAbsorbed: 20,
      wasTightParry: true,
      aegisBroken: false,
      parryResetToNormal: true,
      comboReset: false,
      combo: 10,
    });
    expect(missedTight.nextState.hero.shield).toBe(parry2.nextState.hero.shield - 20);
    expect(missedTight.nextState.parry_tight_active).toBe(false);
    expect(missedTight.nextState.attack_combo).toBe(10);

    // 4. Missing a Tight Parry WITH active Combo Aegis: takes damage, consumes Aegis, resets to Normal, PRESERVES combo
    const tightWithAegis = {
      ...parry2.nextState,
      combo_shield: true,
      shield_charge: 0,
      hero: { ...parry2.nextState.hero, shield: 0, health: 200 },
    };
    const missedTightAegis = resolveEnemyStrike(tightWithAegis);
    expect(missedTightAegis.events[0]).toMatchObject({
      type: 'enemyHit',
      damage: 20,
      wasTightParry: true,
      aegisBroken: true,
      parryResetToNormal: true,
      comboReset: false,
      combo: 10,
    });
    expect(missedTightAegis.nextState.hero.health).toBe(180);
    expect(missedTightAegis.nextState.combo_shield).toBe(false);
    expect(missedTightAegis.nextState.parry_tight_active).toBe(false);
    expect(missedTightAegis.nextState.attack_combo).toBe(10);

    // 5. Missing a NORMAL Parry without Aegis resets attack_combo to 0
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
    state = resolveHeroSkill(state, SKILL_GUARD_RECOVER).nextState;
    expect(state.attack_combo).toBe(0);
    expect(state.activeRun.peakCombo).toBe(5);

    // Build up to 2 then miss -> peakCombo remains 5
    state = resolveHeroStrike(state, { timingTier: 'good' }).nextState;
    state = resolveHeroStrike(state, { timingTier: 'good' }).nextState;
    state = resolveHeroMiss(state, 'timing').nextState;
    expect(state.attack_combo).toBe(0);
    expect(state.activeRun.peakCombo).toBe(5);
  });

  it('stages victory Run Summary on Act 8 Boss defeat while preserving queued ACT8_ENDING story', () => {
    const state = makeCombatState(GENDER_MALE, 'A8B2_THE_ECLIPSE_AVATAR', {
      locationId: 'act8',
      gauntlet: { actId: 'act8', step: 10, total: 10 },
      activeRun: { actId: 'act8', highestEncounter: 10, peakCombo: 42, equippedUpgradesBySlot: {} },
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
      reachedEncounter: 10,
      totalEncounters: 10,
      peakCombo: 42,
      enemyId: 'A8B2_THE_ECLIPSE_AVATAR',
      causeOfDeath: null,
    });
  });

  it('emits 15x, 25x, and 50x comboMilestone events and charges 50-hit Aegis on heroHit and heroParry', () => {
    const base = makeCombatState(GENDER_MALE, 'WILD_BOAR', {
      attack_combo: 14,
      shield_charge: 14,
      combo_shield: false,
    });
    base.active_enemy.health = 5000;
    base.active_enemy.health_full = 5000;

    const hit15 = resolveHeroStrike(base, { timingTier: 'good' });
    expect(hit15.events[0].combo).toBe(15);
    expect(hit15.events[0].comboMilestone).toBe(15);
    expect(hit15.events[0].shieldJustCharged).toBe(false);

    const parry25 = resolveHeroParry(
      { ...base, attack_combo: 24, shield_charge: 24 },
      { inWindow: true },
    );
    expect(parry25.events[0].combo).toBe(25);
    expect(parry25.events[0].comboMilestone).toBe(25);
    expect(parry25.events[0].shieldJustCharged).toBe(false);

    const hit50 = resolveHeroStrike(
      { ...base, attack_combo: 49, shield_charge: 49 },
      { timingTier: 'perfect' },
    );
    expect(hit50.events[0].combo).toBe(50);
    expect(hit50.events[0].comboMilestone).toBe(50);
    expect(hit50.events[0].shieldJustCharged).toBe(true);
    expect(hit50.nextState.combo_shield).toBe(true);
    expect(hit50.nextState.shield_charge).toBe(0);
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
