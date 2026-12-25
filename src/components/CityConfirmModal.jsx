/* Compact confirmation modal shown when tapping City during an active Act gauntlet.
 * Prevents accidental retreat while pausing the combat rAF loop. */
import PropTypes from 'prop-types';

export default function CityConfirmModal({
  show,
  actName,
  encounterStep,
  encounterTotal,
  combo,
  onContinue,
  onConfirmRetreat,
}) {
  if (!show) return null;

  return (
    <div className="rpg-modal-backdrop">
      <div
        className="rpg-modal city-confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Return to City confirmation"
      >
        <div className="rpg-modal-header city-confirm-header">
          <div>
            <span className="run-summary-kicker">Combat Paused</span>
            <h3 className="rpg-modal-title">🏰 Return to City?</h3>
          </div>
        </div>

        <div className="rpg-modal-body city-confirm-body">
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
            Returning to City restores 100% HP and unlocks free stat respec, but resets your current Act gauntlet progress, Combo streak, and 50-hit Combo Aegis.
          </p>
        </div>

        <div className="city-confirm-actions">
          <button
            type="button"
            className="rpg-btn rpg-btn-primary"
            onClick={onContinue}
          >
            Continue Run
          </button>
          <button
            type="button"
            className="rpg-btn rpg-btn-danger"
            onClick={onConfirmRetreat}
          >
            Return to City
          </button>
        </div>
      </div>
    </div>
  );
}

CityConfirmModal.propTypes = {
  show: PropTypes.bool.isRequired,
  actName: PropTypes.string.isRequired,
  encounterStep: PropTypes.number.isRequired,
  encounterTotal: PropTypes.number.isRequired,
  combo: PropTypes.number.isRequired,
  onContinue: PropTypes.func.isRequired,
  onConfirmRetreat: PropTypes.func.isRequired,
};
