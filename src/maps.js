// The maps to play on, and which one is on. Each has its own data folder (made by tools/fetch_map.py --map NAME;
// tools/maps.py has the tools' side); everything that differs between them is here. Switching reloads the page: the
// map is in the address (?map=piran), else the one played last (localStorage).
const KEY = 'tromostovje.map';

const LJUBLJANA = {
  name: 'LJUBLJANA', icon: '🐉', title: 'TROMOSTOVJE', loading: 'Nalagam Ljubljano …',
  data: 'data/',
  spawn: [490, 555],       // Tromostovje in map metres: where players start and what is flown over meanwhile
  spawnRadius: 140,
  castleHeight: 18,        // Ljubljana Castle: OSM has no height for the main ring
  defence: 'castle',       // castle.js
  // the mechanic's workshop (garage.js), in the Franciscan church: door: the middle of it on the south front, and its width;
  // room: x0, y0, x1, y1 between the walls
  garage: { id: 'w176487479', door: [479, 597.3], width: 5.6, room: [468.9, 599.2, 489.9, 632] },
};

export const MAPS = {
  ljubljana: LJUBLJANA,
  piran: {
    name: 'PIRAN', icon: '⚓', title: 'PIRAN', loading: 'Nalagam Piran …',
    data: 'data/piran/',
    spawn: [479, 592],       // Tartinijev trg
    spawnRadius: 150,
    castleHeight: 9,         // the town walls
    defence: 'wall',         // townwall.js
    facades: 'piran',        // facades.js: Venetian colours
    // jumps (jumps.js): from one point on land to the other, straight across the water. need: the share of full speed
    // it takes to get across
    jumps: [
      { from: [318, 345], to: [360, 325.6], need: 0.8 },   // over the harbour mouth, from the end of the long pier to the short one
    ],
    loot: { boxes: 36, radius: 330 },   // boxes strewn around `spawn` in battle (powerups.js, Loot)
  },
  // the same place with 3 x 3 km round it (city.js); not for the editor, whose corrections and tracks it takes from the small one
  ljubljana3: { ...LJUBLJANA, name: 'LJUBLJANA 3 KM', icon: '🏙️', loading: 'Nalagam širši center Ljubljane …', city: 'data/city/' },
};

function pick() {
  const asked = new URLSearchParams(location.search).get('map');
  if (MAPS[asked]) return asked;
  try {
    const last = localStorage.getItem(KEY);
    if (MAPS[last]) return last;
  } catch (e) { /* storage blocked */ }
  return 'ljubljana';
}

export const MAP_KEY = pick();
export const MAP = MAPS[MAP_KEY];

// the other map (or the one named), after a reload
export function switchMap(key = null) {
  const keys = Object.keys(MAPS), next = key || keys[(keys.indexOf(MAP_KEY) + 1) % keys.length];
  if (next === MAP_KEY) return;
  try {
    localStorage.setItem(KEY, next);
  } catch (e) { /* storage blocked: the address says it */ }
  const url = new URL(location.href);
  url.searchParams.set('map', next);
  location.assign(url);
}
