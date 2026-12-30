/* Trial Master Challenges Dialog:
 * - Top Row: 3 Combo Milestone cards (50x / 100x / 150x) from challenges.bestComboValid.
 * - Act Mastery List: 8 compact rows (Acts 1–8) with Story checkmark & segmented Heat (0–9) track. */
import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { ACTS } from '../data/locations.js';
import { CHALLENGE_COMBO_MILESTONES, CHALLENGE_HEAT_MAX } from '../data/modifiers.js';
import {
  getActChallenge,
  getChallengeTotals,
  normalizeChallenges,
} from '../engine/modifiers.js';

const HEAT_SEGMENTS = Array.from({ length: CHALLENGE_HEAT_MAX }, (_, idx) => idx + 1);

export default function TrialMasterModal({
  show,
  challenges,
  actsProgression = 1,
  onClose,
}) {
  useEffect(() => {
    if (!show) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, onClose]);

  if (!show) return null;

  const normalized = normalizeChallenges(challenges, actsProgression);
  const totals = getChallengeTotals(normalized, actsProgression);
  const bestComboValid = normalized.bestComboValid;

  return (
    <div className="rpg-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="rpg-modal trial-master-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trial-master-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-modal-header trial-master-header">
          <div>
            <h3 id="trial-master-title" className="rpg-modal-title">
              🏆 Trial Master
            </h3>
            <span className="trial-master-sub">
              {totals.completed} / {totals.total} Completed · Story &amp; Challenge Runs Only
            </span>
          </div>
          <button type="button" className="rpg-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="rpg-modal-body trial-master-body">
          {/* Combo Milestones (Top Row — 3 Cards) */}
          <section className="trial-section" aria-label="Combo Milestones">
            <div className="trial-section-head">
              <span className="trial-section-title">Combo Milestones</span>
              <span className="trial-section-meta">Best Valid: {bestComboValid}x</span>
            </div>
            <div className="trial-combo-grid">
              {CHALLENGE_COMBO_MILESTONES.map((target) => {
                const isDone = bestComboValid >= target;
                const progress = Math.min(target, bestComboValid);
                const pct = Math.min(100, Math.round((progress / target) * 100));
                return (
                  <div
                    key={target}
                    className={`trial-combo-card ${isDone ? 'is-complete' : ''}`}
                  >
                    <span className="trial-combo-target">{target}x Combo</span>
                    <span className={`trial-combo-status ${isDone ? 'is-complete' : ''}`}>
                      {isDone ? '✓ Cleared' : `${progress} / ${target}`}
                    </span>
                    <div className="trial-combo-bar" aria-hidden="true">
                      <div className="trial-combo-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Act Mastery List (8 Compact Rows — Acts 1–8) */}
          <section className="trial-section" aria-label="Act Mastery">
            <div className="trial-section-head">
              <span className="trial-section-title">Act Mastery (Acts 1–8)</span>
              <span className="trial-section-meta">
                Story {totals.storyCompleted}/{totals.storyTotal} · Heat {totals.heatCompleted}/{totals.heatTotal}
              </span>
            </div>

            <div className="trial-acts-list">
              {ACTS.map((act) => {
                const record = getActChallenge(normalized, act.id);
                const unlocked = actsProgression >= act.actNumber;
                return (
                  <div
                    key={act.id}
                    className={`trial-act-row ${unlocked ? '' : 'is-locked'}`}
                  >
                    <div className="trial-act-top">
                      <div className="trial-act-name">
                        <span className="trial-act-num">Act {act.actNumber}</span>
                        <span className="trial-act-title">{act.shortName}</span>
                      </div>
                      <div className="trial-act-badges">
                        <span
                          className={`trial-story-badge ${record.storyCleared ? 'is-cleared' : ''}`}
                          title={record.storyCleared
                            ? 'Cleared strictly in Story Mode (0% modifiers)'
                            : 'Clear this Act with all modifiers at 0% to earn'}
                        >
                          {record.storyCleared ? '✓ Story' : '○ Story'}
                        </span>
                        <span
                          className={`trial-heat-count ${record.maxHeatCleared > 0 ? 'has-heat' : ''}`}
                        >
                          🔥 {record.maxHeatCleared} / {CHALLENGE_HEAT_MAX}
                        </span>
                      </div>
                    </div>

                    <div
                      className="trial-heat-track"
                      aria-label={`Act ${act.actNumber} Heat progress ${record.maxHeatCleared} of ${CHALLENGE_HEAT_MAX}`}
                    >
                      {HEAT_SEGMENTS.map((tier) => (
                        <span
                          key={tier}
                          className={`trial-heat-seg ${tier <= record.maxHeatCleared ? 'is-filled' : ''}`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="rpg-modal-footer">
          <button type="button" className="rpg-btn rpg-btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

TrialMasterModal.propTypes = {
  show: PropTypes.bool.isRequired,
  challenges: PropTypes.object,
  actsProgression: PropTypes.number,
  onClose: PropTypes.func.isRequired,
};
