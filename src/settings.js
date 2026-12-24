// V2: what the player can set (volumes, music, auto-aim, the break, keys), kept in localStorage, and the panel for it
// (⚙ button or N). The game holds still while the panel is open, as for the help (game.paused).
import { sound } from './audio.js';
import { KB_MAPS, KB_DEFAULTS, keyName } from './input.js';

const KEY = 'tromostovje.v2.settings';
const DEFAULTS = { volume: 70, music: 60, musicOn: true, mute: false, autoAim: true, breakMinutes: 8, subject: 'druzba' };
export const settings = { ...DEFAULTS };

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k]) settings[k] = saved[k];
  settings.breakMinutes = Math.min(15, Math.max(3, settings.breakMinutes));
  for (const half of ['kb1', 'kb2']) {
    for (const a of Object.keys(KB_MAPS[half])) if (typeof saved.keys?.[half]?.[a] === 'string') KB_MAPS[half][a] = saved.keys[half][a];
  }
} catch (e) { /* blocked or unreadable: the defaults */ }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...settings, keys: KB_MAPS })); } catch (e) { /* blocked */ }
}

export function applySound() {
  const all = settings.mute ? 0 : 1;
  sound.volume(all * settings.volume / 70);   // 70 is how loud the original is
  window.tankMusicVolume?.(settings.musicOn ? all * settings.music / 100 : 0);
}

const ACTIONS = [['up', 'Naprej'], ['down', 'Nazaj'], ['left', 'Levo'], ['right', 'Desno'], ['ccw', 'Cev levo'], ['cw', 'Cev desno'],
                 ['fire', 'Strel'], ['special', 'Orožje'], ['cycle', 'Naslednje orožje'], ['leave', 'Izstop']];
// keys with a meaning for everybody can't be given to one tank
const SHARED = /^(Escape|Enter|NumpadEnter|Tab|F\d+|Digit\d|KeyH|KeyL|KeyM|KeyN|PageUp|PageDown|Backspace|Meta.*|CapsLock)$/;

export class SettingsPanel {
  constructor(el, button, game) {
    this.el = el;
    this.game = game;
    this.waiting = null;   // [half, action] while a new key is awaited
    this.note = '';
    button.addEventListener('click', () => { button.blur(); this.toggle(); });
    el.addEventListener('click', e => this.click(e));
    el.addEventListener('input', e => {
      const k = e.target.dataset.slide;
      if (!k) return;
      settings[k] = +e.target.value;
      e.target.nextElementSibling.textContent = this.shown(k);
      applySound();
      save();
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
    this.el.hidden = !open;
    this.game.paused = open ? () => this.toggle(false) : null;
    if (open) this.draw();
  }

  key(e) {
    if (!this.open) {
      const mapped = Object.values(KB_MAPS).some(m => Object.values(m).includes('KeyN'));
      if (e.code !== 'KeyN' || mapped || e.repeat || this.game.quiz || this.game.paused || this.game.editor?.active) return;
    }
    e.stopImmediatePropagation();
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
    if (e.code === 'KeyN' || e.code === 'Escape') this.toggle();
  }

  click(e) {
    if (e.target === this.el || e.target.closest('.close')) return this.toggle(false);
    const b = e.target.closest('button');
    if (!b) return;
    b.blur();
    const d = b.dataset;
    if (d.flip) settings[d.flip] = !settings[d.flip];
    else if (d.subject) settings.subject = d.subject;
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
    const top = this.el.firstChild?.scrollTop || 0;
    this.el.innerHTML = `<div class="panel"><header><h1>NASTAVITVE</h1><button class="close">Zapri (N, Esc ali B)</button></header><div class="cols">` +
      `<section><h2>Zvok</h2>${slide('volume', 'Glasnost zvokov', 0, 100, 5)}${slide('music', 'Glasnost glasbe', 0, 100, 5)}` +
      `${flip('musicOn', 'Predvajaj glasbo')}${flip('mute', 'Izklopi ves zvok')}<h2 class="next">Igra</h2>${flip('autoAim', 'Samodejno merjenje', 'cev sama meri v najbližjega nasprotnika')}` +
      `${slide('breakMinutes', 'Odmor z nalogami na', 3, 15, 1)}` +
      `<div class="line"><span>Naloge</span><span class="two">${[['math', 'Matematika'], ['druzba', 'Družba']].map(([v, t]) =>
        `<button data-subject="${v}" class="${settings.subject === v ? 'on' : ''}">${t}</button>`).join('')}</span></div></section>` +
      `<section><h2>Tipke: levi igralec</h2>${keys('kb1')}</section><section><h2>Tipke: desni igralec</h2>${keys('kb2')}</section></div>` +
      `<p class="note">${this.note || 'Klikni tipko in pritisni novo. Esc prekliče.'}</p><button class="reset" data-reset="1">Privzete tipke</button></div>`;
    this.el.firstChild.scrollTop = top;
  }
}
