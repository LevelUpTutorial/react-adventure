/* Declarative Combo-Spending Active Skills.
 * Spending Combo creates a tactical trade-off between maintaining high 5x Escalation
 * DPS tiers vs. unleashing elemental bursts, sustain, or guaranteed shield-shatter stuns. */
import { ID_FIRE, ID_ICE, ID_LIGHTNING } from './enchantments.js';

export const SKILL_ELEMENTAL_BURST = 'ELEMENTAL_BURST';
export const SKILL_GUARD_RECOVER = 'GUARD_RECOVER';
export const SKILL_SHATTER_STUN = 'SHATTER_STUN';
export const SKILL_ASTRAL_OVERDRIVE = 'ASTRAL_OVERDRIVE';

export const SKILLS = Object.freeze({
  [SKILL_ELEMENTAL_BURST]: Object.freeze({
    id: SKILL_ELEMENTAL_BURST,
    hotkey: '1',
    name: 'Elemental Surge',
    icon: '🔥',
    comboCost: 5,
    accent: '#f97316',
    baseDesc: 'Heavy 2.8× elemental strike scaling with active Enchantment. Pierces Counter-Stance.',
  }),
  [SKILL_GUARD_RECOVER]: Object.freeze({
    id: SKILL_GUARD_RECOVER,
    hotkey: '2',
    name: 'Guard & Recover',
    icon: '🛡',
    comboCost: 5,
    accent: '#22c55e',
    baseDesc: 'Restores 22% Max HP, generates 35% Max Shield, and cleanses Timing Bar hexes.',
  }),
  [SKILL_ASTRAL_OVERDRIVE]: Object.freeze({
    id: SKILL_ASTRAL_OVERDRIVE,
    hotkey: '3',
    name: 'Astral Overdrive',
    icon: '✨',
    comboCost: 8,
    accent: '#38bdf8',
    baseDesc: 'Guaranteed-Crit 3.2× astral barrage that pierces Counter-Stance and armor.',
  }),
  [SKILL_SHATTER_STUN]: Object.freeze({
    id: SKILL_SHATTER_STUN,
    hotkey: '4',
    name: 'Breaker & Stun',
    icon: '⚡',
    comboCost: 10,
    accent: '#facc15',
    baseDesc: '2.3× impact + shatters 100% Enemy Shield, breaks Stance/Hex, and Stuns.',
  }),
});

export const SKILL_LIST = Object.freeze([
  SKILLS[SKILL_ELEMENTAL_BURST],
  SKILLS[SKILL_GUARD_RECOVER],
  SKILLS[SKILL_ASTRAL_OVERDRIVE],
  SKILLS[SKILL_SHATTER_STUN],
]);

export function getSkillEnchantmentNote(skillId, enchantmentId) {
  if (skillId !== SKILL_ELEMENTAL_BURST) return null;
  if (enchantmentId === ID_FIRE) return 'Fire Bonus: +35% Dmg & +2 Burn Stacks (5× triggers 6s Scorched)';
  if (enchantmentId === ID_ICE) return 'Ice Bonus: +2 Chill Stacks (5× triggers 6s Frostbit -25% Slow)';
  if (enchantmentId === ID_LIGHTNING) return 'Lightning Bonus: +25% Dmg, +2 Static Stacks (5× Shocked) & interrupts Heavy/Hex';
  return 'Kinetic Bonus: 3.2× True Damage (ignores Armor Shield)';
}
