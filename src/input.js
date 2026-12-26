// Input devices, as in Tank Arena: two keyboard halves plus any number of controllers.
// Browsers (including Safari on iPad) present controllers in the W3C "standard gamepad" layout:
// axes 0/1 left stick, 2/3 right stick; buttons 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT,
// 8 BACK, 9 START, 12-15 D-pad up/down/left/right.
// Those are the defaults: what each button does is set in the settings (pads.js).
// Actions: fire, special (bought weapons), cycle (next weapon), a, b, start, back, y, lb, rb, and up/down/left/right
// from the stick or keys (for menus such as the math break). A controller also reports the D-pad on its own
// (dup/ddown/dleft/dright), shoot (a fire button other than A) and `stick` (the left stick alone): with a castle defence panel
// open the tank drives and fires with those while the D-pad and A work the panel.

import { touch } from './touch.js';
import { buttons } from './pads.js';

export const DEADZONE = 0.25;

// The keys can be changed in the settings (settings.js), which writes into KB_MAPS
export const KB_MAPS = {
  kb1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', ccw: 'KeyQ', cw: 'KeyE', fire: 'Space', leave: 'KeyX',
         special: 'KeyF', cycle: 'KeyR', rename: 'KeyC' },
  kb2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ccw: 'Comma', cw: 'Period',
         fire: 'ControlRight', leave: 'Delete', special: 'Slash', cycle: 'ShiftRight', rename: 'End' },
};
export const KB_DEFAULTS = JSON.parse(JSON.stringify(KB_MAPS));

const KEY_NAMES = { Space: 'preslednica', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ControlRight: 'desni Ctrl',
  ControlLeft: 'levi Ctrl', ShiftRight: 'desni Shift', ShiftLeft: 'levi Shift', AltRight: 'desni Alt', AltLeft: 'levi Alt', Comma: ',',
  Period: '.', Slash: '/', Semicolon: 'Č', Quote: 'Ć', BracketLeft: 'Š', BracketRight: 'Đ', Backslash: 'Ž', Minus: '\'', Equal: '+', Backquote: '¸',
  Delete: 'Delete', End: 'End', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num ,' };
const LETTERS = {};   // as printed on this keyboard, once the browser tells (Chrome); Y and Z swap on Slovenian ones
navigator.keyboard?.getLayoutMap?.().then(m => m.forEach((v, k) => { LETTERS[k] = v.toUpperCase(); }), () => {});
export const keyName = c => (c?.startsWith('Key') ? LETTERS[c] || c.slice(3) : KEY_NAMES[c] || (c || '').replace('Digit', '').replace('Numpad', 'Num '));

const KB_LABELS = { kb1: 'Tipkovnica WASD', kb2: 'Tipkovnica puščice' };
const SONY = /playstation|dualshock|dualsense|054c|wireless controller/i;

const keys = new Set();
addEventListener('keydown', e => {
  keys.add(e.code);
  // (left Ctrl + R still reloads; the right Ctrl fires, so with it a mapped key is just a key)
  const mapped = !e.metaKey && !(e.ctrlKey && keys.has('ControlLeft')) && Object.values(KB_MAPS).some(m => Object.values(m).includes(e.code));
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Slash' || mapped) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// A controller without the standard layout (g.mapping !== 'standard', e.g. a Shanwan PS3 clone) may report its D-pad
// as axes instead of buttons 12-15: either one hat axis (-1 up, then clockwise in steps of 2/7, 9/7 at rest), or the
// last two axes giving -1, 0 or 1 each. Each pad learns which from what it sees: a hat at rest, or a pair that only
// ever reads whole numbers (a trigger read part way rules its axis out).
const HAT_REST = 9 / 7;
function hatDirs(v) {
  if (Math.abs(v) > 1.05) return [0, 0];
  const k = Math.round((v + 1) * 3.5) % 8;   // 0 up, 1 up-right, 2 right ... 7 up-left
  return [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][k];
}

// Controllers that number their buttons their own way: for each standard button (by number, see above) the one to read.
// A Shanwan in its Android mode (USB 2563:0526) counts two buttons it doesn't have (C, Z) in between, so without this its
// Start would be R3 and its RT Start. Its triggers are also axes 5 and 4, its D-pad the last two axes (axisDpad).
const LAYOUTS = [
  { match: /2563.*0526|shanwan android/i, label: 'Shanwan', lt: 5, rt: 4,
    buttons: { 0: 0, 1: 1, 2: 3, 3: 4, 4: 6, 5: 7, 6: 8, 7: 9, 8: 10, 9: 11, 10: 13, 11: 14 } },
];

function deadzone(x, y) {
  const m = Math.hypot(x, y);
  if (m < DEADZONE) return [0, 0];
  const s = Math.min(1, (m - DEADZONE) / (1 - DEADZONE)) / m;
  return [x * s, y * s];
}

export class Pad {
  constructor(id, kind, index = -1, name = '') {
    this.id = id;
    this.kind = kind;     // 'kb1' | 'kb2' | 'pad' | 'touch'
    this.index = index;   // gamepad index
    this.ps = SONY.test(name);
    this.layout = LAYOUTS.find(l => l.match.test(name)) || null;   // only for a browser that doesn't know the controller either
    this.label = kind === 'pad' ? (this.layout?.label || (this.ps ? 'PlayStation' : 'Kontroler')) : kind === 'touch' ? 'Dotik' : KB_LABELS[kind];
    this.move = [0, 0];   // y down, as in Tank Arena; the game flips it
    this.stick = [0, 0];  // the left stick alone (a controller)
    this.aim = null;      // turret target angle from the right stick (screen space, y down)
    this.turretRot = 0;   // keyboard turret rotation, -1..1
    this.held = new Set();
    this.pressed = new Set();
    this.connected = true;
    this.hat = -1;        // a non-standard controller's hat axis, once seen at rest
    this.pairBad = false; // its last two axes aren't a D-pad after all
    this.pairSeen = false;
    this.down = new Set(); // buttons down, by standard number
    this.mute = false;    // a button was just given in the settings: nothing counts until all are up
  }

  // a non-standard controller's D-pad from its axes: [x, y], each -1, 0 or 1
  axisDpad(g) {
    const n = g.axes.length;
    for (let i = 4; i < n && this.hat < 0; i++) if (Math.abs(g.axes[i] - HAT_REST) < 0.01) this.hat = i;
    if (this.hat >= 0) return hatDirs(g.axes[this.hat]);
    if (n < 6 || this.pairBad) return [0, 0];
    const x = g.axes[n - 2], y = g.axes[n - 1], whole = v => Math.abs(v - Math.round(v)) < 0.01;
    if (!whole(x) || !whole(y)) {
      this.pairBad = true;
      return [0, 0];
    }
    if (x === 0 && y === 0) this.pairSeen = true;   // at rest at some point: not a trigger held down
    return this.pairSeen ? [Math.round(x), Math.round(y)] : [0, 0];
  }

  poll(gamepads) {
    const held = new Set();
    let mx = 0, my = 0, rot = 0, aim = null;
    if (this.kind === 'pad') {
      const g = gamepads[this.index];
      if (!g || !g.connected) {
        this.connected = false;
        this.move = this.stick = [0, 0];
        this.held = new Set();
        this.pressed = new Set();
        return;
      }
      this.connected = true;
      const own = g.mapping !== 'standard' ? this.layout : null;
      const ax = i => g.axes[i] || 0;
      const raw = i => (g.buttons[i] ? g.buttons[i].value > 0.35 || g.buttons[i].pressed : false);
      const b = i => (own ? raw(own.buttons[i]) || (i === 6 && ax(own.lt) > 0.35) || (i === 7 && ax(own.rt) > 0.35) : raw(i));
      const down = new Set();
      for (let i = 0; i < Math.max(g.buttons.length, 12); i++) if (b(i)) down.add(i);
      const fresh = [...down].filter(i => !this.down.has(i));
      this.down = down;
      if (!down.size) this.mute = false;
      if (buttons.waiting) {
        this.mute = down.size > 0;
        if (fresh.length) buttons.press(fresh[0]);
      }
      if (buttons.waiting || this.mute) {
        this.move = this.stick = [0, 0];
        this.aim = null;
        this.held = new Set();
        this.pressed = new Set();
        return;
      }
      mx = ax(0); my = ax(1);
      this.stick = deadzone(mx, my);
      let dx = b(15) - b(14), dy = b(13) - b(12);
      if (g.mapping !== 'standard' && !dx && !dy) [dx, dy] = this.axisDpad(g);
      if (dy < 0) held.add('dup');
      if (dy > 0) held.add('ddown');
      if (dx < 0) held.add('dleft');
      if (dx > 0) held.add('dright');
      if (dx || dy) { mx = dx; my = dy; }
      const rx = ax(2), ry = ax(3);
      if (Math.hypot(rx, ry) > 0.5) aim = Math.atan2(ry, rx);
      for (const id of buttons.read(down)) held.add(id);
    } else if (this.kind === 'touch') {   // touch.js; menus and questions are tapped directly, so no up/down/left/right
      const t = touch.take();
      if (t) {
        [mx, my] = t.drive;
        if (Math.hypot(...t.aim) > 0.35) aim = Math.atan2(t.aim[1], t.aim[0]);
        for (const h of [...t.held, ...t.taps]) held.add(h);
        if (t.fire) held.add('fire');
        if (held.has('fire') && !this.joined) held.add('a');
      }
      this.move = deadzone(mx, my);
      this.aim = aim;
      this.pressed = new Set([...held].filter(h => !this.held.has(h) || t?.taps.has(h)));
      this.held = held;
      return;
    } else {
      const k = KB_MAPS[this.kind], on = c => (keys.has(c) ? 1 : 0);
      mx = on(k.right) - on(k.left);
      my = on(k.down) - on(k.up);
      rot = on(k.cw) - on(k.ccw);
      if (on(k.fire)) { held.add('fire'); held.add('a'); }
      if (on(k.leave)) held.add('b');
      if (on(k.special)) held.add('special');
      if (on(k.cycle)) held.add('cycle');
      if (on(k.rename)) held.add('rename');
      if (on('Enter')) held.add('start');
    }
    if (my < -0.5) held.add('up');
    if (my > 0.5) held.add('down');
    if (mx < -0.5) held.add('left');
    if (mx > 0.5) held.add('right');
    this.move = deadzone(mx, my);
    this.aim = aim;
    this.turretRot = rot;
    this.pressed = new Set([...held].filter(h => !this.held.has(h)));
    this.held = held;
  }

  rumble(strong, weak, ms) {
    if (this.kind !== 'pad') return;
    const g = navigator.getGamepads?.()[this.index];
    g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })
      .catch(() => {});
  }
}

export class Input {
  constructor() {
    this.pads = new Map([['kb1', new Pad('kb1', 'kb1')], ['kb2', new Pad('kb2', 'kb2')], ['touch', new Pad('touch', 'touch')]]);
    // the Gamepad API only exists in secure contexts (https or localhost)
    this.gamepadsAvailable = typeof navigator.getGamepads === 'function';
  }

  poll() {
    const gps = this.gamepadsAvailable ? navigator.getGamepads() : [];
    for (const g of gps) {
      if (g && !this.pads.has('pad' + g.index)) {
        this.pads.set('pad' + g.index, new Pad('pad' + g.index, 'pad', g.index, g.id));
      }
    }
    for (const pad of this.pads.values()) pad.poll(gps);
    const here = [...this.pads.values()].filter(p => p.kind === 'pad' && p.connected);
    buttons.sony = here.length > 0 && here.every(p => p.ps);   // how texts name the buttons
  }

  padCount() {
    return [...this.pads.values()].filter(p => p.kind === 'pad' && p.connected).length;
  }
}
