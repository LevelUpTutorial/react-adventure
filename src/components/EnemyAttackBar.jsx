/* Smooth 60/120fps Enemy Attack Telegraph Bar.
 * Highlights the active Parry window (~0.25-0.30s) and notifies CombatArena to flash
 * the enemy portrait border red/gold with zero React re-renders. */
import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';

export default function EnemyAttackBar({
  enemyCooldownRef,
  totalSpeed,
  parryWindowMs,
  parryLockoutRef,
  isSlowed,
  onParryStateChange,
}) {
  const fillRef = useRef(null);
  const barRef = useRef(null);
  const labelRef = useRef(null);
  const lastParryStateRef = useRef('idle');

  const parryWidthPct = totalSpeed > 0
    ? Math.min(65, Math.max(8, (parryWindowMs / totalSpeed) * 100))
    : 20;

  useEffect(() => {
    let rafId = null;

    const update = () => {
      const cd = Math.max(0, Math.min(enemyCooldownRef.current || 0, totalSpeed));
      const pct = totalSpeed > 0 ? (cd / totalSpeed) * 100 : 0;

      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${pct / 100})`;
      }
      if (labelRef.current) {
        labelRef.current.textContent = `${(cd / 1000).toFixed(2)}s`;
      }

      const locked = (parryLockoutRef?.current || 0) > 0;
      const imminent = !locked && cd > 0 && cd <= parryWindowMs;
      const nextState = imminent ? 'ready' : 'idle';

      if (barRef.current) {
        barRef.current.dataset.imminent = imminent ? 'true' : 'false';
      }

      if (nextState !== lastParryStateRef.current) {
        lastParryStateRef.current = nextState;
        if (onParryStateChange) {
          onParryStateChange(nextState);
        }
      }

      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (lastParryStateRef.current !== 'idle') {
        lastParryStateRef.current = 'idle';
        if (onParryStateChange) onParryStateChange('idle');
      }
    };
  }, [enemyCooldownRef, onParryStateChange, parryLockoutRef, parryWindowMs, totalSpeed]);

  return (
    <div
      ref={barRef}
      className={`enemy-cd-track ${isSlowed ? 'is-slowed' : ''}`}
      data-imminent="false"
    >
      <div className="enemy-parry-zone" style={{ width: `${parryWidthPct}%` }} />
      <div ref={fillRef} className="enemy-cd-fill" />
      <span ref={labelRef} className="enemy-cd-label">0.00s</span>
    </div>
  );
}

EnemyAttackBar.propTypes = {
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  totalSpeed: PropTypes.number.isRequired,
  parryWindowMs: PropTypes.number.isRequired,
  parryLockoutRef: PropTypes.shape({ current: PropTypes.number }),
  isSlowed: PropTypes.bool,
  onParryStateChange: PropTypes.func,
};
