/* Pure Title Screen view-model helpers for unified 4-slot Softcore/Hardcore
 * hero selection and context-aware Action Dock formatting. */
import {
  DEFAULT_GAME_MODE,
  DEFAULT_GENDER,
  DEFAULT_NAME,
  GAME_MODE_META,
  GENDER_FEMALE,
  GENDER_MALE,
  HERO_ARCHETYPES,
  isHardcoreMode,
  normalizeGameMode,
} from '../data/constants.js';
import { isSaveLoadable } from '../engine/storage.js';

export const HERO_SLOT_ORDER = Object.freeze([GENDER_MALE, GENDER_FEMALE]);

export function sanitizeHeroName(rawName) {
  const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
  return trimmed || DEFAULT_NAME;
}

export function getModeSlotCount(savedGames, modeId) {
  const mode = normalizeGameMode(modeId);
  const modeSaves = savedGames?.[mode];
  return HERO_SLOT_ORDER.filter((cls) => isSaveLoadable(modeSaves?.[cls])).length;
}

export function getSlotSummary(save, modeId = DEFAULT_GAME_MODE) {
  const mode = normalizeGameMode(modeId);
  const modeMeta = GAME_MODE_META[mode] || GAME_MODE_META[DEFAULT_GAME_MODE];
  const isOccupied = isSaveLoadable(save);

  if (!isOccupied) {
    return {
      isOccupied: false,
      heroName: null,
      level: null,
      actNumber: null,
      statusPillLabel: `${modeMeta.shortLabel} Empty`,
    };
  }

  const heroName = sanitizeHeroName(save.hero?.name);
  const level = Number.isFinite(save.hero?.level) ? save.hero.level : 1;
  const actNumber = Number.isFinite(save.acts_progression) ? save.acts_progression : 1;

  return {
    isOccupied: true,
    heroName,
    level,
    actNumber,
    statusPillLabel: `${modeMeta.shortLabel} Lv ${level} · Act ${actNumber}`,
  };
}

export function getActionDockModel({ gameMode, gender, savedGames }) {
  const mode = normalizeGameMode(gameMode);
  const isHardcore = isHardcoreMode(mode);
  const modeMeta = GAME_MODE_META[mode] || GAME_MODE_META[DEFAULT_GAME_MODE];
  const archetype = HERO_ARCHETYPES[gender] || HERO_ARCHETYPES[DEFAULT_GENDER];
  const slotSave = savedGames?.[mode]?.[archetype.gender] ?? null;
  const slot = getSlotSummary(slotSave, mode);

  if (slot.isOccupied) {
    return {
      mode,
      isHardcore,
      modeLabel: modeMeta.label,
      classTitle: archetype.title,
      hasSave: true,
      save: slotSave,
      slot,
      eyebrow: `SELECTED: ${archetype.title} (Level ${slot.level} · Act ${slot.actNumber})`,
      primaryLabel: 'CONTINUE EXPEDITION',
      primarySubLabel: `Play ${slot.heroName} · Act ${slot.actNumber}`,
      secondaryLabel: 'Start New Adventure',
      secondarySubLabel: `Replaces current ${modeMeta.label} ${archetype.title} save`,
      overwriteWarning: `Replaces ${slot.heroName} · Lv ${slot.level} · Act ${slot.actNumber}`,
      requiresOverwriteConfirm: true,
    };
  }

  return {
    mode,
    isHardcore,
    modeLabel: modeMeta.label,
    classTitle: archetype.title,
    hasSave: false,
    save: null,
    slot,
    eyebrow: null,
    primaryLabel: isHardcore ? 'START NEW HARDCORE ADVENTURE' : 'START NEW ADVENTURE',
    primarySubLabel: `Creates a new ${modeMeta.label} ${archetype.title} save`,
    secondaryLabel: null,
    secondarySubLabel: null,
    overwriteWarning: null,
    requiresOverwriteConfirm: false,
  };
}
