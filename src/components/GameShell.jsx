/* Thin top-level GameShell connecting useGameEngine to CityHub, CombatArena,
 * CombatControls, and modals. Replaces the legacy 1,400-line Game.jsx monolith. */
import { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { CITY_ID } from '../data/locations.js';
import { GAUNTLET_MINIBOSS_INDEX, GAUNTLET_TOTAL_ENCOUNTERS } from '../data/encounters.js';
import { useGameEngine } from '../hooks/useGameEngine.js';
import CityHub from './CityHub.jsx';
import ComboBanner from './ComboBanner.jsx';
import CombatArena from './CombatArena.jsx';
import CombatControls from './CombatControls.jsx';
import EnchantmentSheet from './EnchantmentSheet.jsx';
import SkillsSheet from './SkillsSheet.jsx';
import StoryDialog from './StoryDialog.jsx';
import UpgradeModal from './UpgradeModal.jsx';
import ChestRevealOverlay from './ChestRevealOverlay.jsx';
import LootPopup from './LootPopup.jsx';
import CharacterInventoryDialog from './CharacterInventoryDialog.jsx';
import CityConfirmModal from './CityConfirmModal.jsx';
import RunSummaryModal from './RunSummaryModal.jsx';

export default function GameShell({ heroName, gender, savedGameState, onExitToTitle }) {
  const {
    gameState,
    heroStats,
    effectiveAttackSpeed,
    parryWindowMs,
    location,
    isPaused,
    isMuted,
    toggleMute,
    heroCooldownRef,
    heroAttackSpeedRef,
    enemyCooldownRef,
    parryLockoutRef,
    chargeStartRef,
    fx,
    modals,
    actions,
  } = useGameEngine({ heroName, gender, savedGameState });

  const enemyStageRef = useRef(null);

  const handleParryStateChange = useCallback((parryState) => {
    if (enemyStageRef.current) {
      enemyStageRef.current.dataset.parry = parryState === 'ready' ? 'ready' : 'idle';
    }
  }, []);

  // Track viewport orientation to pick crisp portrait vs widescreen background
  const [isWidescreen, setIsWidescreen] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : false),
  );

  useEffect(() => {
    const onResize = () => setIsWidescreen(window.innerWidth > window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const bgUrl = isWidescreen ? location.bg_widescreen : location.bg_portrait;
  const isCity = gameState.locationId === CITY_ID;
  const gauntletStep = Math.max(1, gameState.gauntlet?.step || 1);
  const gauntletTotal = gameState.gauntlet?.total || GAUNTLET_TOTAL_ENCOUNTERS;
  const isBossStep = gauntletStep >= gauntletTotal;
  const isMiniBossStep = gauntletStep === GAUNTLET_MINIBOSS_INDEX;

  return (
    <div className="game-viewport" style={{ backgroundImage: bgUrl ? `url(${bgUrl})` : undefined }}>
      <div className="game-scrim" />

      <main className={`game-shell ${isCity ? 'mode-city' : 'mode-combat'}`}>
        {/* Compact Top Bar */}
        <header className="top-hud">
          <div className="top-hud-location">
            <span className="location-dot" />
            <span className="location-title">{location.name}</span>
          </div>
          <div className="top-hud-actions">
            {!isCity && (
              <span
                className={`gauntlet-hud-pill ${isBossStep ? 'is-boss' : (isMiniBossStep ? 'is-miniboss' : '')}`}
                title="Returning to City restores full HP and resets Act gauntlet progress"
              >
                Encounter {gauntletStep}/{gauntletTotal}
                {isBossStep ? ' · BOSS' : (isMiniBossStep ? ' · ELITE' : '')}
              </span>
            )}
            <button
              type="button"
              className="hud-icon-btn"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              title={isMuted ? 'Unmute audio' : 'Mute audio'}
            >
              {isMuted ? '🔇' : '🔊'}
            </button>
            {isCity && onExitToTitle && (
              <button
                type="button"
                className="hud-icon-btn"
                onClick={onExitToTitle}
                aria-label="Title screen"
                title="Title screen"
              >
                ⌂
              </button>
            )}
          </div>
        </header>

        {isCity ? (
          <CityHub
            gameState={gameState}
            heroStats={heroStats}
            onOpenInventory={() => actions.setInventoryOpen(true)}
            onTravelToAct={actions.handleTravelToAct}
          />
        ) : (
          <div className="combat-layout">
            <ComboBanner
              combo={gameState.attack_combo}
              comboShield={gameState.combo_shield}
              shieldCharge={gameState.shield_charge}
              heroShield={gameState.hero.shield}
              shieldMax={heroStats.shield_max}
            />

            <CombatArena
              gameState={gameState}
              heroStats={heroStats}
              enemyStageRef={enemyStageRef}
              fx={fx}
            />

            <CombatControls
              gameState={gameState}
              heroStats={heroStats}
              effectiveAttackSpeed={effectiveAttackSpeed}
              parryWindowMs={parryWindowMs}
              heroCooldownRef={heroCooldownRef}
              heroAttackSpeedRef={heroAttackSpeedRef}
              enemyCooldownRef={enemyCooldownRef}
              parryLockoutRef={parryLockoutRef}
              chargeStartRef={chargeStartRef}
              isPaused={isPaused}
              onParryStateChange={handleParryStateChange}
              onStrikePress={actions.handleStrikePress}
              onStrikeRelease={actions.handleStrikeRelease}
              onCounter={actions.handleCounter}
              onOpenEnchantments={() => actions.setEnchantmentOpen(true)}
              onOpenSkills={() => actions.setSkillsOpen(true)}
              onReturnToCity={actions.handleRequestCityRetreat}
            />
          </div>
        )}
      </main>

      {/* Modals & Overlays */}
      {modals.activeStory && (
        <StoryDialog
          title={modals.activeStory.title}
          content={modals.activeStory.content}
          onClose={actions.handleCloseStory}
        />
      )}

      <UpgradeModal
        show={modals.pendingUpgrades > 0 && !modals.activeStory}
        level={gameState.hero.level}
        remainingPicks={modals.pendingUpgrades}
        upgrades={modals.upgradeOptions}
        onChoose={actions.handleChooseUpgrade}
      />

      <ChestRevealOverlay
        loot={modals.chestReveal}
        onSkip={actions.handleSkipChest}
      />

      <LootPopup
        show={Boolean(modals.pendingLoot && modals.pendingUpgrades === 0 && !modals.activeStory)}
        hero={gameState.hero}
        newItem={modals.pendingLoot}
        onEquip={actions.handleEquipLoot}
        onKeep={actions.handleKeepLoot}
      />

      <CharacterInventoryDialog
        show={modals.isInventoryOpen}
        hero={gameState.hero}
        heroStats={heroStats}
        onClose={actions.handleCloseInventory}
        onUpgradeStat={actions.handleAllocateStat}
        onRefundStat={actions.handleRefundStat}
      />

      <EnchantmentSheet
        show={modals.isEnchantmentOpen}
        currentId={gameState.hero.current_enchantment}
        onSelect={actions.handleSelectEnchantment}
        onClose={() => actions.setEnchantmentOpen(false)}
      />

      <SkillsSheet
        show={modals.isSkillsOpen}
        combo={gameState.attack_combo}
        enchantmentId={gameState.hero.current_enchantment}
        skillRefund={heroStats.affixTotals?.skillRefund || 0}
        isInCombat={Boolean(gameState.hero.isInCombat && gameState.active_enemy)}
        onUseSkill={actions.handleUseSkill}
        onClose={() => actions.setSkillsOpen(false)}
      />

      <CityConfirmModal
        show={modals.isCityConfirmOpen && !modals.showRunSummary}
        actName={location.name}
        encounterStep={gauntletStep}
        encounterTotal={gauntletTotal}
        combo={gameState.attack_combo}
        onContinue={actions.handleCancelCityRetreat}
        onConfirmRetreat={actions.handleConfirmCityRetreat}
      />

      <RunSummaryModal
        show={modals.showRunSummary}
        summary={modals.runSummary}
        onReturnToCity={actions.handleFinalizeReturnToCity}
      />
    </div>
  );
}

GameShell.propTypes = {
  heroName: PropTypes.string.isRequired,
  gender: PropTypes.string.isRequired,
  savedGameState: PropTypes.object,
  onExitToTitle: PropTypes.func,
};
