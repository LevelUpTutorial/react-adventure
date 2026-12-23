/* Mobile thumb-zone combat dock.
 * Uses onPointerDown for zero-latency touch response (no 300ms / finger-lift lag). */
import { useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import { getEnchantment } from '../data/enchantments.js';
import TimingBar from './TimingBar.jsx';

export default function CombatControls({
  gameState,
  heroStats,
  heroCooldownRef,
  isPaused,
  onStrike,
  onCounter,
  onOpenEnchantments,
  onReturnToCity,
}) {
  const strikeBtnRef = useRef(null);
  const ench = getEnchantment(gameState.hero.current_enchantment);
  const xpPct = Math.max(0, Math.min(100, (gameState.hero.xp / gameState.hero.xp_to_levelup) * 100));
  const isCombatActive = Boolean(gameState.hero.isInCombat && gameState.active_enemy && !isPaused);

  // Sync live zone highlight directly onto the Strike button DOM dataset (no React re-renders)
  const handleZoneChange = useCallback((zone) => {
    if (strikeBtnRef.current) {
      strikeBtnRef.current.dataset.zone = zone;
    }
  }, []);

  const handleStrikePointerDown = (e) => {
    e.preventDefault();
    onStrike();
  };

  const handleCounterPointerDown = (e) => {
    e.preventDefault();
    onCounter();
  };

  return (
    <div className="combat-dock">
      {/* Live Timing Gauge right above the thumb buttons */}
      <TimingBar
        heroCooldownRef={heroCooldownRef}
        attackSpeed={heroStats.attack_speed}
        isActive={isCombatActive}
        onZoneChange={handleZoneChange}
      />

      {/* Primary Touch Action Row */}
      <div className="action-buttons-row">
        <button
          ref={strikeBtnRef}
          type="button"
          className="btn-strike"
          data-zone="idle"
          disabled={!isCombatActive}
          onPointerDown={handleStrikePointerDown}
        >
          <span className="btn-strike-title">⚔ STRIKE</span>
          <span className="btn-strike-sub">Tap on Gold / Green</span>
        </button>

        <button
          type="button"
          className={`btn-counter ${gameState.counter_available ? 'is-ready' : ''}`}
          disabled={!isCombatActive || !gameState.counter_available}
          onPointerDown={handleCounterPointerDown}
        >
          <span className="btn-counter-title">⚡ COUNTER</span>
          <span className="btn-counter-sub">
            {gameState.counter_available ? 'TAP NOW!' : 'Wait for Evade'}
          </span>
        </button>
      </div>

      {/* Secondary Utility Row */}
      <div className="utility-row">
        <button
          type="button"
          className="btn-utility btn-enchant"
          style={{ '--ench-accent': ench.accent }}
          onClick={onOpenEnchantments}
        >
          <span className="ench-dot" />
          <span>Enchant: <strong>{ench.label}</strong></span>
        </button>

        <button
          type="button"
          className="btn-utility btn-skills-soon"
          disabled
          title="Skills coming soon"
        >
          Skills (Soon)
        </button>

        <button
          type="button"
          className="btn-utility btn-city-retreat"
          onClick={onReturnToCity}
        >
          🏰 City
        </button>
      </div>

      {/* Slim XP Progress Strip */}
      <div className="xp-bar-track">
        <div className="xp-bar-fill" style={{ width: `${xpPct}%` }} />
        <span className="xp-bar-text">
          Lv {gameState.hero.level} · {Math.floor(gameState.hero.xp)} / {Math.ceil(gameState.hero.xp_to_levelup)} XP
        </span>
      </div>
    </div>
  );
}

CombatControls.propTypes = {
  gameState: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  heroCooldownRef: PropTypes.shape({ current: PropTypes.number }).isRequired,
  isPaused: PropTypes.bool.isRequired,
  onStrike: PropTypes.func.isRequired,
  onCounter: PropTypes.func.isRequired,
  onOpenEnchantments: PropTypes.func.isRequired,
  onReturnToCity: PropTypes.func.isRequired,
};
