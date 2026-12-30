/* Declarative Run Modifiers, Mode rules, Challenge milestone constants, and Respec thresholds.
 * IMPORTANT: Precision Trial copy uses percentages only — never expose raw ms timings in modifier UI. */

export const RUN_MODES = Object.freeze({
  STORY: 'story',
  CHALLENGE: 'challenge',
  ASSISTED: 'assisted',
});

export const MODIFIER_STEP_MIN = -3;
export const MODIFIER_STEP_MAX = 3;
export const MODIFIER_STEP_PCT = 5;
export const MODIFIER_STEPS = Object.freeze([-3, -2, -1, 0, 1, 2, 3]);

export const MAX_RUN_HEAT = 12;
export const CHALLENGE_HEAT_MAX = 9;
export const CHALLENGE_COMBO_MILESTONES = Object.freeze([50, 100, 150]);
export const RESPEC_COMBO_THRESHOLD = 50;

export const DEFAULT_MODIFIERS = Object.freeze({
  enemyTempo: 0,
  enemyVitality: 0,
  precisionTrial: 0,
  enemyPower: 0,
});

export const ASSISTED_MODE_WARNING =
  'Assisted Mode Active: Legendaries, Perfect Legendary rerolls, Respec Points, and Challenge progress are disabled for this run.';

export const MODIFIER_DEFS = Object.freeze([
  Object.freeze({
    key: 'enemyTempo',
    label: 'Enemy Tempo',
    icon: '⚡',
    negativeLabel: 'Slower Attacks',
    positiveLabel: 'Attack Speed',
    formatEffect(step) {
      const pct = step * MODIFIER_STEP_PCT;
      if (pct === 0) return '0% Attack Speed';
      return `${pct > 0 ? '+' : ''}${pct}% Attack Speed`;
    },
  }),
  Object.freeze({
    key: 'enemyVitality',
    label: 'Enemy Vitality',
    icon: '❤️',
    negativeLabel: 'Lower Max HP',
    positiveLabel: 'Max HP',
    formatEffect(step) {
      const pct = step * MODIFIER_STEP_PCT;
      if (pct === 0) return '0% Max HP';
      return `${pct > 0 ? '+' : ''}${pct}% Max HP`;
    },
  }),
  Object.freeze({
    key: 'precisionTrial',
    label: 'Precision Trial',
    icon: '🎯',
    negativeLabel: 'Forgiving Timing',
    positiveLabel: 'Stricter Timing',
    formatEffect(step) {
      const pct = step * MODIFIER_STEP_PCT;
      if (pct < 0) return `${pct}% Forgiving Timing`;
      if (pct > 0) return `+${pct}% Stricter Timing`;
      return '0% Standard Timing';
    },
  }),
  Object.freeze({
    key: 'enemyPower',
    label: 'Enemy Power',
    icon: '💥',
    negativeLabel: 'Less Damage Taken',
    positiveLabel: 'Damage Taken',
    formatEffect(step) {
      const pct = step * MODIFIER_STEP_PCT;
      if (pct === 0) return '0% Damage Taken';
      return `${pct > 0 ? '+' : ''}${pct}% Damage Taken`;
    },
  }),
]);
