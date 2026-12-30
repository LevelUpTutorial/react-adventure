/* Clean Hardcore Pause modal shown when tapping Pause during a Hardcore Act gauntlet.
 * Pauses the combat rAF loop, combat inputs, and adaptive music via declarative isPaused,
 * offering only Resume (mid-run City retreat is disabled in Hardcore). */
import PropTypes from 'prop-types';

export default function PauseModal({
  show,
  actName,
  encounterStep,
  encounterTotal,
  combo,
  onResume,
}) {
  if (!show) return null;

  return (
    <div className="rpg-modal-backdrop">
      <div
        className="rpg-modal pause-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Hardcore Combat Paused"
      >
        <div className="rpg-modal-header pause-modal-header">
          <div>
            <span className="run-summary-kicker">💀 Hardcore · Combat Paused</span>
            <h3 className="rpg-modal-title">⏸ Run Paused</h3>
          </div>
          <span className="run-mode-hud-pill is-hardcore">NO RETREAT</span>
        </div>

        <div className="rpg-modal-body pause-modal-body">
          <div className="city-confirm-context">
            <span>{actName}</span>
            <span className="city-confirm-pill">
              Encounter {encounterStep}/{encounterTotal}
            </span>
            {combo > 0 && (
              <span className="city-confirm-pill is-combo">{combo}x Combo</span>
            )}
          </div>
          <p className="city-confirm-note">
            Combat timers, inputs, and music are paused. Mid-run City retreat is disabled in Hardcore — defeat the Act Boss to return safely to City.
          </p>
        </div>

        <div className="pause-modal-actions">
          <button
            type="button"
            className="rpg-btn rpg-btn-primary"
            onClick={onResume}
          >
            ▶ Resume Combat
          </button>
        </div>
      </div>
    </div>
  );
}

PauseModal.propTypes = {
  show: PropTypes.bool.isRequired,
  actName: PropTypes.string.isRequired,
  encounterStep: PropTypes.number.isRequired,
  encounterTotal: PropTypes.number.isRequired,
  combo: PropTypes.number.isRequired,
  onResume: PropTypes.func.isRequired,
};
