/* 2-Tab Character Dialog (Gear | Stats) with Respec Points economy,
 * committed vs. draft stat allocation, grouped Active Gear Triggers, and pinned derived stats footer. */
import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { getItemImage } from '../assets/index.js';
import { summarizeEquippedAffixes } from '../data/affixes.js';
import { RARITY_META } from '../data/items.js';
import { getTotalAllocatedStatPoints } from '../engine/progression.js';
import ListHeroStats from './ListHeroStats.jsx';

const TAB_GEAR = 'gear';
const TAB_STATS = 'stats';

export default function CharacterInventoryDialog({
  show,
  hero,
  heroStats,
  normalEssence = 0,
  legendaryEssence = 0,
  respecPoints = 0,
  onClose,
  onUpgradeStat,
  onRefundStat,
  onRespecAll,
}) {
  const [activeTab, setActiveTab] = useState(TAB_GEAR);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [stepSize, setStepSize] = useState(1);
  const [committedCounts, setCommittedCounts] = useState(() => ({ ...(hero?.upgradeCounts || {}) }));
  const [isRespecConfirmOpen, setRespecConfirmOpen] = useState(false);
  const wasOpenRef = useRef(false);

  // Snapshot committed stat allocations ONLY on modal open (persists cleanly across tab switches)
  useEffect(() => {
    if (show && !wasOpenRef.current) {
      wasOpenRef.current = true;
      setCommittedCounts({ ...(hero?.upgradeCounts || {}) });
      setRespecConfirmOpen(false);
    } else if (!show && wasOpenRef.current) {
      wasOpenRef.current = false;
      setRespecConfirmOpen(false);
    }
  }, [show, hero]);

  useEffect(() => {
    if (!show) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isRespecConfirmOpen) {
          setRespecConfirmOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, isRespecConfirmOpen, onClose]);

  if (!show) return null;

  const normalEssenceBalance = Math.max(0, Math.floor(Number(normalEssence) || 0));
  const essenceBalance = Math.max(0, Math.floor(Number(legendaryEssence) || 0));
  const respecBalance = Math.max(0, Math.floor(Number(respecPoints) || 0));
  const totalAllocated = getTotalAllocatedStatPoints(hero);
  const unspentPoints = Math.max(0, Math.floor(Number(hero?.unspent_points) || 0));

  const inventoryGrid = [
    [null, { slot: 'helm', item: hero.helm }, { slot: 'amulet', item: hero.amulet }],
    [{ slot: 'sword', item: hero.sword }, { slot: 'armor', item: hero.armor }, { slot: 'ring', item: hero.ring }],
    [null, { slot: 'boots', item: hero.boots }, null],
  ];

  const inspectedItem = selectedSlot ? hero[selectedSlot] : null;
  const inspectedMeta = inspectedItem ? (RARITY_META[inspectedItem.itemRarity] || RARITY_META.common) : null;
  const activeAffixSummaries = summarizeEquippedAffixes(hero);

  const handleUpgradeWithStep = (upgradeKey) => {
    onUpgradeStat(upgradeKey, stepSize);
  };

  const handleRefundWithStep = (upgradeKey) => {
    const floor = committedCounts[upgradeKey] || 0;
    onRefundStat(upgradeKey, stepSize, floor);
  };

  const handleConfirmRespecAll = () => {
    if (!onRespecAll) return;
    const result = onRespecAll();
    if (result?.didRespec) {
      setCommittedCounts({});
    }
    setRespecConfirmOpen(false);
  };

  return (
    <div className="rpg-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="rpg-modal inventory-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Character Gear and Stats"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="rpg-modal-header inventory-header">
          <div className="inventory-header-copy">
            <h3 className="rpg-modal-title">Character</h3>
            <span className="inventory-sub">
              Respec Points: <strong>{respecBalance}</strong> · +1 per run at 50x Combo
            </span>
          </div>
          <div className="inventory-header-right">
            <div className="inventory-essence-group" aria-label="Essence balances">
              <span
                className="inventory-essence-pill is-normal"
                aria-label={`${normalEssenceBalance} Normal Essence`}
                title="Normal Essence for Common–Epic same-slot Reforging"
              >
                💎 {normalEssenceBalance}
              </span>
              <span
                className="inventory-essence-pill is-legendary"
                aria-label={`${essenceBalance} Legendary Essence`}
                title="Legendary Essence for Legendary+ same-slot Reforging"
              >
                ✨ {essenceBalance}
              </span>
            </div>
            <button type="button" className="rpg-close-btn" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>

        {/* 2-Tab Navigation Bar: Gear | Stats */}
        <div className="character-tabs-bar" role="tablist" aria-label="Character sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === TAB_GEAR}
            className={`character-tab-btn ${activeTab === TAB_GEAR ? 'is-active' : ''}`}
            onClick={() => setActiveTab(TAB_GEAR)}
          >
            🛡 Gear
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === TAB_STATS}
            className={`character-tab-btn ${activeTab === TAB_STATS ? 'is-active' : ''}`}
            onClick={() => setActiveTab(TAB_STATS)}
          >
            📊 Stats
            {unspentPoints > 0 && (
              <span className="character-tab-badge">+{unspentPoints}</span>
            )}
          </button>
        </div>

        {/* Scrollable Tab Body */}
        <div
          className="rpg-modal-body inventory-body"
          role="tabpanel"
          aria-label={activeTab === TAB_GEAR ? 'Gear' : 'Stats'}
        >
          {activeTab === TAB_GEAR ? (
            <>
              {/* 3x3 Equipment Grid */}
              <div className="equip-grid">
                {inventoryGrid.map((row, rIdx) => (
                  <div className="equip-row" key={rIdx}>
                    {row.map((cell, cIdx) => {
                      if (!cell) {
                        return <div key={cIdx} className="equip-slot is-empty" />;
                      }
                      const meta = RARITY_META[cell.item.itemRarity] || RARITY_META.common;
                      const isSelected = selectedSlot === cell.slot;
                      const affixCount = (cell.item.affixes || []).length;
                      return (
                        <button
                          key={cIdx}
                          type="button"
                          className={`equip-slot ${isSelected ? 'is-selected' : ''}`}
                          style={{
                            borderColor: meta.color,
                            boxShadow: isSelected ? `0 0 18px ${meta.glow}` : undefined,
                          }}
                          onClick={() => setSelectedSlot(isSelected ? null : cell.slot)}
                        >
                          <img src={getItemImage(cell.item)} alt={cell.item.itemType} draggable={false} />
                          {affixCount > 0 && (
                            <span className="equip-affix-pip" title={`${affixCount} trigger affix${affixCount > 1 ? 'es' : ''}`}>
                              ✦{affixCount}
                            </span>
                          )}
                          <span className="equip-slot-label">{cell.item.itemType}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              <span className="equip-tap-hint">Tap a gear slot to inspect stats &amp; triggers</span>

              {/* Selected Gear Inspector */}
              {inspectedItem && inspectedMeta && (
                <div className="item-inspector" style={{ borderColor: inspectedMeta.color }}>
                  <div className="item-inspector-head">
                    <strong>{inspectedItem.itemType}</strong>
                    <span style={{ color: inspectedMeta.color }}>{inspectedMeta.label}</span>
                  </div>
                  <div className="item-inspector-stats">
                    {(inspectedItem.statDescriptions || []).map((desc, idx) => (
                      <span key={idx}>{desc}</span>
                    ))}
                  </div>
                  {(inspectedItem.affixes || []).length > 0 && (
                    <div className="item-inspector-affixes">
                      {inspectedItem.affixes.map((affix) => (
                        <span key={affix.id} className="inspector-affix-line">
                          ✦ {affix.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Active Equipped Trigger Affixes Overview (consolidated duplicate lines with ×N multiplier) */}
              {activeAffixSummaries.length > 0 && (
                <div className="equipped-affixes-panel">
                  <span className="equipped-affixes-title">
                    Active Gear Triggers ({activeAffixSummaries.length})
                  </span>
                  <div className="equipped-affixes-list">
                    {activeAffixSummaries.map((entry) => (
                      <span key={entry.id} className="equipped-affix-row">
                        <span>
                          ✦ {entry.label}
                          {entry.count > 1 && (
                            <strong className="affix-stack-mult"> (×{entry.count})</strong>
                          )}
                        </span>
                        {entry.isCapped && (
                          <span className="affix-max-badge" title="Trigger stacking cap reached">
                            MAX
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <ListHeroStats
              hero={hero}
              heroStats={heroStats}
              committedCounts={committedCounts}
              stepSize={stepSize}
              onStepSizeChange={setStepSize}
              respecPoints={respecBalance}
              totalAllocated={totalAllocated}
              onRequestRespecAll={() => setRespecConfirmOpen(true)}
              onUpgrade={handleUpgradeWithStep}
              onRefund={handleRefundWithStep}
              showButtons
              showDerivedFooter={false}
            />
          )}
        </div>

        {/* Pinned Footer: Derived Stats Strip (pinned on Stats tab) + Done Button */}
        <div className="rpg-modal-footer inventory-footer">
          {activeTab === TAB_STATS && (
            <div className="secondary-stats is-pinned-footer">
              <span>Parry Window: <strong>{heroStats.parry_window_ms}ms</strong></span>
              <span>Bonus Dmg: <strong>{heroStats.bonus_damage}%</strong></span>
              <span>Dmg Reduction: <strong>{heroStats.damage_reduction}%</strong></span>
              <span>Reflect: <strong>{heroStats.reflect_damage}%</strong></span>
            </div>
          )}
          <button type="button" className="rpg-btn rpg-btn-primary" onClick={onClose}>
            Done
          </button>
        </div>

        {/* Respec All Confirmation Sub-Modal */}
        {isRespecConfirmOpen && (
          <div
            className="respec-confirm-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Respec All"
            onClick={() => setRespecConfirmOpen(false)}
          >
            <div className="respec-confirm-card" onClick={(e) => e.stopPropagation()}>
              <h4 className="respec-confirm-title">↻ Respec All Stats?</h4>
              <p className="respec-confirm-copy">
                Spend <strong>1 Respec Point</strong> ({respecBalance} → {Math.max(0, respecBalance - 1)}) to refund all{' '}
                <strong>{totalAllocated}</strong> allocated stat point{totalAllocated === 1 ? '' : 's'} into Unspent Points?
              </p>
              <div className="respec-confirm-actions">
                <button
                  type="button"
                  className="rpg-btn rpg-btn-secondary"
                  onClick={() => setRespecConfirmOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="rpg-btn rpg-btn-primary"
                  onClick={handleConfirmRespecAll}
                >
                  Confirm (1 ↻)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

CharacterInventoryDialog.propTypes = {
  show: PropTypes.bool.isRequired,
  hero: PropTypes.object.isRequired,
  heroStats: PropTypes.object.isRequired,
  normalEssence: PropTypes.number,
  legendaryEssence: PropTypes.number,
  respecPoints: PropTypes.number,
  onClose: PropTypes.func.isRequired,
  onUpgradeStat: PropTypes.func.isRequired,
  onRefundStat: PropTypes.func.isRequired,
  onRespecAll: PropTypes.func,
};
