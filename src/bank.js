// Coins and bought items per player name, kept in the browser (localStorage) so they last between visits.
// Also what each person's tank is fitted with and which parts they own (parts.js; bought at the mechanic, workshop.js).
// Started with run.sh, the same is kept in data/bank.json, so every browser on the computer has it (`link`).
// Earned in the math break every 8 minutes (quiz.js), spent in its shop, used with the special button (weapons.js).

import { cleanFit, partOf } from './parts.js';

const KEY = 'tromostovje.bank';
const PUSH_DELAY = 400;   // ms after a change before it goes to the server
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
  // won with achievements, never sold (weapons.js: Weapons.count says who has them)
  letalo:  { label: 'LETALO',       desc: '15 s letenja, 3 bombe in strojnici', won: true },
  teleport: { label: 'TELEPORT',    desc: 'drži za domet, spusti za skok', won: true },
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

  // name: whose things changed
  save(name = null) {
    if (name != null) this.person(name).t = Date.now();
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch (e) { /* full or blocked */ }
    if (!this.linked || name == null) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.push(), PUSH_DELAY);
  }

  // the copy the dev server keeps (tools/server.py); without the server only the browser's
  async link() {
    this.linked = await this.pull();
    if (this.linked) this.push();
    if (this.linked) globalThis.addEventListener?.('focus', () => this.pull());   // played in another browser meanwhile
  }

  async pull() {
    try {
      const r = await fetch('api/bank');
      if (!r.ok) return false;
      this.merge((await r.json()).people);
      return true;
    } catch (e) {
      return false;
    }
  }

  // first what another browser may have saved meanwhile, then all of it back
  async push() {
    if (!await this.pull()) return;
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch (e) { /* full or blocked */ }
    fetch('api/bank', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ version: 1, people: this.data.people }) }).catch(() => {});
  }

  // another copy of everyone's things taken in: parts from both, the rest from the one saved later; one without a time
  // is from before there were any: then the higher numbers, so nobody loses coins
  merge(people) {
    for (const [name, o] of Object.entries(people || {})) {
      if (!o || typeof o !== 'object') continue;
      const p = this.person(name), mine = { ...p }, both = (a, b) => [...new Set([...(a || []), ...(b || [])])], owned = both(p.owned, o.owned);
      // the achievements (achievements.js): whatever either copy has reached
      const won = both(p.won, o.won), tally = { ...p.tally }, seen = { ...p.seen };
      for (const [k, n] of Object.entries(o.tally || {})) tally[k] = Math.max(tally[k] || 0, n);
      for (const [k, list] of Object.entries(o.seen || {})) seen[k] = both(seen[k], list);
      if (p.t && o.t) {
        if (o.t > p.t) Object.assign(p, o);
      } else {
        const items = { ...p.items };
        for (const [k, n] of Object.entries(o.items || {})) items[k] = Math.max(items[k] || 0, n);
        Object.assign(p, o.t ? o : mine, { items, coins: Math.max(p.coins || 0, o.coins || 0), t: p.t || o.t });
        if (!p.t) delete p.t;
      }
      if (owned.length) p.owned = owned;
      if (won.length) p.won = won;
      if (Object.keys(tally).length) p.tally = tally;
      if (Object.keys(seen).length) p.seen = seen;
    }
  }

  person(name) {
    const p = this.data.people[name] || (this.data.people[name] = { coins: 0, mistakes: 0, items: {} });
    p.items = p.items || {};
    return p;
  }

  coins(name) { return this.person(name).coins; }
  count(name, key) { return this.person(name).items[key] || 0; }
  owned(name) { return ITEM_KEYS.filter(k => this.count(name, k) > 0); }

  // told of right and wrong answers, and of what is bought: 'item' or 'part' (Game: the achievements)
  onAnswer() {}
  onBuy() {}

  correct(name) {
    this.person(name).coins += COINS_PER_ANSWER;
    this.save(name);
    this.onAnswer(name, true);
  }

  // coins for something other than an answer
  earn(name, n) {
    this.person(name).coins += n;
    this.save(name);
  }

  // n of an item, found rather than bought (loot boxes)
  give(name, key, n) {
    const p = this.person(name);
    p.items[key] = (p.items[key] || 0) + n;
    this.save(name);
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
    this.save(name);
    this.onAnswer(name, false);
    return paid;
  }

  buy(name, key) {
    const p = this.person(name), item = ITEMS[key];
    if (!item || p.coins < item.price) return false;
    p.coins -= item.price;
    p.items[key] = (p.items[key] || 0) + item.count;
    this.save(name);
    this.onBuy(name, 'item');
    return true;
  }

  // what this person's tank is fitted with, and whether they own a part (the standard ones everyone does)
  fitOf(name) { return cleanFit(this.person(name).fit); }
  owns(name, slot, id) { return id === 'std' || !!this.person(name).owned?.includes(`${slot}:${id}`); }

  // fit a part, buying it first if need be; returns 'fitted', 'bought' or how many coins are missing
  // (mix: the colour from the mixer)
  fitPart(name, slot, id, mix = null) {
    const p = this.person(name), part = partOf(slot, id), owned = this.owns(name, slot, id);
    if (!owned) {
      if (part.award) return Infinity;   // can only be won
      if (p.coins < part.price) return part.price - p.coins;
      p.coins -= part.price;
      p.owned = [...(p.owned || []), `${slot}:${id}`];
    }
    p.fit = { ...this.fitOf(name), [slot]: id, ...(mix ? { mix: [...mix] } : {}) };
    this.save(name);
    if (!owned) this.onBuy(name, 'part');
    return owned ? 'fitted' : 'bought';
  }

  // a part won (achievements.js): theirs for good
  award(name, slot, id) {
    const p = this.person(name);
    p.owned = [...new Set([...(p.owned || []), `${slot}:${id}`])];
    this.save(name);
  }

  // use one of an item; false when there is none
  take(name, key) {
    const p = this.person(name);
    if (!(p.items[key] > 0)) return false;
    p.items[key]--;
    this.save(name);
    return true;
  }

  // the name a controller or keyboard half played as last time
  padName(padId) { return this.data.pads[padId]; }
  setPadName(padId, name) {
    this.data.pads[padId] = name;
    this.save();
  }
}
