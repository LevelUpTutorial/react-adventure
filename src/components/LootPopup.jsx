/* Mobile-first side-by-side Equipped vs. Dropped gear comparison modal with Trigger Affixes,
 * Normal & Legendary Essence salvage hints, and repeatable same-slot Reforging. */
import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { getItemImage } from '../assets/index.js';
import { ITEM_SLOT_KEYS, RARITY_META } from '../data/items.js';
import { isLootUpgrade } from '../engine/chestReveal.js';
import {
  getItemSalvageReward,
  getReforgeCostForRarity,
  getReforgeCurrencyForRarity,
  isReforgeableRarity,
  normalizeLegendaryEssence,
  normalizeNormalEssence,
} from '../engine/loot.js';

const REFORGE_TAP_GUARD_MS = 180;
const REFORGE_FX_MS = 520;
const REFORGE_UPGRADE_FX_MS = 720;
const REFORGE_PERFECT_FX_MS = 860;

export default function LootPopup({
  show,
  hero,
  newItem,
  normalEssence = 0,
  legendaryEssence = 0,
  isAssisted = false,
  onEquip,
  onKeep,
  onReforge,
}) {
  const [isReforging, setIsReforging] = useState(false);
  const [reforgeFx, setReforgeFx] = useState(null);
  const reforgeGuardRef = useRef(null);
  const reforgeFxTimerRef = useRef(null);
  const reforgeSeqRef = useRef(0);

  useEffect(() => {
    if (!show) {
      if (reforgeGuardRef.current) {
        clearTimeout(reforgeGuardRef.current);
        reforgeGuardRef.current = null;
      }
      if (reforgeFxTimerRef.current) {
        clearTimeout(reforgeFxTimerRef.current);
        reforgeFxTimerRef.current = null;
      }
      setIsReforging(false);
      setReforgeFx(null);
    }
    return () => {
      if (reforgeGuardRef.current) {
        clearTimeout(reforgeGuardRef.current);
        reforgeGuardRef.current = null;
      }
      if (reforgeFxTimerRef.current) {
        clearTimeout(reforgeFxTimerRef.current);
        reforgeFxTimerRef.current = null;
      }
    };
  }, [show]);

  if (!show || !newItem) return null;

  const slotKey = ITEM_SLOT_KEYS[newItem.itemType];
  const currentItem = slotKey ? hero[slotKey] : null;
  if (!currentItem) return null;

  const statKeys = Object.keys(newItem.itemStats || {});
  const isSingleStat = statKeys.length === 1;
  const primaryKey = statKeys[0];
  const isBetter = isSingleStat
    && (newItem.itemStats[primaryKey] || 0) > (currentItem.itemStats?.[primaryKey] || 0);

  const oldMeta = RARITY_META[currentItem.itemRarity] || RARITY_META.common;
  const newMeta = RARITY_META[newItem.itemRarity] || RARITY_META.common;
  const oldAffixes = currentItem.affixes || [];
  const newAffixes = newItem.affixes || [];

  const isReforgeable = isReforgeableRarity(newItem.itemRarity);
  const reforgeCurrency = getReforgeCurrencyForRarity(newItem.itemRarity);
  const reforgeCost = getReforgeCostForRarity(newItem.itemRarity);
  const isNormalDrop = reforgeCurrency === 'normal';
  const isLegendaryDrop = reforgeCurrency === 'legendary';
  const isPerfect = newItem.itemRarity === 'perfectLegendary';

  const normalBalance = normalizeNormalEssence(normalEssence);
  const legendaryBalance = normalizeLegendaryEssence(legendaryEssence);
  const activeBalance = isNormalDrop ? normalBalance : legendaryBalance;
  const reforgeIcon = isNormalDrop ? '💎' : '✨';

  const keepSalvage = getItemSalvageReward(newItem);
  const equipSalvage = getItemSalvageReward(currentItem);
  const blockedByAssisted = Boolean(isAssisted && isPerfect);
  const canAffordReforge = isReforgeable && !blockedByAssisted && reforgeCost > 0 && activeBalance >= reforgeCost;
  const recommendKeep = !isLootUpgrade(hero, newItem);
  const isCompactLayout = isReforgeable || oldAffixes.length >= 3 || newAffixes.length >= 3;

  const reforgeButtonTone = !canAffordReforge
    ? 'is-short'
    : (isPerfect ? 'is-perfect-ready' : (isNormalDrop ? 'is-normal-ready' : 'is-ready'));

  const handleReforgeClick = () => {
    if (!onReforge || !canAffordReforge || isReforging) return;
    setIsReforging(true);
    const result = onReforge();
    if (result?.didReforge) {
      reforgeSeqRef.current += 1;
      const fxId = reforgeSeqRef.current;
      const upgradedToPerfect = Boolean(result.upgradedToPerfect);
      const upgradedRarity = Boolean(result.upgradedRarity);
      const promotedLabel = upgradedRarity && result.item?.itemRarity
        ? (RARITY_META[result.item.itemRarity]?.label || '')
        : '';
      setReforgeFx({
        id: fxId,
        upgradedToPerfect,
        upgradedRarity,
        promotedLabel,
      });

      if (reforgeFxTimerRef.current) {
        clearTimeout(reforgeFxTimerRef.current);
      }
      const fxDuration = upgradedToPerfect
        ? REFORGE_PERFECT_FX_MS
        : (upgradedRarity ? REFORGE_UPGRADE_FX_MS : REFORGE_FX_MS);
      reforgeFxTimerRef.current = setTimeout(() => {
        reforgeFxTimerRef.current = null;
        setReforgeFx((prev) => (prev?.id === fxId ? null : prev));
      }, fxDuration);
    }

    if (reforgeGuardRef.current) {
      clearTimeout(reforgeGuardRef.current);
    }
    reforgeGuardRef.current = setTimeout(() => {
      reforgeGuardRef.current = null;
      setIsReforging(false);
    }, REFORGE_TAP_GUARD_MS);
  };

  let newColFxClass = '';
  if (reforgeFx) {
    if (reforgeFx.upgradedToPerfect) {
      newColFxClass = ' is-reforge-perfect';
    } else if (reforgeFx.upgradedRarity) {
      newColFxClass = ' is-reforge-upgraded';
    } else {
      newColFxClass = ' is-reforging';
    }
  }

  return (
    <div className="rpg-modal-backdrop loot-modal-backdrop">
      <div
        className={`rpg-modal loot-modal rarity-${newItem.itemRarity || 'common'}${isCompactLayout ? ' is-compact' : ''}`}
        style={{ '--rarity-color': newMeta.color, '--rarity-glow': newMeta.glow }}
        role="dialog"
        aria-modal="true"
        aria-label={`New ${newItem.itemType}`}
      >
        <div
          className="rpg-modal-header loot-modal-header"
          style={{ background: newMeta.bg }}
        >
          <div className="loot-header-title">
            <span className="loot-kicker">{newMeta.label} Drop</span>
            <h3 className="rpg-modal-title">New {newItem.itemType}</h3>
          </div>
          <div className="loot-header-meta">
            <div className="loot-essence-group" aria-label="Essence balances">
              <span
                className={`loot-essence-pill is-normal${isNormalDrop ? ' is-active-currency' : ''}`}
                aria-label={`${normalBalance} Normal Essence`}
                title="Normal Essence for Common–Epic same-slot Reforging"
              >
                💎 {normalBalance}
              </span>
              <span
                className={`loot-essence-pill is-legendary${isLegendaryDrop ? ' is-active-currency' : ''}`}
                aria-label={`${legendaryBalance} Legendary Essence`}
                title="Legendary Essence for Legendary+ same-slot Reforging"
              >
                ✨ {legendaryBalance}
              </span>
            </div>
            {isSingleStat && (
              <span className={`loot-verdict ${isBetter ? 'is-upgrade' : 'is-downgrade'}`}>
                {isBetter ? '▲ Base Stat' : '▼ Base Stat'}
              </span>
            )}
          </div>
        </div>

        <div className="loot-compare-grid">
          {/* Equipped Item */}
          <div className="loot-item-col">
            <span className="loot-col-heading">Equipped</span>
            <div className="loot-icon-frame" style={{ borderColor: oldMeta.color, boxShadow: `0 0 14px ${oldMeta.glow}` }}>
              <img src={getItemImage(currentItem)} alt="Equipped item" draggable={false} />
            </div>
            <span className="loot-rarity" style={{ color: oldMeta.color }}>{oldMeta.label}</span>
            <div className="loot-stats-list">
              {(currentItem.statDescriptions || []).map((desc, idx) => (
                <p key={idx}>{desc}</p>
              ))}
            </div>
            {oldAffixes.length > 0 && (
              <div className="loot-affix-list">
                {oldAffixes.map((affix) => (
                  <span key={affix.id} className="loot-affix-chip">✦ {affix.label}</span>
                ))}
              </div>
            )}
          </div>

          {/* New Item */}
          <div
            key={reforgeFx ? `new-${reforgeFx.id}` : 'new-base'}
            className={`loot-item-col is-new${newColFxClass}`}
          >
            {reforgeFx && (
              <span
                className={`loot-reforge-sweep${reforgeFx.upgradedToPerfect ? ' is-perfect' : (reforgeFx.upgradedRarity ? ' is-upgraded' : '')}`}
                aria-hidden="true"
              />
            )}
            <span className="loot-col-heading">New {newItem.itemType}</span>
            <div className="loot-icon-frame" style={{ borderColor: newMeta.color, boxShadow: `0 0 18px ${newMeta.glow}` }}>
              <img src={getItemImage(newItem)} alt="New item" draggable={false} />
            </div>
            <span className="loot-rarity" style={{ color: newMeta.color }}>{newMeta.label}</span>
            {reforgeFx?.upgradedToPerfect && (
              <span className="loot-perfect-upgrade-badge">★ Upgraded to Perfect!</span>
            )}
            {reforgeFx && !reforgeFx.upgradedToPerfect && reforgeFx.upgradedRarity && reforgeFx.promotedLabel && (
              <span className="loot-rarity-upgrade-badge">★ Upgraded to {reforgeFx.promotedLabel}!</span>
            )}
            <div className="loot-stats-list">
              {(newItem.statDescriptions || []).map((desc, idx) => (
                <p key={idx}>{desc}</p>
              ))}
            </div>
            {newAffixes.length > 0 && (
              <div className="loot-affix-list">
                {newAffixes.map((affix) => (
                  <span key={affix.id} className="loot-affix-chip is-new">✦ {affix.label}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        {isReforgeable && onReforge && (
          <div className="loot-reforge-wrap">
            <button
              type="button"
              className={`rpg-btn loot-reforge-btn ${reforgeButtonTone}`}
              disabled={!canAffordReforge || isReforging}
              onClick={handleReforgeClick}
            >
              <span className="loot-reforge-label">
                ⚒️ Reforge {isPerfect ? `Perfect ${newItem.itemType}` : newItem.itemType}
              </span>
              <span className={`loot-reforge-cost ${isNormalDrop ? 'is-normal' : 'is-legendary'}`}>
                {canAffordReforge ? `· ${reforgeCost} ${reforgeIcon}` : `Need ${reforgeCost} ${reforgeIcon}`}
              </span>
            </button>
          </div>
        )}

        <div className="loot-actions">
          <button
            type="button"
            className={`rpg-btn loot-action-btn ${recommendKeep ? 'rpg-btn-primary' : 'rpg-btn-secondary'}`}
            onClick={onKeep}
          >
            <span className="loot-action-main">Keep Equipped</span>
            {keepSalvage.amount > 0 && (
              <span className={`loot-action-salvage is-${keepSalvage.essenceType}`}>
                Salvage +{keepSalvage.amount} {keepSalvage.essenceType === 'legendary' ? '✨' : '💎'}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`rpg-btn loot-action-btn ${recommendKeep ? 'rpg-btn-secondary' : 'rpg-btn-success'}`}
            onClick={onEquip}
          >
            <span className="loot-action-main">Equip {newItem.itemType}</span>
            {equipSalvage.amount > 0 && (
              <span className={`loot-action-salvage is-${equipSalvage.essenceType}`}>
                Salvage old +{equipSalvage.amount} {equipSalvage.essenceType === 'legendary' ? '✨' : '💎'}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

LootPopup.propTypes = {
  show: PropTypes.bool.isRequired,
  hero: PropTypes.object.isRequired,
  newItem: PropTypes.object,
  normalEssence: PropTypes.number,
  legendaryEssence: PropTypes.number,
  isAssisted: PropTypes.bool,
  onEquip: PropTypes.func.isRequired,
  onKeep: PropTypes.func.isRequired,
  onReforge: PropTypes.func,
};
