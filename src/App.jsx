import { useEffect, useState } from 'react';
import './App.css';
import {
  DEFAULT_GAME_MODE,
  DEFAULT_GENDER,
  DEFAULT_NAME,
  GAME_MODES,
  GAME_MODE_META,
  GENDER_FEMALE,
  GENDER_MALE,
  HERO_ARCHETYPES,
  isHardcoreMode,
  normalizeGameMode,
} from './data/constants.js';
import { CITY_ID } from './data/locations.js';
import { getHeroNeutralImage, img } from './assets/index.js';
import { unlockAudio } from './engine/audio.js';
import {
  isSaveCompatible,
  isSaveLoadable,
  loadAllSaveSlots,
} from './engine/storage.js';
import GameShell from './components/GameShell.jsx';

const TITLE_BG = img('backgrounds/background-default.jpg');
const BUILD_COMMIT = import.meta.env.VITE_BUILD_COMMIT || 'dev';
const BUILD_TIME = import.meta.env.VITE_BUILD_TIME || '';

const EMPTY_SAVES = {
  [GAME_MODES.SOFTCORE]: {
    [GENDER_MALE]: null,
    [GENDER_FEMALE]: null,
  },
  [GAME_MODES.HARDCORE]: {
    [GENDER_MALE]: null,
    [GENDER_FEMALE]: null,
  },
};

export default function App() {
  const [inGame, setInGame] = useState(false);
  const [heroName, setHeroName] = useState(DEFAULT_NAME);
  const [gender, setGender] = useState(DEFAULT_GENDER);
  const [gameMode, setGameMode] = useState(DEFAULT_GAME_MODE);
  const [selectedSave, setSelectedSave] = useState(null);
  const [savedGames, setSavedGames] = useState(EMPTY_SAVES);

  const refreshSaves = () => {
    setSavedGames(loadAllSaveSlots());
  };

  useEffect(() => {
    refreshSaves();
  }, []);

  const handleStartNew = () => {
    unlockAudio();
    setSelectedSave(null);
    setInGame(true);
  };

  const handleContinue = (save) => {
    if (!isSaveLoadable(save)) return;
    unlockAudio();
    setSelectedSave(save);
    setGender(save.hero.gender);
    setGameMode(normalizeGameMode(save.gameMode));
    setHeroName(save.hero.name || DEFAULT_NAME);
    setInGame(true);
  };

  const handleExitToTitle = () => {
    setInGame(false);
    setSelectedSave(null);
    refreshSaves();
  };

  if (inGame) {
    return (
      <GameShell
        heroName={heroName.trim() || DEFAULT_NAME}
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
  const selectedSlotSave = modeSaves[gender];
  const hasSelectedSlotSave = isSaveLoadable(selectedSlotSave);

  return (
    <div
      className={`game-viewport title-viewport ${isHardcore ? 'is-hardcore-theme' : ''}`}
      style={{ backgroundImage: TITLE_BG ? `url(${TITLE_BG})` : undefined }}
    >
      <div className="game-scrim" />

      <main className="title-shell">
        <header className="title-header">
          <span className="title-kicker">ACTIVE-TIMING RPG</span>
          <h1 className="title-heading">A React Adventure</h1>
          <p className="title-tagline">Nail the timing. Chain combos. Break the Eclipse.</p>
        </header>

        {/* Mode & Archetype Selection */}
        <section className="title-section">
          <div className="title-section-head">
            <h2 className="title-section-label">Mode &amp; Hero</h2>
            <span className={`mode-status-pill ${isHardcore ? 'is-hardcore' : 'is-softcore'}`}>
              {activeModeMeta.icon} {activeModeMeta.label}
            </span>
          </div>

          <div className="game-mode-toggle" role="group" aria-label="Game mode">
            {[GAME_MODES.SOFTCORE, GAME_MODES.HARDCORE].map((modeId) => {
              const meta = GAME_MODE_META[modeId];
              const isSelected = gameMode === modeId;
              const slotCount = [GENDER_MALE, GENDER_FEMALE].filter((cls) => (
                isSaveLoadable(savedGames[modeId]?.[cls])
              )).length;
              return (
                <button
                  key={modeId}
                  type="button"
                  className={`game-mode-btn is-${modeId} ${isSelected ? 'is-selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => setGameMode(modeId)}
                >
                  <span className="game-mode-btn-title">
                    <span aria-hidden="true">{meta.icon}</span>
                    <span>{meta.label}</span>
                  </span>
                  <span className="game-mode-btn-sub">
                    {slotCount}/2 saved
                  </span>
                </button>
              );
            })}
          </div>

          <p className={`game-mode-note ${isHardcore ? 'is-hardcore' : ''}`}>
            {activeModeMeta.tagline}
          </p>

          <div className="archetype-grid">
            {[GENDER_MALE, GENDER_FEMALE].map((opt) => {
              const arch = HERO_ARCHETYPES[opt];
              const isSelected = gender === opt;
              const slotSave = modeSaves[opt];
              const slotLoadable = isSaveLoadable(slotSave);
              return (
                <button
                  key={opt}
                  type="button"
                  className={`archetype-card ${isSelected ? 'is-selected' : ''} ${isHardcore ? 'is-hardcore' : ''}`}
                  onClick={() => setGender(opt)}
                >
                  <img
                    src={getHeroNeutralImage(opt)}
                    alt={`${arch.title} (${opt})`}
                    className="archetype-portrait"
                    draggable={false}
                  />
                  <div className="archetype-meta">
                    <span className="archetype-title">
                      {arch.title}
                      {arch.roleTag ? ` · ${arch.roleTag}` : ''}
                    </span>
                    <span className="archetype-sub">{arch.summary}</span>
                    <span className={`archetype-slot-chip ${slotLoadable ? 'has-save' : 'is-empty'}`}>
                      {slotLoadable
                        ? `${activeModeMeta.shortLabel} Lv ${slotSave.hero.level}`
                        : `${activeModeMeta.shortLabel} Empty`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <label className="hero-name-field">
            <span>Hero Name</span>
            <input
              type="text"
              value={heroName}
              maxLength={22}
              onChange={(e) => setHeroName(e.target.value)}
              placeholder={DEFAULT_NAME}
            />
          </label>

          <button
            type="button"
            className={`rpg-btn ${isHardcore ? 'rpg-btn-hardcore' : 'rpg-btn-primary'} btn-start-game`}
            onClick={handleStartNew}
          >
            {isHardcore
              ? `💀 Start New Hardcore ${HERO_ARCHETYPES[gender].title}`
              : '⚔ Start New Adventure'}
          </button>
          {hasSelectedSlotSave && (
            <p className="title-overwrite-hint">
              Starting new replaces your current {activeModeMeta.label} {HERO_ARCHETYPES[gender].title} save.
            </p>
          )}
        </section>

        {/* Continue Saved Game (mode-specific slots) */}
        <section className="title-section">
          <div className="title-section-head">
            <h2 className="title-section-label">
              {activeModeMeta.label} Expeditions
            </h2>
            <span className="title-slots-hint">4 independent slots</span>
          </div>
          <div className="saves-list">
            {[GENDER_MALE, GENDER_FEMALE].map((opt) => {
              const save = modeSaves[opt];
              const compatible = isSaveCompatible(save);
              const loadable = isSaveLoadable(save);
              const arch = HERO_ARCHETYPES[opt];
              const inActiveGauntlet = loadable && save.locationId && save.locationId !== CITY_ID;
              return (
                <button
                  key={`${gameMode}-${opt}`}
                  type="button"
                  className={`save-slot-btn ${loadable ? 'is-valid' : 'is-empty'} ${isHardcore ? 'is-hardcore' : ''}`}
                  disabled={!loadable}
                  onClick={() => handleContinue(save)}
                >
                  <div className="save-slot-left">
                    <strong>
                      {save && loadable
                        ? save.hero?.name || arch.title
                        : `${arch.title} · ${activeModeMeta.label}`}
                    </strong>
                    <span>
                      {save
                        ? loadable
                          ? `Level ${save.hero.level} · Act ${save.acts_progression}${inActiveGauntlet ? ' · Mid-Run' : ''}`
                          : !compatible
                            ? `Level ${save.hero?.level ?? '?'} (Outdated save — start fresh)`
                            : 'Fallen hero — start a new Hardcore character'
                        : isHardcore
                          ? 'Empty Hardcore slot — start a new hero'
                          : 'Empty slot'}
                    </span>
                  </div>
                  {loadable && (
                    <span className={`save-slot-go ${isHardcore ? 'is-hardcore' : ''}`}>
                      {isHardcore ? '💀 Continue →' : 'Continue →'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </main>

      <div
        className="title-build-version"
        title={BUILD_TIME ? `Build ${BUILD_COMMIT} (${BUILD_TIME})` : `Build ${BUILD_COMMIT}`}
        aria-label={`Build version ${BUILD_COMMIT}`}
      >
        build {BUILD_COMMIT}
        {BUILD_TIME ? ` · ${BUILD_TIME}` : ''}
      </div>
    </div>
  );
}
