# Drop-In SFX Folder (`src/assets/sounds/`)

Drop custom sound effect files directly into this folder to override the built-in procedural Web Audio SFX with zero code changes. Files are auto-discovered at build time via URL-only Vite globbing (`?url`), so audio bytes stay outside the main JS bundle.

---

## Supported Formats & Recommended Specs

- **Supported extensions** (case-insensitive): `.ogg`, `.m4a`, `.mp3`, `.wav`, `.opus`
- **Recommended format**: `.ogg` (Vorbis/Opus) or `.m4a` (AAC) for small mobile downloads and crisp transients
- **Channels**: Mono (SFX play centered through the shared `sfxGain` bus and soft limiter)
- **Sample rate**: `44.1 kHz` or `48 kHz`
- **Trimming & size**: Tight zero-latency lead-in (`0 ms` silence at start), cleanly trimmed tails, target **`< 100 KB`** per clip (`< 30 KB` for rapid combat hits/parries)
- **Loudness**: Normalize peaks around `-3 dBFS` to `-1 dBFS` so clips sit cleanly beside the procedural SFX and soft limiter

---

## Naming Scheme & Variants

Filenames are matched **case-insensitively** against the canonical lowercase `snake_case` keys in the table below:

- **Single file**: `<sfx_key>.<ext>` (e.g., `parry_tight.ogg`)
- **Multiple variants**: `<sfx_key>_<variant>.<ext>` (e.g., `parry_tight_01.ogg`, `parry_tight_02.ogg`, `parry_tight_crystal.m4a`)
  - Variants must start with a letter or digit (`[a-z0-9][a-z0-9_-]*`).
  - When `2+` variants exist for one key, the engine rotates through decoded variants **without repeating the same variant back-to-back**.
  - Rapid combat cues (`hit_*`, `enemy_hit*`, `parry_normal`, `parry_tight`) also apply subtle `±4%` `playbackRate` jitter to prevent repetition fatigue.
  - `chest_tap` automatically raises `playbackRate` slightly across multi-tap chests (`tap 1 → final tap`).
- **Optional specialized fallbacks**: If you only provide a base file such as `hit_good.ogg`, `hit_perfect.ogg`, `hit_heavy.ogg`, `hit_followup.ogg`, `enemy_hit.ogg`, `skill_tactical_surge.ogg`, or `salvage_essence_legendary.ogg`, specialized variants (`*_crit`, `enemy_hit_heavy`, `enemy_hit_blocked`, `skill_tactical_surge_interrupt`, `salvage_essence_perfect`) will automatically reuse that base file if no dedicated override file exists.
- **Unrecognized filenames** (including this `README.md`) are safely ignored.

---

## Bandwidth-Aware Loading & Zero-Latency Fallback

1. **On-demand warming**: Only files that actually exist in `src/assets/sounds/` are fetched. Preloading begins asynchronously after the first user gesture when `!sfxMuted` and bandwidth is sufficient.
2. **Network check (`navigator.connection`)**: Custom SFX downloads and playback are skipped automatically if:
   - `saveData === true` (Data Saver enabled), OR
   - `effectiveType` is `'slow-2g'` or `'2g'`, OR
   - `downlink > 0 && downlink < 1.5` Mbps.
   - On browsers without `navigator.connection` (e.g., Safari / desktop), fetches are allowed normally.
3. **Slow-download protection**: Each file fetch/decode has a **`2500 ms` timeout**. Failed or timed-out URLs are recorded and not retried endlessly; after **`3` consecutive failures**, the session degrades cleanly to procedural SFX to avoid wasting mobile data.
4. **Zero-latency playback rule**: When an SFX cue fires, the engine plays the drop-in `AudioBuffer` through `sfxGain` **only if bandwidth is sufficient AND the decoded buffer is already in memory**. Otherwise—whether no file exists, bandwidth is low, the clip is still downloading/decoding, or loading failed—it immediately plays the built-in procedural Web Audio SFX without ever blocking combat timing or input.

---

## Legacy Files Note

- `sword-hit.ogg` and `sword-hit-armor.wav` remain in `src/assets/sounds/` strictly to preserve the legacy `SND_SWORD_HIT` and `SND_SWORD_HIT_ARMOR` exports in `src/assets/index.js`.
- Because their hyphenated names do not match any canonical `snake_case` SFX key, the drop-in SFX loader **ignores them automatically**—they are never preloaded or played by the new SFX engine. To customize hero sword hits, drop files named `hit_good.ogg`, `hit_perfect.ogg`, etc.

---

## Complete SFX Catalog (65 Cues)

### Hero Strikes & Class Rhythm Mechanics

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `hit_good` | `hit_good.ogg`, `hit_good_01.ogg`, `hit_good_02.ogg` | Hero lands a Good-zone primary sword strike (non-crit) | Crisp metallic blade slash, cuts cleanly over music (`100–160 ms`) |
| `hit_good_crit` | `hit_good_crit.ogg`, `hit_good_crit_01.ogg` | Hero lands a critical Good-zone strike *(falls back to `hit_good` if omitted)* | Sharper metallic slash with bright steel ring (`120–180 ms`) |
| `hit_perfect` | `hit_perfect.ogg`, `hit_perfect_01.ogg`, `hit_perfect_02.ogg` | Hero nails a Perfect (Gold-zone) strike (non-crit) | Bright steel slash + golden harmonic chime (`140–200 ms`) |
| `hit_perfect_crit` | `hit_perfect_crit.ogg`, `hit_perfect_crit_01.ogg` | Hero lands a critical Perfect strike *(falls back to `hit_perfect` if omitted)* | Sparkling high-energy golden cleave + crisp ring (`160–240 ms`) |
| `hit_counter` | `hit_counter.ogg`, `hit_counter_01.ogg` | Hero lands a Counter / Riposte strike (`tier === 'counter'`) | Fast, decisive steel riposte cut (`140–200 ms`) |
| `charge_start` | `charge_start.ogg` | Vanguard begins holding `STRIKE` to charge a Heavy Strike | Rising metallic air-draw / energy gather whoosh (`200–260 ms`) |
| `charge_ready` | `charge_ready.ogg` | Vanguard Heavy Charge reaches the `240 ms` ready lock threshold | Tight anvil/blade lock chime signaling ready slam (`100–150 ms`) |
| `hit_heavy` | `hit_heavy.ogg`, `hit_heavy_01.ogg` | Vanguard releases a charged Heavy Strike slam (non-crit) | Deep sub-bass slam + heavy steel impact (`220–320 ms`) |
| `hit_heavy_crit` | `hit_heavy_crit.ogg`, `hit_heavy_crit_01.ogg` | Vanguard releases a critical Heavy Strike slam *(falls back to `hit_heavy` if omitted)* | Massive earth-shaking cleave + ringing steel overtone (`260–380 ms`) |
| `followup_spawn` | `followup_spawn.ogg` | Duelist nails a primary Perfect and opens the Double-Beat follow-up window | Agile rising two-note bell/chime cue (`120–180 ms`) |
| `hit_followup` | `hit_followup.ogg`, `hit_followup_01.ogg` | Duelist lands a Double-Beat follow-up strike (non-crit) | Snappy high-register twin-blade flick (`100–160 ms`) |
| `hit_followup_crit` | `hit_followup_crit.ogg`, `hit_followup_crit_01.ogg` | Duelist lands a critical Double-Beat follow-up strike *(falls back to `hit_followup` if omitted)* | Razor-bright crit flourish with airy shimmer (`120–190 ms`) |
| `hero_miss` | `hero_miss.ogg`, `hero_miss_01.ogg` | Hero misses the timing bar or times out (combo resets) | Dull downward whiff / muted buzz (`120–180 ms`) |
| `hero_evade` | `hero_evade.ogg` | Legacy evade feedback helper (`playEvadeFeedback`) | Light airy sidestep whoosh (`100–150 ms`) |

### Enemy Hits, Active Parry & Shield Break

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `enemy_hit` | `enemy_hit.ogg`, `enemy_hit_01.ogg`, `enemy_hit_02.ogg` | Standard enemy attack lands on the Hero | Dull low-end blunt thud (distinct from bright hero blade) (`130–200 ms`) |
| `enemy_hit_heavy` | `enemy_hit_heavy.ogg`, `enemy_hit_heavy_01.ogg` | Heavy Slam, critical enemy strike, or Counter-Stance reflect hits the Hero *(falls back to `enemy_hit` if omitted)* | Heavy chest-thumping crunch / stagger impact (`180–260 ms`) |
| `enemy_hit_blocked` | `enemy_hit_blocked.ogg`, `enemy_hit_blocked_01.ogg` | Enemy strike is fully absorbed by Hero's Vanguard Shield *(falls back to `enemy_hit_heavy` / `enemy_hit` if omitted)* | Solid iron buckler/shield block thump (`120–180 ms`) |
| `parry_normal` | `parry_normal.ogg`, `parry_normal_01.ogg`, `parry_normal_02.ogg` | Active Parry succeeds in the Normal parry window | Resonant steel-on-steel deflect ring (`160–240 ms`) |
| `parry_tight` | `parry_tight.ogg`, `parry_tight_01.ogg`, `parry_tight_02.ogg` | Active Parry succeeds in the Tight (`60%`) parry window | Higher, razor-sharp crystalline blade deflect (`180–260 ms`) |
| `parry_whiff` | `parry_whiff.ogg` | Early `COUNTER` tap misses the window and triggers `550 ms` Parry Lockout | Muted wooden/iron clack with dull drop (`80–120 ms`) |
| `parry_lockout` | `parry_lockout.ogg` | Tapping `COUNTER` while already inside Parry Lockout | Very short dry mechanical tick/clack (`40–70 ms`) |
| `shield_shatter` | `shield_shatter.ogg` | Enemy's Armored shield bar breaks completely | Explosive glass/plate armor shatter + metallic cascade (`240–360 ms`) |

### Enemy Archetype Telegraphs & Boss Entrances

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `enemy_enrage` | `enemy_enrage.ogg` | Enrager enemy or Boss drops below `50%` HP and enters Enrage | Menacing rising guttural roar / brass growl (`300–450 ms`) |
| `caster_cast` | `caster_cast.ogg` | Disruptor / Caster begins channeling a Gold-zone Hex | Arcane rising chant / eerie crystalline hum (`240–340 ms`) |
| `disruption_landed` | `disruption_landed.ogg` | Uninterrupted Caster Hex finishes and shrinks the Gold zone | Warped downward hex debuff warp (`220–320 ms`) |
| `disruption_interrupted` | `disruption_interrupted.ogg` | Hero interrupts a Caster Hex, Heavy Slam, or Counter-Stance | Crisp dispelling bell burst / shatter break (`180–260 ms`) |
| `counter_stance_warn` | `counter_stance_warn.ogg` | Counter-Stance enemy telegraphs blade-draw warning (`'warn'`) | Sharp unsheathing steel scrape warning (`120–180 ms`) |
| `counter_stance_active` | `counter_stance_active.ogg` | Counter-Stance reflective ward activates (`'active'`) | Tense dissonant metallic ward hum (`220–320 ms`) |
| `boss_entry_miniboss` | `boss_entry_miniboss.ogg` | Mini-Boss enters the arena mid-gauntlet | Heavy drum hit + low brass sting (`280–420 ms`) |
| `boss_entry_act` | `boss_entry_act.ogg` | Act Boss enters the arena at the gauntlet finale | Deep cinematic war-horn / sub-boom impact (`420–650 ms`) |

### Weapon Enchantment Swaps

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `enchant_fire` | `enchant_fire.ogg` | Switch active weapon enchantment to Fire (`🔥`) | Quick flame ignition whoosh + ember crackle (`160–240 ms`) |
| `enchant_ice` | `enchant_ice.ogg` | Switch active weapon enchantment to Ice (`❄️`) | Frost crystal shimmer / glassy frost chime (`160–240 ms`) |
| `enchant_lightning` | `enchant_lightning.ogg` | Switch active weapon enchantment to Lightning (`⚡`) | Snappy electric arc zap + high crackle (`120–200 ms`) |
| `enchant_none` | `enchant_none.ogg` | Clear weapon enchantment (legacy/fallback) | Soft neutral steel-sheathe tap (`100–140 ms`) |

### Combo-Spending Skills

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `skill_tactical_surge` | `skill_tactical_surge.ogg` | Cast **Tactical Surge** (standard cast without interrupting a channel) | Kinetic cyan shockwave snap + clean chime (`200–300 ms`) |
| `skill_tactical_surge_interrupt` | `skill_tactical_surge_interrupt.ogg` | Cast **Tactical Surge** and successfully interrupt an enemy channel/stance *(falls back to `skill_tactical_surge` if omitted)* | Heightened crisp shockwave break + bright victory chime (`240–360 ms`) |
| `skill_blood_pact` | `skill_blood_pact.ogg` | Activate **Blood Pact** (`20s` Lifesteal + Attack Speed stance) | Deep double crimson pulse + dark ruby harmonic swell (`320–450 ms`) |
| `skill_no_mercy` | `skill_no_mercy.ogg` | Activate **No Mercy** (`20s` `+10%` DMG dealt / `+10%` DMG taken stance) | Fierce blazing power-chord roar + flame surge (`300–420 ms`) |
| `skill_cast` | `skill_cast.ogg` | Generic fallback Combo-Skill cast sting | Crisp ascending arcane cast sweep (`180–260 ms`) |

### Combo Milestones, Low-HP Warning & Breather Heal

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `combo_milestone_15` | `combo_milestone_15.ogg` | Hero reaches a `15x` Combo milestone | Uplifting two-note heroic chime (`200–280 ms`) |
| `combo_milestone_25` | `combo_milestone_25.ogg` | Hero reaches a `25x` Combo milestone | Energetic three-note ascending fanfare (`260–360 ms`) |
| `combo_milestone_50` | `combo_milestone_50.ogg` | Hero reaches a `50x` Combo milestone | Radiant four-note climax chord + sparkle (`350–480 ms`) |
| `low_hp_heartbeat` | `low_hp_heartbeat.ogg` | Hero HP drops below `35%` (rate-limited once every `3s`) | Soft low-pass lub-dub double heartbeat (`280–380 ms`) |
| `miniboss_heal` | `miniboss_heal.ogg` | Mini-Boss defeated and Hero receives `+40%` Max HP breather heal | Warm emerald restorative harp/chime triad (`360–500 ms`) |

### Level-Up, Upgrade Picks & Rerolls

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `level_up` | `level_up.ogg` | Hero earns enough XP to level up | Classic ascending five-note RPG level-up fanfare (`450–650 ms`) |
| `upgrade_pick_standard` | `upgrade_pick_standard.ogg` | Confirm a standard (`+1`) level-up card, City stat allocation, or Equip gear | Clean two-note confirmation chime (`160–240 ms`) |
| `upgrade_pick_pity` | `upgrade_pick_pity.ogg` | Confirm a `3×` Empowered / Pity level-up pick (every 5th level) | Rich golden ascending arpeggio + warm shimmer (`380–520 ms`) |
| `upgrade_pick_jackpot` | `upgrade_pick_jackpot.ogg` | Confirm a rare (`1%`) `5×` Jackpot level-up pick | Radiant mythic crystalline cascade + sparkle (`480–650 ms`) |
| `upgrade_reroll` | `upgrade_reroll.ogg` | Reroll level-up cards or perform a full City stat respec | Crisp three-beat card-shuffle / dice-tumble tactile cue (`180–260 ms`) |

### Chest Reveal, Rarity Loot Drops, Salvage & Reforge

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `chest_tap` | `chest_tap.ogg`, `chest_tap_01.ogg` | Tap an interactive rarity loot chest (auto-raises pitch across multi-tap chests) | Tactile wood/iron latch knock + subtle spark (`120–180 ms`) |
| `loot_drop_common` | `loot_drop_common.ogg` | Common loot chest opens / item reveals | Brief modest two-note chime (`180–260 ms`) |
| `loot_drop_uncommon` | `loot_drop_uncommon.ogg` | Uncommon loot chest opens / item reveals | Warm bright two-note chime (`220–300 ms`) |
| `loot_drop_rare` | `loot_drop_rare.ogg` | Rare loot chest opens / item reveals | Crisp sapphire three-note shimmer arpeggio (`300–420 ms`) |
| `loot_drop_epic` | `loot_drop_epic.ogg` | Epic loot chest opens / item reveals | Lush amethyst four-note arpeggio + sparkle (`400–550 ms`) |
| `loot_drop_legendary` | `loot_drop_legendary.ogg` | Legendary loot chest opens / item reveals | Heroic golden five-note fanfare + high shimmer (`520–720 ms`) |
| `loot_drop_perfect_legendary` | `loot_drop_perfect_legendary.ogg` | Perfect Legendary loot chest opens / item reveals | Mythic radiant six-note fanfare + celestial sparkle (`650–900 ms`) |
| `salvage_essence_normal` | `salvage_essence_normal.ogg` | Salvage Common–Epic gear to gain Normal Essence | Light crystalline shard pickup chime (`200–280 ms`) |
| `salvage_essence_legendary` | `salvage_essence_legendary.ogg` | Salvage Legendary gear to gain `+1` Legendary Essence | Warm golden crystal pickup chime (`240–340 ms`) |
| `salvage_essence_perfect` | `salvage_essence_perfect.ogg` | Salvage Perfect Legendary gear to gain `+3` Legendary Essence *(falls back to `salvage_essence_legendary` if omitted)* | Rich triple-tone mythic crystal chime (`300–420 ms`) |
| `reforge_standard` | `reforge_standard.ogg` | Same-slot Reforge anvil strike (same rarity tier) | Crisp metallic hammer-on-anvil ring + spark hiss + fifth chime (`280–400 ms`) |
| `reforge_rarity_up` | `reforge_rarity_up.ogg` | Normal Reforge promotes the item to a higher rarity tier | Anvil strike + rising four-note crystalline promotion triad (`400–560 ms`) |
| `reforge_perfect` | `reforge_perfect.ogg` | Legendary Reforge upgrades the item to Perfect Legendary | Anvil strike + blazing mythic arpeggio shimmer (`550–780 ms`) |

### Run Outcome Stings

| SFX Key | Filename Example(s) | Trigger / Description | Suggested Vibe & Length |
| --- | --- | --- | --- |
| `run_victory` | `run_victory.ogg` | Act Boss defeated — Run Victory summary sting | Triumphant major brass/chime cadence + low resolution boom (`600–900 ms`) |
| `run_defeat` | `run_defeat.ogg` | Hero defeated — Run Defeat summary sting | Somber descending minor phrase + deep low drop (`650–950 ms`) |
| `run_retreat` | `run_retreat.ogg` | Voluntary City retreat confirmed — Run Retreat sting | Calm wistful three-note horn/bell cadence (`400–600 ms`) |
