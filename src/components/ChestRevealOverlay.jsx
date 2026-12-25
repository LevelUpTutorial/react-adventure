/* Interactive Tap-to-Open Rarity Loot Chest Reveal overlay.
 * Gated cleanly behind UpgradeModal / StoryDialog / Enemy Death Shatter so it never gets
 * occluded, uses a brief mount input guard to prevent accidental combat-tap skips, and
 * escalates shake, scale anticipation, and rarity glow/sparks across 1–4 taps before
 * bursting open into LootPopup. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { getChestImage } from '../assets/index.js';
import { RARITY_META } from '../data/items.js';
import { CHEST_REVEAL_PHASE, CHEST_TIMING } from '../engine/chestReveal.js';

const AMBIENT_SPARKS = Object.freeze(
  Array.from({ length: 18 }, (_, idx) => ({
    id: idx,
    angle: `${(idx / 18) * 360}deg`,
    delay: `${(idx % 6) * 60}ms`,
    dist: `${82 + (idx % 3) * 26}px`,
  })),
);

const BURST_RAYS = Object.freeze(
  Array.from({ length: 8 }, (_, idx) => ({
    id: idx,
    angle: `${idx * 45}deg`,
  })),
);

function restartElementAnimation(el) {
  if (!el) return;
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

export default function ChestRevealOverlay({
  show,
  chestState,
  onTap,
  onSkip,
  mountGuardMs = CHEST_TIMING.MOUNT_GUARD_MS,
}) {
  const [isInputGuarded, setIsInputGuarded] = useState(true);
  const spriteWrapRef = useRef(null);
  const lootRef = chestState?.loot || null;

  // Brief mount input guard prevents finishing-blow combat taps from instantly skipping the chest
  useEffect(() => {
    if (!show || !lootRef) {
      setIsInputGuarded(true);
      return undefined;
    }
    setIsInputGuarded(true);
    const timer = setTimeout(() => {
      setIsInputGuarded(false);
    }, mountGuardMs);
    return () => clearTimeout(timer);
  }, [show, lootRef, mountGuardMs]);

  const taps = chestState?.taps || 0;
  const phase = chestState?.phase || CHEST_REVEAL_PHASE.IDLE;
  const isOpening = phase === CHEST_REVEAL_PHASE.OPENING;

  // Replay intensifying shake/anticipation keyframe in-place on each tap
  useLayoutEffect(() => {
    if (show && (taps > 0 || isOpening)) {
      restartElementAnimation(spriteWrapRef.current);
    }
  }, [show, taps, isOpening]);

  // Desktop keyboard convenience (Space / Enter = Tap chest, Escape = Skip)
  useEffect(() => {
    if (!show || !lootRef || isInputGuarded) return undefined;
    const onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        onSkip();
        return;
      }
      if (e.target instanceof Element && e.target.closest('.chest-skip-btn')) {
        return;
      }
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (!isOpening) onTap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, lootRef, isInputGuarded, isOpening, onTap, onSkip]);

  if (!show || !chestState || !chestState.loot) return null;

  const { rarity, requiredTaps, intensity } = chestState;
  const meta = RARITY_META[rarity] || RARITY_META.common;
  const remainingTaps = Math.max(0, requiredTaps - taps);
  const tapStage = Math.min(3, taps);

  const motionClass = isOpening
    ? 'is-opening'
    : taps > 0
      ? `is-tap-stage-${tapStage}`
      : 'is-entering';

  let tapPrompt = 'Tap chest to open';
  if (isOpening) {
    tapPrompt = 'Opening…';
  } else if (requiredTaps > 1) {
    if (taps === 0) {
      tapPrompt = `Tap to unlock · ${requiredTaps} taps`;
    } else if (remainingTaps === 1) {
      tapPrompt = 'One more tap!';
    } else {
      tapPrompt = `Keep tapping! (${remainingTaps} left)`;
    }
  }

  const handleChestPointerDown = (e) => {
    e.preventDefault();
    if (isInputGuarded || isOpening) return;
    onTap();
  };

  const handleSkipClick = (e) => {
    e.stopPropagation();
    if (isInputGuarded) return;
    onSkip();
  };

  const visibleSparkCount = isOpening
    ? AMBIENT_SPARKS.length
    : Math.min(AMBIENT_SPARKS.length, 6 + taps * 4 + (rarity === 'legendary' || rarity === 'perfectLegendary' ? 4 : 0));

  return (
    <div
      className={`chest-overlay rarity-${rarity} ${isOpening ? 'is-opening' : ''}`}
      style={{
        '--rarity-color': meta.color,
        '--rarity-glow': meta.glow,
        '--chest-intensity': intensity,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`${meta.label} Loot Chest`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="chest-stage">
        <button
          type="button"
          className="chest-tap-target"
          onPointerDown={handleChestPointerDown}
          disabled={isInputGuarded || isOpening}
          aria-label={isOpening ? `Opening ${meta.label} Chest` : `${meta.label} Chest — ${tapPrompt}`}
        >
          <span className="chest-aura" aria-hidden="true" />
          <span className="chest-aura-core" aria-hidden="true" />

          {isOpening && (
            <span className="chest-open-burst-layer" aria-hidden="true">
              <span className="chest-open-ring" />
              {BURST_RAYS.map((ray) => (
                <span
                  key={ray.id}
                  className="chest-open-ray"
                  style={{ '--ray-angle': ray.angle }}
                />
              ))}
            </span>
          )}

          <span className="chest-sparks-layer" aria-hidden="true">
            {AMBIENT_SPARKS.slice(0, visibleSparkCount).map((s) => (
              <span
                key={s.id}
                className={`chest-spark ${isOpening ? 'is-bursting' : ''}`}
                style={{
                  '--spark-angle': s.angle,
                  '--spark-delay': isOpening ? '0ms' : s.delay,
                  '--spark-dist': s.dist,
                }}
              />
            ))}
          </span>

          <span ref={spriteWrapRef} className={`chest-sprite-wrap ${motionClass}`}>
            <img
              src={getChestImage(rarity)}
              alt={`${meta.label} Chest`}
              className="chest-sprite"
              draggable={false}
            />
            {taps > 0 && (
              <span
                key={`flash-${taps}-${phase}`}
                className={`chest-tap-flash ${isOpening ? 'is-opening' : ''}`}
                aria-hidden="true"
              />
            )}
          </span>
        </button>

        <span className="chest-label">{meta.label} Chest!</span>

        {requiredTaps > 1 && (
          <div className="chest-tap-pips" aria-label={`${taps} of ${requiredTaps} taps`}>
            {Array.from({ length: requiredTaps }).map((_, idx) => (
              <span
                key={idx}
                className={`chest-tap-pip ${idx < taps ? 'is-filled' : ''}`}
              />
            ))}
          </div>
        )}

        <span className="chest-tap-hint">{tapPrompt}</span>

        <button
          type="button"
          className="chest-skip-btn"
          disabled={isInputGuarded}
          onClick={handleSkipClick}
        >
          Skip
        </button>
      </div>
    </div>
  );
}

ChestRevealOverlay.propTypes = {
  show: PropTypes.bool.isRequired,
  chestState: PropTypes.shape({
    loot: PropTypes.shape({
      itemRarity: PropTypes.string.isRequired,
      itemType: PropTypes.string.isRequired,
    }),
    rarity: PropTypes.string.isRequired,
    isUpgrade: PropTypes.bool,
    requiredTaps: PropTypes.number.isRequired,
    taps: PropTypes.number.isRequired,
    intensity: PropTypes.number.isRequired,
    phase: PropTypes.string.isRequired,
    autoOpenDelayMs: PropTypes.number,
    openBurstMs: PropTypes.number,
  }),
  onTap: PropTypes.func.isRequired,
  onSkip: PropTypes.func.isRequired,
  mountGuardMs: PropTypes.number,
};
