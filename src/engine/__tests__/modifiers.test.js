import { describe, it, expect } from 'vitest';
import {
  ASSISTED_MODE_WARNING,
  CHALLENGE_COMBO_MILESTONES,
  CHALLENGE_HEAT_MAX,
  MAX_RUN_HEAT,
  MODIFIER_DEFS,
  MODIFIER_STEPS,
  RUN_MODES,
} from '@/data/modifiers.js';
import {
  clampModifierStep,
  createDefaultModifiers,
  createInitialChallenges,
  evaluateRunModifiers,
  getActChallenge,
  getChallengeTotals,
  getEnemyPowerDamageMult,
  getEnemyTempoSpeedMult,
  getEnemyVitalityMult,
  getPrecisionWindowMult,
  getRunHeat,
  getRunMode,
  isAssistedRun,
  normalizeChallenges,
  normalizeModifiers,
  recordActClearChallenge,
  recordValidComboChallenge,
} from '@/engine/modifiers.js';

describe('Run Modifiers evaluation & scaling', () => {
  it('classifies Story (all 0), Challenge (positive sum 1-12), and Assisted (any negative -> heat 0)', () => {
    const story = evaluateRunModifiers(createDefaultModifiers());
    expect(story).toEqual({
      modifiers: { enemyTempo: 0, enemyVitality: 0, precisionTrial: 0, enemyPower: 0 },
      mode: RUN_MODES.STORY,
      heat: 0,
      isStory: true,
      isChallenge: false,
      isAssisted: false,
    });

    const challenge = evaluateRunModifiers({
      enemyTempo: 2,
      enemyVitality: 1,
      precisionTrial: 3,
      enemyPower: 3,
    });
    expect(challenge.mode).toBe(RUN_MODES.CHALLENGE);
    expect(challenge.heat).toBe(9);
    expect(challenge.isChallenge).toBe(true);
    expect(challenge.isAssisted).toBe(false);

    const maxHeat = evaluateRunModifiers({
      enemyTempo: 3,
      enemyVitality: 3,
      precisionTrial: 3,
      enemyPower: 3,
    });
    expect(maxHeat.mode).toBe(RUN_MODES.CHALLENGE);
    expect(maxHeat.heat).toBe(MAX_RUN_HEAT);
    expect(maxHeat.heat).toBe(12);

    // Any negative modifier forces Assisted Mode and heat = 0 even when other modifiers are +3
    const mixedAssisted = evaluateRunModifiers({
      enemyTempo: 3,
      enemyVitality: 3,
      precisionTrial: -1,
      enemyPower: 3,
    });
    expect(mixedAssisted.mode).toBe(RUN_MODES.ASSISTED);
    expect(mixedAssisted.heat).toBe(0);
    expect(mixedAssisted.isAssisted).toBe(true);
    expect(mixedAssisted.isChallenge).toBe(false);
    expect(mixedAssisted.isStory).toBe(false);
  });

  it('clamps out-of-range, fractional, and invalid modifier values safely to integer steps -3..+3', () => {
    expect(clampModifierStep(99)).toBe(3);
    expect(clampModifierStep(-99)).toBe(-3);
    expect(clampModifierStep(2.9)).toBe(2);
    expect(clampModifierStep(-2.9)).toBe(-2);
    expect(clampModifierStep(Number.NaN)).toBe(0);
    expect(clampModifierStep(undefined)).toBe(0);

    expect(normalizeModifiers(null)).toEqual(createDefaultModifiers());
    expect(normalizeModifiers({ enemyTempo: 5, enemyPower: -8, precisionTrial: 'bad' })).toEqual({
      enemyTempo: 3,
      enemyVitality: 0,
      precisionTrial: 0,
      enemyPower: -3,
    });
  });

  it('computes exact percentage multipliers for Tempo, Vitality, Precision Trial, and Power', () => {
    expect(getEnemyTempoSpeedMult({ enemyTempo: -3 })).toBe(0.85);
    expect(getEnemyTempoSpeedMult({ enemyTempo: 0 })).toBe(1);
    expect(getEnemyTempoSpeedMult({ enemyTempo: 3 })).toBe(1.15);

    expect(getEnemyVitalityMult({ enemyVitality: -2 })).toBe(0.9);
    expect(getEnemyVitalityMult({ enemyVitality: 0 })).toBe(1);
    expect(getEnemyVitalityMult({ enemyVitality: 3 })).toBe(1.15);

    // Precision Trial: negative steps are Forgiving (+5%/+10%/+15% wider), positive are Stricter (-5%/-10%/-15% narrower)
    expect(getPrecisionWindowMult({ precisionTrial: -3 })).toBe(1.15);
    expect(getPrecisionWindowMult({ precisionTrial: -1 })).toBe(1.05);
    expect(getPrecisionWindowMult({ precisionTrial: 0 })).toBe(1);
    expect(getPrecisionWindowMult({ precisionTrial: 1 })).toBe(0.95);
    expect(getPrecisionWindowMult({ precisionTrial: 3 })).toBe(0.85);

    expect(getEnemyPowerDamageMult({ enemyPower: -3 })).toBe(0.85);
    expect(getEnemyPowerDamageMult({ enemyPower: 0 })).toBe(1);
    expect(getEnemyPowerDamageMult({ enemyPower: 3 })).toBe(1.15);
  });

  it('never displays raw ms values in any modifier UI labels (Precision Trial uses percentages only)', () => {
    expect(MODIFIER_DEFS).toHaveLength(4);
    expect(ASSISTED_MODE_WARNING).toContain('Assisted Mode Active');

    for (const def of MODIFIER_DEFS) {
      for (const step of MODIFIER_STEPS) {
        const text = def.formatEffect(step);
        expect(text).toContain('%');
        expect(text.toLowerCase()).not.toMatch(/\b\d+\s*ms\b/);
        expect(text.toLowerCase()).not.toContain('ms');
      }
    }

    const precisionDef = MODIFIER_DEFS.find((d) => d.key === 'precisionTrial');
    expect(precisionDef.formatEffect(-3)).toBe('-15% Forgiving Timing');
    expect(precisionDef.formatEffect(-1)).toBe('-5% Forgiving Timing');
    expect(precisionDef.formatEffect(0)).toBe('0% Standard Timing');
    expect(precisionDef.formatEffect(1)).toBe('+5% Stricter Timing');
    expect(precisionDef.formatEffect(3)).toBe('+15% Stricter Timing');
  });

  it('resolves run mode, heat, and Assisted flag reliably from state.activeRun', () => {
    expect(getRunMode({})).toBe(RUN_MODES.STORY);
    expect(getRunHeat({})).toBe(0);
    expect(isAssistedRun({})).toBe(false);

    const challengeState = {
      activeRun: {
        mode: RUN_MODES.CHALLENGE,
        heat: 5,
        modifiers: { enemyTempo: 2, enemyVitality: 3, precisionTrial: 0, enemyPower: 0 },
      },
    };
    expect(getRunMode(challengeState)).toBe(RUN_MODES.CHALLENGE);
    expect(getRunHeat(challengeState)).toBe(5);
    expect(isAssistedRun(challengeState)).toBe(false);

    const assistedState = {
      activeRun: {
        mode: RUN_MODES.ASSISTED,
        heat: 0,
        modifiers: { enemyTempo: 3, enemyVitality: 0, precisionTrial: 0, enemyPower: -1 },
      },
    };
    expect(getRunMode(assistedState)).toBe(RUN_MODES.ASSISTED);
    expect(getRunHeat(assistedState)).toBe(0);
    expect(isAssistedRun(assistedState)).toBe(true);
  });
});

describe('Trial Master Challenge rules & migration', () => {
  it('migrates legacy cleared acts from acts_progression without overwriting explicit false entries', () => {
    const migrated = normalizeChallenges(undefined, 4); // Acts 1, 2, 3 cleared
    expect(migrated.bestComboValid).toBe(0);
    expect(migrated.acts.act1).toEqual({ storyCleared: true, maxHeatCleared: 0 });
    expect(migrated.acts.act2).toEqual({ storyCleared: true, maxHeatCleared: 0 });
    expect(migrated.acts.act3).toEqual({ storyCleared: true, maxHeatCleared: 0 });
    expect(migrated.acts.act4).toEqual({ storyCleared: false, maxHeatCleared: 0 });
    expect(migrated.acts.act8).toEqual({ storyCleared: false, maxHeatCleared: 0 });

    // Preserve explicit storyCleared: false (e.g., cleared in Assisted Mode) even if acts_progression > 1
    const assistedSave = normalizeChallenges(
      {
        bestComboValid: 42,
        acts: {
          act1: { storyCleared: false, maxHeatCleared: 0 },
        },
      },
      2,
    );
    expect(assistedSave.bestComboValid).toBe(42);
    expect(assistedSave.acts.act1).toEqual({ storyCleared: false, maxHeatCleared: 0 });
  });

  it('enforces Story vs Heat auto-clear (capped at 9) and blocks Assisted clears', () => {
    let challenges = createInitialChallenges(1);

    // Clearing at Heat 5 updates maxHeatCleared = 5, does NOT retroactively mark storyCleared
    challenges = recordActClearChallenge(challenges, 'act1', { mode: RUN_MODES.CHALLENGE, heat: 5 }, 1);
    expect(getActChallenge(challenges, 'act1')).toEqual({ storyCleared: false, maxHeatCleared: 5 });

    // Lower Heat 3 never lowers maxHeatCleared
    challenges = recordActClearChallenge(challenges, 'act1', { mode: RUN_MODES.CHALLENGE, heat: 3 }, 1);
    expect(getActChallenge(challenges, 'act1')).toEqual({ storyCleared: false, maxHeatCleared: 5 });

    // Heat 12 clamps cleanly to CHALLENGE_HEAT_MAX (9)
    challenges = recordActClearChallenge(challenges, 'act1', { mode: RUN_MODES.CHALLENGE, heat: 12 }, 1);
    expect(getActChallenge(challenges, 'act1')).toEqual({
      storyCleared: false,
      maxHeatCleared: CHALLENGE_HEAT_MAX,
    });

    // Assisted clear does not update Story or Heat
    challenges = recordActClearChallenge(challenges, 'act2', { mode: RUN_MODES.ASSISTED, heat: 0 }, 1);
    expect(getActChallenge(challenges, 'act2')).toEqual({ storyCleared: false, maxHeatCleared: 0 });

    // Strict Story clear marks storyCleared = true while preserving Heat
    challenges = recordActClearChallenge(challenges, 'act1', { mode: RUN_MODES.STORY, heat: 0 }, 1);
    expect(getActChallenge(challenges, 'act1')).toEqual({ storyCleared: true, maxHeatCleared: 9 });
  });

  it('tracks valid Combo milestones (50/100/150) and computes total challenge completion out of 83', () => {
    expect(CHALLENGE_COMBO_MILESTONES).toEqual([50, 100, 150]);

    let challenges = createInitialChallenges(1);
    expect(getChallengeTotals(challenges)).toEqual({
      completed: 0,
      total: 83,
      comboCompleted: 0,
      comboTotal: 3,
      storyCompleted: 0,
      storyTotal: 8,
      heatCompleted: 0,
      heatTotal: 72,
    });

    challenges = recordValidComboChallenge(challenges, 105);
    challenges = recordActClearChallenge(challenges, 'act1', { mode: RUN_MODES.STORY, heat: 0 });
    challenges = recordActClearChallenge(challenges, 'act1', { mode: RUN_MODES.CHALLENGE, heat: 4 });

    expect(getChallengeTotals(challenges)).toEqual({
      completed: 2 + 1 + 4,
      total: 83,
      comboCompleted: 2,
      comboTotal: 3,
      storyCompleted: 1,
      storyTotal: 8,
      heatCompleted: 4,
      heatTotal: 72,
    });
  });
});
