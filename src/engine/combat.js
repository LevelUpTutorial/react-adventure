/* Pure active-timing combat engine.
 * Handles Perfect / Good / Miss timing tiers, the 100-hit Combo Shield pity system,
 * Counter Attacks, Enchantment procs, Enemy Strikes, and Victory/Defeat resolution. */
import { TIMING, UPGRADE_PER_LEVELUP } from '../data/constants.js';
import { getEnchantment } from '../data/enchantments.js';
import { computeHeroStats } from './gameStateFactory.js';
import { rollEnemyLoot } from './loot.js';
import { awardExperience, runAfterEnemy, returnToCity } from './progression.js';

export function getTimingWindows(attackSpeed) {
  const center = Math.min(TIMING.TARGET_CENTER_MS, Math.round(attackSpeed * 0.35));
  const goodHalf = Math.min(TIMING.GOOD_HALF_MS, Math.round(attackSpeed * 0.32));
  const perfectHalf = Math.min(TIMING.PERFECT_HALF_MS, Math.round(attackSpeed * 0.11));

  const goodMin = Math.max(0, center - goodHalf);
  const goodMax = Math.min(attackSpeed, center + goodHalf);
  const perfectMin = Math.max(goodMin, center - perfectHalf);
  const perfectMax = Math.min(goodMax, center + perfectHalf);

  return { center, goodMin, goodMax, perfectMin, perfectMax };
}

export function evaluateTiming(cooldownMs, attackSpeed) {
  const { goodMin, goodMax, perfectMin, perfectMax } = getTimingWindows(attackSpeed);
  if (cooldownMs >= perfectMin && cooldownMs <= perfectMax) return 'perfect';
  if (cooldownMs >= goodMin && cooldownMs <= goodMax) return 'good';
  return 'miss';
}

/* Fixed off-by-one bug: hit #1 is 100% (0 bonus stacks), hit #2 is 102%, up to +300%. */
export function getComboMultiplierPercent(combo) {
  const stacks = Math.min(Math.max(0, combo - 1), TIMING.MAX_COMBO_BONUS_STACKS);
  return 100 + stacks * TIMING.COMBO_BONUS_PER_STACK;
}

export function applyComboHit(state) {
  const nextCombo = state.attack_combo + 1;
  const bestCombo = Math.max(state.best_combo || 0, nextCombo);

  let comboShield = Boolean(state.combo_shield);
  let shieldCharge = state.shield_charge || 0;
  let shieldJustCharged = false;

  if (!comboShield) {
    shieldCharge += 1;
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
  };
}

/* Miss resets combo to 0 UNLESS a Combo Shield is stored (absorbs miss once, then recharges over next 100 hits). */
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

function resolveEnemyDefeat(state, events) {
  const enemy = state.active_enemy;
  const lootLevel = enemy.isElite ? enemy.level + 5 : enemy.level;
  const { loot, nextPity } = rollEnemyLoot(lootLevel, state.pity);

  const { hero: heroAfterXp, levelsGained } = awardExperience(state.hero, enemy.xp_reward);
  const stats = computeHeroStats(heroAfterXp);

  let nextState = {
    ...state,
    pity: nextPity,
    counter_available: false,
    active_enemy: {
      ...enemy,
      health: 0,
    },
    hero: {
      ...heroAfterXp,
      isInCombat: false,
      attack_cooldown: stats.attack_speed,
    },
  };

  if (enemy.runAfterKey) {
    nextState = runAfterEnemy(nextState, enemy.runAfterKey);
  }

  events.push({
    type: 'enemyDefeated',
    enemyName: enemy.name,
    xpGained: enemy.xp_reward,
    levelsGained,
    upgradesEarned: levelsGained * UPGRADE_PER_LEVELUP,
    loot,
    actChanged: nextState.locationId !== state.locationId,
    nextLocationId: nextState.locationId,
  });

  return { nextState, events };
}

export function resolveHeroMiss(state, reason = 'timing') {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }
  const stats = computeHeroStats(state.hero);
  const miss = applyComboMiss(state);

  const nextState = {
    ...state,
    attack_combo: miss.nextCombo,
    combo_shield: miss.comboShield,
    shield_charge: miss.shieldCharge,
    hero: {
      ...state.hero,
      attack_cooldown: stats.attack_speed,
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

export function resolveHeroStrike(state, { timingTier, isCounter = false }) {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }

  if (!isCounter && timingTier === 'miss') {
    return resolveHeroMiss(state, 'timing');
  }

  const stats = computeHeroStats(state.hero);
  const ench = getEnchantment(state.hero.current_enchantment);
  const comboResult = applyComboHit(state);

  const tier = isCounter ? 'counter' : timingTier;
  const timingMult = tier === 'perfect'
    ? TIMING.PERFECT_DAMAGE_MULT
    : tier === 'counter'
      ? TIMING.COUNTER_DAMAGE_MULT
      : TIMING.GOOD_DAMAGE_MULT;

  const comboPct = getComboMultiplierPercent(comboResult.nextCombo);
  const bonusDmgMult = 1 + stats.bonus_damage / 100;
  const baseDamage = stats.attack * bonusDmgMult * (comboPct / 100) * timingMult;

  const effectiveCritChance = Math.min(
    100,
    stats.crit_chance + (tier === 'perfect' ? TIMING.PERFECT_CRIT_BONUS : 0),
  );
  const isCrit = Math.random() * 100 < effectiveCritChance;
  const finalDamage = Math.max(
    1,
    Math.floor(isCrit ? baseDamage * (1 + stats.crit_damage / 100) : baseDamage),
  );

  // Apply enchantment on-hit effects
  const enemy = {
    ...state.active_enemy,
    status: { ...(state.active_enemy.status || { slowed: 0 }) },
  };
  let appliedSlow = false;
  let appliedStun = false;

  if (ench.iceSlowMs > 0 && enemy.status.slowed < ench.iceSlowMs) {
    enemy.status.slowed = ench.iceSlowMs;
    enemy.attack_cooldown += ench.iceSlowMs;
    appliedSlow = true;
  }

  if (ench.stunChance > 0 && Math.random() * 100 < ench.stunChance) {
    enemy.attack_cooldown = enemy.attack_speed + enemy.status.slowed;
    appliedStun = true;
  }

  enemy.health = Math.max(0, enemy.health - finalDamage);

  let nextState = {
    ...state,
    attack_combo: comboResult.nextCombo,
    best_combo: comboResult.bestCombo,
    combo_shield: comboResult.comboShield,
    shield_charge: comboResult.shieldCharge,
    counter_available: isCounter ? false : state.counter_available,
    active_enemy: enemy,
    hero: {
      ...state.hero,
      // Counter attack is a free retaliation hit; timed attacks reset the cooldown bar
      attack_cooldown: isCounter ? state.hero.attack_cooldown : stats.attack_speed,
    },
  };

  const events = [
    {
      type: 'heroHit',
      tier,
      damage: finalDamage,
      isCrit,
      combo: comboResult.nextCombo,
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

export function resolveEnemyStrike(state) {
  if (!state.active_enemy || !state.hero.isInCombat) {
    return { nextState: state, events: [] };
  }

  const stats = computeHeroStats(state.hero);
  const enemy = state.active_enemy;
  const resetEnemyCooldown = enemy.attack_speed + (enemy.status?.slowed || 0);

  // Check hero evade
  if (Math.random() * 100 < stats.evade_chance) {
    const nextState = {
      ...state,
      counter_available: true,
      active_enemy: {
        ...enemy,
        attack_cooldown: resetEnemyCooldown,
      },
    };
    return {
      nextState,
      events: [{ type: 'heroEvaded' }],
    };
  }

  const isCrit = Math.random() * 100 < (enemy.crit_chance || 0);
  let rawDamage = Math.round(
    isCrit ? enemy.attack * (1 + (enemy.crit_damage || 0) / 100) : enemy.attack,
  );

  let reflected = 0;
  let updatedEnemy = {
    ...enemy,
    attack_cooldown: resetEnemyCooldown,
  };

  if (stats.reflect_damage > 0) {
    reflected = Math.ceil((rawDamage * stats.reflect_damage) / 100);
    rawDamage = Math.max(0, rawDamage - reflected);
    updatedEnemy = {
      ...updatedEnemy,
      health: Math.max(0, updatedEnemy.health - reflected),
    };
  }

  const finalDamage = Math.max(1, Math.round(rawDamage * (1 - stats.damage_reduction / 100)));
  const remainingHeroHp = Math.max(0, state.hero.health - finalDamage);

  let nextState = {
    ...state,
    counter_available: false,
    active_enemy: updatedEnemy,
    hero: {
      ...state.hero,
      health: remainingHeroHp,
    },
  };

  const events = [
    {
      type: 'enemyHit',
      damage: finalDamage,
      isCrit,
      reflected,
    },
  ];

  if (remainingHeroHp <= 0) {
    nextState = returnToCity(nextState);
    events.push({ type: 'heroDefeated' });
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
  return {
    ...state,
    hero: {
      ...updatedHero,
      // Reset attack cooldown when switching mid-combat so player doesn't lose combo
      attack_cooldown: stats.attack_speed,
    },
  };
}
