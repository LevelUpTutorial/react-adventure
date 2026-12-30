/* Mobile-first City Hub screen:
 * - Slimmer tappable Hero Banner (portrait, stats, Best Combo, Respec badge, unspent dot)
 * - Compact Expedition Launcher (1-8 Act Pill Bar, Selected Act Detail Card, Story / Challenge buttons)
 * - City Places 2x2 Grid (Trial Master, Modifiers / Presets, + 2 reserved Future NPC slots) */
import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { getHeroNeutralImage } from '../assets/index.js';
import { isHardcoreMode } from '../data/constants.js';
import { getActGauntletMeta } from '../data/encounters.js';
import { ACTS } from '../data/locations.js';
import { CHALLENGE_HEAT_MAX } from '../data/modifiers.js';
import {
  evaluateRunModifiers,
  getActChallenge,
  getChallengeTotals,
  normalizeChallenges,
} from '../engine/modifiers.js';
import PlaytimeDisplay from './PlaytimeDisplay.jsx';

function getHighestUnlockedActId(actsProgression) {
  const maxUnlocked = Math.min(ACTS.length, Math.max(1, Math.floor(Number(actsProgression) || 1)));
  return ACTS[maxUnlocked - 1]?.id || ACTS[0].id;
}

export default function CityHub({
  gameState,
  heroStats,
  onOpenInventory,
  onStartStoryRun,
  onOpenChallengeModifiers,
  onOpenModifierPresets,
  onOpenTrialMaster,
}) {
  const { hero } = gameState;
  const isHardcore = isHardcoreMode(gameState);
  const actsProgression = Math.max(1, Math.floor(Number(gameState.acts_progression) || 1));
  const [selectedActId, setSelectedActId] = useState(() => getHighestUnlockedActId(actsProgression));

  // Ensure selectedActId stays unlocked and tracks newly unlocked acts smoothly
  useEffect(() => {
    const selected = ACTS.find((a) => a.id === selectedActId);
    if (!selected || actsProgression < selected.actNumber) {
      setSelectedActId(getHighestUnlockedActId(actsProgression));
    }
  }, [actsProgression, selectedActId]);

  const heroSprite = getHeroNeutralImage(hero.gender);
  const normalEssence = Math.max(0, Math.floor(Number(gameState.normalEssence) || 0));
  const legendaryEssence = Math.max(0, Math.floor(Number(gameState.legendaryEssence) || 0));
  const respecPoints = Math.max(0, Math.floor(Number(gameState.respecPoints) || 0));
  const hasUnspentPoints = (hero.unspent_points || 0) > 0;

  const challenges = normalizeChallenges(gameState.challenges, actsProgression);
  const challengeTotals = getChallengeTotals(challenges, actsProgression);
  const presetEval = evaluateRunModifiers(gameState.savedModifierPreset);

  const selectedAct = ACTS.find((a) => a.id === selectedActId) || ACTS[0];
  const selectedActTotal = getActGauntletMeta(selectedAct.id).total;
  const selectedActRecord = getActChallenge(challenges, selectedAct.id);

  let presetStatusText = 'Story (0%)';
  let presetTone = 'is-story';
  if (presetEval.isChallenge) {
    presetStatusText = `🔥 Heat ${presetEval.heat}`;
    presetTone = 'is-challenge';
  } else if (presetEval.isAssisted) {
    presetStatusText = 'Assisted';
    presetTone = 'is-assisted';
  }

  return (
    <div className="city-hub">
      {/* Slimmer Tappable Hero Banner */}
      <button
        type="button"
        className={`city-hero-card is-tappable ${hasUnspentPoints ? 'has-unspent' : ''} ${isHardcore ? 'is-hardcore' : ''}`}
        onClick={onOpenInventory}
        aria-label={`Open Character Gear and Stats for ${hero.name}${isHardcore ? ', Hardcore Mode' : ''}${hasUnspentPoints ? `, ${hero.unspent_points} unspent stat points` : ''}`}
      >
        {hasUnspentPoints && (
          <span
            className="city-hero-notify-dot"
            title={`${hero.unspent_points} unspent stat point${hero.unspent_points === 1 ? '' : 's'}`}
            aria-hidden="true"
          />
        )}

        <img src={heroSprite} alt={hero.name} className="city-hero-portrait" draggable={false} />

        <div className="city-hero-info">
          <div className="city-hero-top">
            <h2 className="city-hero-name">{hero.name}</h2>
            <div className="city-hero-badges">
              {isHardcore && (
                <span
                  className="city-hardcore-pill"
                  aria-label="Hardcore Mode"
                  title="Hardcore Mode: Permadeath on defeat · No mid-run City retreat"
                >
                  💀 HC
                </span>
              )}
              <span
                className="city-respec-pill"
                aria-label={`${respecPoints} Respec Points`}
                title="Respec Points (+1 per run at 50x Combo)"
              >
                ↻ {respecPoints}
              </span>
              <span className="city-lvl-pill">Lv {hero.level}</span>
            </div>
          </div>

          <div className="city-stat-chips">
            <span>⚔ {heroStats.attack}</span>
            <span>❤ {heroStats.health_full}</span>
            <span>🎯 {heroStats.crit_chance}%</span>
            <span>🛡 {heroStats.parry_window_ms}ms</span>
          </div>

          <div className="city-meta-row">
            <span className="best-combo-badge">Best Combo: {gameState.best_combo || 0}x</span>
            <span
              className="city-essence-inline is-normal"
              aria-label={`${normalEssence} Normal Essence`}
              title="Normal Essence for Common–Epic same-slot Reforging"
            >
              💎 {normalEssence}
            </span>
            <span
              className="city-essence-inline is-legendary"
              aria-label={`${legendaryEssence} Legendary Essence`}
              title="Legendary Essence for Legendary+ same-slot Reforging"
            >
              ✨ {legendaryEssence}
            </span>
            <PlaytimeDisplay playtime={gameState.playtime} />
            <span className="city-hero-tap-hint" aria-hidden="true">Gear &amp; Stats ›</span>
          </div>
        </div>
      </button>

      {/* Compact Expedition Launcher */}
      <section className="expedition-launcher" aria-label="Expedition Launcher">
        <div className="expedition-head">
          <h3 className="acts-heading">Expedition Launcher</h3>
          <span className="acts-subnote">❤ Full HP Restored</span>
        </div>

        {/* Single-Row Act Pill Bar (1-8) */}
        <div className="act-pill-bar" role="tablist" aria-label="Select Act 1 to 8">
          {ACTS.map((act) => {
            const unlocked = actsProgression >= act.actNumber;
            const isSelected = selectedAct.id === act.id;
            const record = getActChallenge(challenges, act.id);
            return (
              <button
                key={act.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`Act ${act.actNumber}: ${act.shortName}${!unlocked ? ' (Locked)' : ''}${record.storyCleared ? ', Story cleared' : ''}${record.maxHeatCleared > 0 ? `, Max Heat ${record.maxHeatCleared}` : ''}`}
                disabled={!unlocked}
                className={[
                  'act-pill',
                  isSelected ? 'is-selected' : '',
                  unlocked ? 'is-unlocked' : 'is-locked',
                  record.storyCleared ? 'is-story-cleared' : '',
                  record.maxHeatCleared > 0 ? 'has-heat' : '',
                ].filter(Boolean).join(' ')}
                onClick={() => setSelectedActId(act.id)}
              >
                {record.storyCleared && (
                  <span className="act-pill-check" aria-hidden="true">✓</span>
                )}
                <span className="act-pill-num">{unlocked ? act.actNumber : '🔒'}</span>
                {unlocked && record.maxHeatCleared > 0 && (
                  <span className="act-pill-heat" aria-hidden="true">🔥{record.maxHeatCleared}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Act Detail Card */}
        <div className="act-detail-card">
          <div className="act-detail-top">
            <div className="act-detail-title-wrap">
              <span className="act-detail-kicker">Act {selectedAct.actNumber}</span>
              <h4 className="act-detail-name">{selectedAct.shortName}</h4>
            </div>
            <div className="act-detail-status">
              {selectedActRecord.storyCleared && (
                <span className="act-detail-story-pill">✓ Story</span>
              )}
              <span className={`act-detail-heat-pill ${selectedActRecord.maxHeatCleared > 0 ? 'has-heat' : ''}`}>
                🔥 {selectedActRecord.maxHeatCleared} / {CHALLENGE_HEAT_MAX}
              </span>
            </div>
          </div>

          <div className="act-detail-meta">
            <span>{selectedAct.levelRange}</span>
            <span aria-hidden="true">·</span>
            <span>{selectedActTotal} Fights</span>
            <span aria-hidden="true">·</span>
            <span>
              Best Heat: {selectedActRecord.maxHeatCleared > 0 ? `🔥 ${selectedActRecord.maxHeatCleared}` : 'None'}
            </span>
          </div>
        </div>

        {/* Dual Launch Buttons */}
        <div className="expedition-launch-row">
          <button
            type="button"
            className="btn-launch-run is-story"
            onClick={() => onStartStoryRun(selectedAct.id)}
          >
            <span className="btn-launch-title">⚔ Story Run</span>
            <span className="btn-launch-sub">Standard · 0% Mods</span>
          </button>

          <button
            type="button"
            className="btn-launch-run is-challenge"
            onClick={() => onOpenChallengeModifiers(selectedAct)}
          >
            <span className="btn-launch-title">🔥 Challenge Run</span>
            <span className="btn-launch-sub">
              {presetEval.isChallenge
                ? `Preset: Heat ${presetEval.heat}`
                : presetEval.isAssisted
                  ? 'Preset: Assisted'
                  : 'Configure Modifiers'}
            </span>
          </button>
        </div>
      </section>

      {/* City Places (2x2 Grid) */}
      <section className="city-places-section" aria-label="City Places">
        <div className="city-places-head">
          <h3 className="acts-heading">City Places</h3>
        </div>

        <div className="city-places-grid">
          {/* Slot 1: Trial Master */}
          <button
            type="button"
            className="city-place-card is-trial-master"
            onClick={onOpenTrialMaster}
          >
            <span className="city-place-icon" aria-hidden="true">🏆</span>
            <div className="city-place-copy">
              <strong className="city-place-title">Trial Master</strong>
              <span className="city-place-sub">
                {challengeTotals.completed} / {challengeTotals.total} Cleared
              </span>
            </div>
          </button>

          {/* Slot 2: Modifiers / Presets */}
          <button
            type="button"
            className={`city-place-card is-modifiers ${presetTone}`}
            onClick={onOpenModifierPresets}
          >
            <span className="city-place-icon" aria-hidden="true">⚙</span>
            <div className="city-place-copy">
              <strong className="city-place-title">Modifiers</strong>
              <span className="city-place-sub">{presetStatusText}</span>
            </div>
          </button>

          {/* Slot 3: Future NPC Placeholder */}
          <div className="city-place-card is-placeholder" aria-disabled="true">
            <span className="city-place-icon" aria-hidden="true">⚒</span>
            <div className="city-place-copy">
              <strong className="city-place-title">Forge</strong>
              <span className="city-place-sub">Coming Soon</span>
            </div>
          </div>

          {/* Slot 4: Future NPC Placeholder */}
          <div className="city-place-card is-placeholder" aria-disabled="true">
            <span className="city-place-icon" aria-hidden="true">🏛</span>
            <div className="city-place-copy">
              <strong className="city-place-title">Sanctum</strong>
              <span className="city-place-sub">Coming Soon</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

CityHub.propTypes = {
  gameState: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  onOpenInventory: PropTypes.func.isRequired,
  onStartStoryRun: PropTypes.func.isRequired,
  onOpenChallengeModifiers: PropTypes.func.isRequired,
  onOpenModifierPresets: PropTypes.func.isRequired,
  onOpenTrialMaster: PropTypes.func.isRequired,
};
