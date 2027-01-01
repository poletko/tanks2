// One player's menu at a counter of the weapon shop (armoury.js), in the place of the mechanic's (workshop.js, whose questions, buttons and
// drawing it shares): left / right leaf through the weapons, A buys, up / down go to the question for coins and back. On a keyboard 1-9 and 0
// pick a weapon and, pressed again, buy it; Enter buys too, Backspace goes to the question.
import { COINS_PER_ANSWER, ITEMS, ITEM_KEYS } from './bank.js';
import { iconURL } from './icons.js';
import { itemFor } from './lang.js';
import { Workshop } from './workshop.js';
import { sound } from './audio.js';

export const WARES = ITEM_KEYS.filter(k => !ITEMS[k].castle && !ITEMS[k].won);

export class Counter extends Workshop {
  constructor(game, player) {
    super(game, player);
    this.at = 0;            // the weapon looked at
  }

  get title() { return 'OROŽJE'; }
  get slot() { return this.row ? null : WARES; }   // null: on the question

  move() {
    this.row = this.row ? 0 : 1;
    this.msg = null;
    sound.tick();
  }

  leaf(d) {
    if (this.row) return;
    this.at = (this.at + d + WARES.length) % WARES.length;
    this.msg = null;
    sound.tick();
  }

  choose() {
    if (this.row) return super.choose();
    const key = WARES[this.at], { bank } = this.game, it = ITEMS[key];
    if (bank.buy(this.name, key)) {
      this.msg = [`Kupljeno: ${itemFor(this.name, key, it).label}`, '#ffd23a'];
      sound.buy();
    } else {
      this.msg = [`Manjka še ${it.price - bank.coins(this.name)} 🪙. Reši vprašanje!`, '#ff7a5a'];
      sound.bad();
    }
  }

  pick(k) {
    if (k === 'enter') this.choose();
    else if (k === 'backspace') this.move();
    else {
      const i = (k + 9) % 10;
      if (i >= WARES.length) return;
      if (!this.row && i === this.at) return this.choose();
      this.row = 0;
      this.leaf(i - this.at);
    }
  }

  tap(what) {
    const [act, n] = what.split(' ');
    if (act === 'ware' && !this.quiz) { this.row = 0; this.leaf(+n - this.at); }
    else super.tap(what);
  }

  body(keyboard, finger) {
    const { bank } = this.game, name = this.name, key = WARES[this.at], it = itemFor(name, key, ITEMS[key]), have = bank.count(name, key), coins = bank.coins(name);
    const ask = `<div class="gask${this.row ? ' sel' : ''}" data-g="row 1">${keyboard ? '⌫ ' : ''}Vprašanje <b>+${COINS_PER_ANSWER} 🪙</b></div>`;
    const list = `<div class="gwares">${WARES.map((k, i) => `<i class="${i === this.at ? 'on' : ''}" data-g="ware ${i}"><img src="${iconURL(k)}" alt="">${keyboard ? `<u>${(i + 1) % 10}</u>` : ''}</i>`).join('')}</div>`;
    return `<div class="gware"><img src="${iconURL(key)}" alt=""></div><div class="gbody">${list}` +
      `<div class="gpick${this.row ? '' : ' sel'}"><s data-g="leaf -1">◀</s><b>${it.label}</b><s data-g="leaf 1">▶</s></div>` +
      `<div class="gabout"><div><strong class="${coins < it.price ? 'cant' : ''}">${it.price} 🪙</strong> za ${it.count}×${have ? ` · imaš ${have}` : ''}</div><div>${it.desc}</div></div>${this.note()}${ask}</div>`;
  }
}
