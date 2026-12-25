// V4.1: the names of buttons and keys in the texts, as they are set now. Texts hold {marks}, fill() puts the names in.
import { KB_MAPS, keyName } from './input.js';

const or = (...parts) => {
  const a = parts.filter(Boolean);
  return a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ali ${a[a.length - 1]}`;
};
const pad = id => padKeys.name(id), key = (half, a) => keyName(KB_MAPS[half][a]);
const bold = t => t && `<b>${t}</b>`;
const pair = (a, b) => (a && b ? `${a}/${b}` : a || b);
// joining and confirming fall to the fire button when they have none (input.js)
const yes = () => pad('a') || padKeys.first('fire');

const MARKS = {
  mode: () => or(padKeys.first('y'), 'Tab'),
  start: () => or(bold(pad('start')), '<b>Enter</b>'),
  shop: () => or('M', pad('back')),
  shops: () => or(pad('back'), 'M', 'L'),
  routes: () => or(pair(padKeys.first('lb'), padKeys.first('rb')), pair(key('all', 'prev'), key('all', 'next')), '1–0'),
  route: () => or(pair(padKeys.first('lb'), padKeys.first('rb')), pair(key('all', 'prev'), key('all', 'next'))),
  special: () => or(padKeys.first('special'), key('kb1', 'special'), key('kb2', 'special')),
  cycle: () => or(padKeys.first('cycle'), key('kb1', 'cycle'), key('kb2', 'cycle')),
  joinbig: () => `Pritisni ${yes() ? `<b>${yes()}</b> na kontrolerju ali tipko ` : ''}<b>${key('kb1', 'fire')}</b> (levi igralec) ali <b>${key('kb2', 'fire')}</b> (desni) · na zaslonu se dotakni`,
  join: () => `Pridruži se: ${[yes() && `${yes()} na kontrolerju`, key('kb1', 'fire'), key('kb2', 'fire')].filter(Boolean).join(' · ')}`,
  yes: () => yes() || '(gumb ni nastavljen)',
  shut: () => or(bold(pad('b')), bold(pad('back'))),
  close: () => or('Esc', pad('b')),
  map: () => or(padKeys.first('map'), key('all', 'map')),
  routekeys: () => pair(key('all', 'prev'), key('all', 'next')),
};

export const fill = html => html.replace(/\{([a-z]+)(?::([a-z]+))?\}/g, (all, m, id) =>
  (m === 'pad' ? pad(id) || 'brez gumba' : MARKS[m] ? MARKS[m]() : all));
