// What the player can set (volumes, music, the break, players' names, keys, controller buttons), kept in localStorage, and the panel for it
// (⚙ button or O). The game holds still while the panel is open, as for the help (game.paused).
import { sound } from './audio.js';
import { KB_MAPS, KB_DEFAULTS, keyName } from './input.js';
import { buttons, PAD_ACTIONS } from './pads.js';
import { btn, or } from './keytext.js';
import { PLAYER_COLORS, NAME_MAX, shownName, ownNames, setName, resetNames, loadNames } from './names.js';

const KEY = 'tromostovje.settings';
const DEFAULTS = { volume: 70, music: 60, musicOn: true, mute: false, breakMinutes: 8 };
export const settings = { ...DEFAULTS };

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k]) settings[k] = saved[k];
  settings.breakMinutes = Math.min(15, Math.max(3, settings.breakMinutes));
  for (const half of ['kb1', 'kb2']) {
    for (const a of Object.keys(KB_MAPS[half])) if (typeof saved.keys?.[half]?.[a] === 'string') KB_MAPS[half][a] = saved.keys[half][a];
  }
  loadNames(saved.names);
  buttons.load(saved.pad);
} catch (e) { /* blocked or unreadable: the defaults */ }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...settings, keys: KB_MAPS, names: ownNames(), pad: buttons.map })); } catch (e) { /* blocked */ }
}

export function applySound() {
  const all = settings.mute ? 0 : 1;
  sound.volume(all * settings.volume / 70);   // 70 is how loud the original is
  window.tankMusicVolume?.(settings.musicOn ? all * settings.music / 100 : 0);
}

const ACTIONS = [['up', 'Naprej'], ['down', 'Nazaj'], ['left', 'Levo'], ['right', 'Desno'], ['ccw', 'Cev levo'], ['cw', 'Cev desno'],
                 ['fire', 'Strel'], ['special', 'Orožje'], ['cycle', 'Naslednje orožje'], ['leave', 'Izstop'], ['rename', 'Zamenjaj igralca']];
// keys with a meaning for everybody can't be given to one tank
const SHARED = /^(Escape|Enter|NumpadEnter|Tab|F\d+|Digit\d|KeyH|KeyL|KeyM|KeyN|KeyO|KeyP|KeyT|PageUp|PageDown|Backspace|Meta.*|CapsLock)$/;

export class SettingsPanel {
  constructor(el, button, game) {
    this.el = el;
    this.game = game;
    this.waiting = null;   // [half, action] while a new key is awaited
    this.note = '';
    buttons.changed = () => { save(); if (this.open) this.draw(); };
    button.addEventListener('click', () => { button.blur(); this.toggle(); });
    el.addEventListener('click', e => this.click(e));
    el.addEventListener('input', e => {
      const who = e.target.dataset.name;
      if (who) {
        const ok = setName(who, e.target.value);
        e.target.classList.toggle('bad', !ok);   // empty or taken: the last good one stays
        if (ok) save();
        return;
      }
      const k = e.target.dataset.slide;
      if (!k) return;
      settings[k] = +e.target.value;
      e.target.nextElementSibling.textContent = this.shown(k);
      applySound();
      save();
    });
    el.addEventListener('change', e => {
      if (!e.target.dataset.name) return;
      e.target.value = shownName(e.target.dataset.name);
      e.target.classList.remove('bad');
    });
    el.addEventListener('change', e => { if (e.target.dataset.slide === 'volume') sound.shot(); });
    addEventListener('keydown', e => this.key(e), { capture: true });   // before the game sees them
  }

  get open() { return !this.el.hidden; }

  toggle(open = !this.open) {
    if (open && (this.game.quiz || this.game.editor?.active || this.game.paused)) return;
    if (!open && !this.open) return;
    this.waiting = null;
    this.note = '';
    buttons.cancel();
    this.el.hidden = !open;
    this.game.paused = open ? () => this.toggle(false) : null;
    if (open) this.draw();
  }

  key(e) {
    if (!this.open) {
      const mapped = Object.values(KB_MAPS).some(m => Object.values(m).includes('KeyO'));
      if (e.code !== 'KeyO' || mapped || e.repeat || e.ctrlKey || e.metaKey || this.game.quiz || this.game.paused || this.game.editor?.active) return;
    }
    e.stopImmediatePropagation();
    if (e.target?.dataset?.name && !this.waiting && !buttons.waiting) {   // typing a name
      if (['Enter', 'NumpadEnter', 'Escape'].includes(e.code)) e.target.blur();
      return;
    }
    if (e.target?.type === 'range' && /^(Arrow|Home|End|Tab)/.test(e.code) && !this.waiting) return;   // moves the slider
    e.preventDefault();
    if (e.repeat) return;
    if (this.waiting) {
      const [half, action] = this.waiting;
      this.waiting = null;
      if (e.code === 'Escape') this.note = '';
      else if (!e.code || SHARED.test(e.code)) this.note = `Tipka ${keyName(e.code) || '?'} je že v rabi za vse igralce. Izberi drugo.`;
      else {
        this.note = '';
        // a key already in use swaps places with the old one
        for (const m of Object.values(KB_MAPS)) for (const a of Object.keys(m)) if (m[a] === e.code) m[a] = KB_MAPS[half][action];
        KB_MAPS[half][action] = e.code;
        save();
      }
      return this.draw();
    }
    if (e.code === 'Escape' && buttons.waiting) {
      buttons.cancel();
      return this.draw();
    }
    if (e.code === 'KeyO' || e.code === 'Escape') this.toggle();
  }

  click(e) {
    if (e.target === this.el || e.target.closest('.close')) return this.toggle(false);
    const b = e.target.closest('button');
    if (!b) return;
    b.blur();
    const d = b.dataset;
    if (!d.pad) buttons.cancel();
    if (d.pad) buttons.wait(d.pad);
    else if (d.padoff) buttons.clear(d.padoff);
    else if (d.padreset) buttons.reset();
    else if (d.names) resetNames();
    else if (d.flip) settings[d.flip] = !settings[d.flip];
    else if (d.key) this.waiting = d.key.split('.');
    else if (d.reset) for (const h of Object.keys(KB_MAPS)) Object.assign(KB_MAPS[h], KB_DEFAULTS[h]);
    else return;
    if (!d.key) { this.waiting = null; this.note = ''; }
    applySound();
    save();
    this.draw();
  }

  shown(k) { return k === 'breakMinutes' ? `${settings[k]} min` : `${settings[k]} %`; }

  draw() {
    const slide = (k, label, min, max, step) => `<label class="line"><span>${label}</span>` +
      `<input type="range" data-slide="${k}" min="${min}" max="${max}" step="${step}" value="${settings[k]}"><b>${this.shown(k)}</b></label>`;
    const flip = (k, label, hint = '') => `<div class="line"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span>` +
      `<button data-flip="${k}" class="switch${settings[k] ? ' on' : ''}">${settings[k] ? 'DA' : 'NE'}</button></div>`;
    const keys = half => ACTIONS.map(([a, label]) => {
      const wait = this.waiting && this.waiting[0] === half && this.waiting[1] === a;
      return `<div class="keyline"><span>${label}</span><button data-key="${half}.${a}"${wait ? ' class="wait"' : ''}>${wait ? 'pritisni tipko …' : keyName(KB_MAPS[half][a])}</button></div>`;
    }).join('');
    const people = PLAYER_COLORS.map(([c, n]) => `<label class="player"><i style="background:rgb(${c})"></i><input type="text" data-name="${n}" value="${shownName(n)}" ` +
      `maxlength="${NAME_MAX}" aria-label="Ime igralca ${n}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></label>`).join('');
    const pad = PAD_ACTIONS.map(([id, label]) => {
      const wait = buttons.waiting === id, name = buttons.name(id);
      return `<div class="keyline"><span>${label}</span><span class="two"><button data-pad="${id}"${wait ? ' class="wait"' : ''}>${wait ? 'pritisni gumb …' : name || 'brez'}</button>` +
        `<button class="off" data-padoff="${id}" aria-label="${label}: brez gumba"${name ? '' : ' disabled'}>✕</button></span></div>`;
    }).join('');
    const top = this.el.firstChild?.scrollTop || 0;
    this.el.innerHTML = `<div class="panel"><header><h1>NASTAVITVE</h1><button class="close">Zapri (${or('O', 'Esc', btn('b'))})</button></header><div class="cols">` +
      `<section><h2>Zvok</h2>${slide('volume', 'Glasnost zvokov', 0, 100, 5)}${slide('music', 'Glasnost glasbe', 0, 100, 5)}` +
      `${flip('musicOn', 'Predvajaj glasbo')}${flip('mute', 'Izklopi ves zvok')}<h2 class="next">Igra</h2>${slide('breakMinutes', 'Odmor z vprašanji na', 3, 15, 1)}</section>` +
      `<section><h2>Igralci</h2>${people}<small>Cekini, deli tanka in vprašanja ostanejo pri igralcu.</small><button class="next" data-names="1">Prvotna imena</button></section>` +
      `<section><h2>Tipke: levi igralec</h2>${keys('kb1')}</section><section><h2>Tipke: desni igralec</h2>${keys('kb2')}</section>` +
      `<section><h2>Kontroler: gumbi</h2>${pad}<small class="padnote">${buttons.note || (buttons.waiting ? 'Pritisni gumb na kontrolerju. Esc prekliče.' : 'Velja za vse kontrolerje. ✕ odstrani gumb.')}</small><button data-padreset="1">Privzeti gumbi</button></section></div>` +
      `<p class="note">${this.note || 'Klikni tipko in pritisni novo. Esc prekliče.'}</p><button class="reset" data-reset="1">Privzete tipke</button></div>`;
    this.el.firstChild.scrollTop = top;
  }
}
