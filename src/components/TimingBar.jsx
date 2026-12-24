/* 60/120fps requestAnimationFrame-driven Hero Timing Bar.
 * Supports dynamic shifting Gold/Green sweet spots, Female Duelist Double-Beat bonus
 * mini-sweet-spot, Disruptor Caster shrink/reverse hexes, Male Vanguard Hold-to-Charge,
 * and Parry state sync. */
import { useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { TIMING } from '../data/constants.js';
import { getTimingWindows } from '../engine/combat.js';

export default function TimingBar({
  heroCooldownRef,
  attackSpeed,
  timingCenter,
  isFollowup,
  disruptionType,
  speedMultiplier,
  isActive,
  onZoneChange,
  chargeStartRef,
  onChargeUpdate,
  enemyCooldownRef,
  parryWindowMs,
  parryLockoutRef,
  onParryStateChange,
}) {
  const fillRef = useRef(null);
  const cursorRef = useRef(null);
  const trackRef = useRef(null);
  const labelRef = useRef(null);
  const lastZoneRef = useRef('idle');
  const lastParryRef = useRef('idle');
  const wasChargingRef = useRef(false);

  const isReversed = disruptionType === 'reverse';

  const windows = useMemo(
    () => getTimingWindows(attackSpeed, timingCenter, { isFollowup, disruptionType }),
    [attackSpeed, disruptionType, isFollowup, timingCenter],
  );

  const rawGoodLeftPct = attackSpeed > 0 ? (windows.goodMin / attackSpeed) * 100 : 0;
  const goodWidthPct = attackSpeed > 0 ? ((windows.goodMax - windows.goodMin) / attackSpeed) * 100 : 0;
  const rawPerfectLeftPct = attackSpeed > 0 ? (windows.perfectMin / attackSpeed) * 100 : 0;
  const perfectWidthPct = attackSpeed > 0 ? ((windows.perfectMax - windows.perfectMin) / attackSpeed) * 100 : 0;

  // Mirror zone visual coordinates when Disruptor Caster reverses cursor direction (Left -> Right)
  const goodLeftPct = isReversed ? Math.max(0, 100 - rawGoodLeftPct - goodWidthPct) : rawGoodLeftPct;
  const perfectLeftPct = isReversed ? Math.max(0, 100 - rawPerfectLeftPct - perfectWidthPct) : rawPerfectLeftPct;

  useEffect(() => {
    let rafId = null;

    const update = (now) => {
      const cd = Math.max(0, Math.min(heroCooldownRef.current || 0, attackSpeed));
      const rawPct = attackSpeed > 0 ? (cd / attackSpeed) * 100 : 0;
      const cursorPct = isReversed ? 100 - rawPct : rawPct;

      if (fillRef.current) {
        fillRef.current.style.transformOrigin = isReversed ? 'right center' : 'left center';
        fillRef.current.style.transform = `scaleX(${rawPct / 100})`;
      }
      if (cursorRef.current) {
        cursorRef.current.style.left = `${cursorPct}%`;
      }
      if (labelRef.current) {
        labelRef.current.textContent = `${(cd / 1000).toFixed(2)}s`;
      }

      let zone = 'idle';
      if (isActive) {
        if (cd >= windows.perfectMin && cd <= windows.perfectMax) {
          zone = 'perfect';
        } else if (cd >= windows.goodMin && cd <= windows.goodMax) {
          zone = 'good';
        }
      }

      if (zone !== lastZoneRef.current) {
        lastZoneRef.current = zone;
        if (trackRef.current) {
          trackRef.current.dataset.zone = zone;
        }
        if (onZoneChange) {
          onZoneChange(zone);
        }
      }

      // Sync live Male Vanguard Hold-to-Charge progress onto Strike button DOM
      if (onChargeUpdate && chargeStartRef) {
        const start = chargeStartRef.current || 0;
        if (start > 0 && isActive) {
          wasChargingRef.current = true;
          const progress = Math.min(1, Math.max(0, (now - start) / TIMING.HEAVY_CHARGE_MS));
          onChargeUpdate(progress, true);
        } else if (wasChargingRef.current) {
          wasChargingRef.current = false;
          onChargeUpdate(0, false);
        }
      }

      // Sync live Parry button highlight at 60/120fps without React re-renders
      if (onParryStateChange && enemyCooldownRef) {
        let parryState = 'idle';
        if (isActive) {
          if ((parryLockoutRef?.current || 0) > 0) {
            parryState = 'locked';
          } else {
            const enemyCd = enemyCooldownRef.current || 0;
            if (enemyCd > 0 && enemyCd <= parryWindowMs) {
              parryState = 'ready';
            }
          }
        }
        if (parryState !== lastParryRef.current) {
          lastParryRef.current = parryState;
          onParryStateChange(parryState);
        }
      }

      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [
    attackSpeed,
    chargeStartRef,
    enemyCooldownRef,
    heroCooldownRef,
    isActive,
    isReversed,
    onChargeUpdate,
    onParryStateChange,
    onZoneChange,
    parryLockoutRef,
    parryWindowMs,
    windows,
  ]);

  return (
    <div className="timing-wrapper">
      <div className="timing-header">
        <span className="timing-hint">
          {isFollowup ? (
            <span className="timing-followup-pill">⚡ DOUBLE-BEAT! TAP BONUS ZONE</span>
          ) : (
            <>
              <span className="dot-perfect" /> Perfect
              <span className="dot-good" /> Good
              {speedMultiplier > 1 && (
                <span className="timing-speed-pill">⚡ {speedMultiplier.toFixed(2)}x</span>
              )}
              {disruptionType === 'reverse' && (
                <span className="timing-hex-pill">⇄ REVERSED</span>
              )}
              {disruptionType === 'shrink' && (
                <span className="timing-hex-pill">🔮 SHRUNK</span>
              )}
            </>
          )}
        </span>
        <span ref={labelRef} className="timing-readout">0.00s</span>
      </div>
      <div
        ref={trackRef}
        className={`timing-track ${isFollowup ? 'is-followup' : ''} ${disruptionType ? 'is-disrupted' : ''}`}
        data-zone="idle"
      >
        {/* Draining cooldown fill */}
        <div ref={fillRef} className="timing-fill" />

        {/* Dynamic shifting Good zone */}
        <div
          className="timing-zone-good"
          style={{ left: `${goodLeftPct}%`, width: `${goodWidthPct}%` }}
        />

        {/* Dynamic shifting Perfect sweet spot */}
        <div
          className="timing-zone-perfect"
          style={{ left: `${perfectLeftPct}%`, width: `${perfectWidthPct}%` }}
        />

        {/* Crisp moving needle */}
        <div ref={cursorRef} className="timing-cursor" />
      </div>
    </div>
  );
}

TimingBar.propTypes = {
  heroCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  attackSpeed: PropTypes.number.isRequired,
  timingCenter: PropTypes.number,
  isFollowup: PropTypes.bool,
  disruptionType: PropTypes.string,
  speedMultiplier: PropTypes.number,
  isActive: PropTypes.bool.isRequired,
  onZoneChange: PropTypes.func,
  chargeStartRef: PropTypes.shape({ current: PropTypes.number }),
  onChargeUpdate: PropTypes.func,
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }),
  parryWindowMs: PropTypes.number,
  parryLockoutRef: PropTypes.shape({ current: PropTypes.number }),
  onParryStateChange: PropTypes.func,
};
