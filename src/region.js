// V3.2: the two places to play in, Ljubljana and Želiv (CZ), and which one is on. Everything that differs between them
// is here; the rest of the game is the same. Switching reloads the page (K, L3 or the buttons; before a game only) and
// keeps the mode. ?city=ljubljana|zeliv in the address wins, else the one played last. Each place remembers its own
// size and starting place under the keys it always had, so nobody's choice is lost.
const KEY = 'tromostovje.v3.region', MODE_KEY = 'tromostovje.v3.mode';

export const REGIONS = {
  ljubljana: {
    name: 'Ljubljana', icon: '🐉', title: 'LJUBLJANA', data: 'data/', what: 'staro mesto, grad, Tivoli',
    mapKey: 'tromostovje.v4.map', startKey: 'tromostovje.v4.start',
    sizes: [[1, '1 × 1 km', 'staro mesto'], [3, '3 × 3 km', 'širši center'], [8, '8 × 8 km', 'vsa Ljubljana v obroču']],
    area: { x: -3584, y: -3584, w: 8192, h: 8192 },   // what plan.png covers: the 8 km map
    centre: [490, 555],                    // Tromostovje in map metres
    first: [[[512, 512]], 500],            // what a city in squares loads before anything else: points, metres round them
    small: true,                           // the 1 km map is Poletko's own (map.js), not in squares
    starts: [['Tromostovje', 490, 555, 'privzeto'], ['Jamova cesta', -325, -83, 'fakultete']], edge: 60,
    castle: {
      centre: [671, 283],
      ring: [[625, 256], [628, 266], [632, 278], [634, 290], [637, 303], [648, 313], [658, 320.5], [672, 323.5], [684, 325],
             [696, 315], [707, 305], [716, 296], [709, 286], [701, 274], [696, 262], [690, 251], [678, 250], [664, 250],
             [652, 243.5], [640, 240], [629, 242.5], [623.5, 249]],   // the wall-walk's centreline, clockwise from the west
      lift: [705, 280],                    // the elevator is on the outer side of the wall-walk nearest this
    },
    words: { round: 'po mestu', defence: 'obramba gradu', it: 'grad', at: 'gradu', full: 'Ljubljanski grad', atFull: 'gradu' },
    places: [['CENTER', 430, 720], ['GRAD', 690, 300], ['TIVOLI', -320, 1250], ['ŠIŠKA', -900, 2600], ['ROŽNIK', -1150, 950], ['BEŽIGRAD', 940, 2400],
      ['ŽALE', 2250, 2450], ['BTC', 3450, 2300], ['STOŽICE', 1650, 3700], ['MOSTE', 2950, 1000], ['KODELJEVO', 2400, 420], ['FUŽINE', 4180, 850], ['TRNOVO', 150, -420],
      ['MURGLE', -650, -1150], ['VIČ', -1750, -420], ['RAKOVNIK', 1950, -1250], ['RUDNIK', 2900, -2400], ['KOSEZE', -2200, 2900], ['GOLOVEC', 2500, -300], ['POSTAJA', 860, 1420]],
  },
  zeliv: {
    name: 'Želiv', icon: '🌾', title: 'ŽELIV', data: 'data/zeliv/', what: 'samostan, Humpolec, Hojanovice',
    mapKey: 'tromostovje.zeliv.map', startKey: 'tromostovje.zeliv.start',
    sizes: [[1, '1,6 × 1,6 km', 'samostan in vas'], [3, '3 × 3 km', 'tudi Poříčí in Sv. Haštal'], [8, '8 × 7 km', 'vsa okolica'], [20, '19,5 × 12,3 km', 'do Humpolca in Hojanovic']],
    area: { x: -3584, y: -2560, w: 8192, h: 7168 },
    centre: [555, 494],                  // the square before the monastery
    first: [[[597, 532]], 300],              // the monastery and the square before it
    starts: [['Klášter Želiv', 555, 494, 'privzeto'], ['Humpolec', 10948, 1901, 'mesto'], ['Hojanovice', 4244, 8057, 'vas'], ['Vystrkov', 10247, -567, 'vas']], edge: 90,
    castle: {                              // Klášter Želiv: its four wings and the church
      centre: [597, 532],
      ring: [[573.5, 500], [573.5, 519], [573.5, 540], [573.5, 559], [574.5, 564.5], [579, 568], [588, 568.5], [600, 568.5], [611, 568.5],
              [619, 567.7], [623, 563.5], [623.7, 556], [623.7, 542], [623.7, 527], [623.7, 512], [621.5, 503], [614, 497.5], [603, 493.5],
              [592, 492.5], [581, 492.5], [575.5, 494.5]],
      lift: [631, 538],
      whole: true,                         // several buildings: all of them are attacked
    },
    words: { round: 'po okolici', defence: 'obramba samostana', it: 'samostan', at: 'samostana', full: 'samostan Želiv', atFull: 'samostana Želiv' },
    places: [['HUMPOLEC', 10967, 1964], ['HOJANOVICE', 4238, 8070], ['VYSTRKOV', 10254, -616], ['KLÁŠTER', 528, 434], ['ŽELIV', 1008, 594], ['POŘÍČÍ', -427, 1584], ['ČERVENÁ ŘEČICE', -1996, -1426], ['ČERVENÝ MLÝN', -2857, -476],
      ['HAŠTAL', 1455, -835], ['SEDLICE', 3488, -1073], ['BRTNÁ', 525, -1730], ['VŘESNÍK', 3338, 778], ['LÍSKOVICE', 3438, 2108], ['VITICE', 2546, 2040],
      ['LEŠTINA', 1682, 2495], ['MILOSTICE', 1201, 2695], ['TUKLEKY', 48, 3297], ['NEČICE', -1320, 3160], ['V BOROVINÁCH', -1836, 2057], ['KŘELOVICE', -2795, 1327],
      ['ČÍHOVICE', -2875, 3256], ['JIŘIČKY', -3512, 3567], ['SENOŽATY', -639, 4925], ['OTAVOŽATY', 1945, 5324], ['LHOTICE', 3188, 3798], ['MILETÍN', 3032, 4872],
      ['LÍSKY', 3788, 5304],
      // the rest of the big map
      ['HRAD ORLÍK', 12638, 2227], ['JIŘICE', 8054, 3164], ['KALIŠTĚ', 6969, 7504], ['PROSEČ', 8830, 8524],
      ['HOŘICE', -1550, 8293], ['PÍŠŤ', -248, 8624], ['VOJSLAVICE', 1597, 7607], ['KOBEROVICE', 4069, 7000], ['SPEŘICE', 5617, 5130], ['HORNÍ RÁPOTICE', 8209, 5626], ['SVĚTLICE', 10535, 4952],
      ['BUDÍKOV', 11251, 6051], ['ŘEČICE', 11903, 8697], ['ČEJOV', 12388, 4548], ['PETROVICE', 5229, 1958], ['HNĚVKOVICE', 8176, 534], ['KOMOROVICE', 10017, -1792], ['KLETEČNÁ', 6515, -2049],
      ['BYSTRÁ', 11871, -1817], ['ONŠOV', -5091, 5949], ['SYROV', -2106, 5915], ['DUNICE', -3875, 8698], ['ROZKOŠ', 12768, 1664], ['BRUNKA', 9474, 4301], ['MOČIDLA', 6399, 1581], ['LHOTKA', 4910, 3641],
      ['LOHENICE', 5296, 6803], ['HOLUŠICE', 6342, 5928], ['HÁJ', 7285, 6042], ['DĚKANČICE', -549, 7059], ['HROZNĚTICE', 6, 6724], ['PODIVICE', 5460, 8884], ['PUSTÉ LHOTSKO', 10442, 7656],
      ['MALÝ BUDÍKOV', 12488, 7023], ['CHLOVY', -4601, 7280], ['HADINA', 11353, 4174], ['SMRDOV', 6968, -1502], ['ZÁHOŘÍ', 8536, -2376]],
  },
};

function pick() {
  const asked = new URLSearchParams(location.search).get('city');
  if (REGIONS[asked]) return asked;
  try { if (REGIONS[localStorage.getItem(KEY)]) return localStorage.getItem(KEY); } catch (e) { /* blocked */ }
  return 'ljubljana';
}
export const REGION_KEY = pick();
export const REGION = REGIONS[REGION_KEY];
export const WORDS = REGION.words;

const order = Object.keys(REGIONS);
export const otherRegion = () => order[(order.indexOf(REGION_KEY) + 1) % order.length];

// to the other place, or the one named; mode: what is being played, to go on with it there
export function switchRegion(key = otherRegion(), mode = '') {
  if (key === REGION_KEY || !REGIONS[key]) return;
  let kept = false;
  try { localStorage.setItem(KEY, key); kept = true; } catch (e) { /* blocked: in the address instead */ }
  try { sessionStorage.setItem(MODE_KEY, mode); } catch (e) { /* blocked: starts with Bitka */ }
  const url = new URL(location.href);
  for (const p of ['city', 'map', 'race', 'coop', 'castle']) url.searchParams.delete(p);
  if (!kept) url.searchParams.set('city', key);
  if (url.href === location.href) location.reload();
  else location.replace(url);
}

// the mode from before the switch, once
export function keptMode() {
  try {
    const m = sessionStorage.getItem(MODE_KEY);
    sessionStorage.removeItem(MODE_KEY);
    return ['race', 'coop', 'castle'].includes(m) ? m : '';
  } catch (e) { return ''; }
}

export const regionButtons = () => order.map(k => `<button data-region="${k}" class="${k === REGION_KEY ? 'on' : ''}">${REGIONS[k].icon} ${REGIONS[k].name}<small>${REGIONS[k].what}</small></button>`).join('');
