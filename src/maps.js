// The maps to play on, and which one is on. Each has its own data folder (made by tools/fetch_map.py --map NAME;
// tools/maps.py has the tools' side); everything that differs between them is here. Switching reloads the page: the
// map is in the address (?map=piran), else the one played last (localStorage).
const KEY = 'tromostovje.map';
// the only map there is to play on, whatever the address or the last game says; null: pick any. ?maps=1 in the address unlocks them
const ONLY = 'ljubljana';
export const LOCKED = !!ONLY && new URLSearchParams(location.search).get('maps') !== '1';

const LJUBLJANA = {
  name: 'LJUBLJANA', icon: '🐉', title: 'TROMOSTOVJE', loading: 'Nalagam Ljubljano …',
  data: 'data/',
  photo: { base: 'data/photo/', square: 128, type: 'webp' },   // aerial photos in squares (photos.js); without it data's ortho.jpg
  spawn: [490, 555],       // Tromostovje in map metres: where players start and what is flown over meanwhile
  spawnRadius: 140,
  castleHeight: 18,        // Ljubljana Castle: OSM has no height for the main ring
  defence: 'castle',       // castle.js
  castle: {
    centre: [671, 283],
    ring: [[625, 256], [628, 266], [632, 278], [634, 290], [637, 303], [648, 313], [658, 320.5], [672, 323.5], [684, 325],
           [696, 315], [707, 305], [716, 296], [709, 286], [701, 274], [696, 262], [690, 251], [678, 250], [664, 250],
           [652, 243.5], [640, 240], [629, 242.5], [623.5, 249]],   // the wall-walk's centreline, clockwise from the west
    lift: [705, 280],      // the elevator is on the outer side of the wall-walk nearest this
  },
  // what the HUD calls it; title: OBRAMBA ...
  words: { title: 'OBRAMBA GRADU', goal: 'Branite Ljubljanski grad pred valovi pošasti.', round: 'okoli gradu', fallen: 'GRAD JE PADEL' },
  // the mechanic's workshop (garage.js), in the Franciscan church: door: the middle of it on the south front, and its width;
  // room: x0, y0, x1, y1 between the walls
  garage: { id: 'w176487479', door: [479, 597.3], width: 5.6, room: [468.9, 599.2, 489.9, 632] },
  // the weapon shop (armoury.js), in the Palača Urbanc across the street from it, with its door in the west front
  armoury: { id: 'w176487486', door: [506.6, 624.5], west: true, width: 5.6, room: [508, 613.6, 532.6, 635.4] },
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
    words: { title: 'OBRAMBA OBZIDJA', goal: 'Branite piransko obzidje. Če pade, pošasti stečejo na Tartinijev trg!', round: 'pred obzidjem', fallen: 'MESTO JE PADLO' },
    facades: 'piran',        // facades.js: Venetian colours
    // jumps (jumps.js): from one point on land to the other, straight across the water. need: the share of full speed
    // it takes to get across
    jumps: [
      { from: [318, 345], to: [360, 325.6], need: 0.8 },   // over the harbour mouth, from the end of the long pier to the short one
    ],
    loot: { boxes: 36, radius: 330 },   // boxes strewn around `spawn` in battle (powerups.js, Loot)
  },
  // the same place with 3 x 3 km round it (city.js); not for the editor, whose corrections and tracks it takes from the small one
  ljubljana3: { ...LJUBLJANA, icon: '🏙️', loading: 'Nalagam širši center Ljubljane …', city: 'data/city/' },
  // Želiv in the Czech Republic, 3 x 3 km round its monastery (city.js, from Peter's branch): all in squares, no small map (`data`) in it
  zeliv: {
    name: 'ŽELIV', icon: '🌾', title: 'ŽELIV', loading: 'Nalagam Želiv …',
    city: 'data/zeliv/',
    photo: { base: 'data/zeliv/photo/', square: 256, type: 'jpg' },
    attribution: 'Ortofoto: © ČÚZK (CC BY 4.0) · Stavbe in voda: © OpenStreetMap (ODbL)',
    spawn: [555, 494],       // the square before the monastery
    spawnRadius: 150,
    defence: 'castle',
    castle: {                // Klášter Želiv: its four wings and the church
      centre: [597, 532],
      ring: [[573.5, 500], [573.5, 519], [573.5, 540], [573.5, 559], [574.5, 564.5], [579, 568], [588, 568.5], [600, 568.5], [611, 568.5],
             [619, 567.7], [623, 563.5], [623.7, 556], [623.7, 542], [623.7, 527], [623.7, 512], [621.5, 503], [614, 497.5], [603, 493.5],
             [592, 492.5], [581, 492.5], [575.5, 494.5]],
      lift: [631, 538],
      whole: true,           // of several buildings: all of them are attacked
      plain: true,           // plastered like other houses, no battlements
    },
    words: { title: 'OBRAMBA SAMOSTANA', goal: 'Branite samostan Želiv pred valovi pošasti.', round: 'okoli samostana', fallen: 'SAMOSTAN JE PADEL' },
  },
};

function pick() {
  if (LOCKED) return ONLY;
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

// the map named, after a reload
export function switchMap(next) {
  if (LOCKED || next === MAP_KEY || !MAPS[next]) return;
  try {
    localStorage.setItem(KEY, next);
  } catch (e) { /* storage blocked: the address says it */ }
  const url = new URL(location.href);
  url.searchParams.set('map', next);
  location.assign(url);
}
