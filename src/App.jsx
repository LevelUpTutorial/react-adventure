import { useEffect, useState } from 'react';
import './App.css';
import {
  DEFAULT_GAME_MODE,
  DEFAULT_GENDER,
  DEFAULT_NAME,
  GAME_MODES,
  GAME_MODE_META,
  HERO_ARCHETYPES,
  isHardcoreMode,
  normalizeGameMode,
} from './data/constants.js';
import { TITLE_MUSIC_ID, getHeroNeutralImage, img } from './assets/index.js';
import { stopMusic, unlockAudio, updateMusicContext } from './engine/audio.js';
import { isSaveLoadable, loadAllSaveSlots } from './engine/storage.js';
import GameShell from './components/GameShell.jsx';
import {
  HERO_SLOT_ORDER,
  getActionDockModel,
  getModeSlotCount,
  getSlotSummary,
  sanitizeHeroName,
} from './components/titleScreenState.js';

const TITLE_BG = img('backgrounds/background-default.jpg');
const BUILD_COMMIT = import.meta.env.VITE_BUILD_COMMIT || 'dev';
const BUILD_TIME = import.meta.env.VITE_BUILD_TIME || '';

const EMPTY_SAVES = {
  [GAME_MODES.SOFTCORE]: {
    male: null,
    female: null,
  },
  [GAME_MODES.HARDCORE]: {
    male: null,
    female: null,
  },
};

function getModeEmoji(modeId) {
  return modeId === GAME_MODES.HARDCORE ? '💀' : '🛡️';
}

export default function App() {
  const [inGame, setInGame] = useState(false);
  const [heroName, setHeroName] = useState(DEFAULT_NAME);
  const [gender, setGender] = useState(DEFAULT_GENDER);
  const [gameMode, setGameMode] = useState(DEFAULT_GAME_MODE);
  const [selectedSave, setSelectedSave] = useState(null);
  const [savedGames, setSavedGames] = useState(EMPTY_SAVES);
  const [overwriteModalOpen, setOverwriteModalOpen] = useState(false);
  const [overwriteHeroName, setOverwriteHeroName] = useState(DEFAULT_NAME);

  const refreshSaves = () => {
    setSavedGames(loadAllSaveSlots());
  };

  useEffect(() => {
    refreshSaves();
  }, []);

  /* Play drop-in Title Screen music (if 1+ title_* files exist and !musicMuted)
   * with a one-time pointer/key gesture unlock listener for mobile autoplay policies.
   * Transitioning to inGame intentionally preserves active decks so City/Act crossfades smoothly. */
  useEffect(() => {
    if (inGame) return undefined;

    updateMusicContext({ locationId: TITLE_MUSIC_ID });

    let gestureHandled = false;
    const handleFirstGesture = () => {
      if (gestureHandled) return;
      gestureHandled = true;
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      unlockAudio();
    };

    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture);

    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [inGame]);

  useEffect(() => () => {
    stopMusic();
  }, []);

  useEffect(() => {
    if (!overwriteModalOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOverwriteModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [overwriteModalOpen]);

  const handleStartNew = (nameOverride) => {
    const resolvedName = sanitizeHeroName(
      typeof nameOverride === 'string' ? nameOverride : heroName,
    );
    unlockAudio();
    setOverwriteModalOpen(false);
    setHeroName(resolvedName);
    setSelectedSave(null);
    setInGame(true);
  };

  const handleOpenOverwriteModal = () => {
    setOverwriteHeroName(DEFAULT_NAME);
    setOverwriteModalOpen(true);
  };

  const handleCancelOverwriteModal = () => {
    setOverwriteModalOpen(false);
  };

  const handleConfirmOverwriteStart = (event) => {
    event.preventDefault();
    handleStartNew(overwriteHeroName);
  };

  const handleContinue = (save) => {
    if (!isSaveLoadable(save)) return;
    unlockAudio();
    setOverwriteModalOpen(false);
    setSelectedSave(save);
    setGender(save.hero.gender);
    setGameMode(normalizeGameMode(save.gameMode));
    setInGame(true);
  };

  const handleExitToTitle = () => {
    setInGame(false);
    setSelectedSave(null);
    setOverwriteModalOpen(false);
    refreshSaves();
  };

  if (inGame) {
    const activeHeroName = selectedSave
      ? sanitizeHeroName(selectedSave.hero?.name)
      : sanitizeHeroName(heroName);
    return (
      <GameShell
        heroName={activeHeroName}
        gender={gender}
        gameMode={gameMode}
        savedGameState={selectedSave}
        onExitToTitle={handleExitToTitle}
      />
    );
  }

  const isHardcore = isHardcoreMode(gameMode);
  const activeModeMeta = GAME_MODE_META[gameMode] || GAME_MODE_META[DEFAULT_GAME_MODE];
  const modeSaves = savedGames[gameMode] || EMPTY_SAVES[DEFAULT_GAME_MODE];
  const dock = getActionDockModel({ gameMode, gender, savedGames });

  return (
    <div
      className={`game-viewport title-viewport ${isHardcore ? 'is-hardcore-theme' : ''}`}
      style={{ backgroundImage: TITLE_BG ? `url(${TITLE_BG})` : undefined }}
    >
      <div className="game-scrim" />

      <main className="title-shell">
        <div className="title-content">
          <header className="title-header">
            <span className="title-kicker">ACTIVE-TIMING RPG</span>
            <h1 className="title-heading">A React Adventure</h1>
            <p className="title-tagline">Nail the timing. Chain combos. Break the Eclipse.</p>
          </header>

          {/* Compact Mode Switcher */}
          <section className="title-mode-block" aria-label="Game mode selection">
            <div className="game-mode-toggle" role="group" aria-label="Game mode">
              {[GAME_MODES.SOFTCORE, GAME_MODES.HARDCORE].map((modeId) => {
                const meta = GAME_MODE_META[modeId];
                const isSelected = gameMode === modeId;
                const slotCount = getModeSlotCount(savedGames, modeId);
                return (
                  <button
                    key={modeId}
                    type="button"
                    className={`game-mode-btn is-${modeId} ${isSelected ? 'is-selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setGameMode(modeId);
                      setOverwriteModalOpen(false);
                    }}
                  >
                    <span className="game-mode-btn-title">
                      <span aria-hidden="true">{getModeEmoji(modeId)}</span>
                      <span>{meta.label}</span>
                    </span>
                    <span className="game-mode-btn-sub">
                      ({slotCount}/2 Saved)
                    </span>
                  </button>
                );
              })}
            </div>

            <p className={`game-mode-note ${isHardcore ? 'is-hardcore' : 'is-softcore'}`}>
              {activeModeMeta.tagline}
            </p>
          </section>

          {/* Unified Hero & Save Cards */}
          <section className="archetype-grid" aria-label="Hero class and save selection">
            {HERO_SLOT_ORDER.map((opt) => {
              const arch = HERO_ARCHETYPES[opt];
              const isSelected = gender === opt;
              const slotSummary = getSlotSummary(modeSaves[opt], gameMode);
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={isSelected}
                  className={`archetype-card ${isSelected ? 'is-selected' : ''} ${isHardcore ? 'is-hardcore' : ''}`}
                  onClick={() => {
                    setGender(opt);
                    setOverwriteModalOpen(false);
                  }}
                >
                  <div className="archetype-portrait-frame">
                    <img
                      src={getHeroNeutralImage(opt)}
                      alt={`${arch.title} (${opt})`}
                      className="archetype-portrait"
                      draggable={false}
                    />
                  </div>
                  <div className="archetype-meta">
                    <span className="archetype-title">
                      {arch.title}
                      {arch.roleTag ? ` · ${arch.roleTag}` : ''}
                    </span>
                    <span className="archetype-sub">{arch.summary}</span>
                    {slotSummary.isOccupied && (
                      <span className="archetype-hero-name" title={slotSummary.heroName}>
                        {slotSummary.heroName}
                      </span>
                    )}
                    <span
                      className={`archetype-slot-chip ${slotSummary.isOccupied ? 'has-save' : 'is-empty'}`}
                    >
                      {slotSummary.statusPillLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </section>

          {/* Context-Aware Action Dock */}
          <section
            className={`title-action-dock ${isHardcore ? 'is-hardcore' : 'is-softcore'}`}
            aria-label="Expedition actions"
          >
            {dock.hasSave ? (
              <>
                <div className={`action-dock-eyebrow ${isHardcore ? 'is-hardcore' : ''}`}>
                  {dock.eyebrow}
                </div>

                <button
                  type="button"
                  className={`rpg-btn title-continue-btn ${isHardcore ? 'rpg-btn-hardcore' : 'rpg-btn-primary'}`}
                  onClick={() => handleContinue(dock.save)}
                >
                  <span className="title-cta-main">
                    <span aria-hidden="true">▶</span>
                    <span>{dock.primaryLabel}</span>
                  </span>
                  <span className="title-cta-sub">{dock.primarySubLabel}</span>
                </button>

                <div className="action-dock-secondary-group">
                  <button
                    type="button"
                    className="rpg-btn title-secondary-btn"
                    onClick={handleOpenOverwriteModal}
                  >
                    <span aria-hidden="true">↻</span>
                    <span>{dock.secondaryLabel}</span>
                  </button>
                  <p className="title-action-footnote">{dock.secondarySubLabel}</p>
                </div>
              </>
            ) : (
              <>
                <label className="hero-name-field">
                  <span className="hero-name-label">Hero Name</span>
                  <span className="hero-name-input-wrap">
                    <input
                      type="text"
                      value={heroName}
                      maxLength={22}
                      onChange={(e) => setHeroName(e.target.value)}
                      placeholder={DEFAULT_NAME}
                    />
                    <span className="hero-name-edit-icon" aria-hidden="true">✎</span>
                  </span>
                </label>

                <button
                  type="button"
                  className={`rpg-btn title-start-btn ${isHardcore ? 'rpg-btn-hardcore' : 'rpg-btn-primary'}`}
                  onClick={() => handleStartNew()}
                >
                  <span aria-hidden="true">{isHardcore ? '💀' : '⚔️'}</span>
                  <span>{dock.primaryLabel}</span>
                </button>

                <p className="title-action-footnote">{dock.primarySubLabel}</p>
              </>
            )}
          </section>
        </div>

        <footer
          className="title-build-version"
          title={BUILD_TIME ? `Build ${BUILD_COMMIT} (${BUILD_TIME})` : `Build ${BUILD_COMMIT}`}
          aria-label={`Build version ${BUILD_COMMIT}`}
        >
          build {BUILD_COMMIT}
          {BUILD_TIME ? ` · ${BUILD_TIME}` : ''}
        </footer>
      </main>

      {/* New Hero / Overwrite Confirmation Modal */}
      {overwriteModalOpen && dock.hasSave && (
        <div
          className="rpg-modal-backdrop"
          onClick={handleCancelOverwriteModal}
          role="presentation"
        >
          <form
            className={`rpg-modal title-overwrite-modal ${isHardcore ? 'is-hardcore' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="overwrite-modal-title"
            onClick={(event) => event.stopPropagation()}
            onSubmit={handleConfirmOverwriteStart}
          >
            <div className={`rpg-modal-header title-overwrite-header ${isHardcore ? 'is-hardcore' : ''}`}>
              <div>
                <span className="title-overwrite-kicker">
                  {getModeEmoji(gameMode)} {dock.modeLabel} · {dock.classTitle}
                </span>
                <h2 id="overwrite-modal-title" className="rpg-modal-title">
                  Start New Adventure?
                </h2>
              </div>
              <button
                type="button"
                className="rpg-close-btn title-overwrite-close"
                aria-label="Close dialog"
                onClick={handleCancelOverwriteModal}
              >
                ✕
              </button>
            </div>

            <div className="rpg-modal-body title-overwrite-body">
              <div className={`title-overwrite-warning ${isHardcore ? 'is-hardcore' : ''}`}>
                <span aria-hidden="true">⚠️</span>
                <span>{dock.overwriteWarning}</span>
              </div>

              <label className="hero-name-field">
                <span className="hero-name-label">Hero Name</span>
                <span className="hero-name-input-wrap">
                  <input
                    type="text"
                    value={overwriteHeroName}
                    maxLength={22}
                    onChange={(e) => setOverwriteHeroName(e.target.value)}
                    placeholder={DEFAULT_NAME}
                    autoFocus
                  />
                  <span className="hero-name-edit-icon" aria-hidden="true">✎</span>
                </span>
              </label>
            </div>

            <div className="title-overwrite-actions">
              <button
                type="button"
                className="rpg-btn rpg-btn-secondary"
                onClick={handleCancelOverwriteModal}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`rpg-btn ${isHardcore ? 'rpg-btn-hardcore' : 'rpg-btn-danger'}`}
              >
                Start New Run
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
