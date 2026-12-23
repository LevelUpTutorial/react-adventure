/* World locations (City hub + Acts 1-8) with responsive widescreen & portrait backgrounds. */
import { img } from '../assets/index.js';

export const CITY_ID = 'city';

export const LOCATION_CITY = {
  id: CITY_ID,
  actNumber: 0,
  name: 'City',
  shortName: 'City Hub',
  // TODO: Replace with dedicated City backgrounds when available
  bg_widescreen: img('backgrounds/background-act1-ws.webp'),
  bg_portrait: img('backgrounds/background-act1-po.webp'),
};

export const ACTS = [
  {
    id: 'act1',
    actNumber: 1,
    name: 'Act 1: Hearthfield Plains',
    shortName: 'Hearthfield Plains',
    levelRange: 'Lv 1–10',
    bg_widescreen: img('backgrounds/background-act1-ws.webp'),
    bg_portrait: img('backgrounds/background-act1-po.webp'),
  },
  {
    id: 'act2',
    actNumber: 2,
    name: 'Act 2: The Crimson Dunes',
    shortName: 'The Crimson Dunes',
    levelRange: 'Lv 10–20',
    bg_widescreen: img('backgrounds/background-act2-ws.webp'),
    bg_portrait: img('backgrounds/background-act2-po.webp'),
  },
  {
    id: 'act3',
    actNumber: 3,
    name: 'Act 3: Frostspire Peaks',
    shortName: 'Frostspire Peaks',
    levelRange: 'Lv 18–30',
    bg_widescreen: img('backgrounds/background-act3-ws.webp'),
    bg_portrait: img('backgrounds/background-act3-po.webp'),
  },
  {
    id: 'act4',
    actNumber: 4,
    name: 'Act 4: The Whispering Forest',
    shortName: 'The Whispering Forest',
    levelRange: 'Lv 30–40',
    bg_widescreen: img('backgrounds/background-act4-ws.webp'),
    bg_portrait: img('backgrounds/background-act4-po.webp'),
  },
  {
    id: 'act5',
    actNumber: 5,
    name: 'Act 5: The Forgotten Underground City',
    shortName: 'Forgotten Underground',
    levelRange: 'Lv 40–45',
    bg_widescreen: img('backgrounds/background-act5-ws.webp'),
    bg_portrait: img('backgrounds/background-act5-po.webp'),
  },
  {
    id: 'act6',
    actNumber: 6,
    name: 'Act 6: The Radiant Spire',
    shortName: 'The Radiant Spire',
    levelRange: 'Lv 48–53',
    bg_widescreen: img('backgrounds/background-act6-ws.webp'),
    bg_portrait: img('backgrounds/background-act6-po.webp'),
  },
  {
    id: 'act7',
    actNumber: 7,
    name: 'Act 7: The Shattered Steppe',
    shortName: 'The Shattered Steppe',
    levelRange: 'Lv 55–60',
    bg_widescreen: img('backgrounds/background-act7-ws.webp'),
    bg_portrait: img('backgrounds/background-act7-po.webp'),
  },
  {
    id: 'act8',
    actNumber: 8,
    name: 'Act 8: The Eclipse Gate',
    shortName: 'The Eclipse Gate',
    levelRange: 'Lv 60–70',
    bg_widescreen: img('backgrounds/background-act8-ws.webp'),
    bg_portrait: img('backgrounds/background-act8-po.webp'),
  },
];

export const LOCATIONS_BY_ID = {
  [CITY_ID]: LOCATION_CITY,
  ...Object.fromEntries(ACTS.map((act) => [act.id, act])),
};

export function getLocationById(id) {
  return LOCATIONS_BY_ID[id] || LOCATION_CITY;
}
