// V4: where the tanks are: a small map at the upper left, and all of it on a tap or Z, where a tap on a
// place takes everyone there (in Bitka).
import { KB_MAPS } from './input.js';
import { REGION } from './region.js';

const SIDE = 180, NEAR = 2400;                  // the small map: pixels, and metres across it at most
const PLACES = REGION.places;

export class Overview {
  constructor(el, small, game) {
    Object.assign(this, { el, game });
    this.plan = game.map.plan;
    el.innerHTML = '<div class="sheet"><canvas></canvas><p></p><button aria-label="Zapri">✕</button></div>';
    this.canvas = el.querySelector('canvas');
    this.text = el.querySelector('p');
    small.classList.add('city');
    small.addEventListener('click', () => { if (game.mode === 'battle') this.toggle(true); });
    el.addEventListener('click', e => {
      if (e.target !== this.canvas) { if (e.target !== this.text) this.toggle(false); return; }
      const b = this.canvas.getBoundingClientRect(), m = game.map;
      this.toggle(false);
      game.travel(m.lox + (e.clientX - b.left) / b.width * (m.hix - m.lox), m.hiy - (e.clientY - b.top) / b.height * (m.hiy - m.loy));
    });
    addEventListener('keydown', e => {
      const z = e.key === 'z' || e.key === 'Z', mapped = Object.values(KB_MAPS).some(m => Object.values(m).includes(e.code));
      if (this.open ? z || e.code === 'Escape' : z && !mapped && !e.repeat && !e.metaKey && !e.ctrlKey && !e.target.dataset?.name) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.toggle();
      }
    }, { capture: true });
  }

  get open() { return !this.el.hidden; }

  toggle(open = !this.open) {
    const g = this.game;
    if (open === this.open || (open && (g.quiz || g.paused || g.loading || g.mode !== 'battle'))) return;
    this.el.hidden = !open;
    g.paused = open ? () => this.toggle(false) : null;
    if (open) this.draw();
  }

  update() { if (this.open) this.draw(); }

  // a part of the plan: x0, y0 its south-west corner, `across` metres of it, onto a canvas `side` pixels wide and `tall` high
  paint(c, side, x0, y0, across, names, tall = side) {
    const d = Math.min(2, devicePixelRatio || 1), n = Math.round(side * d), h = Math.round(tall * d);
    if (c.width !== n || c.height !== h) {
      c.width = n;
      c.height = h;
      c.style.width = side + 'px';
      c.style.height = tall + 'px';
    }
    const g = c.getContext('2d'), A = this.game.map.area, k = this.plan.width / A.w, up = across * h / n, P = (x, y) => [(x - x0) / across * n, h - (y - y0) / across * n], taken = [];
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.plan, (x0 - A.x) * k, (A.y + A.h - y0 - up) * k, across * k, up * k, 0, 0, n, h);
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.font = `800 ${names * d}px system-ui, sans-serif`;
    g.lineWidth = names / 4 * d;
    g.strokeStyle = 'rgba(20, 22, 18, 0.85)';
    g.fillStyle = '#fff';
    for (const [name, x, y] of PLACES) {
      const [px, py] = P(x, y), half = g.measureText(name).width / 2;
      if (px < half || py < names * d * 1.2 || px > n - half || py > h - names * d * 0.4) continue;
      const w = half + 3 * d, t = names * d * 0.62;      // no name over another: the first in the list stays
      if (taken.some(q => Math.abs(q[0] - px) < q[2] + w && Math.abs(q[1] - py) < 2 * t)) continue;
      taken.push([px, py, w]);
      g.strokeText(name, px, py);
      g.fillText(name, px, py);
    }
    for (const p of this.game.players) {
      if (!p.tank?.alive) continue;
      const [px, py] = P(p.tank.x, p.tank.y);
      g.beginPath();
      g.arc(px, py, (names > 10 ? 8 : 5.5) * d, 0, 7);
      g.fillStyle = `rgb(${p.color.join(',')})`;
      g.fill();
      g.lineWidth = 2 * d;
      g.strokeStyle = '#1e1c2c';
      g.stroke();
    }
    return [g, P];
  }

  small(c, game) {
    const now = performance.now();
    if (now - (this.drawn || 0) < 100) return;   // ten times a second is plenty
    this.drawn = now;
    const { lox, loy, hix, hiy, size } = game.map, across = Math.min(NEAR, size), at = (v, lo, hi) => Math.min(hi - across, Math.max(lo, v - across / 2));
    this.paint(c, SIDE, at(game.cam.x, lox, hix), at(game.cam.y, loy, hiy), across, 10);
  }

  draw() {
    const { lox, loy, hix, hiy } = this.game.map, size = hix - lox, wide = size / (hiy - loy), side = Math.min(innerWidth - 24, (innerHeight - 24) * wide);
    const [g, P] = this.paint(this.canvas, side, lox, loy, size, wide > 1 ? 12 : 14, side / wide), cam = this.game.cam, [hw, hh] = this.game.halfView(cam.view);
    const [x0, y0] = P(cam.x - hw, cam.y + hh), [x1, y1] = P(cam.x + hw, cam.y - hh);
    g.strokeStyle = '#ffe678';
    g.lineWidth = 3;
    g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    const text = 'Dotakni se kraja (ali klikni), kamor želite s tanki · Z ali Esc: zapri';
    if (this.text.textContent !== text) this.text.textContent = text;
  }
}
