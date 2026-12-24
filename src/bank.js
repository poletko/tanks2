// Coins and bought items per player name, kept in the browser (localStorage) so they last between visits.
// Earned in the math break every 8 minutes (quiz.js), spent in its shop, used with the special button (weapons.js).

const KEY = 'tromostovje.bank';
export const COINS_PER_ANSWER = 3;
export const MISTAKES_PER_COIN = 3;   // every third wrong try costs a coin

// What the shop sells: price in coins, and how many uses one purchase gives.
// Weapons are fired with the special button; power-ups (as in race boxes) take effect when used.
export const ITEMS = {
  raketa:  { label: 'RAKETA',       price: 4, count: 3, desc: 'hitra, eksplodira' },
  mina:    { label: 'MINA',         price: 3, count: 3, desc: 'za sabo, poči v 10 s' },
  minomet: { label: 'MINOMET',      price: 5, count: 3, desc: 'drži za domet, čez hiše' },
  tesla:   { label: 'TESLA',        price: 5, count: 2, desc: 'strela skače naprej' },
  laser:   { label: 'LASER',        price: 6, count: 2, desc: 'žarek skozi vse' },
  plamen:  { label: 'PLAMENOMET',   price: 5, count: 2, desc: 'ogenj 2,5 s, obračaj cev' },
  turbo:   { label: 'TURBO',        price: 2, count: 1, desc: 'hitrost za 3 s' },
  shield:  { label: 'ŠČIT',         price: 3, count: 1, desc: '5 s brez škode' },
  triple:  { label: 'TROJNI STREL', price: 2, count: 1, desc: '3 streli po 3' },
  repair:  { label: 'POPRAVILO',    price: 3, count: 1, desc: 'polno zdravje' },
  // castle defence only (traps.js): shown in its shop, usable only there
  top:     { label: 'AVTOMATSKI TOP', price: 6, count: 1, desc: 'sam strelja na pošasti', castle: true },
  strelovod: { label: 'TESLA STOLP', price: 9, count: 1, desc: 'strela skače po pošastih', castle: true },
  ogenj:   { label: 'OGNJENI STOLP', price: 8, count: 1, desc: 'žge vse pošasti okoli', castle: true },
  mozar:   { label: 'MINOMETNI STOLP', price: 10, count: 1, desc: 'granate na gruče pošasti', castle: true },
  led:     { label: 'LEDENI STOLP', price: 7, count: 1, desc: 'upočasni in zebe pošasti', castle: true },
  ledmina: { label: 'LEDENA MINA',  price: 4, count: 2, desc: 'zamrzne pošasti okoli', castle: true },
  past:    { label: 'MEDVEDJA PAST', price: 3, count: 2, desc: 'ujame in drži pošast', castle: true },
  jama:    { label: 'JAMA',         price: 4, count: 1, desc: 'zombiji padejo vanjo', castle: true },
  zica:    { label: 'BODEČA ŽICA',  price: 3, count: 1, desc: 'upočasni in rani', castle: true },
};
export const ITEM_KEYS = Object.keys(ITEMS);

export class Bank {
  constructor(storage) {
    try {
      this.storage = storage === undefined ? window.localStorage : storage;
    } catch (e) {   // storage blocked (private mode): coins last until the page is reloaded
      this.storage = null;
    }
    this.data = { people: {}, pads: {} };
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) || 'null');
      if (saved && saved.people) this.data = { people: saved.people, pads: saved.pads || {} };
    } catch (e) { /* unreadable: start fresh */ }
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch (e) { /* full or blocked */ }
  }

  person(name) {
    const p = this.data.people[name] || (this.data.people[name] = { coins: 0, mistakes: 0, items: {} });
    p.items = p.items || {};
    return p;
  }

  coins(name) { return this.person(name).coins; }
  count(name, key) { return this.person(name).items[key] || 0; }
  owned(name) { return ITEM_KEYS.filter(k => this.count(name, k) > 0); }

  correct(name) {
    this.person(name).coins += COINS_PER_ANSWER;
    this.save();
  }

  // coins for something other than an answer
  earn(name, n) {
    this.person(name).coins += n;
    this.save();
  }

  // n of an item, found rather than bought (loot boxes)
  give(name, key, n) {
    const p = this.person(name);
    p.items[key] = (p.items[key] || 0) + n;
    this.save();
  }

  // a wrong try; returns true when it cost a coin
  mistake(name) {
    const p = this.person(name);
    p.mistakes = (p.mistakes || 0) + 1;
    let paid = false;
    if (p.mistakes >= MISTAKES_PER_COIN) {
      p.mistakes = 0;
      paid = p.coins > 0;
      p.coins = Math.max(0, p.coins - 1);
    }
    this.save();
    return paid;
  }

  buy(name, key) {
    const p = this.person(name), item = ITEMS[key];
    if (!item || p.coins < item.price) return false;
    p.coins -= item.price;
    p.items[key] = (p.items[key] || 0) + item.count;
    this.save();
    return true;
  }

  // use one of an item; false when there is none
  take(name, key) {
    const p = this.person(name);
    if (!(p.items[key] > 0)) return false;
    p.items[key]--;
    this.save();
    return true;
  }

  // the name a controller or keyboard half played as last time
  padName(padId) { return this.data.pads[padId]; }
  setPadName(padId, name) {
    this.data.pads[padId] = name;
    this.save();
  }
}
