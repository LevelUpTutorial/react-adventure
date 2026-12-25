/* Compact Combo Escalation, Active Hero Shield Bar, & 50-Hit Combo Aegis HUD strip
 * with crisp milestone badge pops (15x / 25x / 50x) and Aegis lock/crack highlights. */
import { useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { TIMING } from '../data/constants.js';
import { getComboEscalation } from '../engine/combat.js';

function restartAnimation(el) {
  if (!el) return;
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

export default function ComboBanner({
  combo,
  comboShield,
  shieldCharge,
  heroShield,
  shieldMax,
  milestoneFx = null,
  aegisFx = null,
}) {
  const comboPillRef = useRef(null);
  const { tier, damageBonusPct } = getComboEscalation(combo);
  const safeShield = Math.round(Math.max(0, heroShield || 0));
  const safeShieldMax = Math.max(1, shieldMax || 100);
  const shieldPct = Math.min(100, (safeShield / safeShieldMax) * 100);
  const aegisThreshold = TIMING.SHIELD_CHARGE_HITS;
  const aegisPct = comboShield ? 100 : Math.min(100, (shieldCharge / aegisThreshold) * 100);

  const heatTier = combo >= 25 ? 'blazing' : combo >= 10 ? 'hot' : combo >= 5 ? 'warm' : 'cool';

  const milestoneId = milestoneFx?.id || 0;
  const aegisFxId = aegisFx?.id || 0;
  useLayoutEffect(() => {
    if (milestoneId || aegisFxId) {
      restartAnimation(comboPillRef.current);
    }
  }, [milestoneId, aegisFxId]);

  const milestoneClass = milestoneFx ? `combo-pop-m${milestoneFx.milestone}` : '';
  const aegisAnimClass = aegisFx ? `aegis-pill-${aegisFx.type}` : '';

  return (
    <div className="combo-strip">
      <div
        ref={comboPillRef}
        className={`combo-pill heat-${heatTier} ${comboShield ? 'has-aegis-ready' : ''} ${milestoneClass} ${aegisAnimClass}`}
      >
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
  milestoneFx: PropTypes.shape({
    id: PropTypes.number.isRequired,
    milestone: PropTypes.number.isRequired,
  }),
  aegisFx: PropTypes.shape({
    id: PropTypes.number.isRequired,
    type: PropTypes.string.isRequired,
  }),
};
