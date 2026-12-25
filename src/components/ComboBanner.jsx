/* Compact Combo Escalation, Active Hero Shield Bar, & 50-Hit Combo Aegis HUD strip. */
import PropTypes from 'prop-types';
import { TIMING } from '../data/constants.js';
import { getComboEscalation } from '../engine/combat.js';

export default function ComboBanner({
  combo,
  comboShield,
  shieldCharge,
  heroShield,
  shieldMax,
}) {
  const { tier, damageBonusPct } = getComboEscalation(combo);
  const safeShield = Math.round(Math.max(0, heroShield || 0));
  const safeShieldMax = Math.max(1, shieldMax || 100);
  const shieldPct = Math.min(100, (safeShield / safeShieldMax) * 100);
  const aegisThreshold = TIMING.SHIELD_CHARGE_HITS;
  const aegisPct = comboShield ? 100 : Math.min(100, (shieldCharge / aegisThreshold) * 100);

  const heatTier = combo >= 25 ? 'blazing' : combo >= 10 ? 'hot' : combo >= 5 ? 'warm' : 'cool';

  return (
    <div className="combo-strip">
      <div className={`combo-pill heat-${heatTier}`}>
        <span className="combo-count">{combo}x</span>
        <div className="combo-meta">
          <span className="combo-label">
            {damageBonusPct > 0 ? `+${damageBonusPct}% DMG` : 'COMBO'}
          </span>
          <span className="combo-tier-sub">
            {comboShield
              ? '🛡 AEGIS READY'
              : tier > 0
                ? `TIER ${tier} · AEGIS ${shieldCharge}/${aegisThreshold}`
                : `${combo % 5}/5 TIER · ${shieldCharge}/${aegisThreshold}`}
          </span>
          <div className="aegis-mini-track" aria-hidden="true">
            <div
              className={`aegis-mini-fill ${comboShield ? 'is-ready' : ''}`}
              style={{ width: `${aegisPct}%` }}
            />
          </div>
        </div>
      </div>

      <div className={`shield-pill ${safeShield > 0 ? 'has-shield' : ''} ${safeShield >= safeShieldMax ? 'is-ready' : ''}`}>
        <span className="shield-icon" aria-hidden="true">🛡</span>
        <div className="shield-meter-wrap">
          <div className="shield-meter-head">
            <span>SHIELD</span>
            <span>{safeShield}/{safeShieldMax}</span>
          </div>
          <div className="shield-meter-track">
            <div className="shield-meter-fill" style={{ width: `${shieldPct}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

ComboBanner.propTypes = {
  combo: PropTypes.number.isRequired,
  comboShield: PropTypes.bool.isRequired,
  shieldCharge: PropTypes.number.isRequired,
  heroShield: PropTypes.number,
  shieldMax: PropTypes.number,
};
