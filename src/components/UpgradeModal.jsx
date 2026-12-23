/* Touch-friendly Level Up stat upgrade modal (pick 1 of 3, 3 times per level). */
import PropTypes from 'prop-types';
import { UPGRADE_PER_LEVELUP } from '../data/constants.js';

export default function UpgradeModal({ show, level, remainingPicks, upgrades, onChoose }) {
  if (!show || !upgrades.length) return null;

  return (
    <div className="rpg-modal-backdrop">
      <div className="rpg-modal upgrade-modal" role="dialog" aria-modal="true" aria-label="Level Up">
        <div className="rpg-modal-header upgrade-header">
          <div>
            <span className="upgrade-kicker">LEVEL {level} REACHED</span>
            <h3 className="rpg-modal-title">Level Up!</h3>
          </div>
          <span className="upgrade-counter">
            {remainingPicks} pick{remainingPicks === 1 ? '' : 's'} left
          </span>
        </div>

        <div className="rpg-modal-body">
          <p className="upgrade-prompt">
            Choose an upgrade ({Math.min(remainingPicks, UPGRADE_PER_LEVELUP)}/{UPGRADE_PER_LEVELUP}):
          </p>
          <div className="upgrade-list">
            {upgrades.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className="upgrade-option-btn"
                onClick={() => onChoose(opt.key)}
              >
                <span className="upgrade-opt-name">{opt.shortLabel}</span>
                <span className="upgrade-opt-delta">{opt.delta}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

UpgradeModal.propTypes = {
  show: PropTypes.bool.isRequired,
  level: PropTypes.number.isRequired,
  remainingPicks: PropTypes.number.isRequired,
  upgrades: PropTypes.arrayOf(
    PropTypes.shape({
      key: PropTypes.string.isRequired,
      label: PropTypes.string.isRequired,
      shortLabel: PropTypes.string.isRequired,
      delta: PropTypes.string.isRequired,
    }),
  ).isRequired,
  onChoose: PropTypes.func.isRequired,
};
