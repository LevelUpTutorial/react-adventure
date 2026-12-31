/* Story & tutorial dialogs. Content strings may contain trusted HTML (rendered by StoryDialog).
 * `onCloseKey` maps to ON_CLOSE_STORY_REGISTRY in engine/progression.js. */

export const STORIES = {
  ACT1_1: {
    id: 'ACT1_1',
    title: 'Introduction to the Ruins',
    content: [
      "The once peaceful Hearthfield is now a shadow of its former self. Cultists have ravaged the village, searching for something hidden deep within the ruins.",
      "You stand at the entrance of the forgotten ruins. The wind whispers of lost secrets, and the air carries a sense of unease."
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT1_1',
  },
  ACT1_2: {
    id: 'ACT1_2',
    title: 'First Clue about the Eclipse',
    content: [
      "A strange symbol etched into the ruin’s stone hints at a larger force at play. The cult speaks of the Eclipse Beyond, a force that could unravel reality.",
      "You examine the symbol closely. Its design is unlike anything you've seen, the two intersecting lines almost seem to... shimmer as if alive."
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT1_2',
  },
  ACT1_3: {
    id: 'ACT1_3',
    title: 'Cultist Confrontation',
    content: [
      "The cultists are relentless, but you manage to take one captive. In his dying breath, he mutters about 'the twin star.'",
      "The cultist glares at you. 'The twin star... you don't understand, it's already begun...' His words fade into the wind."
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT1_3',
  },
  ACT1_4: {
    id: 'ACT1_4',
    title: 'The Village’s Betrayal',
    content: [
      "The mayor of Hearthfield has been aiding the cult. His betrayal runs deeper than anyone knew, and now the village is doomed.",
      "The mayor's eyes flicker with regret. 'I never wanted this... but they promised salvation. I had no choice.'"
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT1_4',
  },
  ACT1_5: {
    id: 'ACT1_5',
    title: 'Discovery of the Shrine',
    content: [
      "Hidden in the woods, an ancient shrine lies abandoned. Its carvings speak of two bound souls destined to determine the fate of the world.",
      "As you kneel before the shrine, a sense of foreboding fills your chest. The carvings seem to pulse with an eerie energy."
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT1_5',
  },
  ACT1_6: {
    id: 'ACT1_6',
    title: 'A Dangerous Path Ahead',
    content: [
      "The path ahead leads deeper into the cult’s influence. The ruins are just the beginning of something far darker, and the Eclipse is drawing near.",
      "With resolve in your heart, you step forward. There is no turning back now, the fate of Hearthfield and the world hangs in the balance."
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT1_6',
  },
  ACT1_SECRET: {
    id: 'ACT1_SECRET',
    title: 'Hidden shrine in the woods',
    content: [
      "A cryptic prophecy carved into stone speaks of two stars, a choice to bind or break, and a power beyond comprehension.",
      "The carvings glow faintly. 'Two bound by fate shall determine the end... or the beginning.' The meaning is unclear, but the weight of it lingers."
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT1_SECRET',
  },
  ACT8_ENDING: {
    id: 'ACT8_ENDING',
    title: 'The Gauntlet Yields—For Now',
    content: [
      'You have conquered every realm from Hearthfield Plains to the final summit. The story is written, and the balance has held.',
      'Yet mastery does not end with survival. Return to the City and test your rhythm against Challenge Runs—raise the Heat with Enemy Tempo, Enemy Vitality, Enemy Power, and the Precision Trial, and claim your place with the Trial Master.',
    ],
    buttonLabel: 'Return to City',
    onCloseKey: 'onClose_STORY_DIALOG_ACT8_ENDING',
  },
  TUTORIAL1: {
    id: 'TUTORIAL1',
    title: 'Tutorial: Active Rhythm Combat',
    content: [
      '<span class="fw-bold text-warning">Shifting Sweet Spots</span>: Tap <span class="fw-bold text-danger">STRIKE</span> in the <span class="fw-bold text-success">Good</span> zone or nail the <span class="fw-bold text-warning">Gold Center</span> for a <strong>PERFECT (+35% Dmg &amp; +15% Crit)</strong> hit. The zone shifts left or right after every strike!',
      '<span class="fw-bold text-info">Active Parry</span>: Watch the enemy’s attack bar. When their portrait flashes red/gold, tap <span class="fw-bold text-info">COUNTER</span> to <strong>Parry</strong> — negating damage, keeping your Combo, and unleashing a riposte!',
      '<span class="fw-bold text-primary">Combo Escalation</span>: Every <span class="fw-bold text-warning">5x Combo</span> boosts damage by <strong>+25%</strong> and speeds up the cursor, with surge milestones at <span class="fw-bold text-info">15x / 25x / 50x</span>!',
    ],
    onCloseKey: 'onClose_STORY_DIALOG_TUTORIAL1',
  },
  TUTORIAL2: {
    id: 'TUTORIAL2',
    title: 'Tutorial: Enchantments, Skills & Gauntlets',
    content: [
      '<span class="fw-bold text-danger">🔥 Fire</span>: 30% Shield Pierce, 75% Shield Dmg &amp; stacking Burn (5th hit triggers <strong>Scorched</strong> 6s: +45% Lightning Dmg) · <span class="fw-bold text-info">❄️ Ice</span>: Ramping Chill (-10% to -25% speed; 5th hit triggers <strong>Frostbit</strong> 6s: -30% cap &amp; +45% Lightning Dmg) · <span class="fw-bold text-primary">⚡ Lightning</span>: Interrupts telegraphed Heavy Slams/Hexes + Stun, -150ms CD, +5% Good zone &amp; 5th hit triggers <strong>Shocked</strong> 6s (+40% Fire &amp; Burn Dmg). Tap <strong>🔥 | ❄️ | ⚡</strong> live mid-combat!',
      '<span class="fw-bold text-warning">Combo Skills</span>: Tap <span class="fw-bold text-primary">Skills</span> to spend <strong>5x–15x Combo</strong> on <strong>Tactical Surge</strong> (interrupts Hex/Heavy/Counter-Stance), <strong>Blood Pact</strong> (lifesteal-to-shield &amp; speed), or <strong>No Mercy</strong> (+10% damage dealt/taken)!',
      '<span class="fw-bold text-success">Escalating Act Gauntlets</span>: Your HP persists across <strong>10</strong> fights in Act 1, <strong>15</strong> in Acts 2–3, <strong>20</strong> in Acts 4–5, <strong>25</strong> in Acts 6–7, and <strong>30</strong> in Act 8 — defeating each Mini-Boss restores <strong>+40% Max HP</strong>! Retreating to the <strong>City</strong> heals 100% HP, resets the gauntlet, and lets you spend Respec Points earned at <strong>50x Combo</strong>.',
    ],
    onCloseKey: 'onClose_STORY_DIALOG_TUTORIAL2',
  },
};
