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
    title: 'The End?',
    content: [
      "Thanks for playing!",
      "You prevented the Eclipse this time, but at what cost? Will you be able to break the cicle?",
      "[Secret Ending comin soon!]",
      "['Newgame+' coming soon!]",
    ],
    onCloseKey: 'onClose_STORY_DIALOG_ACT8_ENDING',
  },
  TUTORIAL1: {
    id: 'TUTORIAL1',
    title: 'Tutorial: Combat Basics',
    content: [
      '<span class="fw-bold text-warning">Perfect &amp; Good Strikes</span>: Tap <span class="fw-bold text-danger">STRIKE</span> when your cooldown bar hits the <span class="fw-bold text-success">Good</span> zone — or nail the bright <span class="fw-bold text-warning">Gold Center</span> for a <strong>PERFECT (+35% Dmg &amp; +15% Crit)</strong> hit!',
      '<span class="fw-bold text-info">Counter Attack</span>: Dodging an enemy attack unlocks an instant <span class="fw-bold text-info">COUNTER</span> strike (+25% Dmg) before they hit again!',
      '<span class="fw-bold text-primary">Combo &amp; Shield</span>: Chain hits to scale your damage. Every <span class="fw-bold text-info">100 consecutive hits</span> charges a <strong>Combo Shield</strong> that absorbs your next miss!',
    ],
    onCloseKey: 'onClose_STORY_DIALOG_TUTORIAL1',
  },
  TUTORIAL2: {
    id: 'TUTORIAL2',
    title: 'Tutorial: Weapon Enchantments',
    content: [
      '<span class="fw-bold text-danger">Fire</span>: Bonus <span class="fw-bold text-danger">Crit. Damage</span> and <span class="fw-bold text-danger">reflects Damage</span>!',
      '',
      '<span class="fw-bold text-info">Ice</span>: Bonus <span class="fw-bold text-info">Evade Chance</span> and <span class="fw-bold text-info">slows</span> enemy attack speed!',
      '',
      '<span class="fw-bold text-primary">Lightning</span>: Bonus <span class="fw-bold text-primary">Attack Speed</span> and chance to <span class="fw-bold text-primary">stun</span> your enemy!',
      '',
      '<span class="fw-bold text-muted">None</span>: No Bonus. Pick if you want a bigger challenge!',
    ],
    onCloseKey: 'onClose_STORY_DIALOG_TUTORIAL2',
  },
};
