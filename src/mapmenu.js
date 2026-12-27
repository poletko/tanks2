// The list of maps to pick from (`MapMenu`), dropping down from the map's button under the modes: opened with that button, P
// or L3 (`Game.pickMap`). Big maps (`city` in maps.js) carry the tag VELIK. The game holds still meanwhile (game.paused).
// Arrows, W / S or the D-pad move, P or L3 too; Enter, Space or A picks, which reloads the page; Esc, B or a click elsewhere closes.
import { MAPS, MAP_KEY, switchMap } from './maps.js';
import { YES, or, btn } from './keytext.js';

const KEYS = Object.keys(MAPS);
const name = m => `${m.icon} ${m.name}${m.city ? ' <i class="big">VELIK</i>' : ''}`;

export class MapMenu {
  // what the HUD puts in with the modes: the button and the list under it
  constructor(game) {
    this.game = game;
    this.open = false;
    this.at = 0;           // the one marked
    this.el = document.createElement('div');
    this.el.id = 'maps';
    this.el.innerHTML = `<button class="map" title="Izberi zemljevid (P)" aria-haspopup="listbox" aria-expanded="false">🗺️ ${name(MAPS[MAP_KEY])} <span class="arrow">▾</span></button>` +
      '<div class="list" role="listbox" aria-label="Zemljevidi" hidden></div>';
    [this.button, this.list] = this.el.children;
    this.button.addEventListener('click', () => { this.button.blur(); if (this.open) this.toggle(false); else game.pickMap(true); });
    this.list.addEventListener('click', e => { const b = e.target.closest('[data-map]'); if (b) this.pick(b.dataset.map); });
    this.list.addEventListener('pointermove', e => { const b = e.target.closest('[data-map]'); if (b) this.mark(KEYS.indexOf(b.dataset.map)); });
    addEventListener('pointerdown', e => { if (this.open && !this.el.contains(e.target)) this.toggle(false); }, true);
    addEventListener('keydown', e => this.key(e), { capture: true });   // before the game sees them
  }

  // step: how far from the present map the mark starts: on the next one from a key or controller, which then need only confirm
  toggle(open, step = 0) {
    if (open === this.open || (open && this.game.paused)) return;
    this.open = open;
    this.game.paused = open ? () => this.toggle(false) : null;
    if (open) this.game.paused.pad = pad => this.pad(pad);
    this.button.setAttribute('aria-expanded', open);
    this.list.hidden = !open;
    if (!open) return;
    this.list.innerHTML = KEYS.map(k => `<button data-map="${k}" role="option"><span class="tick">${k === MAP_KEY ? '✓' : ''}</span>${name(MAPS[k])}</button>`).join('') +
      `<small>↑ ↓ izbira · ${or(YES(), 'Enter')} potrdi · ${or(btn('b'), 'Esc')} zapri</small>`;
    this.mark(KEYS.indexOf(MAP_KEY) + step);
    // no room below, as on a phone: beside the button
    this.list.classList.remove('side');
    if (this.list.getBoundingClientRect().bottom > innerHeight - 8) {
      this.list.style.left = `${this.button.getBoundingClientRect().right + 6}px`;
      this.list.classList.add('side');
    }
  }

  mark(i) {
    this.at = (i + KEYS.length) % KEYS.length;
    KEYS.forEach((k, n) => {
      this.list.children[n].classList.toggle('sel', n === this.at);
      this.list.children[n].setAttribute('aria-selected', n === this.at);
    });
  }

  pick(key = KEYS[this.at]) {
    this.toggle(false);
    switchMap(key);
  }

  key(e) {
    if (!this.open || e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'ArrowDown' || e.code === 'KeyS') this.mark(this.at + 1);
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') this.mark(this.at - 1);
    else if (e.repeat) return;
    else if (e.code === 'KeyP') this.mark(this.at + 1);
    else if (['Enter', 'NumpadEnter', 'Space'].includes(e.code)) this.pick();
    else if (e.code === 'Escape') this.toggle(false);
  }

  // a controller's buttons while the list is open (Game.update)
  pad(pad) {
    const pr = pad.pressed;
    if (pr.has('b')) this.toggle(false);
    else if (pr.has('a')) this.pick();
    else if (pr.has('down') || pr.has('map')) this.mark(this.at + 1);
    else if (pr.has('up')) this.mark(this.at - 1);
  }
}
