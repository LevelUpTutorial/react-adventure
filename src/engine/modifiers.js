/* Pure Run Modifier evaluation, scaling math, and Trial Master challenge tracking. */
import { ACTS } from '../data/locations.js';
import {
  CHALLENGE_COMBO_MILESTONES,
  CHALLENGE_HEAT_MAX,
  DEFAULT_MODIFIERS,
  MAX_RUN_HEAT,
  MODIFIER_STEP_MAX,
  MODIFIER_STEP_MIN,
  MODIFIER_STEP_PCT,
  RUN_MODES,
} from '../data/modifiers.js';

export function createDefaultModifiers() {
  return {
    enemyTempo: DEFAULT_MODIFIERS.enemyTempo,
    enemyVitality: DEFAULT_MODIFIERS.enemyVitality,
    precisionTrial: DEFAULT_MODIFIERS.precisionTrial,
    enemyPower: DEFAULT_MODIFIERS.enemyPower,
  };
}

export function clampModifierStep(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(MODIFIER_STEP_MIN, Math.min(MODIFIER_STEP_MAX, Math.trunc(num)));
}

export function normalizeModifiers(raw) {
  if (!raw || typeof raw !== 'object') {
    return createDefaultModifiers();
  }
  return {
    enemyTempo: clampModifierStep(raw.enemyTempo),
    enemyVitality: clampModifierStep(raw.enemyVitality),
    precisionTrial: clampModifierStep(raw.precisionTrial),
    enemyPower: clampModifierStep(raw.enemyPower),
  };
}

/* Evaluates 4 modifier steps into Story / Challenge / Assisted mode and Heat (0-12).
 * - Any step < 0 -> Assisted Mode, Heat forced to 0 (even if other steps > 0).
 * - All steps === 0 -> Story Mode, Heat = 0.
 * - All steps >= 0 and at least one > 0 -> Challenge Mode, Heat = sum of positive steps (1-12). */
export function evaluateRunModifiers(rawModifiers) {
  const modifiers = normalizeModifiers(rawModifiers);
  const steps = [
    modifiers.enemyTempo,
    modifiers.enemyVitality,
    modifiers.precisionTrial,
    modifiers.enemyPower,
  ];
  const hasNegative = steps.some((step) => step < 0);
  const positiveSum = steps.reduce((sum, step) => sum + (step > 0 ? step : 0), 0);

  if (hasNegative) {
    return {
      modifiers,
      mode: RUN_MODES.ASSISTED,
      heat: 0,
      isStory: false,
      isChallenge: false,
      isAssisted: true,
    };
  }

  if (positiveSum > 0) {
    return {
      modifiers,
      mode: RUN_MODES.CHALLENGE,
      heat: Math.min(MAX_RUN_HEAT, positiveSum),
      isStory: false,
      isChallenge: true,
      isAssisted: false,
    };
  }

  return {
    modifiers,
    mode: RUN_MODES.STORY,
    heat: 0,
    isStory: true,
    isChallenge: false,
    isAssisted: false,
  };
}

export function getActiveRunModifiers(state) {
  return normalizeModifiers(state?.activeRun?.modifiers);
}

export function getRunMode(state) {
  const run = state?.activeRun;
  if (!run) return RUN_MODES.STORY;
  if (run.modifiers) {
    return evaluateRunModifiers(run.modifiers).mode;
  }
  if (run.mode === RUN_MODES.ASSISTED || run.mode === RUN_MODES.CHALLENGE || run.mode === RUN_MODES.STORY) {
    return run.mode;
  }
  return RUN_MODES.STORY;
}

export function getRunHeat(state) {
  const run = state?.activeRun;
  if (!run) return 0;
  if (run.modifiers) {
    return evaluateRunModifiers(run.modifiers).heat;
  }
  if (run.mode === RUN_MODES.ASSISTED || run.mode === RUN_MODES.STORY) return 0;
  const rawHeat = Number(run.heat);
  if (!Number.isFinite(rawHeat)) return 0;
  return Math.max(0, Math.min(MAX_RUN_HEAT, Math.floor(rawHeat)));
}

export function isAssistedRun(state) {
  return getRunMode(state) === RUN_MODES.ASSISTED;
}

/* Enemy Tempo: +5%/+10%/+15% Attack Speed -> enemy attacks faster (shorter cooldown = base / speedMult). */
export function getEnemyTempoSpeedMult(modifiers) {
  const step = clampModifierStep(modifiers?.enemyTempo);
  return Math.round((1 + (step * MODIFIER_STEP_PCT) / 100) * 100) / 100;
}

/* Enemy Vitality: -15%..+15% Max HP multiplier. */
export function getEnemyVitalityMult(modifiers) {
  const step = clampModifierStep(modifiers?.enemyVitality);
  return Math.round((1 + (step * MODIFIER_STEP_PCT) / 100) * 100) / 100;
}

/* Precision Trial:
 * - Positive (+5%/+10%/+15% Stricter): scales Good & Perfect windows by -5%/-10%/-15% (0.95/0.90/0.85).
 * - Negative (-5%/-10%/-15% Forgiving): scales Good & Perfect windows by +5%/+10%/+15% (1.05/1.10/1.15). */
export function getPrecisionWindowMult(modifiers) {
  const step = clampModifierStep(modifiers?.precisionTrial);
  return Math.round((1 - (step * MODIFIER_STEP_PCT) / 100) * 100) / 100;
}

/* Enemy Power: -15%..+15% incoming Damage Taken by the hero (does not alter Hero Max HP). */
export function getEnemyPowerDamageMult(modifiers) {
  const step = clampModifierStep(modifiers?.enemyPower);
  return Math.round((1 + (step * MODIFIER_STEP_PCT) / 100) * 100) / 100;
}

function normalizeActKey(actIdOrNumber) {
  if (typeof actIdOrNumber === 'number' && Number.isInteger(actIdOrNumber)) {
    return `act${actIdOrNumber}`;
  }
  const str = String(actIdOrNumber || '');
  if (/^act\d+$/i.test(str)) return str.toLowerCase();
  if (/^\d+$/.test(str)) return `act${str}`;
  return str;
}

export function createInitialChallenges(actsProgression = 1) {
  const prog = Math.max(1, Math.floor(Number(actsProgression) || 1));
  const acts = {};
  for (const act of ACTS) {
    acts[act.id] = {
      storyCleared: prog > act.actNumber,
      maxHeatCleared: 0,
    };
  }
  return {
    bestComboValid: 0,
    acts,
  };
}

/* Migrates missing or partial challenge data safely without wiping existing saves.
 * Existing cleared acts (acts_progression > actNumber) are migrated to storyCleared: true, maxHeatCleared: 0
 * ONLY when no explicit act challenge record exists yet. */
export function normalizeChallenges(rawChallenges, actsProgression = 1) {
  const prog = Math.max(1, Math.floor(Number(actsProgression) || 1));
  const rawActs = rawChallenges?.acts && typeof rawChallenges.acts === 'object'
    ? rawChallenges.acts
    : null;

  const rawBestCombo = Number(rawChallenges?.bestComboValid);
  const bestComboValid = Number.isFinite(rawBestCombo) ? Math.max(0, Math.floor(rawBestCombo)) : 0;

  const acts = {};
  for (const act of ACTS) {
    const existing = rawActs?.[act.id] ?? rawActs?.[String(act.actNumber)] ?? rawActs?.[act.actNumber];
    if (existing && typeof existing === 'object') {
      const rawHeat = Number(existing.maxHeatCleared);
      const maxHeatCleared = Number.isFinite(rawHeat)
        ? Math.max(0, Math.min(CHALLENGE_HEAT_MAX, Math.floor(rawHeat)))
        : 0;
      acts[act.id] = {
        storyCleared: Boolean(existing.storyCleared),
        maxHeatCleared,
      };
    } else {
      acts[act.id] = {
        storyCleared: prog > act.actNumber,
        maxHeatCleared: 0,
      };
    }
  }

  return {
    bestComboValid,
    acts,
  };
}

export function getActChallenge(challenges, actIdOrNumber) {
  const key = normalizeActKey(actIdOrNumber);
  const entry = challenges?.acts?.[key];
  if (!entry) {
    return { storyCleared: false, maxHeatCleared: 0 };
  }
  return {
    storyCleared: Boolean(entry.storyCleared),
    maxHeatCleared: Math.max(0, Math.min(CHALLENGE_HEAT_MAX, Math.floor(Number(entry.maxHeatCleared) || 0))),
  };
}

export function recordValidComboChallenge(challenges, combo, actsProgression = 1) {
  const normalized = normalizeChallenges(challenges, actsProgression);
  const nextBest = Math.max(normalized.bestComboValid, Math.max(0, Math.floor(Number(combo) || 0)));
  if (nextBest === normalized.bestComboValid && challenges?.acts) {
    return challenges;
  }
  return {
    ...normalized,
    bestComboValid: nextBest,
  };
}

/* Records Act clear progress for Trial Master:
 * - Assisted Mode: blocked completely.
 * - Story Mode (all modifiers 0%): marks storyCleared = true.
 * - Challenge Mode (Heat > 0): updates maxHeatCleared = max(prev, min(N, 9)); NEVER retroactively marks storyCleared. */
export function recordActClearChallenge(
  challenges,
  actId,
  { mode = RUN_MODES.STORY, heat = 0 } = {},
  actsProgression = 1,
) {
  const normalized = normalizeChallenges(challenges, actsProgression);
  if (mode === RUN_MODES.ASSISTED) {
    return normalized;
  }
  const key = normalizeActKey(actId);
  if (!normalized.acts[key]) {
    return normalized;
  }

  const prev = normalized.acts[key];
  let nextStoryCleared = prev.storyCleared;
  let nextMaxHeat = prev.maxHeatCleared;

  if (mode === RUN_MODES.STORY) {
    nextStoryCleared = true;
  } else if (mode === RUN_MODES.CHALLENGE) {
    const clampedHeat = Math.max(0, Math.min(CHALLENGE_HEAT_MAX, Math.floor(Number(heat) || 0)));
    nextMaxHeat = Math.max(prev.maxHeatCleared, clampedHeat);
  }

  return {
    ...normalized,
    acts: {
      ...normalized.acts,
      [key]: {
        storyCleared: nextStoryCleared,
        maxHeatCleared: nextMaxHeat,
      },
    },
  };
}

export function getChallengeTotals(challenges, actsProgression = 1) {
  const normalized = normalizeChallenges(challenges, actsProgression);
  const comboTotal = CHALLENGE_COMBO_MILESTONES.length;
  const comboCompleted = CHALLENGE_COMBO_MILESTONES.filter(
    (target) => normalized.bestComboValid >= target,
  ).length;

  const storyTotal = ACTS.length;
  const heatTotal = ACTS.length * CHALLENGE_HEAT_MAX;
  let storyCompleted = 0;
  let heatCompleted = 0;

  for (const act of ACTS) {
    const entry = normalized.acts[act.id] || { storyCleared: false, maxHeatCleared: 0 };
    if (entry.storyCleared) storyCompleted += 1;
    heatCompleted += Math.max(0, Math.min(CHALLENGE_HEAT_MAX, entry.maxHeatCleared || 0));
  }

  return {
    completed: comboCompleted + storyCompleted + heatCompleted,
    total: comboTotal + storyTotal + heatTotal,
    comboCompleted,
    comboTotal,
    storyCompleted,
    storyTotal,
    heatCompleted,
    heatTotal,
  };
}
