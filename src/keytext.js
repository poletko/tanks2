// The buttons and keys in the texts, by the names they have now (the settings may have changed them)
import { KB_MAPS, keyName } from './input.js';
import { buttons } from './pads.js';

export const keyOf = (half, action) => keyName(KB_MAPS[half][action]);
export const btn = id => buttons.first(id);
export const or = (...parts) => {
  const a = parts.filter(Boolean);
  return a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ali ${a[a.length - 1]}`;
};
const bold = t => t && `<b>${t}</b>`;

export const YES = () => buttons.yes() || 'gumb za strel';
export const START = () => or(bold(btn('start')), '<b>Enter</b>');
export const MODE = () => or(btn('y'), 'Tab');
export const MAPKEY = () => or('P', btn('map'));
export const SHOP = () => or(btn('back'), 'M', 'L');
export const LBRB = () => [btn('lb'), btn('rb')].filter(Boolean).join('/');
export const SHUT = () => or(bold(btn('b')), bold(btn('back')));

// {fire} in a text: that action's buttons on a controller; {first:back} just the first one
export const fill = text => text.replace(/\{(first:)?([a-z]+)\}/g, (all, first, id) =>
  (buttons.map[id] ? (first ? buttons.first(id) : buttons.name(id)) || '(brez gumba)' : id === 'yes' ? YES() : all));
