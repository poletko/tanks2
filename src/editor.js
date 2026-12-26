// In-game editor for map corrections: areas tanks can't drive on (block) or can (open), and building heights.
// Available only when tools/server.py answers /api/ping, which also saves every change to data/corrections.json.
// Areas are applied on top of the OSM data in order, so a later area wins where two overlap.
import { MAP, MAP_KEY } from './maps.js';
import * as THREE from '../vendor/three.module.js';
import { fetchRetry } from './load.js';
import { pointInPolygon, polygonBounds } from './map.js';
import { heightSource, setBuildingHeight } from './world.js';
import { buildTrack, simplify } from './tracks.js';
import { newJump, moveJump, flight, trackIndex, heading, chains, RING_H } from './stunts.js';

const TOOLS = [
  ['block', 'Zaprto', '1'],
  ['open', 'Odprto', '2'],
  ['height', 'Višina', '3'],
  ['track', 'Proge', '4'],
];
const HELP = {
  block: 'Klik: točka · dvoklik ali Enter: zaključi · Backspace: zadnja točka · Esc: prekliči · desni klik na območje: izbriši',
  open: 'Klik: točka · dvoklik ali Enter: zaključi · Backspace: zadnja točka · Esc: prekliči · desni klik na območje: izbriši',
  height: 'Klik na stavbo: izberi · + / −: višina za 1 m (Shift: 0,5 m) · 0: samodejna višina',
  track: 'Povleci točko: premakni · klik na črto: nova točka · desni klik na točko: izbriši · ' +
         'Page Up/Down: druga proga · H: skrij/pokaži · R: samodejna proga · rdeče: tank tam ne more<br>' +
         'J: skok na progi pri miški (skakalnica, turbo in goreč obroč) · vsakega povleci posebej, s skakalnico gre vse · ' +
         '+ / −: obroč višje ali nižje · desni klik: izbriši (skakalnica: cel skok) · pike: let s turbom, sive: brez njega<br>' +
         'T: turbo polje pri miški · več zaporednih se sešteva do 5× (številka pri polju: hitrost za njim)',
};
const GRAB = 12;          // px: how close to a point or the line a click must be
const TRACK_CLEAR = 1.4;  // metres of clearance below which the line is drawn red (a tank is 1.05 m in radius)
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
    this.trackIndex = 0;      // track tool: index into game.race.all, its control points, the one being dragged
    this.ctrl = null;
    this.drag = -1;
    this.stunt = null;        // the part of a jump last clicked: { j: jump, kind: 'ramp', 'turbo' or 'ring' }, or { j: [x, y], kind: 'boost' }
    this.grab = null;         // ... being dragged: the offset of the mouse from it, metres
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
    fetchRetry('api/ping').then(r => (r.ok ? r.json() : null)).then(j => {
      if (j && j.ok && !MAP.city) {   // the big map takes its corrections from the small one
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
    if (this.active && this.tool === 'track') this.openTrack(this.trackIndex);
    if (!this.active) this.closeTrack();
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
    else if (this.tool === 'track') this.trackKey(e);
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
    if (this.tool === 'track' && tool !== 'track') this.closeTrack();
    this.tool = tool;
    this.draft = [];
    this.selected = -1;
    if (tool === 'track') {
      const i = this.game.race.all.indexOf(this.game.race.track);
      this.openTrack(i >= 0 ? i : this.trackIndex);
    }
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
    if (this.tool === 'track') {
      this.trackDown(e.clientX, e.clientY);
      return;
    }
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
    if (this.grab) {
      const p = this.ground(e.clientX, e.clientY);
      if (p) this.dragStunt(p[0] + this.grab[0], p[1] + this.grab[1]);
      return;
    }
    if (this.drag >= 0) {
      const p = this.ground(e.clientX, e.clientY);
      if (p) this.ctrl[this.drag] = [+p[0].toFixed(2), +p[1].toFixed(2)];
      return;
    }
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
    if (e.button === 0 && this.grab) {
      const moved = this.grab.moved;
      this.grab = null;
      if (moved) this.applyStunts();
      return;
    }
    if (e.button === 0 && this.drag >= 0) {
      this.drag = -1;
      this.applyTrack();
      return;
    }
    if (e.button !== 2 || !this.pan) return;
    const clicked = !this.pan.moved;
    this.pan = null;
    if (clicked && this.tool === 'track') {
      this.trackDelete(e.clientX, e.clientY);
      return;
    }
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
      fetch('api/corrections?map=' + MAP_KEY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
        .then(r => this.setStatus(r.ok ? 'Shranjeno ✓' : 'Napaka pri shranjevanju'),
              () => this.setStatus('Napaka pri shranjevanju (ali strežnik teče?)'));
    }, SAVE_DELAY);
  }

  setStatus(text) {
    this.status = text;
    const el = this.bar.querySelector('.status');
    if (el) el.textContent = text;
  }

  // ------------------------------------------------------------------ tracks

  get trackObj() {
    return this.game.race.all[this.trackIndex];
  }

  // start editing track i: its control points (from an earlier edit, or the automatic line simplified), and
  // its markings shown on the ground
  openTrack(i) {
    const all = this.game.race.all;
    if (!all.length) return;
    this.trackIndex = ((i % all.length) + all.length) % all.length;
    const t = this.trackObj;
    this.ctrl = (t.ctrl || simplify(t.pts)).map(p => [...p]);
    this.drag = -1;
    this.stunt = this.grab = null;
    this.game.showTrack(t);
    this.renderBar();
  }

  // back to what the game shows outside the editor
  closeTrack() {
    this.drag = -1;
    this.stunt = this.grab = null;
    const g = this.game;
    g.race.refresh();
    // a track changed under a race (or the co-op route): start again from the lobby; otherwise leave it running
    const changed = this.trackChanged;
    this.trackChanged = false;
    if (changed && (g.mode === 'race' || g.mode === 'coop')) {
      g.abortRace();
      g.selectTrack(g.race.index);
    } else {
      g.showTrack(g.mode === 'race' || (g.mode === 'coop' && g.coop.state !== 'play') ? g.race.track : null);
    }
  }

  // index of the control point near the screen point, or -1
  pointAt(sx, sy) {
    let best = -1, bd = GRAB;
    this.ctrl.forEach((p, i) => {
      const [x, y] = this.screen(...p), d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  // the segment (from point i to i + 1) near the screen point, or -1
  segmentAt(sx, sy) {
    let best = -1, bd = GRAB;
    const n = this.ctrl.length;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = this.screen(...this.ctrl[i]), [bx, by] = this.screen(...this.ctrl[(i + 1) % n]);
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((sx - ax) * dx + (sy - ay) * dy) / L2));
      const d = Math.hypot(ax + dx * t - sx, ay + dy * t - sy);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  trackDown(sx, sy) {
    if (!this.ctrl) return;
    this.stunt = this.stuntAt(sx, sy);
    this.renderBar();
    if (this.stunt) {
      const [x, y] = this.stuntSpot(this.stunt), m = this.ground(sx, sy) || [x, y];
      this.grab = [x - m[0], y - m[1]];
      return;
    }
    const i = this.pointAt(sx, sy);
    if (i >= 0) {
      this.drag = i;
      return;
    }
    const s = this.segmentAt(sx, sy), p = this.ground(sx, sy);
    if (s < 0 || !p) return;
    this.ctrl.splice(s + 1, 0, [+p[0].toFixed(2), +p[1].toFixed(2)]);
    this.drag = s + 1;
  }

  trackDelete(sx, sy) {
    const s = this.stuntAt(sx, sy);
    if (s) {
      if (s.kind === 'boost') this.trackObj.boosts = this.trackObj.boosts.filter(p => p !== s.j);
      else if (s.kind === 'ramp') this.trackObj.jumps = this.trackObj.jumps.filter(j => j !== s.j);
      else s.j[s.kind] = null;
      this.stunt = null;
      this.applyStunts();
      return;
    }
    const i = this.pointAt(sx, sy);
    if (i < 0 || this.ctrl.length <= 3) return;
    this.ctrl.splice(i, 1);
    this.applyTrack();
  }

  trackKey(e) {
    if (e.code === 'PageDown' || e.code === 'BracketRight') this.openTrack(this.trackIndex + 1);
    else if (e.code === 'PageUp' || e.code === 'BracketLeft') this.openTrack(this.trackIndex - 1);
    else if (e.code === 'KeyJ') this.addJump(this.mouse || [innerWidth / 2, innerHeight / 2]);
    else if (e.code === 'KeyT') this.addBoost(this.mouse || [innerWidth / 2, innerHeight / 2]);
    else if (e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd') this.raiseRing(0.25);
    else if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') this.raiseRing(-0.25);
    else if (e.code === 'KeyH') {
      this.trackObj.hidden = !this.trackObj.hidden;
      this.saveTracks();
      this.renderBar();
    } else if (e.code === 'KeyR') {   // back to the automatic line
      const t = this.trackObj, auto = t.auto;
      for (const k of Object.keys(t)) if (!['auto', 'hidden', 'number', 'jumps', 'boosts'].includes(k)) delete t[k];
      Object.assign(t, auto);
      this.openTrack(this.trackIndex);
      this.saveTracks();
    }
  }

  // ---- jumps and turbo pads (stunts.js)

  // where a part of a jump is: [x, y, height]; a ramp is held by its middle
  stuntSpot({ j, kind }) {
    if (kind === 'ramp') return [j.ramp[0] - Math.cos(j.a) * 2.5, j.ramp[1] - Math.sin(j.a) * 2.5, 0];
    if (kind === 'boost') return [...j, 0];
    return kind === 'ring' ? j.ring : [...j.turbo, 0];
  }

  stunts() {
    return [...(this.trackObj?.jumps || []).flatMap(j => ['ring', 'ramp', 'turbo'].filter(k => j[k]).map(kind => ({ j, kind }))),
            ...(this.trackObj?.boosts || []).map(j => ({ j, kind: 'boost' }))];
  }

  // the part of a jump near the screen point, or null
  stuntAt(sx, sy) {
    let best = null, bd = GRAB * 1.4;
    for (const s of this.stunts()) {
      const [x, y] = this.screen(...this.stuntSpot(s)), d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // index of the track's point near the screen point, or -1; key: what to press again
  trackSpot([sx, sy], key) {
    const t = this.trackObj, p = this.ground(sx, sy);
    if (!t || !p) return -1;
    const i = trackIndex(t, ...p);
    if (Math.hypot(t.pts[i][0] - p[0], t.pts[i][1] - p[1]) <= 40) return i;
    this.setStatus(`Predaleč od proge: miško daj na črto in pritisni ${key}`);
    return -1;
  }

  // a new turbo pad on the track near the screen point
  addBoost(at) {
    const t = this.trackObj, i = this.trackSpot(at, 'T');
    if (i < 0) return;
    const j = t.pts[i].map(v => +v.toFixed(2));
    t.boosts = [...(t.boosts || []), j];
    this.stunt = { j, kind: 'boost' };
    this.applyStunts();
  }

  // a new jump on the track near the screen point
  addJump(at) {
    const t = this.trackObj, g = this.game, i = this.trackSpot(at, 'J');
    if (i < 0) return;
    const j = newJump(t, i, g.map, (x, y) => !!g.marks.roofAt(x, y));
    t.jumps = [...(t.jumps || []), j];
    this.stunt = { j, kind: 'ramp' };
    this.applyStunts();
  }

  dragStunt(x, y) {
    const { j, kind } = this.stunt, t = this.trackObj;
    this.grab.moved = true;
    if (kind === 'boost') [j[0], j[1]] = [+x.toFixed(2), +y.toFixed(2)];
    else if (kind === 'turbo') j.turbo = [+x.toFixed(2), +y.toFixed(2)];
    else if (kind === 'ring') j.ring = [+x.toFixed(2), +y.toFixed(2), j.ring[2]];
    else {   // a ramp turns with the track
      const i = trackIndex(t, x, y, j.a), near = Math.hypot(t.pts[i][0] - x, t.pts[i][1] - y) < 15, a = near ? heading(t, i) : j.a;
      moveJump(j, x + Math.cos(j.a) * 2.5, y + Math.sin(j.a) * 2.5, a);
    }
  }

  // the ring of the jump last clicked, higher or lower
  raiseRing(by) {
    const ring = this.stunt?.j.ring;
    if (!ring) {
      this.setStatus('Najprej klikni obroč');
      return;
    }
    ring[2] = Math.min(RING_H[1], Math.max(RING_H[0], +(ring[2] + by).toFixed(2)));
    this.applyStunts();
  }

  applyStunts() {
    this.game.showTrack(this.trackObj);
    this.saveTracks();
    this.renderBar();
  }

  // what is wrong with the track's jumps, or how the selected one goes
  stuntInfo() {
    const list = this.trackObj.jumps || [], pads = this.trackObj.boosts?.length || 0;
    const turbo = pads ? ` · turbo polj: ${pads} (do ${String(Math.max(...chains(this.trackObj, this.game.stunts.top).values())).replace('.', ',')}×)` : '';
    if (!list.length) return turbo;
    const say = j => {
      const f = flight(j, this.game.map), red = s => `<span style="color:#ff6b5b">${s}</span>`;
      if (f.room < TRACK_CLEAR) return red('pretesno za let ali pristanek');
      if (j.turbo && !f.pad) return red('turbo ne pelje na skakalnico');
      if (!j.ring) return 'brez obroča';
      const cm = f.off == null ? '' : ` (${Math.round(f.off * 100)} cm od sredine)`;
      return f.through ? `naravnost skozi obroč${cm}` : red(`naravnost mimo obroča${cm}`);
    };
    const k = list.indexOf(this.stunt?.j), bad = list.filter(j => say(j).includes('<span')).length;
    return turbo + ` · skokov: ${list.length}` + (k >= 0 ? ` · izbrani: ${say(list[k])}` : bad ? ` · <span style="color:#ff6b5b">za popraviti: ${bad}</span>` : '');
  }

  drawStunts() {
    const ctx = this.ctx, map = this.game.map;
    const dots = (path, color) => {
      ctx.fillStyle = color;
      for (const p of path) {
        const [x, y] = this.screen(...p);
        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    for (const j of this.trackObj.jumps || []) {
      const f = flight(j, map), ok = f.room >= TRACK_CLEAR && (!j.ring || f.through);
      dots(flight(j, map, false).path, 'rgba(210, 210, 210, 0.75)');
      dots(f.path, ok ? '#7dff8a' : '#ff3b30');
      const [x, y] = this.screen(...f.path[f.path.length - 1]);   // where it lands
      ctx.strokeStyle = ok ? '#7dff8a' : '#ff3b30';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 6, y - 6);
      ctx.lineTo(x + 6, y + 6);
      ctx.moveTo(x + 6, y - 6);
      ctx.lineTo(x - 6, y + 6);
      ctx.stroke();
    }
    const hover = this.mouse && !this.grab ? this.stuntAt(...this.mouse) : null;
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const speeds = chains(this.trackObj, this.game.stunts.top);
    for (const s of this.stunts()) {
      const [x, y] = this.screen(...this.stuntSpot(s)), same = o => o && o.j === s.j && o.kind === s.kind;
      ctx.beginPath();
      ctx.arc(x, y, same(hover) || same(this.stunt) ? 15 : 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 20, 20, 0.8)';
      ctx.fill();
      ctx.strokeStyle = same(this.stunt) ? '#ffe678' : '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText({ ramp: '⛰️', turbo: '⚡', boost: '⚡', ring: '🔥' }[s.kind], x, y + 1);
      const speed = speeds.get(s.kind === 'boost' ? s.j : s.kind === 'turbo' ? s.j.turbo : null);
      if (speed) {
        ctx.strokeStyle = 'rgba(20, 20, 20, 0.9)';
        ctx.lineWidth = 4;
        const text = `${speed}×`.replace('.', ',');
        ctx.strokeText(text, x, y + 25);
        ctx.fillText(text, x, y + 25);
      }
    }
  }

  // rebuild the track from the control points (same object, so the race keeps it) and save
  applyTrack() {
    const t = this.trackObj, g = this.game;
    const built = buildTrack(t.auto, this.ctrl.map(p => [...p]), g.map, t.auto.step);
    Object.assign(t, built, { auto: t.auto, hidden: t.hidden, number: t.number });
    g.showTrack(t);
    this.saveTracks();
    this.renderBar();
  }

  saveTracks() {
    this.trackChanged = true;
    const tracks = {};
    for (const t of this.game.race.all) {
      if (!t.edited && !t.hidden && !t.jumps?.length && !t.boosts?.length) continue;
      tracks[t.auto.name] = { ...(t.edited ? { ctrl: t.ctrl } : {}), ...(t.hidden ? { hidden: true } : {}),
                              ...(t.jumps?.length ? { jumps: t.jumps } : {}), ...(t.boosts?.length ? { boosts: t.boosts } : {}) };
    }
    this.setStatus('Shranjujem …');
    clearTimeout(this.trackTimer);
    this.trackTimer = setTimeout(() => {
      fetch('api/tracks?map=' + MAP_KEY, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ version: 1, tracks }) })
        .then(r => this.setStatus(r.ok ? 'Shranjeno ✓' : 'Napaka pri shranjevanju (znova zaženi ./run.sh)'),
              () => this.setStatus('Napaka pri shranjevanju (ali strežnik teče?)'));
    }, SAVE_DELAY);
  }

  drawTrack() {
    const t = this.trackObj, ctx = this.ctx;
    if (!t || !this.ctrl) return;
    // the line as the game builds it: red where a tank can't get through
    ctx.lineWidth = 4;
    for (let i = 0; i < t.n; i++) {
      const a = t.pts[i], b = t.pts[(i + 1) % t.n], [ax, ay] = this.screen(...a), [bx, by] = this.screen(...b);
      ctx.strokeStyle = Math.min(t.clear[i], t.clear[(i + 1) % t.n]) < TRACK_CLEAR ? '#ff3b30' : 'rgba(80, 200, 255, 0.9)';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    // direction arrows every 40 m
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 10; i < t.n; i += 20) {
      const [x, y] = this.screen(...t.pts[i]), [qx, qy] = this.screen(...t.pts[(i + 1) % t.n]);
      const a = Math.atan2(qy - y, qx - x);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7);
      ctx.lineTo(x + Math.cos(a + 2.5) * 6, y + Math.sin(a + 2.5) * 6);
      ctx.lineTo(x + Math.cos(a - 2.5) * 6, y + Math.sin(a - 2.5) * 6);
      ctx.fill();
    }
    // control points (the dragged line follows the mouse straight away)
    ctx.setLineDash(this.drag >= 0 ? [5, 4] : []);
    ctx.strokeStyle = 'rgba(255, 230, 120, 0.8)';
    ctx.lineWidth = 1.5;
    this.path(this.ctrl, true);
    ctx.stroke();
    ctx.setLineDash([]);
    const hover = this.mouse ? this.pointAt(...this.mouse) : -1;
    this.ctrl.forEach((p, i) => {
      const [x, y] = this.screen(...p);
      ctx.fillStyle = i === 0 ? '#ffffff' : i === hover || i === this.drag ? '#ffe678' : '#ffb020';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (i === 0) ctx.rect(x - 6, y - 6, 12, 12);   // the start
      else ctx.arc(x, y, i === hover ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    this.drawStunts();
  }

  // ------------------------------------------------------------------ drawing

  renderBar() {
    let info = HELP[this.tool];
    if (this.tool === 'track' && this.trackObj) {
      const t = this.trackObj, all = this.game.race.all;
      const bad = t.clear.filter(c => c < TRACK_CLEAR).length;
      info = `Proga ${this.trackIndex + 1}/${all.length}: <b>${t.auto.name}</b> · ${t.length} m` +
             (t.edited ? ' · urejena' : ' · samodejna') + (t.hidden ? ' · <b>skrita</b>' : '') +
             (bad ? ` · <span style="color:#ff6b5b">${bad * t.step} m pretesno</span>` : '') + this.stuntInfo() + '<br>' + info;
    }
    if (this.tool === 'height' && this.selected >= 0) {
      const [, h, src] = this.selectedInfo();
      info = `Izbrana stavba: <b>${h.toFixed(1)} m</b> (${src}) · ` + info;
    }
    this.bar.innerHTML =
      '<div class="tools">' +
      TOOLS.map(([id, name, key]) => `<button data-tool="${id}" class="${id === this.tool ? 'on' : ''}">` +
                                     `${key} ${name}</button>`).join('') +
      (this.tool === 'track' ? '<button data-tool="jump">J + Skok</button><button data-tool="boost">T + Turbo</button>' : '') +
      '<button data-tool="exit">F2 Konec</button></div>' +
      `<div class="help">${info}</div><div class="status">${this.status}</div>`;
    for (const b of this.bar.querySelectorAll('button')) {
      b.addEventListener('click', () => {
        const tool = b.dataset.tool;
        if (tool === 'exit') this.toggle();
        else if (tool === 'jump') this.addJump([innerWidth / 2, innerHeight / 2]);   // where the screen looks
        else if (tool === 'boost') this.addBoost([innerWidth / 2, innerHeight / 2]);
        else this.setTool(tool);
      });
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
    if (this.tool === 'track') this.drawTrack();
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
