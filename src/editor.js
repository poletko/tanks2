// In-game editor for map corrections: areas tanks can't drive on (block) or can (open), and building heights.
// Available only when tools/server.py answers /api/ping, which also saves every change to data/corrections.json.
// Areas are applied on top of the OSM data in order, so a later area wins where two overlap.
import * as THREE from '../vendor/three.module.js';
import { pointInPolygon, polygonBounds } from './map.js';
import { heightSource, setBuildingHeight } from './world.js';

const TOOLS = [
  ['block', 'Zaprto', '1'],
  ['open', 'Odprto', '2'],
  ['height', 'Višina', '3'],
];
const HELP = {
  block: 'Klik: točka · dvoklik ali Enter: zaključi · Backspace: zadnja točka · Esc: prekliči · desni klik na območje: izbriši',
  open: 'Klik: točka · dvoklik ali Enter: zaključi · Backspace: zadnja točka · Esc: prekliči · desni klik na območje: izbriši',
  height: 'Klik na stavbo: izberi · + / −: višina za 1 m (Shift: 0,5 m) · 0: samodejna višina',
};
const COLORS = { block: [230, 60, 50], open: [60, 200, 90] };
const VIEW_RANGE = [20, 1024];
const SAVE_DELAY = 400;   // ms

export class Editor {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.available = false;
    this.tool = 'block';
    this.draft = [];          // points of the area being drawn
    this.mouse = null;        // [screen x, screen y]
    this.selected = -1;       // building index (height tool)
    this.keys = new Set();
    this.pan = null;
    this.status = '';
    this.saveTimer = 0;
    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.canvas = document.getElementById('editlayer');
    this.ctx = this.canvas.getContext('2d');
    this.bar = document.getElementById('editbar');
    this.button = document.getElementById('editbtn');
    this.button.addEventListener('click', () => this.toggle());
    addEventListener('keydown', e => this.onKey(e));
    addEventListener('keyup', e => this.keys.delete(e.code));
    const c = this.canvas;
    c.addEventListener('pointerdown', e => this.onDown(e));
    c.addEventListener('pointermove', e => this.onMove(e));
    c.addEventListener('pointerup', e => this.onUp(e));
    c.addEventListener('dblclick', () => this.finish());
    c.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    c.addEventListener('contextmenu', e => e.preventDefault());
    fetch('api/ping').then(r => (r.ok ? r.json() : null)).then(j => {
      if (j && j.ok) {
        this.available = true;
        this.button.hidden = false;
      }
    }, () => {});
  }

  get corrections() {
    return this.game.corrections;
  }

  toggle() {
    if (!this.available) return;
    this.active = !this.active;
    if (this.active) this.game.destruction.restoreAll();   // edit the real city, not a battle's ruins
    document.body.classList.toggle('editing', this.active);
    this.draft = [];
    this.selected = -1;
    if (this.active) this.renderBar();
  }

  // ------------------------------------------------------------------ coordinates

  ground(sx, sy) {
    const ndc = new THREE.Vector2(sx / innerWidth * 2 - 1, -(sy / innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.game.camera);
    const hit = this.raycaster.ray.intersectPlane(this.plane, new THREE.Vector3());
    return hit ? [hit.x, hit.y] : null;
  }

  screen(x, y, z = 0) {
    const v = new THREE.Vector3(x, y, z).project(this.game.camera);
    return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight];
  }

  pickBuilding(sx, sy) {
    const ndc = new THREE.Vector2(sx / innerWidth * 2 - 1, -(sy / innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.game.camera);
    const city = this.game.world.city;
    const hit = this.raycaster.intersectObject(city.roofs)[0];
    return hit ? city.faceBuilding[hit.faceIndex] : -1;
  }

  areaAt(x, y) {
    const areas = this.corrections.areas;
    for (let i = areas.length - 1; i >= 0; i--) if (pointInPolygon(x, y, areas[i].pts)) return i;
    return -1;
  }

  metresPerPixel() {
    return this.game.cam.view / Math.min(innerWidth, innerHeight);
  }

  // ------------------------------------------------------------------ input

  onKey(e) {
    if (e.code === 'F2') {
      e.preventDefault();
      this.toggle();
      return;
    }
    if (!this.active) return;
    this.keys.add(e.code);
    const tool = TOOLS.find(t => t[2] === e.key);
    if (tool) this.setTool(tool[0]);
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') this.finish();
    else if (e.code === 'Escape') this.draft = [];
    else if (e.code === 'Backspace') { e.preventDefault(); this.draft.pop(); }
    else if (this.tool === 'height' && this.selected >= 0) {
      const step = e.shiftKey ? 0.5 : 1;
      if (e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd') this.changeHeight(step);
      else if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') this.changeHeight(-step);
      else if (e.key === '0' || e.code === 'Delete') this.resetHeight();
    }
  }

  setTool(tool) {
    this.tool = tool;
    this.draft = [];
    this.selected = -1;
    this.renderBar();
  }

  onDown(e) {
    this.mouse = [e.clientX, e.clientY];
    if (e.button === 2) {
      this.pan = { x: e.clientX, y: e.clientY, moved: false };
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    if (this.tool === 'height') {
      this.selected = this.pickBuilding(e.clientX, e.clientY);
      this.renderBar();
      return;
    }
    const p = this.ground(e.clientX, e.clientY);
    if (!p) return;
    const last = this.draft[this.draft.length - 1];
    // the second click of a double click lands on the same spot: keep one point
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > this.metresPerPixel() * 4) {
      this.draft.push([+p[0].toFixed(2), +p[1].toFixed(2)]);
    }
  }

  onMove(e) {
    this.mouse = [e.clientX, e.clientY];
    if (!this.pan) return;
    const dx = e.clientX - this.pan.x, dy = e.clientY - this.pan.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) this.pan.moved = true;
    const k = this.metresPerPixel();
    this.game.cam.x -= dx * k;
    this.game.cam.y += dy * k;
    this.pan.x = e.clientX;
    this.pan.y = e.clientY;
    this.game.applyCamera();
  }

  onUp(e) {
    if (e.button !== 2 || !this.pan) return;
    const clicked = !this.pan.moved;
    this.pan = null;
    if (!clicked || this.tool === 'height') return;
    const p = this.ground(e.clientX, e.clientY);
    const i = p ? this.areaAt(p[0], p[1]) : -1;
    if (i >= 0) {
      const [area] = this.corrections.areas.splice(i, 1);
      this.game.refreshArea(polygonBounds(area.pts));
      this.save();
    }
  }

  onWheel(e) {
    e.preventDefault();
    const before = this.ground(e.clientX, e.clientY);
    const cam = this.game.cam;
    cam.view = Math.min(VIEW_RANGE[1], Math.max(VIEW_RANGE[0], cam.view * Math.exp(e.deltaY * 0.0015)));
    this.game.applyCamera();
    const after = this.ground(e.clientX, e.clientY);
    if (before && after) {   // keep the point under the cursor in place
      cam.x += before[0] - after[0];
      cam.y += before[1] - after[1];
      this.game.applyCamera();
    }
  }

  // ------------------------------------------------------------------ edits

  finish() {
    if (this.tool === 'height' || this.draft.length < 3) return;
    const area = { kind: this.tool, pts: this.draft };
    this.draft = [];
    this.corrections.areas.push(area);
    this.game.refreshArea(polygonBounds(area.pts));
    this.save();
  }

  selectedInfo() {
    const i = this.selected, b = this.game.map.buildings[i];
    return [b, ...heightSource(b, i, this.corrections.heights)];
  }

  changeHeight(step) {
    const [b, h] = this.selectedInfo();
    const nh = Math.max(1, Math.round((h + step) * 2) / 2);
    this.corrections.heights[b.id] = nh;
    setBuildingHeight(this.game.world.city, this.selected, nh);
    this.renderBar();
    this.save();
  }

  resetHeight() {
    const [b] = this.selectedInfo();
    delete this.corrections.heights[b.id];
    setBuildingHeight(this.game.world.city, this.selected, this.selectedInfo()[1]);
    this.renderBar();
    this.save();
  }

  save() {
    this.setStatus('Shranjujem …');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const body = JSON.stringify({ version: 1, areas: this.corrections.areas, heights: this.corrections.heights });
      fetch('api/corrections', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
        .then(r => this.setStatus(r.ok ? 'Shranjeno ✓' : 'Napaka pri shranjevanju'),
              () => this.setStatus('Napaka pri shranjevanju (ali strežnik teče?)'));
    }, SAVE_DELAY);
  }

  setStatus(text) {
    this.status = text;
    const el = this.bar.querySelector('.status');
    if (el) el.textContent = text;
  }

  // ------------------------------------------------------------------ drawing

  renderBar() {
    let info = HELP[this.tool];
    if (this.tool === 'height' && this.selected >= 0) {
      const [, h, src] = this.selectedInfo();
      info = `Izbrana stavba: <b>${h.toFixed(1)} m</b> (${src}) · ` + info;
    }
    this.bar.innerHTML =
      '<div class="tools">' +
      TOOLS.map(([id, name, key]) => `<button data-tool="${id}" class="${id === this.tool ? 'on' : ''}">` +
                                     `${key} ${name}</button>`).join('') +
      '<button data-tool="exit">F2 Konec</button></div>' +
      `<div class="help">${info}</div><div class="status">${this.status}</div>`;
    for (const b of this.bar.querySelectorAll('button')) {
      b.addEventListener('click', () => (b.dataset.tool === 'exit' ? this.toggle() : this.setTool(b.dataset.tool)));
    }
  }

  update(dt) {
    // arrow keys pan
    const k = this.metresPerPixel() * 600 * dt, cam = this.game.cam, on = c => (this.keys.has(c) ? 1 : 0);
    const dx = on('ArrowRight') - on('ArrowLeft'), dy = on('ArrowUp') - on('ArrowDown');
    if (dx || dy) {
      cam.x += dx * k;
      cam.y += dy * k;
    }
    this.game.applyCamera();
    this.game.camera.updateMatrixWorld();
    this.draw();
  }

  draw() {
    const c = this.canvas, ctx = this.ctx, dpr = Math.min(devicePixelRatio, 2);
    if (c.width !== Math.round(innerWidth * dpr) || c.height !== Math.round(innerHeight * dpr)) {
      c.width = Math.round(innerWidth * dpr);
      c.height = Math.round(innerHeight * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const cursor = this.mouse && this.ground(...this.mouse);
    const hover = cursor && this.tool !== 'height' && !this.draft.length ? this.areaAt(...cursor) : -1;
    this.corrections.areas.forEach((a, i) => {
      const [r, g, b] = COLORS[a.kind];
      this.path(a.pts, true);
      ctx.fillStyle = `rgba(${r},${g},${b},${i === hover ? 0.4 : 0.22})`;
      ctx.fill();
      ctx.strokeStyle = `rgb(${r},${g},${b})`;
      ctx.lineWidth = i === hover ? 2.5 : 1.5;
      ctx.stroke();
    });
    if (this.draft.length) {
      const [r, g, b] = COLORS[this.tool];
      const pts = cursor ? [...this.draft, cursor] : this.draft;
      this.path(pts, false);
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = `rgb(${r},${g},${b})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      for (const p of this.draft) {
        const [sx, sy] = this.screen(...p);
        ctx.beginPath();
        ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (this.tool === 'height') {
      const hoverB = this.mouse ? this.pickBuilding(...this.mouse) : -1;
      for (const [i, color, width] of [[hoverB, 'rgba(255,255,255,0.7)', 1.5], [this.selected, '#ffd84a', 2.5]]) {
        if (i < 0) continue;
        const b = this.game.map.buildings[i], h = heightSource(b, i, this.corrections.heights)[0];
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        for (const ring of [...b.o, ...b.i]) {
          this.path(ring, true, h);
          ctx.stroke();
        }
      }
    }
  }

  path(pts, closed, z = 0) {
    const ctx = this.ctx;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [sx, sy] = this.screen(p[0], p[1], z);
      if (i) ctx.lineTo(sx, sy);
      else ctx.moveTo(sx, sy);
    });
    if (closed) ctx.closePath();
  }
}
