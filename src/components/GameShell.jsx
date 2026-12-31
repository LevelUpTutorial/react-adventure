/* Thin top-level GameShell connecting useGameEngine to CityHub, CombatArena,
 * CombatControls, and modals. Replaces the legacy 1,400-line Game.jsx monolith. */
import { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { DEFAULT_GAME_MODE, isHardcoreMode } from '../data/constants.js';
import { CITY_ID } from '../data/locations.js';
import { getActGauntletMeta } from '../data/encounters.js';
import { RUN_MODES } from '../data/modifiers.js';
import { useGameEngine } from '../hooks/useGameEngine.js';
import CityHub from './CityHub.jsx';
import CombatArena from './CombatArena.jsx';
import CombatControls from './CombatControls.jsx';
import SkillsSheet from './SkillsSheet.jsx';
import StoryDialog from './StoryDialog.jsx';
import UpgradeModal from './UpgradeModal.jsx';
import ChestRevealOverlay from './ChestRevealOverlay.jsx';
import LootPopup from './LootPopup.jsx';
import CharacterInventoryDialog from './CharacterInventoryDialog.jsx';
import CityConfirmModal from './CityConfirmModal.jsx';
import PauseModal from './PauseModal.jsx';
import RunSummaryModal from './RunSummaryModal.jsx';
import MechanicsGuideModal from './MechanicsGuideModal.jsx';
import RunModifiersModal from './RunModifiersModal.jsx';
import TrialMasterModal from './TrialMasterModal.jsx';

export default function GameShell({
  heroName,
  gender,
  gameMode = DEFAULT_GAME_MODE,
  savedGameState,
  onExitToTitle,
}) {
  const {
    gameState,
    heroStats,
    effectiveAttackSpeed,
    parryWindowMs,
    precisionWindowMult,
    runMode,
    runHeat,
    isAssisted,
    location,
    isPaused,
    isSfxMuted,
    isMusicMuted,
    toggleSfxMute,
    toggleMusicMute,
    heroCooldownRef,
    heroAttackSpeedRef,
    enemyCooldownRef,
    parryLockoutRef,
    chargeStartRef,
    skillActiveRefs,
    skillCooldownRefs,
    fx,
    modals,
    actions,
  } = useGameEngine({ heroName, gender, gameMode, savedGameState, onExitToTitle });

  const enemyStageRef = useRef(null);
  const [isTrialMasterOpen, setTrialMasterOpen] = useState(false);
  const [modifiersModal, setModifiersModal] = useState({ open: false, act: null });

  const handleParryStateChange = useCallback((parryState) => {
    if (enemyStageRef.current) {
      enemyStageRef.current.dataset.parry = parryState === 'ready' ? 'ready' : 'idle';
    }
  }, []);

  const handleStartStoryRun = useCallback((actId) => {
    setModifiersModal({ open: false, act: null });
    setTrialMasterOpen(false);
    // Story Run forces all 4 modifiers to 0 without modifying savedModifierPreset
    actions.handleTravelToAct(actId, { modifiers: null, savePreset: false });
  }, [actions]);

  const handleOpenChallengeModifiers = useCallback((act) => {
    setModifiersModal({ open: true, act });
  }, []);

  const handleOpenModifierPresets = useCallback(() => {
    setModifiersModal({ open: true, act: null });
  }, []);

  const handleCloseModifiersModal = useCallback(() => {
    setModifiersModal({ open: false, act: null });
  }, []);

  const handleStartModifiedRun = useCallback((actId, chosenModifiers) => {
    setModifiersModal({ open: false, act: null });
    setTrialMasterOpen(false);
    actions.handleTravelToAct(actId, { modifiers: chosenModifiers, savePreset: true });
  }, [actions]);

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
  const isHardcore = isHardcoreMode(gameState);
  const gauntletMeta = getActGauntletMeta(gameState.locationId);
  const gauntletStep = Math.max(1, gameState.gauntlet?.step || 1);
  const gauntletTotal = gameState.gauntlet?.total || gauntletMeta.total;
  const isBossStep = gauntletStep >= gauntletTotal;
  const isMiniBossStep = gauntletStep === gauntletMeta.miniBossIndex;

  return (
    <div className="game-viewport" style={{ backgroundImage: bgUrl ? `url(${bgUrl})` : undefined }}>
      <div className="game-scrim" />

      {/* Non-blocking Screen-Edge FX Layer (Low-HP Vignette, Hero Hit Jolt & Combo Milestone Aura) */}
      <div className="screen-edge-fx" aria-hidden="true">
        <div className={`low-hp-vignette low-hp-${fx.lowHpMode || 'off'}`} />
        {fx.edgeJolt && (
          <div key={fx.edgeJolt.id} className={`edge-hit-jolt jolt-${fx.edgeJolt.intensity}`} />
        )}
        {fx.comboMilestoneFx && (
          <div
            key={fx.comboMilestoneFx.id}
            className={`edge-combo-aura milestone-${fx.comboMilestoneFx.milestone}`}
          />
        )}
      </div>

      <main className={`game-shell ${isCity ? 'mode-city' : 'mode-combat'}`}>
        {/* Compact Top Bar: Full Act Title + Encounter Pill + Icon-Only Audio & Guide Pills */}
        <header className="top-hud">
          <div className="top-hud-left">
            <div className="top-hud-location">
              <span className={`location-dot ${isHardcore ? 'is-hardcore' : ''}`} />
              <span className="location-title" title={location.name}>{location.name}</span>
              {isCity && isHardcore && (
                <span
                  className="run-mode-hud-pill is-hardcore"
                  title="Hardcore Mode: Permadeath on defeat · No mid-run City retreat"
                >
                  💀 HC
                </span>
              )}
            </div>
            {!isCity && (
              <div className="top-hud-pills">
                {isHardcore && (
                  <span
                    className="run-mode-hud-pill is-hardcore"
                    title="Hardcore Mode: Permadeath on defeat · No mid-run City retreat"
                  >
                    💀 HC
                  </span>
                )}
                <span
                  className={`gauntlet-hud-pill ${isBossStep ? 'is-boss' : (isMiniBossStep ? 'is-miniboss' : '')}`}
                  title={isHardcore
                    ? 'Hardcore Gauntlet: Defeat the Act Boss to return safely to City'
                    : 'Returning to City restores full HP and resets Act gauntlet progress'}
                >
                  Encounter {gauntletStep}/{gauntletTotal}
                  {isBossStep ? ' · BOSS' : (isMiniBossStep ? ' · ELITE' : '')}
                </span>
                {runMode === RUN_MODES.CHALLENGE && runHeat > 0 && (
                  <span
                    className="run-mode-hud-pill is-challenge"
                    title={`Challenge Mode · Heat ${runHeat}`}
                  >
                    🔥 {runHeat}
                  </span>
                )}
                {runMode === RUN_MODES.ASSISTED && (
                  <span
                    className="run-mode-hud-pill is-assisted"
                    title="Assisted Mode: Legendaries, Perfect Legendary rerolls, Respec Points, and Challenges disabled"
                  >
                    Assisted
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="top-hud-actions">
            <div className="hud-audio-group" role="group" aria-label="Audio controls">
              <button
                type="button"
                className={`hud-audio-toggle ${isSfxMuted ? 'is-muted' : 'is-active'}`}
                onClick={toggleSfxMute}
                aria-pressed={!isSfxMuted}
                aria-label={isSfxMuted ? 'Unmute sound effects' : 'Mute sound effects'}
                title={isSfxMuted ? 'SFX: Off (tap to enable)' : 'SFX: On (tap to mute)'}
              >
                <svg className="hud-audio-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
                  {isSfxMuted ? (
                    <path
                      d="M16 9l5 6M21 9l-5 6"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  ) : (
                    <>
                      <path
                        d="M16.5 8.5a4.5 4.5 0 010 7"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                      <path
                        d="M19.2 6a8 8 0 010 12"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </>
                  )}
                </svg>
              </button>
              <button
                type="button"
                className={`hud-audio-toggle ${isMusicMuted ? 'is-muted' : 'is-active'}`}
                onClick={toggleMusicMute}
                aria-pressed={!isMusicMuted}
                aria-label={isMusicMuted ? 'Unmute music' : 'Mute music'}
                title={isMusicMuted ? 'Music: Off (tap to enable)' : 'Music: On (tap to mute)'}
              >
                <svg className="hud-audio-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M9 17.5a2.5 2.5 0 11-2-2.45V6.5l11-2v9.55a2.5 2.5 0 11-2-2.45V7.9l-7 1.27v8.33z"
                    fill="currentColor"
                  />
                  {isMusicMuted && (
                    <path
                      d="M4 4l16 16"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  )}
                </svg>
              </button>
            </div>
            <button
              type="button"
              className={`hud-guide-toggle ${modals.isGuideOpen ? 'is-open' : ''}`}
              onClick={actions.handleToggleGuide}
              aria-label="Mechanics guide"
              aria-expanded={modals.isGuideOpen}
              aria-haspopup="dialog"
              title="Mechanics guide"
            >
              ?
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
            onStartStoryRun={handleStartStoryRun}
            onOpenChallengeModifiers={handleOpenChallengeModifiers}
            onOpenModifierPresets={handleOpenModifierPresets}
            onOpenTrialMaster={() => setTrialMasterOpen(true)}
          />
        ) : (
          <div className="combat-layout">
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
              precisionWindowMult={precisionWindowMult}
              heroCooldownRef={heroCooldownRef}
              heroAttackSpeedRef={heroAttackSpeedRef}
              enemyCooldownRef={enemyCooldownRef}
              parryLockoutRef={parryLockoutRef}
              chargeStartRef={chargeStartRef}
              skillActiveRefs={skillActiveRefs}
              skillCooldownRefs={skillCooldownRefs}
              isPaused={isPaused}
              comboMilestoneFx={fx.comboMilestoneFx}
              onParryStateChange={handleParryStateChange}
              onStrikePress={actions.handleStrikePress}
              onStrikeRelease={actions.handleStrikeRelease}
              onCounter={actions.handleCounter}
              onSelectEnchantment={actions.handleSelectEnchantment}
              onOpenSkills={actions.handleOpenSkills}
              onReturnToCity={actions.handleRequestCityRetreat}
              onPause={actions.handleOpenPause}
            />
          </div>
        )}
      </main>

      {/* Modals & Overlays */}
      {modals.activeStory && (
        <StoryDialog
          title={modals.activeStory.title}
          content={modals.activeStory.content}
          buttonLabel={modals.activeStory.buttonLabel}
          onClose={actions.handleCloseStory}
        />
      )}

      <UpgradeModal
        show={modals.showUpgradeModal}
        level={gameState.hero.level}
        remainingPicks={modals.pendingUpgrades}
        hero={gameState.hero}
        upgrades={modals.upgradeOptions}
        rerollsLeft={modals.levelupRerollsLeft}
        canReroll={modals.canRerollUpgrades}
        onChoose={actions.handleChooseUpgrade}
        onPickStart={actions.handleUpgradePickStart}
        onReroll={actions.handleRerollUpgrades}
        onRerollStart={actions.handleUpgradeRerollStart}
      />

      <ChestRevealOverlay
        show={modals.showChestReveal}
        chestState={modals.chestReveal}
        onTap={actions.handleTapChest}
        onSkip={actions.handleSkipChest}
      />

      <LootPopup
        show={modals.showLootPopup}
        hero={gameState.hero}
        newItem={modals.pendingLoot}
        normalEssence={gameState.normalEssence || 0}
        legendaryEssence={gameState.legendaryEssence || 0}
        isAssisted={isAssisted}
        onEquip={actions.handleEquipLoot}
        onKeep={actions.handleKeepLoot}
        onReforge={actions.handleReforgeLoot}
      />

      <CharacterInventoryDialog
        show={modals.isInventoryOpen}
        hero={gameState.hero}
        heroStats={heroStats}
        normalEssence={gameState.normalEssence || 0}
        legendaryEssence={gameState.legendaryEssence || 0}
        respecPoints={gameState.respecPoints || 0}
        onClose={actions.handleCloseInventory}
        onUpgradeStat={actions.handleAllocateStat}
        onRefundStat={actions.handleRefundStat}
        onRespecAll={actions.handleRespecAllStats}
      />

      <RunModifiersModal
        show={isCity && modifiersModal.open}
        act={modifiersModal.act}
        initialModifiers={gameState.savedModifierPreset}
        onSavePreset={actions.handleSaveModifierPreset}
        onStartRun={modifiersModal.act ? handleStartModifiedRun : null}
        onClose={handleCloseModifiersModal}
      />

      <TrialMasterModal
        show={isCity && isTrialMasterOpen}
        challenges={gameState.challenges}
        actsProgression={gameState.acts_progression}
        onClose={() => setTrialMasterOpen(false)}
      />

      {fx.essenceToast && (
        <div
          key={fx.essenceToast.id}
          className={`essence-salvage-toast ${fx.essenceToast.essenceType === 'normal' ? 'is-normal' : 'is-legendary'}`}
          role="status"
          aria-live="polite"
        >
          +{fx.essenceToast.amount} {fx.essenceToast.essenceType === 'normal' ? '💎 Normal Essence' : '✨ Legendary Essence'}
        </div>
      )}

      {fx.respecToast && (
        <div
          key={fx.respecToast.id}
          className="respec-earned-toast"
          role="status"
          aria-live="polite"
        >
          ↻ {fx.respecToast.text}
        </div>
      )}

      <SkillsSheet
        show={modals.isSkillsOpen}
        combo={gameState.attack_combo}
        skills={gameState.skills}
        skillRefund={heroStats.affixTotals?.skillRefund || 0}
        isInCombat={Boolean(gameState.hero.isInCombat && gameState.active_enemy)}
        onUseSkill={actions.handleUseSkill}
        onClose={() => actions.setSkillsOpen(false)}
      />

      <CityConfirmModal
        show={!isHardcore && modals.isCityConfirmOpen && !modals.showRunSummary}
        actName={location.name}
        encounterStep={gauntletStep}
        encounterTotal={gauntletTotal}
        combo={gameState.attack_combo}
        onContinue={actions.handleCancelCityRetreat}
        onConfirmRetreat={actions.handleConfirmCityRetreat}
      />

      <PauseModal
        show={isHardcore && modals.isPauseOpen && !modals.showRunSummary}
        actName={location.name}
        encounterStep={gauntletStep}
        encounterTotal={gauntletTotal}
        combo={gameState.attack_combo}
        onResume={actions.handleClosePause}
      />

      <RunSummaryModal
        show={modals.showRunSummary}
        summary={modals.runSummary}
        onReturnToCity={actions.handleFinalizeReturnToCity}
        onHardcoreExit={actions.handleHardcoreDeathExit}
      />

      <MechanicsGuideModal
        show={modals.isGuideOpen}
        isInCombat={!isCity}
        onClose={() => actions.setGuideOpen(false)}
      />
    </div>
  );
}

GameShell.propTypes = {
  heroName: PropTypes.string.isRequired,
  gender: PropTypes.string.isRequired,
  gameMode: PropTypes.string,
  savedGameState: PropTypes.object,
  onExitToTitle: PropTypes.func,
};
