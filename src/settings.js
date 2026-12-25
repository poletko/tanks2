// V2: what the player can set (volumes, music, auto-aim, the break, keys), kept in localStorage, and the panel for it
// (⚙ button or N). The game holds still while the panel is open, as for the help (game.paused).
import { sound } from './audio.js';
import { KB_MAPS, KB_DEFAULTS, keyName } from './input.js';
import { fill } from './keytext.js';
import { REGION, regionButtons, switchRegion } from './region.js';
import { PLAYER_COLORS, NAME_MAX, names, setName, resetNames } from './names.js';

const KEY = 'tromostovje.v2.settings';
const DEFAULTS = { volume: 70, music: 60, musicOn: true, mute: false, autoAim: true, breakMinutes: 8, subject: 'druzba' };
export const settings = { ...DEFAULTS };

// V4: which size of map, 1, 3 or 8 km a side, or 20: 19.5 x 12.3 km; kept for each place by itself, so V2 and V3 with the same settings don't drop it
const MAP_KEY = REGION.mapKey;
export const MAPS = REGION.sizes;

export function mapSize() {
  const known = v => MAPS.some(m => m[0] === v), asked = +new URLSearchParams(location.search).get('map');
  if (known(asked)) return asked;
  try { if (known(+localStorage.getItem(MAP_KEY))) return +localStorage.getItem(MAP_KEY); } catch (e) { /* blocked */ }
  return 3;
}

export function chooseMap(km) {
  if (km === mapSize()) return;
  let kept = false;
  try { localStorage.setItem(MAP_KEY, String(km)); kept = true; } catch (e) { /* blocked: in the address instead */ }
  const url = new URL(location.href);
  url.searchParams.delete('map');
  if (!kept) url.searchParams.set('map', km);
  if (url.href === location.href) location.reload();
  else location.replace(url);
}

export const mapButtons = () => MAPS.map(([km, name, what]) =>
  `<button data-map="${km}" class="${km === mapSize() ? 'on' : ''}">${name}<small>${what}</small></button>`).join('');

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k]) settings[k] = saved[k];
  settings.breakMinutes = Math.min(15, Math.max(3, settings.breakMinutes));
  if (Array.isArray(saved.names)) for (let k = 0; k < 2; k++) saved.names.forEach((n, i) => setName(i, n));   // twice: names may have been swapped
  for (const half of ['kb1', 'kb2', 'all']) {
    for (const a of Object.keys(KB_MAPS[half])) if (typeof saved.keys?.[half]?.[a] === 'string') KB_MAPS[half][a] = saved.keys[half][a];
  }
  for (const a of ['prev', 'next', 'map']) {   // V2 and V3 don't know these: a tank's key goes first
    if (['kb1', 'kb2'].some(h => Object.values(KB_MAPS[h]).includes(KB_MAPS.all[a]))) KB_MAPS.all[a] = '';
  }
} catch (e) { /* blocked or unreadable: the defaults */ }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...settings, keys: KB_MAPS, names: names() })); } catch (e) { /* blocked */ }
}

// V4: the tanks' engines (audio.js VOICES); with the map apart from the settings shared with V2 and V3
const ENGINE_KEY = 'tromostovje.v4.engine';
const ENGINES = [['diesel', 'Dizel'], ['turbine', 'Turbina'], ['electric', 'Elektrika'], ['original', 'Prvotni'], ['none', 'Brez']];
const CORNERS = [['gravel', 'Drsenje'], ['soft', 'Nežno'], ['none', 'Brez'], ['original', 'Prvotno']];
const engine = { kind: 'diesel', corner: 'gravel' };
try {
  const e = JSON.parse(localStorage.getItem(ENGINE_KEY) || '{}');
  if (ENGINES.some(q => q[0] === e.kind)) engine.kind = e.kind;
  if (CORNERS.some(q => q[0] === e.corner)) engine.corner = e.corner;
} catch (e) { /* blocked or unreadable */ }

function setEngine(change) {
  Object.assign(engine, change);
  try { localStorage.setItem(ENGINE_KEY, JSON.stringify(engine)); } catch (e) { /* blocked */ }
  applySound();
}

export function applySound() {
  sound.setEngine(engine.kind, engine.corner);
  const all = settings.mute ? 0 : 1;
  sound.volume(all * settings.volume / 70);   // 70 is how loud the original is
  window.tankMusicVolume?.(settings.musicOn ? all * settings.music / 100 : 0);
}

const ACTIONS = [['up', 'Naprej'], ['down', 'Nazaj'], ['left', 'Levo'], ['right', 'Desno'], ['ccw', 'Cev levo'], ['cw', 'Cev desno'],
                 ['fire', 'Strel'], ['special', 'Orožje'], ['cycle', 'Naslednje orožje'], ['leave', 'Izstop']];
const ROUTES = [['prev', 'Prejšnja'], ['next', 'Naslednja'], ['map', 'Drugo mesto']];
// keys with a meaning for everybody can't be given to one tank
const SHARED = /^(Escape|Enter|NumpadEnter|Tab|F\d+|Digit\d|KeyH|KeyL|KeyM|KeyN|PageUp|PageDown|Backspace|Meta.*|CapsLock)$/;

export class SettingsPanel {
  constructor(el, button, game) {
    this.el = el;
    this.game = game;
    this.waiting = null;   // [half, action] while a new key is awaited
    this.note = '';
    padKeys.onchange(() => { if (this.open) this.draw(); });
    button.addEventListener('click', () => { button.blur(); this.toggle(); });
    el.addEventListener('click', e => this.click(e));
    el.addEventListener('input', e => {
      if (e.target.dataset.name) {
        const ok = setName(+e.target.dataset.name, e.target.value);
        e.target.classList.toggle('bad', !ok);
        if (ok) { this.game.renamed(); save(); }
        return;
      }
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
    padKeys.cancel();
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
    if (e.target?.dataset?.name && !this.waiting) {   // typing a name
      if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Escape') e.target.blur();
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
    if (e.code === 'Escape' && padKeys.waiting) { padKeys.cancel(); return this.draw(); }
    if (e.code === 'KeyN' || e.code === 'Escape') this.toggle();
  }

  click(e) {
    if (e.target === this.el || e.target.closest('.close')) return this.toggle(false);
    const b = e.target.closest('button');
    if (!b) return;
    b.blur();
    const d = b.dataset;
    if (padKeys.click(e)) { this.waiting = null; return this.draw(); }
    padKeys.cancel();
    if (d.map) return chooseMap(+d.map);
    if (d.region) return switchRegion(d.region, this.game.mode);
    if (d.engine) { setEngine({ kind: d.engine }); sound.tryEngine(); return this.draw(); }
    if (d.corner) { setEngine({ corner: d.corner }); sound.tryEngine(true); return this.draw(); }
    if (d.flip) settings[d.flip] = !settings[d.flip];
    else if (d.subject) settings.subject = d.subject;
    else if (d.key) this.waiting = d.key.split('.');
    else if (d.names) { resetNames(); this.game.renamed(); }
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
    const keys = (half, list = ACTIONS) => list.map(([a, label]) => {
      const wait = this.waiting && this.waiting[0] === half && this.waiting[1] === a;
      return `<div class="keyline"><span>${label}</span><button data-key="${half}.${a}"${wait ? ' class="wait"' : ''}>${wait ? 'pritisni tipko …' : keyName(KB_MAPS[half][a]) || 'brez'}</button></div>`;
    }).join('');
    const top = this.el.firstChild?.scrollTop || 0;
    this.el.innerHTML = `<div class="panel"><header><h1>NASTAVITVE</h1><button class="close">Zapri (N, ${fill('{close}')})</button></header><div class="maps">${regionButtons()}</div><div class="maps">${mapButtons()}</div><div class="cols">` +
      `<section><h2>Zvok</h2>${slide('volume', 'Glasnost zvokov', 0, 100, 5)}${slide('music', 'Glasnost glasbe', 0, 100, 5)}` +
      `<div class="line engines"><span>Motor tanka</span><span class="two">${ENGINES.map(([k, t]) =>
        `<button data-engine="${k}" class="${engine.kind === k ? 'on' : ''}">${t}</button>`).join('')}</span></div>` +
      `<div class="line engines"><span>Ostri ovinki</span><span class="two">${CORNERS.map(([k, t]) =>
        `<button data-corner="${k}" class="${engine.corner === k ? 'on' : ''}">${t}</button>`).join('')}</span></div>` +
      `${flip('musicOn', 'Predvajaj glasbo')}${flip('mute', 'Izklopi ves zvok')}<h2 class="next">Igra</h2>${flip('autoAim', 'Samodejno merjenje', 'cev sama meri v najbližjega nasprotnika')}` +
      `${slide('breakMinutes', 'Odmor z nalogami na', 3, 15, 1)}` +
      `<div class="line"><span>Naloge</span><span class="two">${[['math', 'Matematika'], ['druzba', 'Družba']].map(([v, t]) =>
        `<button data-subject="${v}" class="${settings.subject === v ? 'on' : ''}">${t}</button>`).join('')}</span></div></section>` +
      `<section><h2>Igralci</h2>${PLAYER_COLORS.map(([c, n], i) => `<label class="player"><i style="background:rgb(${c})"></i>` +
        `<input type="text" data-name="${i}" value="${n}" maxlength="${NAME_MAX}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></label>`).join('')}` +
      `<small>Cekini in orožje ostanejo pri igralcu.</small><button class="names" data-names="1">Prvotna imena</button></section>` +
      `<section><h2>Tipke: levi igralec</h2>${keys('kb1')}</section><section><h2>Tipke: desni igralec</h2>${keys('kb2')}<h2 class="next">Pot, proga, mesto: vsi</h2>${keys('all', ROUTES)}<small>Vedno tudi 1–0. Samo pred začetkom igre.</small></section>` +
      `<section class="pads"><h2>Kontroler: gumbi</h2>${padKeys.html()}</section></div>` +
      `<p class="note">${this.note || 'Klikni tipko in pritisni novo. Esc prekliče.'}</p><button class="reset" data-reset="1">Privzete tipke</button></div>`;
    this.el.firstChild.scrollTop = top;
  }
}
