/* Smooth 60/120fps Enemy Attack Telegraph Bar.
 * Shifts to warning amber/crimson when enemy strike is imminent. */
import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';

export default function EnemyAttackBar({ enemyCooldownRef, totalSpeed, isSlowed }) {
  const fillRef = useRef(null);
  const barRef = useRef(null);
  const labelRef = useRef(null);

  useEffect(() => {
    let rafId = null;

    const update = () => {
      const cd = Math.max(0, Math.min(enemyCooldownRef.current || 0, totalSpeed));
      const pct = totalSpeed > 0 ? (cd / totalSpeed) * 100 : 0;

      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${pct / 100})`;
      }
      if (labelRef.current) {
        labelRef.current.textContent = `${(cd / 1000).toFixed(1)}s`;
      }
      if (barRef.current) {
        const imminent = cd > 0 && cd <= 350;
        barRef.current.dataset.imminent = imminent ? 'true' : 'false';
      }

      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [enemyCooldownRef, totalSpeed]);

  return (
    <div
      ref={barRef}
      className={`enemy-cd-track ${isSlowed ? 'is-slowed' : ''}`}
      data-imminent="false"
    >
      <div ref={fillRef} className="enemy-cd-fill" />
      <span ref={labelRef} className="enemy-cd-label">0.0s</span>
    </div>
  );
}

EnemyAttackBar.propTypes = {
  enemyCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  totalSpeed: PropTypes.number.isRequired,
  isSlowed: PropTypes.bool,
};
