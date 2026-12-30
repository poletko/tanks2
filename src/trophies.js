// The achievements on screen (achievements.js has them): a note at the top when somebody wins one, and the panel (🏆 button, T,
// or a controller's shop button in a lobby) with how far each player is, and the guns and stickers they have won to put on their tank:
// every map has it, the mechanic only Ljubljana. The game holds still while it is open (game.paused).
// Arrows or the D-pad move, Enter or A picks, LB / RB another player; Esc, T or B closes.
import * as THREE from '../vendor/three.module.js';
import { ACHIEVEMENTS, prizeOf, wonWith } from './achievements.js';
import { iconURL } from './icons.js';
import { KB_MAPS } from './input.js';
import { btn, or, YES } from './keytext.js';
import { PLAYER_COLORS, shownName } from './names.js';
import { SLOTS, STANDARD, textColor } from './parts.js';
import { stickerURL } from './sticker.js';
import { TankModel } from './tankmodel.js';
import { sound } from './audio.js';

const SHOW = 4200, SHOW_MANY = 2200;   // ms a note stays up, and with more of them waiting
const MOVES = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
const PICTURE = [168, 84];

const partsOf = key => SLOTS.find(s => s.key === key).parts;
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export class Trophies {
  constructor(el, note, button, game) {
    Object.assign(this, { el, note, game });
    this.who = null;        // whose are shown
    this.at = null;         // what is marked: the data-t of an element
    this.msg = '';
    this.until = 0;
    this.pictures = new Map();
    button.addEventListener('click', () => { button.blur(); this.toggle(); });
    el.addEventListener('click', e => {
      if (e.target === el || e.target.closest('.close')) return this.toggle(false);
      const t = e.target.closest('[data-t]');
      if (t) { this.mark(t.dataset.t, false); this.choose(); }
    });
    addEventListener('keydown', e => this.key(e), { capture: true });   // before the game sees them
  }

  get open() { return !this.el.hidden; }

  toggle(open = !this.open, who = null) {
    const g = this.game;
    if (open === this.open || (open && (g.quiz || g.editor?.active || g.paused))) return;
    this.el.hidden = !open;
    g.paused = open ? () => this.toggle(false) : null;
    if (!open) return;
    g.paused.pad = pad => this.pad(pad);
    this.who = who || (g.players.some(p => p.name === this.who) ? this.who : g.players[0]?.name || this.who || PLAYER_COLORS[0][1]);
    this.at = `who ${this.who}`;
    this.msg = '';
    this.draw();
    this.el.firstChild.scrollTop = 0;
  }

  key(e) {
    if (!this.open) {
      const taken = Object.values(KB_MAPS).some(m => Object.values(m).includes('KeyT'));
      if (e.code !== 'KeyT' || taken || e.repeat || e.ctrlKey || e.metaKey || e.altKey || this.game.quiz || this.game.paused || this.game.editor?.active) return;
    } else if (/^F\d+$/.test(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.stopImmediatePropagation();
    if (['PageUp', 'PageDown', 'Home', 'End'].includes(e.code)) return;   // scrolling
    e.preventDefault();
    if (this.open && MOVES[e.code]) return this.move(...MOVES[e.code]);
    if (e.repeat) return;
    if (e.code === 'KeyT') this.toggle();
    else if (e.code === 'Escape') this.toggle(false);
    else if (['Enter', 'NumpadEnter', 'Space'].includes(e.code)) this.choose();
  }

  // a controller's buttons while the panel is open (Game.update)
  pad(pad) {
    const pr = pad.pressed;
    if (pr.has('b') || pr.has('back')) this.toggle(false);
    else if (pr.has('a')) this.choose();
    else if (pr.has('lb') || pr.has('rb')) {
      const names = PLAYER_COLORS.map(([, n]) => n), n = names.length;
      this.show(names[(names.indexOf(this.who) + (pr.has('rb') ? 1 : n - 1)) % n]);
    } else for (const [k, d] of [['up', [0, -1]], ['down', [0, 1]], ['left', [-1, 0]], ['right', [1, 0]]]) if (pr.has(k)) return this.move(...d);
  }

  show(name) {
    this.who = name;
    this.at = `who ${name}`;
    this.msg = '';
    sound.tick();
    this.draw();
  }

  mark(t, scroll = true) {
    this.at = t;
    for (const el of this.el.querySelectorAll('[data-t]')) {
      const on = el.dataset.t === t;
      el.classList.toggle('sel', on);
      if (on && scroll) el.scrollIntoView({ block: 'nearest' });
    }
  }

  // to the nearest thing in that direction
  move(dx, dy) {
    const all = [...this.el.querySelectorAll('[data-t]')], mid = el => { const r = el.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; };
    const from = all.find(el => el.dataset.t === this.at) || all[0], [x, y] = mid(from);
    let best = null, bestD = Infinity;
    for (const el of all) {
      const [ex, ey] = mid(el), along = (ex - x) * dx + (ey - y) * dy, off = Math.abs((ex - x) * dy) + Math.abs((ey - y) * dx);
      if (el === from || along < 4) continue;
      if (dx && off > 20) continue;   // left and right stay in the row
      const d = along + off * (dy ? 0.35 : 3);
      if (d < bestD) { bestD = d; best = el; }
    }
    if (best) this.mark(best.dataset.t);
    if (best && best.dataset.t.startsWith('who')) this.el.firstChild.scrollTop = 0;
  }

  // what is marked: another player, or a gun or sticker to put on
  choose() {
    const [kind, id] = (this.at || '').split(' '), { bank } = this.game;
    if (kind === 'who') { if (id !== this.who) this.show(id); return; }
    if (kind !== 'gun' && kind !== 'sticker' && kind !== 'extra') return;
    if (!bank.owns(this.who, kind, id)) {
      const a = wonWith(kind, id);
      this.msg = `🔒 Dobiš z dosežkom »${a.name}«: ${a.text}`;
      sound.bad();
    } else if (this.game.running()) {
      this.msg = 'Med igro ne gre. Zamenjaj pred začetkom igre.';
      sound.bad();
    } else {
      bank.fitPart(this.who, kind, id);
      const p = this.game.players.find(q => q.name === this.who);
      if (p) this.game.dress(p);
      this.msg = id === 'std' ? 'Sneto s tanka.' : 'Na tanku!';
      if (kind === 'gun') this.msg = 'Top je zamenjan.';
      sound.good();
    }
    this.draw();
  }

  // what sits on the turret: a tank with it
  extra(id) { return this.picture(`extra ${id}`); }

  // the front of a tank with that gun, as a picture; drawn once
  picture(id) {
    if (this.pictures.has(id)) return this.pictures.get(id);
    const [w, h] = PICTURE, r = this.game.renderer, scene = new THREE.Scene(), target = new THREE.WebGLRenderTarget(w, h);
    const camera = new THREE.PerspectiveCamera(id === 'dvosmerni' ? 32 : 24, w / h, 0.1, 50), extra = id.startsWith('extra ') && id.slice(6), model = new TankModel(scene, [120, 130, 140], 1, false, { ...STANDARD, ...(extra ? { extra } : { gun: id }) });
    scene.background = null;
    camera.up.set(0, 0, 1);
    camera.position.set(3.2, -5.4, 5.6);   // the gun is what differs
    camera.lookAt(extra ? -0.8 : id === 'dvosmerni' ? 0 : 1.1, 0, extra ? 1.8 : 1.4);
    model.pose(0, 0, 0, 0);
    const clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(target);
    r.render(scene, camera);
    const px = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(target, 0, 0, w, h, px);
    r.setRenderTarget(null);
    r.setClearColor(clear, alpha);
    const c = document.createElement('canvas'), g = c.getContext('2d'), img = g.createImageData(w, h);
    c.width = w;
    c.height = h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4;   // a target is drawn bottom up, and not in sRGB
        for (let k = 0; k < 3; k++) img.data[o + k] = 255 * (px[i + k] / 255) ** (1 / 2.2);
        img.data[o + 3] = px[i + 3];
      }
    }
    g.putImageData(img, 0, 0);
    model.remove();
    target.dispose();
    this.pictures.set(id, c.toDataURL());
    return this.pictures.get(id);
  }

  draw() {
    const { deeds, bank } = this.game, name = this.who, fit = bank.fitOf(name), color = PLAYER_COLORS.find(([, n]) => n === name)[0];
    const sel = t => (t === this.at ? ' sel' : '');
    const tabs = PLAYER_COLORS.map(([c, n]) => `<button class="who${n === name ? ' on' : ''}${sel(`who ${n}`)}" data-t="who ${n}" style="--c:rgb(${textColor(c)})">${esc(shownName(n))} <small>${deeds.count(n)}</small></button>`).join('');
    const tile = (kind, p, inside) => {
      const t = `${kind} ${p.id}`, has = bank.owns(name, kind, p.id);
      return `<button class="prize ${kind}${has ? '' : ' locked'}${fit[kind] === p.id ? ' on' : ''}${sel(t)}" data-t="${t}" title="${esc(p.name)}">${inside}${has ? '' : '<i>🔒</i>'}</button>`;
    };
    const guns = partsOf('gun').filter(p => p.award || bank.owns(name, 'gun', p.id)).map(p =>
      tile('gun', p, `<img src="${this.picture(p.id)}" alt=""><b>${p.name}${p.id === 'std' ? ' top' : ''}</b><small>${p.good ? `<em>+ ${p.good}</em> − ${p.bad}` : ''}</small>`)).join('');
    const stickers = partsOf('sticker').map(p => tile('sticker', p, p.id === 'std' ? '<span>brez</span>' : `<img src="${stickerURL(p.id)}" alt="${p.name}">`)).join('');
    const extras = partsOf('extra').filter(p => p.award || bank.owns(name, 'extra', p.id)).map(p =>
      tile('extra', p, `${p.id === 'std' ? '' : `<img src="${this.extra(p.id)}" alt="">`}<b>${p.name}</b><small>${p.good ? `<em>+ ${p.good}</em> − ${p.bad}` : ''}</small>`)).join('');
    const groups = [...new Set(ACHIEVEMENTS.map(a => a.group))].map(g => {
      const list = ACHIEVEMENTS.filter(a => a.group === g), done = list.filter(a => deeds.has(name, a.id)).length;
      const cards = list.map(a => {
        const won = deeds.has(name, a.id), n = Math.floor(deeds.far(name, a) + 1e-6), t = `a ${a.id}`;
        return `<div class="deed${won ? ' won' : ''}${sel(t)}" data-t="${t}"><span class="ic">${a.icon}</span><div><b>${a.name}</b><p>${a.text}</p>` +
          `<div class="way">${won ? '✓ osvojeno' : a.goal > 1 ? `<i><u style="width:${n / a.goal * 100}%"></u></i>${n} / ${a.goal}` : ''}<em>${prizeOf(a)}</em></div></div></div>`;
      }).join('');
      return `<h2>${g} <small>${done} / ${list.length}</small></h2><div class="deeds">${cards}</div>`;
    }).join('');
    const top = this.el.firstChild?.scrollTop || 0;
    this.el.innerHTML = `<div class="panel" style="--c:rgb(${textColor(color)})"><header><h1>🏆 DOSEŽKI <small>${deeds.count(name)} / ${ACHIEVEMENTS.length}</small></h1><button class="close">Zapri (${or('T', 'Esc', btn('b'))})</button></header>` +
      `<div class="tabs">${tabs}</div><p class="msg">${this.msg || `Kar osvojiš, ostane tvoje. ${YES()}, Enter ali klik: namesti na tank.`}</p>` +
      `<h2>Topovi omejene izdaje</h2><div class="prizes">${guns}</div><h2>Nalepke</h2><div class="prizes">${stickers}</div><h2>Na kupoli <small>eno naenkrat</small></h2><div class="prizes">${extras}</div>${groups}</div>`;
    this.el.firstChild.scrollTop = top;
  }

  // the notes, one after another (Hud.update)
  update() {
    const { news } = this.game.deeds, now = performance.now();
    if (now < this.until) return;
    const next = news.shift();
    if (!next) {
      if (!this.note.hidden) this.note.hidden = true;
      return;
    }
    const { player, a } = next;
    this.until = now + (news.length ? SHOW_MANY : SHOW);
    this.note.style.setProperty('--c', `rgb(${textColor(player.color)})`);
    this.note.innerHTML = `<span class="ic">${a.icon}</span><div><small>DOSEŽEK · ${esc(player.shown)}</small><b>${a.name}</b><em>${prizeOf(a)}</em></div>` +
      (a.part?.slot === 'sticker' ? `<img src="${stickerURL(a.part.id)}" alt="">` : a.part && a.part.slot !== 'gun' ? `<img src="${iconURL(a.part.id)}" alt="">` : a.part ? `<img class="wide" src="${this.picture(a.part.id)}" alt="">` : '');
    this.note.hidden = false;
    this.note.classList.remove('in');
    void this.note.offsetWidth;   // so the animation starts again
    this.note.classList.add('in');
    sound.cheer();
  }
}
