// V4.2: where a battle starts: one of the places in region.js that are on this map, or one of three places drawn anew at every visit and with 🎲.
// Chosen on the start screen (tap, 1-8, or the buttons and keys for the previous and next route) while nobody plays; the
// camera goes there, so the choice is seen at once. Kept for the next visit; a random one then means another random place.
import { fetchRetry } from './load.js';
import { REGION } from './region.js';

const KEY = REGION.startKey;
const FIXED = REGION.starts;
const RANDOM = 3, EDGE = REGION.edge;

export class Start {
  constructor(game, el) {
    Object.assign(this, { game, el, all: [], places: [], index: 0 });
    el.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      b.blur();
      if (b.dataset.roll) this.roll();
      else this.choose(+b.dataset.start);
    });
  }

  async load() {
    const { lox, loy, hix, hiy } = this.game.map, inside = ([, x, y]) => x > lox + EDGE && y > loy + EDGE && x < hix - EDGE && y < hiy - EDGE;
    this.all = (await fetchRetry(REGION.data + 'city/places.json').then(r => (r.ok ? r.json() : []), () => [])).filter(inside);
    this.fixed = FIXED.filter(inside);
    this.draw3();
    let name = '';
    try { name = localStorage.getItem(KEY) || ''; } catch (e) { /* blocked */ }
    this.index = name === 'random' && this.places.length > this.fixed.length ? this.fixed.length : Math.max(0, this.fixed.findIndex(p => p[0] === name));
    this.render();
  }

  // three places, apart from each other and from the fixed ones
  draw3() {
    const size = this.game.map.size, places = [...this.fixed], last = this.places.slice(this.fixed.length);
    for (let gap = size / 5; places.length < this.fixed.length + RANDOM && gap > 5; gap *= 0.7) {
      for (let k = 0; k < 60 && places.length < this.fixed.length + RANDOM && this.all.length; k++) {
        const p = this.all[Math.floor(Math.random() * this.all.length)];
        if (!last.some(q => q[0] === p[0]) && places.every(q => q[0] !== p[0] && Math.hypot(q[1] - p[1], q[2] - p[2]) > gap)) places.push(p);
      }
    }
    this.places = places;
  }

  get at() { return (this.places[this.index] || FIXED[0]).slice(1, 3); }

  // may it be chosen now
  get free() { const g = this.game; return g.mode === 'battle' && !g.players.length && !g.paused && !g.quiz && !g.loading && !g.editor?.active; }

  choose(i) {
    const n = this.places.length;
    if (!this.free || !n) return;
    this.index = ((i % n) + n) % n;
    try { localStorage.setItem(KEY, this.index < this.fixed.length ? this.places[this.index][0] : 'random'); } catch (e) { /* blocked */ }
    this.render();
    this.game.travel(...this.at);
  }

  roll() {
    if (!this.free) return;
    this.draw3();
    this.choose(Math.max(this.index, this.fixed.length));
  }

  render() {
    this.el.innerHTML = '<span>Začetek bitke</span>' + this.places.map(([name, , , what], i) =>
      `<button data-start="${i}" class="${i === this.index ? 'on' : ''}">${name}<small>${what || 'naključno'}</small></button>`).join('') +
      '<button data-roll="1" title="Drugi naključni kraji" aria-label="Drugi naključni kraji">🎲</button>';
  }
}
