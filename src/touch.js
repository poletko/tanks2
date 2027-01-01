// Touch controls: a stick at the lower left, fire at the lower right (dragging it aims), both fixed in place, and
// buttons for the special weapon and the next one. A bar at the bottom starts and stops games and picks tracks.
// Nothing shows until a finger is used. `touch.take()` gives the Pad of kind 'touch' (input.js) its state every frame.
import { PLAYER_COLORS } from './names.js';

const $ = sel => document.querySelector(sel);

class Touch {
  constructor() {
    this.used = false;
    this.sticks = { drive: null, fire: null };   // the finger on each: { id, x0, y0, x, y }
    this.held = new Map();      // finger -> 'special' | 'cycle'
    this.taps = [];             // buttons tapped since the last frame
    this.last = '';
    this.sure = 0;              // until when a second tap on stop counts
  }

  start(game) {
    this.game = game;
    const box = this.box = document.createElement('div');
    box.id = 'touch';
    box.hidden = true;
    box.innerHTML = '<div class="play"><div class="ring" data-r="drive"><i></i></div><div class="ring fire" data-r="fire"><i></i></div>' +
      '<div class="round" data-b="special"></div><div class="round small" data-b="cycle">⟳</div></div><div class="bar"></div>';
    document.body.append(box);
    this.play = box.querySelector('.play');
    this.bar = box.querySelector('.bar');
    addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' && !this.used) { this.used = true; document.body.classList.add('touching'); this.layout(); }
    }, true);
    box.addEventListener('pointerdown', e => this.down(e));
    addEventListener('pointermove', e => {
      for (const [name, s] of Object.entries(this.sticks)) if (s && s.id === e.pointerId) { s.x = e.clientX; s.y = e.clientY; this.show(name); }
    }, true);
    for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => this.up(e.pointerId), true);
    for (const ev of ['blur', 'pagehide']) addEventListener(ev, () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());
    addEventListener('resize', () => { this.reset(); this.layout(); });
  }

  layout() {
    this.R = Math.max(44, Math.min(84, Math.min(innerWidth, innerHeight) * 0.14));
    this.box.style.setProperty('--r', this.R + 'px');
  }

  rest(name) {
    const b = this.box.querySelector(`[data-r=${name}]`).getBoundingClientRect();
    return [b.left + b.width / 2, b.top + b.height / 2];
  }

  down(e) {
    const ring = e.target.closest('.ring'), b = e.target.closest('[data-b]');
    if (ring && !this.sticks[ring.dataset.r]) {
      const name = ring.dataset.r, [cx, cy] = this.rest(name);
      // driving counts from the middle of the stick, aiming from where the finger landed: a tap off the middle doesn't aim
      this.sticks[name] = { id: e.pointerId, x0: name === 'drive' ? cx : e.clientX, y0: name === 'drive' ? cy : e.clientY, x: e.clientX, y: e.clientY };
      if (name === 'fire') this.taps.push('fire');
      this.show(name);
    } else if (b) {
      const what = b.dataset.b;
      if (what === 'special' || what === 'cycle') this.held.set(e.pointerId, what);
      if (what === 'stop' && performance.now() > this.sure) {   // a slip of the finger doesn't end the game
        this.sure = performance.now() + 2500;
      } else {
        this.sure = 0;
        this.taps.push(what === 'stop' ? 'start' : what);
      }
      b.classList.add('on');
      setTimeout(() => b.classList.remove('on'), 150);
    } else return;
    e.preventDefault();
  }

  up(id) {
    for (const name of Object.keys(this.sticks)) if (this.sticks[name]?.id === id) { this.sticks[name] = null; this.show(name); }
    this.held.delete(id);
  }

  reset() {
    this.sticks = { drive: null, fire: null };
    this.held.clear();
    this.taps = [];
    if (this.box) for (const n of ['drive', 'fire']) this.show(n);
  }

  vec(name) {
    const s = this.sticks[name];
    if (!s) return [0, 0];
    const x = (s.x - s.x0) / this.R, y = (s.y - s.y0) / this.R, m = Math.max(1, Math.hypot(x, y));
    return [x / m, y / m];
  }

  show(name) {
    const ring = this.box.querySelector(`[data-r=${name}]`), [x, y] = this.vec(name);
    ring.classList.toggle('on', !!this.sticks[name]);
    ring.firstChild.style.transform = `translate(${x * this.R * 0.5}px, ${y * this.R * 0.5}px)`;
  }

  // what the fingers do, once a frame; null while touch isn't used
  take() {
    if (!this.used) return null;
    const taps = this.taps;
    this.taps = [];
    return { drive: this.vec('drive'), aim: this.vec('fire'), fire: !!this.sticks.fire, held: new Set(this.held.values()), taps: new Set(taps) };
  }

  // which controls are of use now; weapon: the selected special item's { label, n, icon }, or null
  update(game, weapon) {
    if (!this.used || !this.box) return;
    const me = game.players.find(p => p.padId === 'touch'), others = game.players.length > 0 && !me;
    const free = game.players.length < PLAYER_COLORS.length, run = game.running(), mode = game.mode, lobby = !run;
    const hide = !!game.quiz || !!game.paused || !!game.editor?.active;
    const phase = mode === 'castle' && game.castle.state === 'prepare';
    const bar = [];
    if (others && free && lobby) bar.push(['a', '👆 Igraj na dotik']);
    if (lobby && (mode === 'race' || mode === 'coop')) bar.push(['lb', '◀']);
    if (lobby && game.players.length) bar.push(['start', '▶ ZAČNI', 'go']);
    if (lobby && (mode === 'race' || mode === 'coop')) bar.push(['rb', '▶']);
    if (phase) bar.push(['start', '▶ VAL TAKOJ', 'go']);
    else if (run && (me || !others)) bar.push(['stop', performance.now() < this.sure ? '■ Res prekinem?' : '■ Prekini', performance.now() < this.sure ? 'sure' : '']);
    if (me?.tank?.housed && !me.desk) bar.push(['back', me.tank.housed === game.armoury ? '🚀 Orožje' : '🔧 Mehanik']);
    if (me && lobby) bar.push(['rename', '🔄 Igralec'], ['b', '✕ Izstop']);
    const special = lobby ? '' : weapon ? `<img src="${weapon.icon}" alt="">${weapon.n > 1 ? '×' + weapon.n : ''}` : '';
    const now = JSON.stringify([hide, others, bar, special]);
    if (now === this.last) return;
    this.last = now;
    this.box.hidden = hide;
    if (hide) this.reset();
    this.play.hidden = others;
    this.bar.innerHTML = bar.map(([b, text, cls = '']) => `<button data-b="${b}" class="${cls}">${text}</button>`).join('');
    const sp = this.box.querySelector('[data-b=special]');
    sp.innerHTML = special;
    sp.hidden = !special;
    this.box.querySelector('[data-b=cycle]').hidden = !special;
  }
}

export const touch = new Touch();
