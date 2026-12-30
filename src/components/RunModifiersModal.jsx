/* Bidirectional 7-step Run Modifiers modal (-15% to +15% in 5% steps).
 * Used both for launching a Challenge/Assisted run on a selected Act and for tweaking saved presets.
 * Never displays raw millisecond timings for Precision Trial — percentages only. */
import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  ASSISTED_MODE_WARNING,
  MAX_RUN_HEAT,
  MODIFIER_DEFS,
  MODIFIER_STEPS,
  MODIFIER_STEP_MAX,
  MODIFIER_STEP_MIN,
  MODIFIER_STEP_PCT,
} from '../data/modifiers.js';
import {
  createDefaultModifiers,
  evaluateRunModifiers,
  normalizeModifiers,
} from '../engine/modifiers.js';

export default function RunModifiersModal({
  show,
  act = null,
  initialModifiers = null,
  onSavePreset,
  onStartRun = null,
  onClose,
}) {
  const [draft, setDraft] = useState(() => normalizeModifiers(initialModifiers));
  const [justSaved, setJustSaved] = useState(false);
  const savedTimerRef = useRef(null);

  useEffect(() => {
    if (!show) {
      setJustSaved(false);
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
        savedTimerRef.current = null;
      }
      return undefined;
    }
    setDraft(normalizeModifiers(initialModifiers));
    setJustSaved(false);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
        savedTimerRef.current = null;
      }
    };
  }, [show, initialModifiers, onClose]);

  if (!show) return null;

  const evaluation = evaluateRunModifiers(draft);
  const isAllZero = evaluation.isStory;
  const isLaunchMode = Boolean(act && onStartRun);

  const updateStep = (key, nextVal) => {
    const clamped = Math.max(MODIFIER_STEP_MIN, Math.min(MODIFIER_STEP_MAX, Math.trunc(Number(nextVal) || 0)));
    setDraft((prev) => ({
      ...prev,
      [key]: clamped,
    }));
    setJustSaved(false);
  };

  const handleResetAll = () => {
    setDraft(createDefaultModifiers());
    setJustSaved(false);
  };

  const handleSavePreset = () => {
    onSavePreset(evaluation.modifiers);
    setJustSaved(true);
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = setTimeout(() => {
      savedTimerRef.current = null;
      setJustSaved(false);
    }, 1400);
  };

  const handleStartRun = () => {
    if (!isLaunchMode) return;
    onStartRun(act.id, evaluation.modifiers);
  };

  let modeBadgeText = 'Story Mode · 0%';
  let modeSubText = 'Standard balance · Full loot · Story & Combo eligible';
  let modeVariant = 'is-story';
  if (evaluation.isChallenge) {
    modeBadgeText = `Challenge Mode · 🔥 Heat ${evaluation.heat}/${MAX_RUN_HEAT}`;
    modeSubText = 'Full loot · Respec enabled · Heat & Combo eligible';
    modeVariant = 'is-challenge';
  } else if (evaluation.isAssisted) {
    modeBadgeText = 'Assisted Mode · 🔥 Heat 0';
    modeSubText = 'Any negative modifier disables Legendaries, Respec & Challenges';
    modeVariant = 'is-assisted';
  }

  return (
    <div className="rpg-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className={`rpg-modal modifiers-modal ${modeVariant}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="run-modifiers-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`rpg-modal-header modifiers-header ${modeVariant}`}>
          <div className="modifiers-heading">
            <h3 id="run-modifiers-title" className="rpg-modal-title">
              ⚙ Run Modifiers
            </h3>
            <span className="modifiers-sub">
              {act ? `Act ${act.actNumber}: ${act.shortName}` : 'Tune & Save Modifier Preset'}
            </span>
          </div>
          <button type="button" className="rpg-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="rpg-modal-body modifiers-body">
          {/* Live Mode & Heat Summary */}
          <div className={`modifiers-mode-strip ${modeVariant}`}>
            <strong className="modifiers-mode-badge">{modeBadgeText}</strong>
            <span className="modifiers-mode-note">{modeSubText}</span>
          </div>

          {/* 4 Bidirectional 7-Step Sliders */}
          <div className="modifiers-list">
            {MODIFIER_DEFS.map((def) => {
              const step = evaluation.modifiers[def.key] || 0;
              const stepTone = step < 0 ? 'is-neg' : (step > 0 ? 'is-pos' : 'is-zero');
              const heatContribution = step > 0 && !evaluation.isAssisted ? step : 0;

              return (
                <div key={def.key} className={`modifier-card ${stepTone}`}>
                  <div className="modifier-card-head">
                    <span className="modifier-name">
                      <span aria-hidden="true">{def.icon}</span> {def.label}
                    </span>
                    <div className="modifier-readout">
                      <span className={`modifier-effect-pill ${stepTone}`}>
                        {def.formatEffect(step)}
                      </span>
                      {step > 0 && (
                        <span
                          className={`modifier-heat-chip ${evaluation.isAssisted ? 'is-suppressed' : ''}`}
                          title={evaluation.isAssisted
                            ? 'Heat is forced to 0 in Assisted Mode'
                            : `Adds +${heatContribution} Heat`}
                        >
                          🔥 +{evaluation.isAssisted ? 0 : heatContribution}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="modifier-slider-row">
                    <button
                      type="button"
                      className="modifier-nudge-btn"
                      onClick={() => updateStep(def.key, step - 1)}
                      disabled={step <= MODIFIER_STEP_MIN}
                      aria-label={`Decrease ${def.label}`}
                    >
                      −
                    </button>

                    <input
                      type="range"
                      className={`modifier-range ${stepTone}`}
                      min={MODIFIER_STEP_MIN}
                      max={MODIFIER_STEP_MAX}
                      step={1}
                      value={step}
                      onChange={(e) => updateStep(def.key, Number(e.target.value))}
                      aria-label={def.label}
                      aria-valuetext={def.formatEffect(step)}
                    />

                    <button
                      type="button"
                      className="modifier-nudge-btn"
                      onClick={() => updateStep(def.key, step + 1)}
                      disabled={step >= MODIFIER_STEP_MAX}
                      aria-label={`Increase ${def.label}`}
                    >
                      +
                    </button>
                  </div>

                  <div className="modifier-ticks" role="group" aria-label={`${def.label} presets`}>
                    {MODIFIER_STEPS.map((tick) => {
                      const tickPct = tick * MODIFIER_STEP_PCT;
                      const label = tickPct > 0 ? `+${tickPct}%` : `${tickPct}%`;
                      const isActive = step === tick;
                      const tickTone = tick < 0 ? 'is-neg' : (tick > 0 ? 'is-pos' : 'is-zero');
                      return (
                        <button
                          key={tick}
                          type="button"
                          className={`modifier-tick-btn ${tickTone} ${isActive ? 'is-active' : ''}`}
                          onClick={() => updateStep(def.key, tick)}
                          aria-pressed={isActive}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Assisted Mode Amber Warning Banner directly above footer / Start Run */}
        {evaluation.isAssisted && (
          <div className="assisted-warning-banner" role="alert">
            <span className="assisted-warning-icon" aria-hidden="true">⚠</span>
            <span>{ASSISTED_MODE_WARNING}</span>
          </div>
        )}

        <div className="rpg-modal-footer modifiers-footer">
          <div className="modifiers-secondary-actions">
            <button
              type="button"
              className="rpg-btn rpg-btn-secondary modifiers-sub-btn"
              onClick={handleResetAll}
              disabled={isAllZero}
            >
              Reset All (0%)
            </button>
            <button
              type="button"
              className={`rpg-btn rpg-btn-secondary modifiers-sub-btn ${justSaved ? 'is-saved' : ''}`}
              onClick={handleSavePreset}
            >
              {justSaved ? '✓ Preset Saved' : 'Save Preset'}
            </button>
          </div>

          {isLaunchMode ? (
            <button
              type="button"
              className={`rpg-btn modifiers-start-btn ${evaluation.isChallenge ? 'is-challenge' : (evaluation.isAssisted ? 'is-assisted' : 'rpg-btn-primary')}`}
              onClick={handleStartRun}
            >
              Start Run
            </button>
          ) : (
            <button type="button" className="rpg-btn rpg-btn-primary" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

RunModifiersModal.propTypes = {
  show: PropTypes.bool.isRequired,
  act: PropTypes.shape({
    id: PropTypes.string.isRequired,
    actNumber: PropTypes.number.isRequired,
    shortName: PropTypes.string.isRequired,
  }),
  initialModifiers: PropTypes.object,
  onSavePreset: PropTypes.func.isRequired,
  onStartRun: PropTypes.func,
  onClose: PropTypes.func.isRequired,
};
