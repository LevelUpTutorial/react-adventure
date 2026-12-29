/* Touch-friendly 3-pillar Level Up modal using CSS Grid + subgrid alignment,
 * color-coded stat themes, Golden 3x Empowered & Mythic 5x Jackpot pillars, live Current -> New
 * previews, +20% HP Second-Wind header badge, 1 free Act Reroll, and GPU choreography. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  LEVELUP_HEAL_RATIO,
  LEVELUP_JACKPOT_MULT,
  LEVELUP_PITY_MULT,
  UPGRADE_ATTACK_SPEED,
  UPGRADE_CRIT_CHANCE,
  UPGRADE_CRIT_DAMAGE,
  UPGRADE_DAMAGE,
  UPGRADE_EVADE_CHANCE,
  UPGRADE_MAX_HEALTH,
} from '../data/constants.js';
import { prefersReducedMotion } from '../engine/audio.js';
import { computeUpgradePreview } from '../engine/progression.js';

const PICK_ANIM_MS = 220;
const REROLL_OUT_MS = 120;
const REROLL_IN_LOCK_MS = 140;
const DEFAULT_STAGGER_MS = 65;
const REROLL_STAGGER_MS = 45;

function resolveChoiceTier(opt) {
  if (opt?.tier === 'jackpot' || opt?.isJackpot || (opt?.amount || 1) >= LEVELUP_JACKPOT_MULT) {
    return 'jackpot';
  }
  if (opt?.tier === 'pity' || opt?.isEmpowered || (opt?.amount || 1) >= LEVELUP_PITY_MULT) {
    return 'pity';
  }
  return 'normal';
}

const STAT_THEMES = {
  [UPGRADE_DAMAGE]: {
    themeKey: 'attack',
    renderIcon: () => (
      <svg className="pillar-svg-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M19.5 4.5l-2.2 6.8-3.6 3.6 1.8 1.8-1.4 1.4-2.1-2.1-3.3 3.3-2-2 3.3-3.3-2.1-2.1 1.4-1.4 1.8 1.8 3.6-3.6L19.5 4.5z"
          fill="currentColor"
        />
        <path
          d="M6.2 19.8l-2-2 2.4-2.4 2 2-2.4 2.4z"
          fill="currentColor"
          opacity="0.72"
        />
      </svg>
    ),
  },
  [UPGRADE_MAX_HEALTH]: {
    themeKey: 'health',
    renderIcon: () => (
      <svg className="pillar-svg-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 20.4l-1.4-1.3C5.8 14.8 3 12.2 3 8.9 3 6.2 5.1 4.2 7.8 4.2c1.6 0 3.1.8 4.2 2.1 1.1-1.3 2.6-2.1 4.2-2.1 2.7 0 4.8 2 4.8 4.7 0 3.3-2.8 5.9-7.6 10.2L12 20.4z"
          fill="currentColor"
        />
      </svg>
    ),
  },
  [UPGRADE_CRIT_CHANCE]: {
    themeKey: 'crit-chance',
    renderIcon: () => (
      <svg className="pillar-svg-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="2.1" opacity="0.78" />
        <path
          d="M12 2.5v3.2M12 18.3v3.2M2.5 12h3.2M18.3 12h3.2"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path d="M12 8.2l1.2 2.6 2.6 1.2-2.6 1.2-1.2 2.6-1.2-2.6-2.6-1.2 2.6-1.2L12 8.2z" fill="currentColor" />
      </svg>
    ),
  },
  [UPGRADE_CRIT_DAMAGE]: {
    themeKey: 'crit-damage',
    renderIcon: () => (
      <svg className="pillar-svg-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 2.2l2.3 5.5 5.9-.9-3.9 4.5 4.2 4.2-5.9-.5L12 21.8l-2.6-6.8-5.9.5 4.2-4.2-3.9-4.5 5.9.9L12 2.2z"
          fill="currentColor"
        />
      </svg>
    ),
  },
  [UPGRADE_EVADE_CHANCE]: {
    themeKey: 'agility',
    renderIcon: () => (
      <svg className="pillar-svg-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 2.8l7.5 3.2v5.4c0 4.8-3.2 8.7-7.5 10-4.3-1.3-7.5-5.2-7.5-10V6L12 2.8z"
          fill="currentColor"
          opacity="0.24"
        />
        <path
          d="M12 2.8l7.5 3.2v5.4c0 4.8-3.2 8.7-7.5 10-4.3-1.3-7.5-5.2-7.5-10V6L12 2.8z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M8.8 12.2l2.2 2.3 4.4-4.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  [UPGRADE_ATTACK_SPEED]: {
    themeKey: 'cooldown',
    renderIcon: () => (
      <svg className="pillar-svg-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M13.6 2.5L5.8 13.1h5.3l-1.1 8.4 8.2-10.8h-5.4l.8-8.2z"
          fill="currentColor"
        />
      </svg>
    ),
  },
};

export default function UpgradeModal({
  show,
  level,
  remainingPicks,
  hero,
  upgrades,
  rerollsLeft = 0,
  canReroll = false,
  onChoose,
  onPickStart,
  onReroll,
  onRerollStart,
}) {
  const [phase, setPhase] = useState('idle'); // 'idle' | 'picking' | 'shuffling-out' | 'shuffling-in'
  const [selectedKey, setSelectedKey] = useState(null);
  const [pressedKey, setPressedKey] = useState(null);
  const [dealCycle, setDealCycle] = useState(1);
  const [dealStaggerMs, setDealStaggerMs] = useState(DEFAULT_STAGGER_MS);
  const [counterPulseKey, setCounterPulseKey] = useState(0);
  const [diceSpinKey, setDiceSpinKey] = useState(0);

  const timersRef = useRef([]);
  const prevShowRef = useRef(false);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
  }, []);

  const scheduleTimer = useCallback((fn, delayMs) => {
    const id = setTimeout(() => {
      timersRef.current = timersRef.current.filter((entry) => entry !== id);
      fn();
    }, delayMs);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  // Reset transient animation state whenever modal opens or closes
  useEffect(() => {
    if (show && !prevShowRef.current) {
      clearTimers();
      setPhase('idle');
      setSelectedKey(null);
      setPressedKey(null);
      setDealStaggerMs(DEFAULT_STAGGER_MS);
      setCounterPulseKey(0);
      setDiceSpinKey(0);
      setDealCycle((c) => c + 1);
    } else if (!show && prevShowRef.current) {
      clearTimers();
      setPhase('idle');
      setSelectedKey(null);
      setPressedKey(null);
    }
    prevShowRef.current = show;
  }, [show, clearTimers]);

  const previewsByKey = useMemo(() => {
    if (!hero || !Array.isArray(upgrades) || upgrades.length === 0) return {};
    const map = {};
    for (const opt of upgrades) {
      const statKey = opt.statKey || opt.key;
      map[statKey] = computeUpgradePreview(hero, opt);
    }
    return map;
  }, [hero, upgrades]);

  if (!show || !upgrades.length) return null;

  const isLocked = phase !== 'idle';
  const healPct = Math.round(LEVELUP_HEAL_RATIO * 100);
  const hasJackpot = upgrades.some((opt) => resolveChoiceTier(opt) === 'jackpot');
  const hasPity = upgrades.some((opt) => resolveChoiceTier(opt) === 'pity');
  const hasBoosted = hasJackpot || hasPity;
  const pillarCount = Math.min(3, Math.max(1, upgrades.length));

  const promptSuffix = hasJackpot
    ? ` · Mythic ${LEVELUP_JACKPOT_MULT}× Jackpot available!`
    : (hasPity ? ` · Golden ${LEVELUP_PITY_MULT}× Empowered available!` : '');

  const handlePillarPointerDown = (e, statKey) => {
    if (isLocked) return;
    if (e.button !== undefined && e.button !== 0) return;
    setPressedKey(statKey);
  };

  const handlePillarPointerEnd = () => {
    setPressedKey(null);
  };

  const handlePillarClick = (opt) => {
    if (isLocked) return;
    const statKey = opt.statKey || opt.key;
    setPressedKey(null);

    if (prefersReducedMotion()) {
      if (onPickStart) onPickStart(opt);
      if (remainingPicks > 1) {
        setCounterPulseKey((k) => k + 1);
      }
      onChoose(opt, { audioPlayed: Boolean(onPickStart) });
      return;
    }

    clearTimers();
    setPhase('picking');
    setSelectedKey(statKey);
    if (onPickStart) onPickStart(opt);

    const hasMorePicks = remainingPicks > 1;
    scheduleTimer(() => {
      onChoose(opt, { audioPlayed: Boolean(onPickStart) });
      setSelectedKey(null);
      setPhase('idle');
      if (hasMorePicks) {
        setDealStaggerMs(DEFAULT_STAGGER_MS);
        setCounterPulseKey((k) => k + 1);
        setDealCycle((c) => c + 1);
      }
    }, PICK_ANIM_MS);
  };

  const handleRerollClick = () => {
    if (isLocked || !canReroll || !onReroll) return;

    if (prefersReducedMotion()) {
      if (onRerollStart) onRerollStart();
      onReroll({ audioPlayed: Boolean(onRerollStart) });
      return;
    }

    clearTimers();
    setPhase('shuffling-out');
    setPressedKey(null);
    setDiceSpinKey((k) => k + 1);
    if (onRerollStart) onRerollStart();

    scheduleTimer(() => {
      onReroll({ audioPlayed: Boolean(onRerollStart) });
      setDealStaggerMs(REROLL_STAGGER_MS);
      setDealCycle((c) => c + 1);
      setPhase('shuffling-in');

      scheduleTimer(() => {
        setPhase('idle');
      }, REROLL_IN_LOCK_MS);
    }, REROLL_OUT_MS);
  };

  const rerollTitle = rerollsLeft <= 0
    ? 'No rerolls remaining this Act run'
    : !canReroll
      ? 'All remaining eligible upgrades are already shown'
      : 'Reroll all 3 choices (does not consume a pick)';

  return (
    <div className="rpg-modal-backdrop upgrade-backdrop">
      <div className="rpg-modal upgrade-modal" role="dialog" aria-modal="true" aria-label="Level Up">
        <div className="rpg-modal-header upgrade-header">
          <div className="upgrade-header-main">
            <span className="upgrade-kicker">LEVEL {level} REACHED</span>
            <h3 className="rpg-modal-title">Level Up!</h3>
          </div>
          <div className="upgrade-header-badges">
            <span
              className="upgrade-second-wind"
              title={`Second Wind: +${healPct}% Max HP restored on level up`}
              aria-label={`Second Wind: plus ${healPct} percent Max HP restored`}
            >
              💚 +{healPct}% HP
            </span>
            <span
              key={`picks-${counterPulseKey}`}
              className={`upgrade-counter ${counterPulseKey > 0 ? 'is-pulsing' : ''}`}
            >
              {remainingPicks} pick{remainingPicks === 1 ? '' : 's'} left
            </span>
          </div>
        </div>

        <div className="rpg-modal-body upgrade-modal-body">
          <p className="upgrade-prompt">
            Choose a boon pillar{promptSuffix}
          </p>

          <div
            className={`upgrade-pillars ${hasBoosted ? 'has-empowered' : ''}`}
            style={{ '--pillar-count': pillarCount }}
          >
            {upgrades.map((opt, index) => {
              const statKey = opt.statKey || opt.key;
              const tier = resolveChoiceTier(opt);
              const isJackpot = tier === 'jackpot';
              const isPity = tier === 'pity';
              const isBoosted = isJackpot || isPity;
              const theme = STAT_THEMES[statKey] || STAT_THEMES[UPGRADE_DAMAGE];
              const preview = previewsByKey[statKey];
              const isPicked = phase === 'picking' && selectedKey === statKey;
              const isDimmed = phase === 'picking' && selectedKey !== statKey;
              const isPressed = pressedKey === statKey && phase === 'idle';
              const isShufflingOut = phase === 'shuffling-out';
              const isDealing = phase === 'idle' || phase === 'shuffling-in';

              const previewVoiceText = preview?.hitsCap
                ? preview.capText
                : (preview?.transitionText || '');
              const overflowVoiceText = preview?.overflowHint ? `, ${preview.overflowHint}` : '';
              const tierVoicePrefix = isJackpot
                ? `${LEVELUP_JACKPOT_MULT}× Jackpot `
                : (isPity ? `${LEVELUP_PITY_MULT}× Empowered ` : '');

              return (
                <button
                  key={`${dealCycle}-${statKey}`}
                  type="button"
                  className={[
                    'upgrade-pillar',
                    `theme-${theme.themeKey}`,
                    isPity ? 'is-empowered' : '',
                    isJackpot ? 'is-jackpot' : '',
                    isPressed ? 'is-pressed' : '',
                    isPicked ? 'is-picked' : '',
                    isPicked && isPity ? 'is-picked-empowered' : '',
                    isPicked && isJackpot ? 'is-picked-jackpot' : '',
                    isDimmed ? 'is-dimmed' : '',
                    isShufflingOut ? 'is-shuffling-out' : '',
                    isDealing ? 'is-dealing' : '',
                  ].filter(Boolean).join(' ')}
                  style={{
                    '--pillar-delay': `${index * dealStaggerMs}ms`,
                    '--pillar-flash-delay': `${index * dealStaggerMs + 165}ms`,
                  }}
                  disabled={isLocked}
                  onPointerDown={(e) => handlePillarPointerDown(e, statKey)}
                  onPointerUp={handlePillarPointerEnd}
                  onPointerCancel={handlePillarPointerEnd}
                  onPointerLeave={handlePillarPointerEnd}
                  onClick={() => handlePillarClick(opt)}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-label={`${tierVoicePrefix}${opt.shortLabel} ${opt.delta}, ${previewVoiceText}${overflowVoiceText}`}
                >
                  {/* Decorative clipped GPU layers (position: absolute -> outside subgrid flow) */}
                  <span className="pillar-fx-clip" aria-hidden="true">
                    <span className="pillar-top-strip" />
                    <span className="pillar-radial-glow" />
                    {isBoosted && (
                      <>
                        <span className={`pillar-jackpot-sheen ${isJackpot ? 'is-mythic' : ''}`} />
                        <span className={`pillar-jackpot-flash ${isJackpot ? 'is-mythic' : ''}`} />
                      </>
                    )}
                  </span>

                  {isBoosted && (
                    <>
                      <span className={`pillar-jackpot-border ${isJackpot ? 'is-mythic' : ''}`} aria-hidden="true" />
                      <span className="pillar-spark pillar-spark-1" aria-hidden="true" />
                      <span className="pillar-spark pillar-spark-2" aria-hidden="true" />
                      <span className="pillar-spark pillar-spark-3" aria-hidden="true" />
                    </>
                  )}

                  {isPicked && <span className="pillar-pick-burst" aria-hidden="true" />}

                  {/* Subgrid Row 1: Icon + optional 3x Empowered / 5x Jackpot micro-badge */}
                  <span className="pillar-row-icon">
                    {isJackpot && (
                      <span className="pillar-jackpot-badge is-mythic">{LEVELUP_JACKPOT_MULT}× JACKPOT</span>
                    )}
                    {isPity && (
                      <span className="pillar-jackpot-badge is-empowered">{LEVELUP_PITY_MULT}× EMPOWERED</span>
                    )}
                    <span className="pillar-icon-medallion" aria-hidden="true">
                      {theme.renderIcon()}
                    </span>
                  </span>

                  {/* Subgrid Row 2: Stat Category Name */}
                  <span className="pillar-row-name">{opt.shortLabel}</span>

                  {/* Subgrid Row 3: Delta Value */}
                  <span className={`pillar-row-delta ${isJackpot ? 'is-jackpot' : (isPity ? 'is-empowered' : '')}`}>
                    {opt.delta}
                  </span>

                  {/* Subgrid Row 4: Live Preview Footer */}
                  <span className="pillar-row-preview">
                    {preview?.hitsCap ? (
                      <span className="pillar-preview-cap">{preview.capText}</span>
                    ) : (
                      <span className="pillar-preview-jump">{preview?.transitionText}</span>
                    )}
                    {preview?.overflowHint && (
                      <span className="pillar-preview-overflow">{preview.overflowHint}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="upgrade-reroll-row">
            <button
              type="button"
              className={`upgrade-reroll-btn ${canReroll ? 'is-ready' : 'is-disabled'}`}
              disabled={!canReroll || isLocked}
              onClick={handleRerollClick}
              title={rerollTitle}
            >
              <span
                key={`dice-${diceSpinKey}`}
                className={`reroll-dice-icon ${diceSpinKey > 0 ? 'is-spinning' : ''}`}
                aria-hidden="true"
              >
                🎲
              </span>
              <span>Reroll ({rerollsLeft} left)</span>
            </button>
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
  hero: PropTypes.object,
  upgrades: PropTypes.arrayOf(
    PropTypes.shape({
      key: PropTypes.string.isRequired,
      statKey: PropTypes.string,
      label: PropTypes.string.isRequired,
      shortLabel: PropTypes.string.isRequired,
      delta: PropTypes.string.isRequired,
      amount: PropTypes.number,
      tier: PropTypes.oneOf(['normal', 'pity', 'jackpot']),
      isEmpowered: PropTypes.bool,
      isJackpot: PropTypes.bool,
    }),
  ).isRequired,
  rerollsLeft: PropTypes.number,
  canReroll: PropTypes.bool,
  onChoose: PropTypes.func.isRequired,
  onPickStart: PropTypes.func,
  onReroll: PropTypes.func,
  onRerollStart: PropTypes.func,
};
