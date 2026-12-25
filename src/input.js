// Input devices, as in Tank Arena: two keyboard halves plus any number of controllers.
// Browsers (including Safari on iPad) present controllers in the W3C "standard gamepad" layout:
// axes 0/1 left stick, 2/3 right stick; buttons 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT,
// 8 BACK, 9 START, 12-15 D-pad up/down/left/right.
// V4.1: what each button does is set in the settings (pads.js); the numbers above are the defaults.
// Actions: fire, special (bought weapons), cycle (next weapon), a, b, start, back, y, lb, rb, and up/down/left/right
// from the stick or keys (for menus such as the math break). A controller also reports the D-pad on its own
// (dup/ddown/dleft/dright), shoot (RT or RB, not A) and `stick` (the left stick alone): with a castle defence panel
// open the tank drives and fires with those while the D-pad and A work the panel.

import { touch } from './touch.js';
import './pads.js';

export const DEADZONE = 0.25;

// V2: the keys can be changed in the settings (settings.js), which writes into KB_MAPS
export const KB_MAPS = {
  kb1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', ccw: 'KeyQ', cw: 'KeyE', fire: 'Space', leave: 'KeyX',
         special: 'KeyF', cycle: 'KeyR' },
  kb2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ccw: 'Comma', cw: 'Period',
         fire: 'ControlRight', leave: 'Delete', special: 'Slash', cycle: 'ShiftRight' },
  all: { prev: 'KeyO', next: 'KeyP', map: 'KeyK' },   // V4.1: for everybody: another track or route
};

padKeys.setup({
  store: 'tromostovje.v4.pad',
  actions: [['fire', 'Strel', [7, 5, 0]], ['special', 'Orožje', [2, 6]], ['cycle', 'Naslednje orožje', [4]], ['a', 'Pridruži se, potrdi', [0]], ['b', 'Izstop, zapri', [1]],
            ['lb', 'Prejšnja pot ali proga', [4]], ['rb', 'Naslednja pot ali proga', [5]], ['start', 'Začni, prekini', [9]], ['y', 'Drug način igre', [3]], ['map', 'Ljubljana / Želiv (pred igro)', [10]], ['back', 'Vprašanja in trgovina', [8]]],
  play: ['fire', 'special', 'cycle'], beside: ['a', 'lb', 'rb', 'map'], dpad: ['D-križ vozi tank', true],
});
export const KB_DEFAULTS = JSON.parse(JSON.stringify(KB_MAPS));

const KEY_NAMES = { Space: 'preslednica', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ControlRight: 'desni Ctrl',
  ControlLeft: 'levi Ctrl', ShiftRight: 'desni Shift', ShiftLeft: 'levi Shift', AltRight: 'desni Alt', AltLeft: 'levi Alt', Comma: ',',
  Period: '.', Slash: '/', Semicolon: 'Č', Quote: 'Ć', BracketLeft: 'Š', BracketRight: 'Đ', Backslash: 'Ž', Minus: '\'', Equal: '+', Backquote: '¸',
  Delete: 'Delete', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num ,' };
const LETTERS = {};   // as printed on this keyboard, once the browser tells (Chrome); Y and Z swap on Slovenian ones
navigator.keyboard?.getLayoutMap?.().then(m => m.forEach((v, k) => { LETTERS[k] = v.toUpperCase(); }), () => {});
export const keyName = c => (c?.startsWith('Key') ? LETTERS[c] || c.slice(3) : KEY_NAMES[c] || (c || '').replace('Digit', '').replace('Numpad', 'Num '));

const KB_LABELS = { kb1: 'Tipkovnica WASD', kb2: 'Tipkovnica puščice' };
const SONY = /playstation|dualshock|dualsense|054c|wireless controller/i;

const keys = new Set();
addEventListener('keydown', e => {
  keys.add(e.code);
  const mapped = !e.metaKey && Object.values(KB_MAPS).some(m => Object.values(m).includes(e.code));
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Slash' || mapped) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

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
    this.label = kind === 'pad' ? (this.ps ? 'PlayStation' : 'Kontroler') : kind === 'touch' ? 'Dotik' : KB_LABELS[kind];
    this.move = [0, 0];   // y down, as in Tank Arena; the game flips it
    this.stick = [0, 0];  // the left stick alone (a controller)
    this.aim = null;      // turret target angle from the right stick (screen space, y down)
    this.turretRot = 0;   // keyboard turret rotation, -1..1
    this.held = new Set();
    this.pressed = new Set();
    this.connected = true;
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
      const b = i => (g.buttons[i] ? g.buttons[i].value > 0.35 || g.buttons[i].pressed : false);
      const ax = i => g.axes[i] || 0;
      mx = ax(0); my = ax(1);
      this.stick = deadzone(mx, my);
      const set = padKeys.read(g), quiet = padKeys.quiet, dx = quiet ? 0 : b(15) - b(14), dy = quiet ? 0 : b(13) - b(12);
      if (dy < 0) held.add('dup');
      if (dy > 0) held.add('ddown');
      if (dx < 0) held.add('dleft');
      if (dx > 0) held.add('dright');
      // fire, but not with the button that also confirms: that one works an open panel
      if (!quiet && padKeys.buttons.fire.some(i => b(i) && !padKeys.buttons.a.includes(i))) held.add('shoot');
      if (padKeys.dpad && (dx || dy)) { mx = dx; my = dy; }
      const rx = ax(2), ry = ax(3);
      if (Math.hypot(rx, ry) > 0.5) aim = Math.atan2(ry, rx);
      for (const id of set) held.add(id);
      if (set.has('fire') && !padKeys.buttons.a.length) held.add('a');   // no button to join and confirm with: fire does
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
      if (on('Enter')) held.add('start');
    }
    if (this.kind === 'pad' && !padKeys.dpad) {   // not for driving, but still for answers and the shop
      if (held.has('dup')) held.add('up');
      if (held.has('ddown')) held.add('down');
      if (held.has('dleft')) held.add('left');
      if (held.has('dright')) held.add('right');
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
  }

  padCount() {
    return [...this.pads.values()].filter(p => p.kind === 'pad' && p.connected).length;
  }
}
