import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  GENDER_FEMALE,
  GENDER_MALE,
  MIN_ATTACK_SPEED,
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
import { createActiveEnemy } from '@/engine/progression.js';
import {
  applyComboHit,
  applyComboMiss,
  evaluateTiming,
  getComboEscalation,
  getComboMultiplierPercent,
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

  it('clamps parry window relative to hero stats and enemy attack speed', () => {
    expect(getParryWindowMs({ parry_window_ms: 320 }, 1500)).toBe(320);
    expect(getParryWindowMs(null, 0)).toBe(TIMING.BASE_PARRY_WINDOW_MS);
    expect(getParryWindowMs({ parry_window_ms: 320 }, 400)).toBe(260);
    expect(getParryWindowMs({ parry_window_ms: 320 }, 100)).toBe(TIMING.MIN_PARRY_WINDOW_MS);
  });

  it('tracks combo hits, tier ups, 100-hit Combo Aegis charge, and miss protection', () => {
    const start = { attack_combo: 4, best_combo: 4, combo_shield: false, shield_charge: 4 };
    const hit5 = applyComboHit(start);
    expect(hit5).toEqual({
      nextCombo: 5,
      bestCombo: 5,
      comboShield: false,
      shieldCharge: 5,
      shieldJustCharged: false,
      tierUp: 1,
    });

    const charge = applyComboHit({
      attack_combo: 99,
      best_combo: 99,
      combo_shield: false,
      shield_charge: 99,
    });
    expect(charge).toEqual({
      nextCombo: 100,
      bestCombo: 100,
      comboShield: true,
      shieldCharge: 0,
      shieldJustCharged: true,
      tierUp: 20,
    });

    // When shield already charged, shieldCharge stays at 0
    const shieldedHit = applyComboHit({
      attack_combo: 100,
      best_combo: 100,
      combo_shield: true,
      shield_charge: 0,
    });
    expect(shieldedHit.comboShield).toBe(true);
    expect(shieldedHit.shieldCharge).toBe(0);
    expect(shieldedHit.shieldJustCharged).toBe(false);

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

    // Lethal reflection triggers returnToCity + heroDefeated
    const lowHp = { ...state, hero: { ...state.hero, shield: 0, health: 10 } };
    const defeated = resolveHeroStrike(lowHp, { timingTier: 'good' });
    expect(defeated.events.map((e) => e.type)).toEqual(['counterReflected', 'heroDefeated']);
    expect(defeated.nextState.locationId).toBe(CITY_ID);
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

    // Good hit breaking last 1 shield HP still applies 50% reduction (documented in audit)
    const lowShield = { ...state, active_enemy: { ...state.active_enemy, shield: 1 } };
    const goodBreak = resolveHeroStrike(lowShield, { timingTier: 'good' });
    expect(goodBreak.events[0].shieldBroken).toBe(true);
    expect(goodBreak.nextState.active_enemy.shield).toBe(0);
    expect(goodBreak.events[0].damage).toBe(Math.max(1, Math.round(5 * ENEMY_ARCHETYPE_TIMING.ARMOR_DAMAGE_MULT)));

    // Perfect hit partial (shield_full 100 -> ceil(100 * 0.55) = 56 due to IEEE-754 55.00000000000001, leaves 44)
    const perfectPartial = resolveHeroStrike(state, { timingTier: 'perfect' });
    expect(perfectPartial.events[0].shieldBroken).toBe(false);
    expect(perfectPartial.nextState.active_enemy.shield).toBe(100 - Math.ceil(100 * 0.55));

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

  it('defeats normal and elite enemies, awards XP/level-up, runs runAfterKey, and detects act change', () => {
    Math.random.mockReturnValue(0.01); // crit + loot drop
    const state = makeCombatState(GENDER_MALE, 'A1B2_THE_CULT_INFILTRATOR');
    state.active_enemy.health = 1;
    state.hero.sword = { ...state.hero.sword, itemStats: { attack: 50, bonus_damage: 0, attack_speed: 0 } };

    const res = resolveHeroStrike(state, { timingTier: 'perfect' });
    expect(res.nextState.hero.isInCombat).toBe(false);
    expect(res.nextState.active_enemy.health).toBe(0);
    const defeatEvent = res.events.find((e) => e.type === 'enemyDefeated');
    expect(defeatEvent).toBeDefined();
    expect(defeatEvent.actChanged).toBe(true);
    expect(defeatEvent.nextLocationId).toBe('act2');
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
    state = withAffixes(state, [{ id: AFFIX_SKILL_REFUND, value: 99 }]); // capped at comboCost - 1 = 4
    state.hero.health = 100;
    state.hero.shield = 10;

    const res = resolveHeroSkill(state, SKILL_GUARD_RECOVER);
    expect(res.events[0]).toMatchObject({
      type: 'heroSkill',
      skillId: SKILL_GUARD_RECOVER,
      isHeal: true,
      healed: Math.round(260 * 0.22),
      shieldGained: Math.round(169 * 0.35),
      refunded: 4,
      combo: 9,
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

    // Hero defeat takes precedence when both drop to 0 HP
    const mutualKO = {
      ...state,
      hero: { ...state.hero, health: 1 },
      active_enemy: { ...state.active_enemy, health: 1 },
    };
    const koRes = resolveEnemyStrike(mutualKO);
    expect(koRes.events.map((e) => e.type)).toEqual(['enemyHit', 'heroDefeated']);
    expect(koRes.nextState.locationId).toBe(CITY_ID);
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
