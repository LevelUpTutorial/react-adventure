/* Compact Combo & 100-Hit Combo Shield HUD strip. */
import PropTypes from 'prop-types';
import { TIMING } from '../data/constants.js';
import { getComboMultiplierPercent } from '../engine/combat.js';

export default function ComboBanner({ combo, comboShield, shieldCharge }) {
  const multiplierPct = getComboMultiplierPercent(combo);
  const bonusPct = multiplierPct - 100;
  const chargePct = comboShield ? 100 : Math.min(100, (shieldCharge / TIMING.SHIELD_CHARGE_HITS) * 100);

  const heatTier = combo >= 50 ? 'blazing' : combo >= 20 ? 'hot' : combo >= 5 ? 'warm' : 'cool';

  return (
    <div className="combo-strip">
      <div className={`combo-pill heat-${heatTier}`}>
        <span className="combo-count">{combo}x</span>
        <span className="combo-label">
          {bonusPct > 0 ? `+${bonusPct}% DMG` : 'COMBO'}
        </span>
      </div>

      <div className={`shield-pill ${comboShield ? 'is-ready' : ''}`}>
        <span className="shield-icon" aria-hidden="true">🛡</span>
        {comboShield ? (
          <span className="shield-ready-text">SHIELD READY</span>
        ) : (
          <div className="shield-meter-wrap">
            <div className="shield-meter-head">
              <span>SHIELD</span>
              <span>{shieldCharge}/{TIMING.SHIELD_CHARGE_HITS}</span>
            </div>
            <div className="shield-meter-track">
              <div className="shield-meter-fill" style={{ width: `${chargePct}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

ComboBanner.propTypes = {
  combo: PropTypes.number.isRequired,
  comboShield: PropTypes.bool.isRequired,
  shieldCharge: PropTypes.number.isRequired,
};
