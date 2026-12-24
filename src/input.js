// Input devices, as in Tank Arena: two keyboard halves plus any number of controllers.
// Browsers (including Safari on iPad) present controllers in the W3C "standard gamepad" layout:
// axes 0/1 left stick, 2/3 right stick; buttons 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT,
// 8 BACK, 9 START, 12-15 D-pad up/down/left/right.
// Actions: fire, special (bought weapons), cycle (next weapon), a, b, start, back, y, lb, rb, and up/down/left/right
// from the stick or keys (for menus such as the math break). A controller also reports the D-pad on its own
// (dup/ddown/dleft/dright), shoot (RT or RB, not A) and `stick` (the left stick alone): with a castle defence panel
// open the tank drives and fires with those while the D-pad and A work the panel.

import { touch } from './touch.js';

export const DEADZONE = 0.25;

// V2: the keys can be changed in the settings (settings.js), which writes into KB_MAPS
export const KB_MAPS = {
  kb1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', ccw: 'KeyQ', cw: 'KeyE', fire: 'Space', leave: 'KeyX',
         special: 'KeyF', cycle: 'KeyR' },
  kb2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ccw: 'Comma', cw: 'Period',
         fire: 'ControlRight', leave: 'Delete', special: 'Slash', cycle: 'ShiftRight' },
};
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
      const dx = b(15) - b(14), dy = b(13) - b(12);
      if (b(12)) held.add('dup');
      if (b(13)) held.add('ddown');
      if (b(14)) held.add('dleft');
      if (b(15)) held.add('dright');
      if (b(7) || b(5)) held.add('shoot');
      if (dx || dy) { mx = dx; my = dy; }
      const rx = ax(2), ry = ax(3);
      if (Math.hypot(rx, ry) > 0.5) aim = Math.atan2(ry, rx);
      if (b(7) || b(5) || b(0)) held.add('fire');
      if (b(0)) held.add('a');
      if (b(1)) held.add('b');
      if (b(9)) held.add('start');
      if (b(8)) held.add('back');
      if (b(3)) held.add('y');
      if (b(4)) { held.add('lb'); held.add('cycle'); }
      if (b(2) || b(6)) held.add('special');
      if (b(5)) held.add('rb');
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
