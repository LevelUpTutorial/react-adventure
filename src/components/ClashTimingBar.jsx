/* Unified 60/120fps Center-Converging Clash Bar.
 * Left lane (STRIKE) flows left-to-right toward the center clash reticle.
 * Right lane (PARRY) flows right-to-left toward the center clash reticle.
 * Drives live Strike zone highlights, Vanguard Hold-to-Charge, and Parry state sync
 * in a single requestAnimationFrame loop with zero React re-renders. */
import { useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { TIMING } from '../data/constants.js';
import { getTimingWindows } from '../engine/combat.js';

export default function ClashTimingBar({
  heroCooldownRef,
  heroAttackSpeedRef,
  attackSpeed,
  timingCenter,
  isFollowup,
  disruptionType,
  isActive,
  onZoneChange,
  chargeStartRef,
  onChargeUpdate,
  enemyCooldownRef,
  enemyTotalSpeed,
  parryWindowMs,
  isParryTight = false,
  parryLockoutRef,
  isEnemySlowed,
  onParryStateChange,
}) {
  const barRef = useRef(null);
  const strikeLaneRef = useRef(null);
  const strikeMarkerRef = useRef(null);
  const parryLaneRef = useRef(null);
  const parryMarkerRef = useRef(null);
  const reticleRef = useRef(null);
  const lastZoneRef = useRef('idle');
  const lastParryRef = useRef('idle');
  const wasChargingRef = useRef(false);

  const windows = useMemo(
    () => getTimingWindows(attackSpeed, timingCenter, { isFollowup, disruptionType }),
    [attackSpeed, disruptionType, isFollowup, timingCenter],
  );

  /* Hero cooldown counts down from attackSpeed -> 0.
   * Progress p = 1 - cd / attackSpeed always flows 0.0 (far left) -> 1.0 (center clash point)
   * across normal taps, heavy holds, Double-Beat follow-ups, and Caster hexes. */
  const goodWidthPct = attackSpeed > 0
    ? ((windows.goodMax - windows.goodMin) / attackSpeed) * 100
    : 0;
  const perfectWidthPct = attackSpeed > 0
    ? ((windows.perfectMax - windows.perfectMin) / attackSpeed) * 100
    : 0;

  const goodLeftPct = attackSpeed > 0
    ? Math.max(0, (1 - windows.goodMax / attackSpeed) * 100)
    : 0;
  const perfectLeftPct = attackSpeed > 0
    ? Math.max(0, (1 - windows.perfectMax / attackSpeed) * 100)
    : 0;

  /* Enemy cooldown counts down from enemyTotalSpeed -> 0.
   * Progress q = 1 - enemyCd / enemyTotalSpeed flows 0.0 (far right) -> 1.0 (center clash point).
   * The Parry window (0 < enemyCd <= parryWindowMs) sits flush against the center clash node. */
  const parryWidthPct = enemyTotalSpeed > 0
    ? Math.min(65, Math.max(8, (parryWindowMs / enemyTotalSpeed) * 100))
    : 22;

  useEffect(() => {
    let rafId = null;

    const syncReticle = (zone, parryState) => {
      if (!reticleRef.current) return;
      const strikeHot = zone === 'perfect' || zone === 'good';
      const parryHot = parryState === 'ready';
      let clashState = 'idle';
      if (strikeHot && parryHot) clashState = 'both';
      else if (parryHot) clashState = 'parry';
      else if (zone === 'perfect') clashState = 'perfect';
      else if (zone === 'good') clashState = 'good';
      reticleRef.current.dataset.clash = clashState;
    };

    const update = (now) => {
      // 1. Hero Strike lane (always 0.0 left -> 1.0 center)
      const liveAttackSpeed = heroAttackSpeedRef?.current || attackSpeed;
      const heroCd = Math.max(0, Math.min(heroCooldownRef.current || 0, liveAttackSpeed));
      const heroProgress = liveAttackSpeed > 0 ? 1 - heroCd / liveAttackSpeed : 0;
      const strikePct = heroProgress * 100;

      if (strikeMarkerRef.current) {
        strikeMarkerRef.current.style.left = `${strikePct}%`;
      }

      let zone = 'idle';
      if (isActive) {
        if (heroCd >= windows.perfectMin && heroCd <= windows.perfectMax) {
          zone = 'perfect';
        } else if (heroCd >= windows.goodMin && heroCd <= windows.goodMax) {
          zone = 'good';
        }
      }

      if (zone !== lastZoneRef.current) {
        lastZoneRef.current = zone;
        if (strikeLaneRef.current) {
          strikeLaneRef.current.dataset.zone = zone;
        }
        if (onZoneChange) {
          onZoneChange(zone);
        }
        syncReticle(zone, lastParryRef.current);
      }

      // 2. Male Vanguard Hold-to-Charge progress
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

      // 3. Enemy Parry lane (0.0 far right -> 1.0 center)
      const enemyCd = Math.max(0, Math.min(enemyCooldownRef.current || 0, enemyTotalSpeed));
      const parryMarkerLeftPct = enemyTotalSpeed > 0 ? (enemyCd / enemyTotalSpeed) * 100 : 100;

      if (parryMarkerRef.current) {
        parryMarkerRef.current.style.left = `${parryMarkerLeftPct}%`;
      }

      let parryState = 'idle';
      if (isActive) {
        if ((parryLockoutRef?.current || 0) > 0) {
          parryState = 'locked';
        } else if (enemyCd > 0 && enemyCd <= parryWindowMs) {
          parryState = 'ready';
        }
      }

      if (parryState !== lastParryRef.current) {
        lastParryRef.current = parryState;
        if (parryLaneRef.current) {
          parryLaneRef.current.dataset.parry = parryState;
        }
        if (onParryStateChange) {
          onParryStateChange(parryState);
        }
        syncReticle(lastZoneRef.current, parryState);
      }

      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (lastParryRef.current !== 'idle') {
        lastParryRef.current = 'idle';
        if (onParryStateChange) onParryStateChange('idle');
      }
      if (lastZoneRef.current !== 'idle') {
        lastZoneRef.current = 'idle';
        if (onZoneChange) onZoneChange('idle');
      }
    };
  }, [
    attackSpeed,
    chargeStartRef,
    enemyCooldownRef,
    enemyTotalSpeed,
    heroAttackSpeedRef,
    heroCooldownRef,
    isActive,
    onChargeUpdate,
    onParryStateChange,
    onZoneChange,
    parryLockoutRef,
    parryWindowMs,
    windows,
  ]);

  return (
    <div
      ref={barRef}
      className={`clash-bar ${isFollowup ? 'is-followup' : ''} ${disruptionType ? 'is-disrupted' : ''} ${isEnemySlowed ? 'is-enemy-slowed' : ''} ${isParryTight ? 'is-parry-tight' : ''}`}
      role="group"
      aria-label="Combat timing clash bar"
    >
      {/* Left Lane: Hero STRIKE (Left -> Center) */}
      <div
        ref={strikeLaneRef}
        className="clash-lane clash-lane-strike"
        data-zone="idle"
      >
        <div
          className="clash-zone-good"
          style={{ left: `${goodLeftPct}%`, width: `${goodWidthPct}%` }}
        />
        <div
          className="clash-zone-perfect"
          style={{ left: `${perfectLeftPct}%`, width: `${perfectWidthPct}%` }}
        />
        <div ref={strikeMarkerRef} className="clash-marker clash-marker-strike">
          <span className="clash-marker-trail" aria-hidden="true" />
          <span className="clash-marker-beam" aria-hidden="true" />
          <span className="clash-marker-orb" aria-hidden="true" />
        </div>
        <span className="clash-lane-label clash-label-left">STRIKE</span>
      </div>

      {/* Right Lane: Enemy PARRY (Right -> Center) */}
      <div
        ref={parryLaneRef}
        className="clash-lane clash-lane-parry"
        data-parry="idle"
      >
        <div
          className="clash-zone-parry"
          style={{ width: `${parryWidthPct}%` }}
        >
          <span className="clash-zone-parry-core" aria-hidden="true" />
        </div>
        <div ref={parryMarkerRef} className="clash-marker clash-marker-parry">
          <span className="clash-marker-trail" aria-hidden="true" />
          <span className="clash-marker-beam" aria-hidden="true" />
          <span className="clash-marker-orb" aria-hidden="true" />
        </div>
        <span className={`clash-lane-label clash-label-right ${isParryTight ? 'is-tight' : ''}`}>
          PARRY · {isParryTight ? 'TIGHT' : 'NORMAL'}
        </span>
      </div>

      {/* Center Clash / Impact Reticle */}
      <div
        ref={reticleRef}
        className="clash-reticle"
        data-clash="idle"
        aria-hidden="true"
      >
        <svg viewBox="0 0 40 40" className="clash-reticle-svg">
          <circle cx="20" cy="20" r="12.5" className="reticle-ring" />
          <circle cx="20" cy="20" r="3.2" className="reticle-dot" />
          <line x1="20" y1="2" x2="20" y2="13" className="reticle-tick" />
          <line x1="20" y1="27" x2="20" y2="38" className="reticle-tick" />
          <line x1="2" y1="20" x2="13" y2="20" className="reticle-tick" />
          <line x1="27" y1="20" x2="38" y2="20" className="reticle-tick" />
        </svg>
      </div>
    </div>
  );
}

ClashTimingBar.propTypes = {
  heroCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  heroAttackSpeedRef: PropTypes.shape({ current: PropTypes.number }),
  attackSpeed: PropTypes.number.isRequired,
  timingCenter: PropTypes.number,
  isFollowup: PropTypes.bool,
  disruptionType: PropTypes.string,
  isActive: PropTypes.bool.isRequired,
  onZoneChange: PropTypes.func,
  chargeStartRef: PropTypes.shape({ current: PropTypes.number }),
  onChargeUpdate: PropTypes.func,
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  enemyTotalSpeed: PropTypes.number.isRequired,
  parryWindowMs: PropTypes.number.isRequired,
  isParryTight: PropTypes.bool,
  parryLockoutRef: PropTypes.shape({ current: PropTypes.number }),
  isEnemySlowed: PropTypes.bool,
  onParryStateChange: PropTypes.func,
};
