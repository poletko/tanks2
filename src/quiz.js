// The break every 8 minutes of play (Game.checkQuiz), as in Tank Arena (../game): every player answers questions of their own.
// settings.subject picks what is asked: 'math' on two digit wheels (2nd grade: adding and subtracting within 30, and word
// problems) or 'druzba', social studies from the 5th grade textbook (druzba.js) as a choice of three. A right answer earns
// COINS_PER_ANSWER coins, every MISTAKES_PER_COIN wrong tries cost one. After QUIZ_QUESTIONS right answers the
// shop below the question opens: buy items, answer another question for more coins, or finish.
import { fill } from './keytext.js';
import { ITEMS, ITEM_KEYS, COINS_PER_ANSWER } from './bank.js';
import { DRUZBA } from './druzba.js';
import { iconURL } from './icons.js';
import { settings } from './settings.js';

// V2: the subject is chosen in the settings, 'math' or 'druzba'
const SUBJECTS = {
  math: { title: 'MATEMATIČNI ODMOR', one: 'Račun', extraHead: 'Dodatni račun', more: 'ŠE EN RAČUN', shopNote: 'pravilnih računih', extra: 'še en račun' },
  druzba: { title: 'ODMOR ZA DRUŽBO', one: 'Vprašanje', extraHead: 'Dodatno vprašanje', more: 'ŠE ENO VPRAŠANJE', shopNote: 'pravilnih odgovorih', extra: 'še eno vprašanje' },
};
const subject = () => SUBJECTS[settings.subject];

export const QUIZ_QUESTIONS = 3;
const quizTries = s => (s.options ? 2 : 3);   // wrong tries before the solution is shown and a new question asked
export const QUIZ_DIGITS = 2;
export const QUIZ_MAX = 30;
const SOLVED_PAUSE = 1.2;        // seconds the "right" message shows before the next question
const SHOP_COLS = 3;

const r = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];

// things to count, in the accusative: (1, 2, 3-4, 5+); the 5+ form is also the genitive plural ("koliko bonbonov")
const NOUNS = [
  ['bonbon', 'bonbona', 'bonbone', 'bonbonov'],
  ['frnikolo', 'frnikoli', 'frnikole', 'frnikol'],
  ['jabolko', 'jabolki', 'jabolka', 'jabolk'],
  ['nalepko', 'nalepki', 'nalepke', 'nalepk'],
  ['kamenček', 'kamenčka', 'kamenčke', 'kamenčkov'],
  ['sličico', 'sličici', 'sličice', 'sličic'],
  ['piškot', 'piškota', 'piškote', 'piškotov'],
  ['balon', 'balona', 'balone', 'balonov'],
  ['barvico', 'barvici', 'barvice', 'barvic'],
  ['lešnik', 'lešnika', 'lešnike', 'lešnikov'],
  ['školjko', 'školjki', 'školjke', 'školjk'],
  ['kostanj', 'kostanja', 'kostanje', 'kostanjev'],
];
const NAMES = [['Ana', 'f'], ['Maja', 'f'], ['Lara', 'f'], ['Zala', 'f'], ['Nika', 'f'], ['Neža', 'f'],
               ['Luka', 'm'], ['Jan', 'm'], ['Tim', 'm'], ['Nik', 'm'], ['Mark', 'm'], ['Jaka', 'm']];
const YEARS = ['leto', 'leti', 'leta', 'let'];
const PAGES = ['stran', 'strani', 'strani', 'strani'];
const MINUTES = ['minuto', 'minuti', 'minute', 'minut'];

// "n things" with the Slovenian dual and plural: 1 bonbon, 2 bonbona, 3 bonbone, 5 bonbonov
export function count(n, forms) {
  const k = n % 100;
  return `${n} ${k === 1 ? forms[0] : k === 2 ? forms[1] : k === 3 || k === 4 ? forms[2] : forms[3]}`;
}

// a 2nd grade question, adding or subtracting within QUIZ_MAX: { text, answer, unit }
export function makeQuestion() {
  const q = (text, answer, unit = '') => ({ text, answer, unit });
  const kind = pick(['add', 'add', 'sub', 'sub', 'missing', 'three', 'word', 'word', 'word', 'word']);
  if (kind === 'add') {
    const a = r(2, QUIZ_MAX - 2), b = r(1, QUIZ_MAX - a);
    return q(`${a} + ${b} = ?`, a + b);
  }
  if (kind === 'sub') {
    const a = r(3, QUIZ_MAX), b = r(1, a - 1);
    return q(`${a} − ${b} = ?`, a - b);
  }
  if (kind === 'three') {
    const a = r(1, 12), b = r(1, 10), c = r(1, Math.min(10, QUIZ_MAX - a - b));
    return pick([q(`${a} + ${b} + ${c} = ?`, a + b + c), q(`${a + b + c} − ${b} − ${c} = ?`, a)]);
  }
  if (kind === 'missing') {
    const c = r(5, QUIZ_MAX), a = r(1, c - 1);
    return pick([q(`${a} + ? = ${c}`, c - a), q(`? + ${a} = ${c}`, c - a),
                 q(`${c} − ? = ${a}`, c - a), q(`? − ${a} = ${c - a}`, c)]);
  }
  return wordProblem(q);
}

// the social studies questions in a shuffled deck shared by all players, so no one sees a question twice
// before the deck has gone round and players at the same break get different ones
let deck = [];
const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// a choice question: { text, options, answer: index of the right option, unit }
export function makeChoice() {
  if (!deck.length) deck = shuffle([...DRUZBA]);
  const [text, right, ...wrong] = deck.pop(), options = shuffle([right, ...wrong]);
  return { text, options, answer: options.indexOf(right), unit: '' };
}

function wordProblem(q) {
  const i = r(0, NAMES.length - 1);
  const [A, ga] = NAMES[i], [B] = NAMES[(i + r(1, NAMES.length - 1)) % NAMES.length];
  const obj = pick(NOUNS), many = obj[3], f = ga === 'f';
  const a = r(4, QUIZ_MAX - 3), b = r(2, QUIZ_MAX - a), s = r(2, a - 1);   // a + b <= 30, a - s >= 1
  const imel = f ? 'imela' : 'imel', ji = f ? 'ji' : 'mu', star = f ? 'stara' : 'star', la = f ? 'a' : '';
  return pick([
    q(`${A} ima ${count(a, obj)}. Dobi jih še ${b}. Koliko ${many} ima zdaj?`, a + b),
    q(`${A} ima ${count(a, obj)}, ${B} pa ${count(b, obj)}. Koliko ${many} imata skupaj?`, a + b),
    q(`${A} najprej najde ${count(a, obj)}, potem pa še ${count(b, obj)}. Koliko ${many} najde vsega skupaj?`, a + b),
    q(`${A} ima ${count(a, obj)}. Podari jih ${s}. Koliko ${many} ${ji} ostane?`, a - s),
    q(`${A} ima ${count(a, obj)}. Izgubi jih ${s}. Koliko ${many} ima še?`, a - s),
    q(`${A} ima ${count(a, obj)}, ${B} pa ${count(s, obj)}. Koliko ${many} ima ${A} več kot ${B}?`, a - s),
    q(`${A} ima ${count(s, obj)}. Koliko ${many} ${ji} manjka, da jih bo ${imel} ${a}?`, a - s),
    q(`${A} ima ${a} €. Kupi igračo za ${s} €. Koliko evrov ima še?`, a - s, '€'),
    q(`${A} ima ${a} €, ${B} pa ${b} €. Koliko evrov imata skupaj?`, a + b, '€'),
    q(`Knjiga ima ${count(a + b, PAGES)}. ${A} je prebral${la} že ${count(a, PAGES)}. Koliko strani mora še prebrati?`, b),
    q(`${A} je ${star} ${count(a, YEARS)}. Koliko let bo ${star} čez ${count(b, YEARS)}?`, a + b),
    q(`${A} je ${star} ${count(a, YEARS)}. Koliko let je bil${la} ${star} pred ${s} ${s === 2 ? 'letoma' : 'leti'}?`, a - s),
    q(`${A} se igra ${count(a, MINUTES)}, ${B} pa ${count(b, MINUTES)}. Koliko minut se igrata skupaj?`, a + b, 'min'),
    q(`Mislim si število. Če mu prištejem ${b}, dobim ${a + b}. Katero število si mislim?`, a),
    q(`Mislim si število. Če od njega odštejem ${s}, dobim ${a - s}. Katero število si mislim?`, a),
  ]);
}

// the shop's tiles: every item, then "another question" and "done"; castle defence's traps first in its own shop
export const SHOP = [...ITEM_KEYS.filter(k => !ITEMS[k].castle), 'more', 'done'];
// (the first ten can be bought from the keyboard with 1-9 and 0)
export const CASTLE_SHOP = [...ITEM_KEYS.filter(k => ITEMS[k].castle), 'mina', 'raketa', 'repair', 'shield', 'minomet',
  ...SHOP.filter(k => !['mina', 'raketa', 'repair', 'shield', 'minomet'].includes(k))];

// One player's card: their own questions, digit wheels, tries, then the shop.
class Slot {
  constructor(player, shop = SHOP) {
    this.player = player;
    this.shop = shop;     // the tiles of its shop
    this.done = 0;        // right answers this break
    this.mode = 'question';   // 'question' | 'shop' | 'finished'
    this.msg = null;      // [text, css colour]
    this.tile = 0;        // selected shop tile
    this.newQuestion();
  }

  newQuestion() {
    this.options = null;  // choice questions: the options; math: digit wheels
    Object.assign(this, settings.subject === 'math' ? makeQuestion() : makeChoice());
    this.digits = Array(QUIZ_DIGITS).fill(0);
    this.cursor = QUIZ_DIGITS - 1;
    this.pick = 0;        // selected option
    this.wrong = [];      // options already tried
    this.tries = 0;
    this.solved = 0;      // counts down after a right answer
  }

  value() { return this.options ? this.pick : +this.digits.join(''); }
  typeDigit(d) {
    if (!this.options) this.digits = [...this.digits.slice(1), d];   // digits shift in from the right
    else if (d >= 1 && d <= this.options.length) this.pick = d - 1;   // keys 1, 2, 3 pick an option
  }
  backspace() { if (!this.options) this.digits = [0, ...this.digits.slice(0, -1)]; }
  // the next option up or down that hasn't been tried wrong
  move(dir) {
    const n = this.options.length;
    for (let k = 1; k < n; k++) {
      const i = (this.pick + dir * k + n) % n;
      if (!this.wrong.includes(i)) return void (this.pick = i);
    }
  }
}

export class Quiz {
  // players: who answers; bank: coins (bank.js); sound: { good, bad, tick, buy }
  // shop: its tiles (SHOP, or CASTLE_SHOP for a castle defence player's own)
  constructor(players, bank, sound = {}, shop = SHOP) {
    this.bank = bank;
    this.sound = sound;
    this.slots = players.map(p => new Slot(p, shop));
  }

  // slots still in play; a player whose controller is gone doesn't hold up the game
  active(padOf) { return this.slots.filter(s => s.mode !== 'finished' && padOf(s.player)); }
  finished(padOf) { return !this.active(padOf).length; }

  update(dt, padOf) {
    for (const s of this.active(padOf)) {
      const pad = padOf(s.player), pr = pad.pressed, kb = pad.kind === 'kb1' || pad.kind === 'kb2';
      if (s.mode === 'shop') {
        this.shopInput(s, pr, kb);
        continue;
      }
      if (s.solved > 0) {
        s.solved -= dt;
        if (s.solved <= 0) {
          s.msg = null;
          if (s.done >= QUIZ_QUESTIONS) s.mode = 'shop';
          else s.newQuestion();
        }
        continue;
      }
      if (s.options) {   // a choice: up / down between the options
        if (pr.has('up')) s.move(-1);
        if (pr.has('down')) s.move(1);
      } else {
        if (pr.has('up')) s.digits[s.cursor] = (s.digits[s.cursor] + 1) % 10;
        if (pr.has('down')) s.digits[s.cursor] = (s.digits[s.cursor] + 9) % 10;
        if (pr.has('left')) s.cursor = Math.max(0, s.cursor - 1);
        if (pr.has('right')) s.cursor = Math.min(QUIZ_DIGITS - 1, s.cursor + 1);
      }
      if (['up', 'down', 'left', 'right'].some(k => pr.has(k))) this.sound.tick?.();
      // Enter on a keyboard goes through submitKeyboard (it is shared by both halves)
      if (pr.has('a') || (!kb && pr.has('start'))) this.submit(s);
      else if (pr.has('b') && s.done >= QUIZ_QUESTIONS) {   // an extra question can be left for the shop
        s.mode = 'shop';
        s.msg = null;
      }
    }
  }

  submit(s) {
    const name = s.player.name;
    if (s.options && s.wrong.includes(s.pick)) return;   // already tried
    if (s.value() === s.answer) {
      s.done++;
      s.solved = SOLVED_PAUSE;
      this.bank.correct(name);
      s.msg = [`${pick(['Pravilno! Bravo!', 'Odlično!', 'Pravilno, kar tako naprej!'])} +${COINS_PER_ANSWER} 🪙`, '#7fe67f'];
      this.sound.good?.();
      return;
    }
    const tries = quizTries(s);
    s.tries++;
    if (s.options) {
      s.wrong.push(s.pick);
      s.move(1);
    }
    const paid = this.bank.mistake(name);
    this.sound.bad?.();
    const cost = paid ? ' −1 🪙' : '';
    if (s.tries >= tries) {
      const right = s.options ? `: ${s.options[s.answer].replace(/\.$/, '')}. Poskusi še to vprašanje.`
        : ` ${s.answer}${s.unit ? ' ' + s.unit : ''}. Poskusi še to nalogo.`;
      s.msg = [`Pravilno je${right}${cost}`, '#ffc85a'];
      s.newQuestion();
    } else {
      const left = tries - s.tries;
      s.msg = [`Ni pravilno. Še ${left} poskus${left === 2 ? 'a' : ''}.${cost}`, '#ff7a5a'];
    }
  }

  // shop tiles sit in rows of SHOP_COLS; the stick moves between them, A buys or picks
  shopInput(s, pr, kb) {
    const n = s.shop.length, col = s.tile % SHOP_COLS;
    let t = s.tile;
    if (pr.has('left') && col > 0) t--;
    if (pr.has('right') && col < SHOP_COLS - 1 && t + 1 < n) t++;
    if (pr.has('up') && t - SHOP_COLS >= 0) t -= SHOP_COLS;
    if (pr.has('down')) t = Math.min(n - 1, t + SHOP_COLS);
    if (t !== s.tile) {
      s.tile = t;
      this.sound.tick?.();
    }
    if (!pr.has('a') && (kb || !pr.has('start'))) return;
    this.choose(s);
  }

  // the selected tile: buy it, another question, or done
  choose(s) {
    const key = s.shop[s.tile];
    if (key === 'done') {
      s.mode = 'finished';
      this.sound.tick?.();
    } else if (key === 'more') {
      s.mode = 'question';
      s.msg = null;
      s.newQuestion();
      this.sound.tick?.();
    } else if (this.bank.buy(s.player.name, key)) {
      s.msg = [`Kupljeno: ${ITEMS[key].label}`, '#ffd23a'];
      this.sound.buy?.();
    } else {
      s.msg = ['Premalo cekinov.', '#ff7a5a'];
      this.sound.bad?.();
    }
  }

  // keyboard typing goes to the first keyboard player answering
  // (a card pausing after a right answer keeps the keyboard: typing then is ignored, not sent to the next player)
  keyboardSlot(padOf) {
    const s = this.active(padOf).find(s => s.mode === 'question' && ['kb1', 'kb2'].includes(padOf(s.player).kind));
    return s && s.solved <= 0 ? s : null;
  }

  typeDigit(d, padOf) { this.keyboardSlot(padOf)?.typeDigit(d); }
  backspace(padOf) { this.keyboardSlot(padOf)?.backspace(); }
  submitKeyboard(padOf) {
    const s = this.keyboardSlot(padOf);
    if (s) this.submit(s);
  }

  // V2: a card tapped or clicked: an answer, a number key, a shop tile. el: what was hit; who: whose card it is
  tap(el, padOf) {
    const s = this.active(padOf).find(s => s.player.padId === el.closest('.qcard')?.dataset.who);
    if (!s || s.solved > 0) return;
    const opt = el.closest('[data-opt]'), key = el.closest('[data-pad]')?.dataset.pad, tile = el.closest('[data-tile]');
    if (s.mode === 'question' && opt && s.options && !s.wrong.includes(+opt.dataset.opt)) {
      s.pick = +opt.dataset.opt;
      this.submit(s);
    } else if (s.mode === 'question' && key && !s.options) {
      if (key === 'OK') this.submit(s);
      else if (key === '⌫') s.backspace();
      else s.typeDigit(+key);
      if (key !== 'OK') this.sound.tick?.();
    } else if (s.mode === 'shop' && tile) {
      s.tile = +tile.dataset.tile;
      this.choose(s);
    }
  }

  // castle defence's panel from the keyboard: in the shop a digit buys that tile (1-9, 0 the tenth), Enter asks
  // another question
  shopKey(s, digit) {
    if (s.mode !== 'shop') return false;
    if (digit == null) {
      s.tile = s.shop.indexOf('more');
    } else {
      const i = digit === 0 ? 9 : digit - 1;
      if (i >= s.shop.length - 2) return true;
      s.tile = i;
    }
    this.choose(s);
    return true;
  }
}

const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// the math break drawn as HTML over the game; rebuilt only when something on it changes
export class QuizView {
  constructor(el) {
    this.el = el;
    this.last = '';
  }

  update(quiz, bank, padOf, now) {
    const html = quiz ? this.render(quiz, bank, padOf, now) : '';
    if (html === this.last) return;
    this.last = html;
    this.el.innerHTML = html;
    this.el.hidden = !quiz;
  }

  render(quiz, bank, padOf, now) {
    const blink = Math.floor(now * 3) % 2 === 0;
    // with 3 or more cards there is no room for the shop under a question: it shows once it opens
    const compact = quiz.slots.length >= 3;
    const cards = quiz.slots.map(s => this.card(s, compact, bank, padOf, blink)).join('');
    const help = settings.subject === 'math'
      ? 'Gor / dol: števka · levo / desno: mesto · <b>{yes}</b>: potrdi · v trgovini <b>{yes}</b>: kupi · tipkovnica: številke, Backspace, Enter'
      : 'Gor / dol: izberi odgovor · <b>{yes}</b>: potrdi · v trgovini <b>{yes}</b>: kupi · tipkovnica: 1, 2, 3 in Enter';
    return `<div class="qtitle">${subject().title}</div><div class="qcards n${quiz.slots.length}${compact ? ' many' : ''}">${cards}</div>` +
      `<div class="qhelp">${fill(help)}</div>`;
  }

  // one player's card: their question or shop (also on its own at the edge of the screen in castle defence)
  card(s, compact, bank, padOf, blink) {
    const p = s.player, name = p.name, [cr, cg, cb] = p.color;
    const head = `<div class="qhead"><b>${esc(name)}</b><span class="coins">🪙 ${bank.coins(name)}</span>` +
      `<span class="qn">${s.mode === 'question' ? (s.done < QUIZ_QUESTIONS ? `${subject().one} ${s.done + 1} od ${QUIZ_QUESTIONS}` : subject().extraHead) : 'Trgovina'}</span></div>`;
    let body;
    if (!padOf(p)) {
      body = '<div class="qwait">Kontroler ni povezan.</div>';
    } else if (s.mode === 'finished') {
      body = '<div class="qwait">Končano! Počakaj ostale.</div>';
    } else {
      let q;
      if (s.mode === 'question' && s.options) {
        const opts = s.options.map((o, i) => {
          const cls = s.solved > 0 && i === s.answer ? ' right' : s.wrong.includes(i) ? ' wrong' : i === s.pick ? ' sel' : '';
          return `<div class="opt${cls}" data-opt="${i}"><span class="k">${i + 1}</span>${esc(o)}</div>`;
        }).join('');
        q = `<div class="qtext">${esc(s.text)}</div><div class="opts">${opts}</div>`;
      } else if (s.mode === 'question') {
        let lead = true;   // leading zeros dimmed, so the number reads naturally
        const digits = s.digits.map((d, i) => {
          lead = lead && d === 0 && i < QUIZ_DIGITS - 1;
          const sel = i === s.cursor && s.solved <= 0;
          return `<span class="d${sel ? ' sel' : ''}${lead ? ' lead' : ''}">${d}${sel && blink ? '<i class="up"></i><i class="dn"></i>' : ''}</span>`;
        }).join('');
        q = `<div class="qtext">${esc(s.text)}</div><div class="digits">${digits}` +
            (s.unit ? `<span class="unit">${esc(s.unit)}</span>` : '') + '</div>' +
            `<div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0, '⌫', 'OK'].map(k => `<b data-pad="${k}">${k}</b>`).join('')}</div>`;   // shown once touch is used
      } else {
        q = `<div class="qtext small">Kupi kaj ali reši ${subject().extra} za več cekinov.</div>`;
      }
      const open = s.mode === 'shop';
      // castle defence's panel at a keyboard: the digit that buys each of the first ten (Quiz.shopKey)
      const digits = s.shop === CASTLE_SHOP && ['kb1', 'kb2'].includes(padOf(p).kind);
      const tiles = s.shop.map((key, i) => {
        const sel = open && i === s.tile && !digits ? ' sel' : '';
        if (key === 'more') return `<div class="tile wide${sel}" data-tile="${i}">${subject().more} <small>+${COINS_PER_ANSWER} 🪙</small></div>`;
        if (key === 'done') return `<div class="tile wide go${sel}" data-tile="${i}">NAPREJ ▶</div>`;
        const it = ITEMS[key], have = bank.count(name, key), cant = bank.coins(name) < it.price ? ' cant' : '';
        const hot = digits && i < 10 ? `<span class="hot">${(i + 1) % 10}</span>` : '';
        return `<div class="tile${sel}${cant}" data-tile="${i}">${hot}<img class="ic" src="${iconURL(key)}" alt=""><b>${it.label}</b> <small>×${it.count}</small><span class="price">${it.price} 🪙</span>` +
               `<span class="desc">${it.desc}${have ? ` · imaš ${have}` : ''}</span></div>`;
      }).join('');
      const note = `<div class="shopnote">Trgovina se odpre po ${QUIZ_QUESTIONS} ${subject().shopNote}.</div>`;
      const shop = open || !compact ? `<div class="shop${open ? '' : ' off'}">${tiles}</div>` + (open ? '' : note)
        : s.done >= QUIZ_QUESTIONS ? '<div class="shopnote">B: nazaj v trgovino</div>' : note;
      body = q + `<div class="qmsg" style="color:${s.msg ? s.msg[1] : 'inherit'}">${s.msg ? esc(s.msg[0]) : '&nbsp;'}</div>` + shop;
    }
    return `<div class="qcard" data-who="${p.padId}" style="--c:rgb(${cr},${cg},${cb})">${head}${body}</div>`;
  }
}
