/* 60/120fps requestAnimationFrame-driven Hero Timing Bar.
 * Directly updates DOM bar/cursor/zone classes inside rAF for sub-frame visual precision
 * with zero React re-renders during combat. */
import { useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { getTimingWindows } from '../engine/combat.js';

export default function TimingBar({ heroCooldownRef, attackSpeed, isActive, onZoneChange }) {
  const fillRef = useRef(null);
  const cursorRef = useRef(null);
  const trackRef = useRef(null);
  const labelRef = useRef(null);
  const lastZoneRef = useRef('idle');

  const windows = useMemo(() => getTimingWindows(attackSpeed), [attackSpeed]);

  const goodLeftPct = (windows.goodMin / attackSpeed) * 100;
  const goodWidthPct = ((windows.goodMax - windows.goodMin) / attackSpeed) * 100;
  const perfectLeftPct = (windows.perfectMin / attackSpeed) * 100;
  const perfectWidthPct = ((windows.perfectMax - windows.perfectMin) / attackSpeed) * 100;

  useEffect(() => {
    let rafId = null;

    const update = () => {
      const cd = Math.max(0, Math.min(heroCooldownRef.current || 0, attackSpeed));
      const pct = attackSpeed > 0 ? (cd / attackSpeed) * 100 : 0;

      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${pct / 100})`;
      }
      if (cursorRef.current) {
        cursorRef.current.style.left = `${pct}%`;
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

      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [attackSpeed, heroCooldownRef, isActive, onZoneChange, windows]);

  return (
    <div className="timing-wrapper">
      <div className="timing-header">
        <span className="timing-hint">
          <span className="dot-perfect" /> Perfect
          <span className="dot-good" /> Good
        </span>
        <span ref={labelRef} className="timing-readout">0.00s</span>
      </div>
      <div ref={trackRef} className="timing-track" data-zone="idle">
        {/* Draining cooldown fill */}
        <div ref={fillRef} className="timing-fill" />

        {/* Good zone */}
        <div
          className="timing-zone-good"
          style={{ left: `${goodLeftPct}%`, width: `${goodWidthPct}%` }}
        />

        {/* Perfect sweet spot */}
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
  isActive: PropTypes.bool.isRequired,
  onZoneChange: PropTypes.func,
};
