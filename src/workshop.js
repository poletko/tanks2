// One player's menu at the mechanic's (garage.js), in the place on the screen that belongs to the bay (main.js, drawDesks; it takes the place of
// `p.desk`, Game.updateDesks and deskKey). So that it can be read across a room it shows only the part being picked (by touch, where the
// panel is as tall as the screen, all of them). The weapon shop's (counter.js) builds on it. Up / down pick what to change, left / right leaf through its parts, A buys or
// fits; on a keyboard 1-9 do both (0: the question, again the tenth and eleventh) and Enter buys, Backspace leafs. The part looked at is already on the tank in the picture (`Preview`).
// The last line asks a question for coins, as the shop does. The colour mixer (`mixing`) has a slider each for red, green and
// blue: up / down and left / right (held: on and on), or 1-6 on a keyboard.
import * as THREE from '../vendor/three.module.js';
import { COINS_PER_ANSWER } from './bank.js';
import { avatarURL } from './avatars.js';
import { SLOTS, mixOf, partOf, statsOf, textColor } from './parts.js';
import { Quiz } from './quiz.js';
import { TankModel } from './tankmodel.js';
import { sound } from './audio.js';
import { YES } from './keytext.js';

const STEP = 15, HOLD = 0.35, REPEAT = 0.07;   // a slider's step; seconds a button is held before it repeats, and how often
const CHANNELS = [['Rdeča', '#ff6a5a'], ['Zelena', '#6fe06f'], ['Modra', '#6aa8ff']];
const ROWS = SLOTS.length + 1;   // and the question
const BARS = [['hitrost', s => (s.speed - 0.65) / 0.6], ['pospešek', s => s.accel / 2.6], ['obračanje', s => s.turn / 1.35],
              ['streljanje', s => 0.55 / s.cool], ['oklep', s => (3 + s.hp) / 5]];

export class Workshop {
  constructor(game, player) {
    this.game = game;
    this.player = player;
    this.row = 0;
    this.msg = null;        // [text, css colour]
    this.quiz = null;       // while a question is on
    this.mixing = false;    // the colour mixer is open; channel: the slider picked, held: for how long its button is
    this.channel = 0;
    this.held = 0;
    this.look();
    sound.tick();
  }

  get name() { return this.player.name; }
  get slot() { return SLOTS[this.row] || null; }

  // back to the parts that are on
  look() { this.fit = this.game.bank.fitOf(this.name); }

  get clash() { return this.fit.paint === 'mix' && this.game.clash(this.player, this.fit.mix); }

  // slider c by d steps
  slide(c, d) {
    this.channel = c;
    const mix = [...this.fit.mix], v = Math.max(0, Math.min(255, mix[c] + d * STEP));
    if (v === mix[c]) return;
    mix[c] = v;
    this.fit = { ...this.fit, mix };
    this.msg = null;
    sound.tick();
  }

  move(d) {
    this.row = (this.row + d + ROWS) % ROWS;
    this.look();
    this.msg = null;
    sound.tick();
  }

  leaf(d) {
    if (!this.slot) return;
    const { key } = this.slot, bank = this.game.bank;
    const parts = this.slot.parts.filter(p => !p.award || bank.owns(this.name, key, p.id));   // what is only won shows once it is
    const i = parts.findIndex(p => p.id === this.fit[key]);
    this.fit = { ...this.fit, [key]: parts[(i + d + parts.length) % parts.length].id };
    if (key === 'paint' && !this.fit.mix) this.fit.mix = [...this.player.own];   // where the mixer starts
    this.msg = null;
    sound.tick();
  }

  // buy or fit the part looked at, or ask a question
  choose() {
    const { game, slot } = this;
    if (!slot) {
      this.quiz = new Quiz([this.player], game.bank, { good: sound.good, bad: sound.bad, tick: sound.tick, buy: sound.buy });
      this.msg = null;
      sound.tick();
      return;
    }
    const id = this.fit[slot.key], part = partOf(slot.key, id);
    if (id === 'mix' && !this.mixing && (game.bank.owns(this.name, 'paint', id) || game.bank.coins(this.name) >= part.price)) {
      this.mixing = true;   // paid for only once a colour is chosen
      this.msg = null;
      sound.tick();
      return;
    }
    if (this.mixing && this.clash) {
      this.msg = ['Preveč podobna barvi drugega igralca.', '#ff7a5a'];
      sound.bad();
      return;
    }
    const was = game.bank.fitOf(this.name)[slot.key], done = game.bank.fitPart(this.name, slot.key, id, id === 'mix' ? this.fit.mix : null);
    if (typeof done === 'number') {
      this.msg = [`Manjka še ${done} 🪙. Reši vprašanje!`, '#ff7a5a'];
      sound.bad();
      return;
    }
    const mixed = this.mixing;
    this.mixing = false;
    this.msg = mixed ? ['Tank je prebarvan!', '#7fe67f'] : done === 'bought' ? [`Kupljeno: ${part.name}`, '#ffd23a'] : [was === id ? 'To že imaš na tanku.' : `Nameščeno: ${part.name}`, '#7fe67f'];
    if (done === 'bought') sound.buy(); else sound.tick();
    game.dress(this.player);
  }

  // pr: 'up', 'down', 'left', 'right', 'a' pressed on a controller; pad: whose they are
  update(dt, pad, pr) {
    if (this.quiz) {
      const s = this.quiz.slots[0], done = s.done;
      this.quiz.update(dt, () => ({ kind: pad.kind, pressed: pr }));
      if (done && s.solved <= 0) this.quiz = null;   // answered, and the praise read
      return;
    }
    if (this.mixing) {
      if (pr.has('up')) this.channel = (this.channel + 2) % 3;
      if (pr.has('down')) this.channel = (this.channel + 1) % 3;
      const d = pad.held.has('dright') - pad.held.has('dleft');
      if (pr.has('left') || pr.has('right')) {
        this.slide(this.channel, pr.has('right') ? 1 : -1);
        this.held = -HOLD;
      } else if (d) {
        for (this.held += dt; this.held > 0; this.held -= REPEAT) this.slide(this.channel, d);
      }
      if (pr.has('a')) this.choose();
      return;
    }
    if (pr.has('up')) this.move(-1);
    if (pr.has('down')) this.move(1);
    if (pr.has('left')) this.leaf(-1);
    if (pr.has('right')) this.leaf(1);
    if (pr.has('a')) this.choose();
  }

  // B, Esc: out of the question or the mixer; true when there was nothing left to go back from
  back() {
    if (this.mixing) {
      this.mixing = false;
      this.look();
      return false;
    }
    if (!this.quiz) return true;
    this.quiz = null;
    return false;
  }

  // a digit, 'enter' or 'backspace' from the keyboard
  key(k, padOf) {
    if (this.quiz) {
      if (k === 'enter') this.quiz.submitKeyboard(padOf);
      else if (k === 'backspace') this.quiz.backspace(padOf);
      else this.quiz.typeDigit(k, padOf);
    } else this.pick(k);
  }

  pick(k) {
    if (k === 'enter') this.choose();
    else if (k === 'backspace') this.leaf(1);
    else if (this.mixing) {
      if (k >= 1 && k <= 6) this.slide((k - 1) >> 1, k % 2 ? -1 : 1);
    }
    else if (k <= 9) {
      // 0: the last line, the question, and pressed again the tenth part, the eleventh and back
      const ask = SLOTS.length, row = k ? k - 1 : this.row < 9 ? ask : this.row === ask ? 9 : this.row + 1;
      if (this.row === row) this.leaf(1);
      else this.move(row - this.row);
    }
  }

  // a tap on something with data-g: 'row N', 'leaf N', 'mix CHANNEL N', 'choose' or 'back'
  tap(what) {
    const [act, a, b] = what.split(' ');
    if (act === 'back') { if (this.back()) this.player.desk = null; }
    else if (this.quiz) return;
    else if (act === 'choose') this.choose();
    else if (this.mixing) { if (act === 'mix') this.slide(+a, +b); }
    else if (act === 'leaf') this.leaf(+a);
    else if (act === 'row' && +a !== this.row) this.move(+a - this.row);
  }

  get title() { return 'MEHANIK'; }
  note() { return `<div class="qmsg" style="color:${this.msg ? this.msg[1] : 'inherit'}">${this.msg ? this.msg[0] : '&nbsp;'}</div>`; }

  // card: QuizView's drawing of a question; key: which of the players' panels this is
  html(card, key, keyboard, finger = false) {
    const color = this.player.color, bay = (this.player.tank?.bay ?? -1) + 1;
    const head = `<div class="ghead">${bay ? `<i class="gbay">${bay}</i>` : ''}<img src="${avatarURL(this.name, color)}" alt=""><b>${this.player.shown}</b><small>${this.title}</small><span class="coins">🪙 ${this.game.bank.coins(this.name)}</span></div>`;
    const inner = this.quiz ? `<div class="gbody">${card(this.quiz.slots[0])}</div>` : this.body(keyboard, finger, `<div class="gview" data-k="${key}"></div>`);
    return `<div class="garage${this.quiz ? ' asks' : ''}" style="--c:rgb(${textColor(color)})">${head}${inner}</div>`;
  }

  // what is under the heading; view: the window for the turning tank
  body(keyboard, finger, view) {
    const { game, name } = this, { bank } = game, coins = bank.coins(name);
    if (this.mixing) return `${view}<div class="gbody">${this.mixer(keyboard, finger)}</div>`;
    const on = bank.fitOf(name), now = statsOf(on), next = statsOf(this.fit);
    const bars = BARS.map(([label, f]) => {
      const a = Math.round(Math.min(1, f(now)) * 100), b = Math.round(Math.min(1, f(next)) * 100);
      return `<div class="gbar"><span>${label}</span><i><u style="width:${Math.min(a, b)}%"></u>` +
             `<u class="${b > a ? 'more' : 'less'}" style="width:${Math.abs(a - b)}%"></u></i></div>`;
    }).join('');
    const rows = !finger ? '' : SLOTS.map((s, i) => {
      const id = i === this.row ? this.fit[s.key] : on[s.key], part = partOf(s.key, id), sel = i === this.row;
      const dot = s.key === 'paint' && id === 'mix' ? `<em style="background:rgb(${i === this.row ? this.fit.mix : on.mix})"></em>` : '';
      return `<div class="grow${sel ? ' sel' : ''}" data-g="row ${i}"><span>${keyboard ? `${i < 9 ? i + 1 : i === 9 ? '0 0' : '0 0 0'} ` : ''}${s.name}</span><b>${sel ? '<s data-g="leaf -1">◀</s> ' : ''}${dot}${part.name}${sel ? ' <s data-g="leaf 1">▶</s>' : ''}</b></div>`;
    }).join('') + `<div class="grow${this.slot ? '' : ' sel'}" data-g="row ${SLOTS.length}"><span>${keyboard ? '0 ' : ''}Vprašanje</span><b>+${COINS_PER_ANSWER} 🪙</b></div>`;
    let about = '<div class="gabout">Reši vprašanje za več cekinov.</div>';
    const none = this.slot?.key === 'sticker' && !this.slot.parts.some(p => p.award && bank.owns(name, 'sticker', p.id));
    if (this.slot) {
      const id = this.fit[this.slot.key], part = partOf(this.slot.key, id), owned = bank.owns(name, this.slot.key, id);
      const state = id === 'mix' && owned ? (finger ? 'imaš' : `imaš · <b>${keyboard ? 'Enter' : YES()}</b>: premešaj`) : on[this.slot.key] === id ? 'na tanku'
        : owned && part.award ? 'dosežek · namesti brezplačno' : owned ? 'imaš · namesti brezplačno' : `<strong class="${coins < part.price ? 'cant' : ''}">${part.price} 🪙</strong>`;
      about = none ? '<div class="gabout">Nalepke dobiš z dosežki 🏆.</div>' : `<div class="gabout"><div>${state}</div>` + (part.good ? `<div class="good">+ ${part.good}</div>` : '') +
              (part.bad ? `<div class="bad">− ${part.bad}</div>` : '') + '</div>';
    }
    // the one part being picked: which (and how many there are), and its name large
    const n = this.row, num = !keyboard ? '' : `${n < 9 ? n + 1 : n === SLOTS.length ? '0' : n === 9 ? '0 0' : '0 0 0'} · `, mix = this.fit.paint === 'mix' && this.slot?.key === 'paint';
    const one = finger ? '' : `<div class="gslot"><span>▲</span> ${num}${this.slot ? this.slot.name : 'Vprašanje'} <small>${n + 1}/${ROWS}</small> <span>▼</span></div><div class="gpick sel">` +
      (this.slot ? `<s data-g="leaf -1">◀</s><b>${mix ? `<em style="background:rgb(${this.fit.mix})"></em>` : ''}${partOf(this.slot.key, this.fit[this.slot.key]).name}</b><s data-g="leaf 1">▶</s>` : `<b>+${COINS_PER_ANSWER} 🪙</b>`) + '</div>';
    return `${view}<div class="gbody"><div class="gbars">${bars}</div>${rows}${one}${about}${this.note()}</div>`;
  }

  // the three sliders, each showing what it would do to the colour
  mixer(keyboard, finger) {
    const { mix } = this.fit, end = (c, v) => `rgb(${mix.map((m, i) => (i === c ? v : m))})`;
    const rows = CHANNELS.map(([label, css], c) =>
      `<div class="gmix${c === this.channel && !keyboard ? ' sel' : ''}"><span style="color:${css}">${keyboard ? `${c * 2 + 1}− ${c * 2 + 2}+ ` : ''}${label}</span>` +
      `<i style="background:linear-gradient(to right, ${end(c, 0)}, ${end(c, 255)})"><u style="left:${mix[c] / 2.55}%"></u></i>${finger ? `<s data-g="mix ${c} -1">−</s><s data-g="mix ${c} 1">+</s>` : ''}<b>${mix[c]}</b></div>`).join('');
    const owned = this.game.bank.owns(this.name, 'paint', 'mix'), note = this.clash ? '<div class="bad">Preveč podobna barvi drugega igralca.</div>'
      : `<div>${owned ? 'Prebarvaj brezplačno' : `Mešalec: <strong>${partOf('paint', 'mix').price} 🪙</strong>, potem mešaš brezplačno`}</div>`;
    return `${rows}<div class="gabout"><div class="gswatch" style="background:rgb(${mix})"></div>${note}</div>`;
  }
}

// the tank of every open menu, turning slowly, drawn on the game's own canvas where the panel leaves a window (.gview)
export class Preview {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(0, -8.6, 6.4);
    this.camera.lookAt(0, 0, 0.55);
    this.models = new Map();   // parts -> TankModel, painted for each window
  }

  draw(game) {
    const shown = game.players.map((p, k) => [p, k]).filter(([p]) => p.desk instanceof Workshop && !p.desk.quiz);
    if (!shown.length) return;
    const r = game.renderer, windows = [];
    for (const [p, k] of shown) {
      const box = document.querySelector(`#desks .gview[data-k="${k}"]`)?.getBoundingClientRect();
      if (box && box.width > 4 && box.height > 4) windows.push([p, box]);
    }
    if (!windows.length) return;
    r.setScissorTest(true);
    for (const [p, box] of windows) {
      const { fit } = p.desk, color = mixOf(fit) || p.own, key = [fit.body, fit.under, fit.engine, fit.gear, fit.gun, fit.extra, fit.repair, fit.aerial, fit.sticker].join();
      if (!this.models.has(key)) {
        if (this.models.size > 12) {
          for (const m of this.models.values()) m.remove();
          this.models.clear();
        }
        this.models.set(key, new TankModel(this.scene, color, 0.95, false, fit));
      }
      for (const [k, m] of this.models) m.root.visible = k === key;
      this.models.get(key).coat(color, fit);
      const a = game.time * 0.7;
      this.models.get(key).pose(0, 0, a, a + Math.sin(game.time * 0.9) * 0.5, { rolled: game.time * 2 });
      const y = innerHeight - box.bottom;
      r.setViewport(box.left, y, box.width, box.height);
      r.setScissor(box.left, y, box.width, box.height);
      this.camera.aspect = box.width / box.height;
      this.camera.updateProjectionMatrix();
      r.render(this.scene, this.camera);
    }
    r.setScissorTest(false);
    r.setViewport(0, 0, innerWidth, innerHeight);
  }
}
