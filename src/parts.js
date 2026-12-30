// What the mechanic sells (workshop.js) and what it does to a tank. A fit says which part is on in each slot
// ({ body, under, engine, gear, gun, extra, repair, aerial, paint, camo }, and `mix`, the colour mixed: [r, g, b]); the bank keeps every person's fit and what they own (bank.js).
// Every part that helps also costs something: the user wants tanks that differ, not ones that are simply better.

// factors a part multiplies, and what is 0 without the part that sets it: slide, the seconds the way a tank moves lags behind
// the way it points, and the devices that work by themselves (gadgets.js)
// hp: hit points more or fewer than the mode gives a tank (Tank.fitHp)
// What a gun's shells do besides (Game.fire, updateBullets): pellets, how many fly at once; bounces, how often off a wall (0: as usual);
// stray, radians either side; back, one flies backwards too; pierce, on through whoever they hit; splash, metres of blast; wall, hits
// each does to a building; chill, seconds whoever is hit is slow; seek, rad/s they turn after an enemy
const STANDARD_STATS = { speed: 1, turn: 1, accel: 1, slide: 0, cool: 1, refill: 1, shell: 1, range: 1, aim: 0, zap: 0, mend: 0, hp: 0,
                         pellets: 0, bounces: 0, stray: 0, back: 0, pierce: 0, splash: 0, wall: 0, chill: 0, seek: 0 };

// camouflage: name and what draws it (the shader in rig.js), in shades of the tank's own colour, so tanks still tell apart
const CAMO = { gozd: ['gozdni', 1], digital: ['digitalni', 2], tiger: ['tigrasti', 3], lomljen: ['lomljeni', 4], leopard: ['leopardji', 5] };
export const camoOf = fit => CAMO[fit.camo]?.[1] || 0;

// The limited edition: guns and stickers nobody can buy, only win (achievements.js), and keep for good. tint: its shells' colour
const won = (id, name, good, bad, stats, tint) => ({ id, name, price: 0, award: true, good, bad, stats, tint });
const GUNS = [
  won('plecnik', 'Plečnikov top', 'vsaka granata zadene stavbo za tri', 'počasne granate, redkeje strelja', { wall: 3, shell: 0.8, cool: 1.5 }, [235, 225, 200]),
  won('ledomet', 'božični ledomet', 'zadeti se 2 s premikajo počasi', 'redkeje strelja', { chill: 2, cool: 1.35 }, [150, 225, 255]),
  won('dvocevka', 'zajčja dvocevka', '3 granate naenkrat', 'kratek domet, redkeje strelja', { pellets: 3, range: 0.26, cool: 1.5 }, [255, 200, 120]),
  won('gumi', 'gumijasti top', 'granate se od zidov odbijejo štirikrat', 'počasnejše granate', { bounces: 4, shell: 0.8, cool: 1.1 }, [255, 110, 220]),
  won('ostro', 'ostrostrelec', 'zelo hitre granate, dolg domet', 'redko strelja', { shell: 1.7, range: 1.6, cool: 2 }, [190, 255, 170]),
  won('strojnica', 'zlata strojnica', 'strelja kot nora', 'raztresene granate, kratek domet', { cool: 0.36, refill: 0.5, stray: 0.13, range: 0.35 }, [255, 215, 70]),
  won('havbica', 'grajska havbica', 'granata eksplodira in rani vse okoli', 'zelo počasna', { splash: 4, shell: 0.7, cool: 2, refill: 1.3 }, [255, 120, 50]),
  won('vesoljski', 'vesoljski iskalec', 'granate same zavijajo za tarčo', 'počasne granate, redkeje strelja', { seek: 2.4, shell: 0.6, cool: 1.4 }, [170, 120, 255]),
  won('dvosmerni', 'dvosmerni top', 'strelja naprej in nazaj hkrati', 'redkeje strelja', { back: 1, cool: 1.4 }, [255, 255, 255]),
  won('zmajev', 'zmajev top', 'ognjene krogle letijo skozi vse tarče', 'kratek domet', { pierce: 1, range: 0.25, cool: 1.2 }, [255, 90, 20]),
];
// stickers for the turret's roof (sticker.js draws them): id -> [picture, colour behind it]
const STICKERS = {
  lev: ['🦁', '#7a3b12'], ogenj: ['🔥', '#1f2a44'], lobanja: ['💀', '#8e1b1b'], dinamit: ['🧨', '#f2c230'], tempelj: ['🏛️', '#2f5d8a'], pok: ['💥', '#2b2b30'],
  tarca: ['🎯', '#2f7d43'], raketa: ['🚀', '#26306b'], komet: ['☄️', '#1a1c3a'], posast: ['👹', '#f0d26e'], zombi: ['🧟', '#4a2a5a'], ovca: ['🐑', '#3f8f4f'],
  pajek: ['🕷️', '#e8e2d0'], dino: ['🦖', '#e07a2a'], cirkus: ['🎪', '#2a7fb0'], tekac: ['🏃', '#c23b5a'], grad: ['🏰', '#7fb4e0'], krona: ['👑', '#5a2a8a'],
  zastava: ['🏁', '#d23b2a'], zongler: ['🤹', '#1f7a7a'], svet: ['🌍', '#0f1c3c'], riba: ['🐟', '#1a5fa0'], sidro: ['⚓', '#e8e2d0'], kompas: ['🧭', '#274d33'],
  snezak: ['⛄', '#3a78c0'], sova: ['🦉', '#c9a24a'],
};
export const stickerOf = fit => STICKERS[fit.sticker] || null;

const std = (name, id = 'std') => ({ id, name, price: 0, good: '', bad: '', stats: {} });
export const SLOTS = [
  { key: 'body', name: 'Vozilo', parts: [
    std('navaden tank'),
    { id: 'buggy', name: 'buggy', price: 40, good: 'zelo hiter in okreten', bad: 'eno življenje manj, malo zanaša', stats: { speed: 1.15, turn: 1.15, accel: 1.6, slide: 0.05, hp: -1 } },
    { id: 'heavy', name: 'težki tank', price: 40, good: 'dve življenji več', bad: 'počasen, okoren', stats: { speed: 0.8, turn: 0.75, accel: 0.6, hp: 2 } }] },
  { key: 'under', name: 'Podvozje', parts: [
    std('navadne gosenice'),
    { id: 'wheels', name: 'kolesa', price: 20, good: 'višja hitrost', bad: 'počasneje obrača, zanaša', stats: { speed: 1.06, turn: 0.75, slide: 0.08 } },
    { id: 'wide', name: 'široke gosenice', price: 20, good: 'ostro zavijanje', bad: 'nižja hitrost', stats: { speed: 0.95, turn: 1.35 } }] },
  { key: 'engine', name: 'Motor', parts: [
    std('navaden'),
    { id: 'strong', name: 'močnejši motor', price: 25, good: 'hitro pospeši', bad: 'težji, počasneje obrača', stats: { accel: 2.2, turn: 0.88 } }] },
  { key: 'gear', name: 'Menjalnik', parts: [
    std('navaden'),
    { id: 'long', name: 'dolge prestave', price: 25, good: 'višja končna hitrost', bad: 'počasi pospeši', stats: { speed: 1.06, accel: 0.45 } }] },
  { key: 'gun', name: 'Top', parts: [
    std('navaden'),
    { id: 'quick', name: 'hitrostrelni top', price: 30, good: 'hitro strelja in se polni', bad: 'počasne granate, krajši domet',
      stats: { cool: 0.6, refill: 1.1 / 1.5, shell: 0.8, range: 0.7 } },
    ...GUNS] },
  { key: 'extra', name: 'Na kupoli', parts: [   // one or the other: the user's wish
    std('nič'),
    { id: 'aim', name: 'samodejno merjenje', price: 35, good: 'sama meri v najbližjega v smeri cevi', bad: 'počasneje strelja', stats: { aim: 1, cool: 1.4 } },
    { id: 'tesla', name: 'tesla stolp', price: 35, good: 'vsake 4 s strela v bližnjega', bad: 'težek: počasnejši tank', stats: { zap: 1, speed: 0.94, accel: 0.7 } },
    won('teleport', 'teleporter', 'skok do 60 m daleč, vsakih 20 s', 'redkeje strelja', { cool: 1.2 }),
    won('letalo', 'letalo', 'en polet na bitko ali val: 15 s, 3 bombe', 'težko: počasnejši tank', { speed: 0.94, accel: 0.8 })] },
  { key: 'repair', name: 'Popravilo', parts: [
    std('brez'),
    { id: 'auto', name: 'samopopravilo', price: 30, good: 'po 10 s brez zadetka +1 življenje', bad: 'granate se počasneje polnijo', stats: { mend: 1, refill: 1.4 } }] },
  { key: 'aerial', name: 'Antena', parts: [
    std('brez'),
    { id: 'avatar', name: 'antena z avatarjem', price: 10, good: 'hitro se najdeš', bad: 'tudi drugi najdejo tebe', stats: {} }] },
  { key: 'paint', name: 'Barva', parts: [
    std('tvoja barva'),
    { id: 'mix', name: 'mešalec barv', price: 10, good: 'katerakoli barva, kolikokrat hočeš', bad: '', stats: {} }] },
  { key: 'camo', name: 'Vzorec', parts: [
    std('brez'),
    ...Object.entries(CAMO).map(([id, [name]]) => ({ id, name, price: 10, good: 'kamuflaža v odtenkih tvoje barve', bad: '', stats: {} }))] },
  { key: 'sticker', name: 'Nalepka', parts: [
    std('brez'),
    ...Object.entries(STICKERS).map(([id, [icon]]) => ({ ...won(id, icon, 'nalepka na kupoli', '', {}), icon }))] },
];
const SLOT = Object.fromEntries(SLOTS.map(s => [s.key, s]));
export const partOf = (slot, id) => SLOT[slot]?.parts.find(p => p.id === id) || null;

export const STANDARD = Object.freeze(Object.fromEntries(SLOTS.map(s => [s.key, 'std'])));

// the colour a fit gives a tank, or null for the player's own; `mix` stays saved while their own is on
export const mixOf = fit => (fit.paint === 'mix' ? fit.mix : null);
const isColor = c => Array.isArray(c) && c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 255);

// a saved fit with anything unknown put back to standard
export function cleanFit(fit) {
  const out = Object.fromEntries(SLOTS.map(s => [s.key, partOf(s.key, fit?.[s.key]) ? fit[s.key] : 'std']));
  if (isColor(fit?.mix)) out.mix = [...fit.mix];
  else if (out.paint === 'mix') out.paint = 'std';
  return out;
}

// too alike to tell two tanks apart (the eye minds green most)
export const alike = (a, b) => Math.sqrt(2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2) < 110;

export function statsOf(fit) {
  const out = { ...STANDARD_STATS };
  for (const s of SLOTS) {
    for (const [k, v] of Object.entries(partOf(s.key, fit[s.key])?.stats || {})) out[k] = STANDARD_STATS[k] ? out[k] * v : k === 'slide' ? Math.max(out[k], v) : v;
  }
  return out;
}

// a player's colour as text on a dark panel: the dark ones lightened until they can be read
export function textColor([r, g, b]) {
  const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255, k = Math.max(0, 0.45 - light);
  return [r, g, b].map(v => Math.round(v + (255 - v) * k * 1.3));
}
