// What the mechanic sells (workshop.js) and what it does to a tank. A fit says which part is on in each slot
// ({ under, engine, gear, gun, extra, repair, aerial, paint, camo }, and `mix`, the colour mixed: [r, g, b]); the bank keeps every person's fit and what they own (bank.js).
// Every part that helps also costs something: the user wants tanks that differ, not ones that are simply better.

// factors a part multiplies, and what is 0 without the part that sets it: slide, the seconds the way a tank moves lags behind
// the way it points, and the devices that work by themselves (gadgets.js)
const STANDARD_STATS = { speed: 1, turn: 1, accel: 1, slide: 0, cool: 1, refill: 1, shell: 1, range: 1, aim: 0, zap: 0, mend: 0 };

// camouflage: name and what draws it (the shader in rig.js), in shades of the tank's own colour, so tanks still tell apart
const CAMO = { gozd: ['gozdni', 1], digital: ['digitalni', 2], tiger: ['tigrasti', 3], lomljen: ['lomljeni', 4], leopard: ['leopardji', 5] };
export const camoOf = fit => CAMO[fit.camo]?.[1] || 0;

const std = (name, id = 'std') => ({ id, name, price: 0, good: '', bad: '', stats: {} });
export const SLOTS = [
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
      stats: { cool: 0.6, refill: 1.1 / 1.5, shell: 0.8, range: 0.7 } }] },
  { key: 'extra', name: 'Na kupoli', parts: [   // one or the other: the user's wish
    std('nič'),
    { id: 'aim', name: 'samodejno merjenje', price: 35, good: 'sama meri v najbližjega v smeri cevi', bad: 'počasneje strelja', stats: { aim: 1, cool: 1.4 } },
    { id: 'tesla', name: 'tesla stolp', price: 35, good: 'vsake 4 s strela v bližnjega', bad: 'težek: počasnejši tank', stats: { zap: 1, speed: 0.94, accel: 0.7 } }] },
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
    for (const [k, v] of Object.entries(partOf(s.key, fit[s.key])?.stats || {})) out[k] = STANDARD_STATS[k] ? out[k] * v : v;
  }
  return out;
}

// a player's colour as text on a dark panel: the dark ones lightened until they can be read
export function textColor([r, g, b]) {
  const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255, k = Math.max(0, 0.45 - light);
  return [r, g, b].map(v => Math.round(v + (255 - v) * k * 1.3));
}
