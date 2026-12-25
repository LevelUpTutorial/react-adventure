import { useEffect, useState } from 'react';
import './App.css';
import {
  DEFAULT_GENDER,
  DEFAULT_NAME,
  GENDER_FEMALE,
  GENDER_MALE,
  HERO_ARCHETYPES,
} from './data/constants.js';
import { getHeroNeutralImage, img } from './assets/index.js';
import { unlockAudio } from './engine/audio.js';
import { isSaveCompatible, loadGameState } from './engine/storage.js';
import GameShell from './components/GameShell.jsx';

const TITLE_BG = img('backgrounds/background-default.jpg');
const BUILD_COMMIT = import.meta.env.VITE_BUILD_COMMIT || 'dev';
const BUILD_TIME = import.meta.env.VITE_BUILD_TIME || '';

export default function App() {
  const [inGame, setInGame] = useState(false);
  const [heroName, setHeroName] = useState(DEFAULT_NAME);
  const [gender, setGender] = useState(DEFAULT_GENDER);
  const [selectedSave, setSelectedSave] = useState(null);
  const [savedGames, setSavedGames] = useState({
    [GENDER_MALE]: null,
    [GENDER_FEMALE]: null,
  });

  const refreshSaves = () => {
    setSavedGames({
      [GENDER_MALE]: loadGameState(GENDER_MALE),
      [GENDER_FEMALE]: loadGameState(GENDER_FEMALE),
    });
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
    if (!isSaveCompatible(save)) return;
    unlockAudio();
    setSelectedSave(save);
    setGender(save.hero.gender);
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
        savedGameState={selectedSave}
        onExitToTitle={handleExitToTitle}
      />
    );
  }

  return (
    <div
      className="game-viewport title-viewport"
      style={{ backgroundImage: TITLE_BG ? `url(${TITLE_BG})` : undefined }}
    >
      <div className="game-scrim" />

      <main className="title-shell">
        <header className="title-header">
          <span className="title-kicker">ACTIVE-TIMING RPG</span>
          <h1 className="title-heading">A React Adventure</h1>
          <p className="title-tagline">Nail the timing. Chain combos. Break the Eclipse.</p>
        </header>

        {/* Archetype Selection */}
        <section className="title-section">
          <h2 className="title-section-label">Choose Your Hero</h2>
          <div className="archetype-grid">
            {[GENDER_MALE, GENDER_FEMALE].map((opt) => {
              const arch = HERO_ARCHETYPES[opt];
              const isSelected = gender === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  className={`archetype-card ${isSelected ? 'is-selected' : ''}`}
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
            className="rpg-btn rpg-btn-primary btn-start-game"
            onClick={handleStartNew}
          >
            ⚔ Start New Adventure
          </button>
        </section>

        {/* Continue Saved Game */}
        <section className="title-section">
          <h2 className="title-section-label">Saved Expeditions</h2>
          <div className="saves-list">
            {[GENDER_MALE, GENDER_FEMALE].map((opt) => {
              const save = savedGames[opt];
              const compatible = isSaveCompatible(save);
              const arch = HERO_ARCHETYPES[opt];
              return (
                <button
                  key={opt}
                  type="button"
                  className={`save-slot-btn ${compatible ? 'is-valid' : 'is-empty'}`}
                  disabled={!compatible}
                  onClick={() => handleContinue(save)}
                >
                  <div className="save-slot-left">
                    <strong>{save ? save.hero?.name || arch.title : `${arch.title} Slot`}</strong>
                    <span>
                      {save
                        ? compatible
                          ? `Level ${save.hero.level} · Act ${save.acts_progression}`
                          : `Level ${save.hero?.level ?? '?'} (Outdated save — start fresh)`
                        : 'Empty slot'}
                    </span>
                  </div>
                  {compatible && <span className="save-slot-go">Continue →</span>}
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
