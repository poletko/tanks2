import { itemFor, noteFor } from './lang.js';
import { Game, AMMO_MAX, CATCHUP } from './game.js';
import { PLAYER_COLORS } from './names.js';
import { formatTime } from './race.js';
import { LIVES } from './townwall.js';
import { QuizView } from './quiz.js';
import { Workshop } from './workshop.js';
import { Counter } from './counter.js';
import { BUS_FULL, STRIKE_EVERY } from './fallen.js';
import { textColor } from './parts.js';
import { ITEMS } from './bank.js';
import { iconURL } from './icons.js';
import { sound } from './audio.js';
import { Help, MODE_TEXT, BOSS_TEXT } from './help.js';
import { LOCKED, MAP } from './maps.js';
import { MapMenu } from './mapmenu.js';
import { btn, keyOf, or, YES, START, MODE, MAPKEY, SHOP, LBRB } from './keytext.js';
import { SettingsPanel, applySound } from './settings.js';
import { touch } from './touch.js';
import { Trophies } from './trophies.js';
import './music.js';

const $ = sel => document.querySelector(sel);
const showFps = new URLSearchParams(location.search).has('fps');

const BANNER_TIME = 2800;   // ms the new mode's name stays up
const JOIN_BIG = () => `Pritisni <b>${YES()}</b> na kontrolerju, tipko <b>${keyOf('kb1', 'fire')}</b> (levi igralec) ali <b>${keyOf('kb2', 'fire')}</b> (desni) · na zaslonu se dotakni`;
// 1 krog, 2 kroga, 3 krogi, 5 krogov
const laps = n => `${n} ${n % 100 === 1 ? 'krog' : n % 100 === 2 ? 'kroga' : n % 100 === 3 || n % 100 === 4 ? 'krogi' : 'krogov'}`;
const JOIN_SMALL = () => `Pridruži se: ${YES()} na kontrolerju · ${keyOf('kb1', 'fire')} · ${keyOf('kb2', 'fire')}`;
const SPECIAL = () => or(btn('special'), keyOf('kb1', 'special'), keyOf('kb2', 'special'));
const CYCLE = () => or(btn('cycle'), keyOf('kb1', 'cycle'), keyOf('kb2', 'cycle'));
const change = keys => `${keys}: zamenjaj igralca · ${or(btn('b'), keyOf('kb1', 'leave'), keyOf('kb2', 'leave'))}: izstopi`;
const TROPHIES = () => ` · ${or(btn('back'), 'T')}: dosežki 🏆`;
const CHANGE = () => change(SPECIAL()) + TROPHIES();
const CHANGE_CASTLE = () => change(or(btn('rename'), keyOf('kb1', 'rename'), keyOf('kb2', 'rename'))) + TROPHIES();   // X lays mines there

class Hud {
  constructor() {
    this.bar = $('#players');
    this.prompt = $('#prompt');
    this.fps = $('#fps');
    this.map = $('#minimap');
    this.lastBar = '';
    this.lastPrompt = '';
    this.mapTrack = null;
    this.quiz = new QuizView($('#quiz'));
    this.soundHint = $('#soundhint');
    this.modes = $('#modes');
    this.banner = $('#modebanner');
    this.lastMode = null;
  }

  // which mode is on: the switcher at the left (under the minimap), and a banner for a moment after a switch
  showMode(game) {
    const run = game.running(), key = game.mode + run + game.snow.on;
    const top = this.map.hidden ? '' : `${this.map.offsetTop + this.map.offsetHeight + 8}px`;
    if (this.modes.style.top !== top) this.modes.style.top = top;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.modes.className = run ? 'running' : '';
    document.body.dataset.mode = game.mode;
    this.modes.innerHTML = Object.entries(MODE_TEXT).map(([m, t]) =>
      `<button data-mode="${m}" class="${m === game.mode ? 'on' : ''}" style="--m:${t.color}">${t.icon} ${t.name}</button>`).join('');
    for (const b of this.modes.children) {
      b.addEventListener('click', () => { if (!game.running() && !game.quiz) game.setMode(b.dataset.mode); });
    }
    if (!LOCKED) {
      this.maps ||= new MapMenu(game);
      this.modes.append(this.maps.el);
    }
    const snow = document.createElement('button');
    snow.className = 'map';
    snow.title = 'Sneženje (N)';
    snow.innerHTML = `❄️ SNEG: ${game.snow.on ? 'DA' : 'NE'}`;
    snow.addEventListener('click', () => { snow.blur(); game.snow.toggle(); });
    this.modes.append(snow);
    if (this.lastMode && this.lastMode !== game.mode && game.players.length) {   // with no players the prompt says it
      const t = MODE_TEXT[game.mode];
      this.banner.style.setProperty('--m', t.color);
      this.banner.innerHTML = `<b>${t.icon} ${t.name}</b>${t.goal}`;
      this.banner.className = '';
      clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => { this.banner.className = 'off'; }, BANNER_TIME);
    }
    if (run) this.banner.className = 'off';
    this.lastMode = game.mode;
  }

  // castle defence: a banner when a wave's boss arrives
  showBoss(game) {
    const news = game.mode === 'castle' && game.castle.bossNews;
    if (!news || news === this.lastBoss) return;
    this.lastBoss = news;
    if (game.time - news.time > 1) return;
    const t = BOSS_TEXT[news.kind];
    this.banner.style.setProperty('--m', '#ffc23a');
    this.banner.innerHTML = `<b>👑 ${t.icon} ${t.name}</b>${t.tip}`;
    this.banner.className = '';
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { this.banner.className = 'off'; }, BANNER_TIME);
  }

  // the tune for what is going on, quieter while the game holds still
  playMusic(game) {
    const name = !game.players.length || (game.mode !== 'battle' && !game.running()) ? 'lobby' : game.mode === 'race' ? 'race' : 'battle';
    const level = game.paused || game.quiz ? 0.45 : 1;
    if (this.tune === name + level) return;
    this.tune = name + level;
    window.tankMusic?.(name, level);
  }

  update(game) {
    this.showBoss(game);
    this.trophies.update();
    const race = game.mode === 'race' ? game.race : null;
    const players = race ? [...game.players].sort((a, b) => a.race.position - b.race.position) : game.players;
    const bar = players.map(p => {
      const t = p.tank, alive = t && t.alive;
      const hp = alive ? '●'.repeat(t.hp) + '○'.repeat(Math.max(0, t.maxHp - t.hp))
        : p.out ? (game.mode === 'coop' ? game.coop.extras.status(p) : 'izpadel') : `${Math.ceil(Math.max(0, p.respawn))} s`;
      const [r, g, b] = textColor(p.color);
      // shells left, and the one coming back filling up
      const ammo = alive ? `<span class="ammo">${'▮'.repeat(t.ammo)}${'▯'.repeat(AMMO_MAX - t.ammo)}</span>` : '';
      // coins, and the selected special item with how many are left
      const key = game.weapons.selected(p), n = key ? game.weapons.count(p, key) : 0;
      const extra = `<span class="coins">🪙${game.bank.coins(p.name)}</span>` +
                    (key ? `<span class="item"><img src="${iconURL(key)}" alt="">${itemFor(p.name, key, ITEMS[key]).label}${n > 1 ? ' ×' + n : ''}${key === 'teleport' && game.weapons.rest(p) ? ` ${Math.ceil(game.weapons.rest(p))} s` : ''}</span>` : '');
      let info = `<span class="score">${p.score}</span><span class="hp">${hp}</span>${ammo}${extra}`;
      if (game.horde && p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${noteFor(p.name, p.label.text)}</span>`;
      if (race) {
        const pr = p.race, lap = Math.min(race.laps, Math.max(1, pr.lap + 1));
        const where = pr.finished != null ? `cilj ${formatTime(pr.finished)}` : `krog ${lap}/${race.laps}`;
        info = `<span class="score">${pr.position}.</span><span class="lap">${where}</span>${ammo}` +
               (pr.best != null ? `<span class="hp">${formatTime(pr.best)}</span>` : '') +
               (alive && t.hp < t.maxHp ? `<span class="hp">${hp}</span>` : '') +   // burnt or shot
               (p.boost > 0.05 ? `<span class="boost">+${Math.round((CATCHUP - 1) * p.boost * 20) * 5} %</span>` : '') + extra;
        if (p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${noteFor(p.name, p.label.text)}</span>`;
      }
      return `<div class="chip" style="--c:rgb(${r},${g},${b})"><span class="dot"></span><b>${p.shown}</b>${info}</div>`;
    }).join('');
    if (bar !== this.lastBar) {
      this.bar.innerHTML = bar;
      this.bar.classList.toggle('many', players.length > 5);
      this.lastBar = bar;
    }
    let prompt = '', big = !game.players.length;
    const free = game.players.length < PLAYER_COLORS.length;
    if (game.mode === 'coop') {
      ({ prompt, big } = this.coopPrompt(game, free));
    } else if (game.mode === 'castle') {
      ({ prompt, big } = this.castlePrompt(game, free));
    } else if (!race) {
      if (!game.players.length) prompt = `<div class="title">${MAP.title}</div>${JOIN_BIG()}<div class="hint">${MODE()}: dirka po mestu, nato zombiji${LOCKED ? '' : ` · ${MAPKEY()}: izbira zemljevida`} · H ali ?: navodila · O ali ⚙: nastavitve</div>`;
      else if (game.running()) {
        prompt = `${SPECIAL()}: kupljeno orožje · ${CYCLE()}: naslednje · ` + `${SHOP()}: ${game.armoury.ok ? 'vprašanja za cekine' : 'tvoja trgovina'}` +
                 '<br>' + (game.garage.ok ? '🔧 Mehanik: v cerkvi na Prešernovem trgu (ključ na tleh) · ' : '') + (game.armoury.ok ? '🚀 Orožje: v palači desno od cerkve (merek na tleh) · ' : '') +
                 `${START()}: ustavi (nato lahko igralci vstopijo ali se zamenjajo)`;
      } else if (game.time - (game.tooSoon ?? -9) < 2.5) {   // someone tried to fire
        big = true;
        prompt = `<div class="title">Bitka se še ni začela</div><div class="hint">Pritisni ${START()}, potem lahko streljaš.</div>`;
      } else {
        prompt = `<b>BITKA</b> · ${START()}: začni · ${MODE()}: dirka` +
                 `<br>${CHANGE()}` + (free ? ` · ${JOIN_SMALL()}` : '');
      }
    } else {
      const tr = race.track, head = `Proga ${tr.number}/${race.tracks.length}: <b>${tr.name}</b>`;
      if (race.state === 'lobby') {
        const km = (tr.length / 1000).toFixed(2).replace('.', ',') + ' km · ' + laps(race.laps);
        prompt = game.players.length
          ? `${head} · ${km}<br>${or(LBRB(), '1–0')}: proga · ${START()}: začni · ${MODE()}: zombiji` +
            `<br>${CHANGE()}` +
            (free ? ` · ${JOIN_SMALL()}` : '')
          : `<div class="title">DIRKA</div>${head}<br>${km}<div class="hint">${or(LBRB(), '1–0')}: proga · ${MODE()}: zombiji</div>` +
            `<div class="hint">${JOIN_BIG()}</div>`;
      } else if (race.state === 'countdown') {
        big = true;
        prompt = `<div class="count">${Math.ceil(race.timer)}</div>`;
      } else if (race.state === 'racing') {
        prompt = race.clock < 1 ? '<div class="count">START!</div>' : `${head} · ${formatTime(race.clock)}` +
                 (race.finishTimer != null ? ` · do konca ${Math.ceil(Math.max(0, race.finishTimer))} s` : '') +
                 ` · ${START()}: prekini`;
        big = race.clock < 1;
      } else {
        big = true;
        const rows = [...game.players].filter(p => p.race.finished != null)
          .sort((a, b) => a.race.finished - b.race.finished)
          .map((p, k) => `<div class="row">${k + 1}. ${p.shown} · ${formatTime(p.race.finished)}` +
                         ` · najboljši krog ${formatTime(p.race.best)}</div>`).join('');
        prompt = `<div class="title">CILJ</div>${rows || 'Nihče ni prišel do cilja.'}` +
                 `<div class="hint keys">${START()}: nova dirka · ${LBRB() || '1–0'}: druga proga · ${MODE()}: zombiji</div>`;
      }
    }
    if (touch.used) ({ prompt, big } = this.touchPrompt(game, race, prompt, big));
    if (!game.input.gamepadsAvailable && big) prompt += '<div class="warn">Kontrolerji delujejo le prek https ali localhost.</div>';
    if (prompt !== this.lastPrompt) {
      this.prompt.innerHTML = prompt;
      this.prompt.className = big ? 'big' : 'small';
      this.lastPrompt = prompt;
    }
    this.drawMinimap(game, race);
    this.showMode(game);
    this.soundHint.hidden = sound.ready() || !game.players.length;
    this.drawDesks(game);
    const me = game.players.find(p => p.padId === 'touch'), key = me && game.weapons.selected(me);
    touch.update(game, key ? { n: game.weapons.count(me, key), icon: iconURL(key) } : null);
    this.playMusic(game);
    this.quiz.update(game.quiz, game.bank, p => game.livePad(p), game.time);
    if (showFps && game.profile) {
      const pr = game.profile;
      this.fps.textContent = `${game.fps.toFixed(0)} FPS · najdaljša sličica ${pr.gap.toFixed(0)} ms · ` +
                             `posodobitev ${pr.upd.toFixed(1)} ms · izris ${pr.ren.toFixed(1)} ms`;
    }
  }

  // on a touch screen: the same news without the buttons and keys (touch.js has a bar with those)
  touchPrompt(game, race, prompt, big) {
    const join = 'Dotakni se rdečega gumba, da se pridružiš.', none = !game.players.length, tr = game.race.track;
    const title = (name, text) => ({ big: true, prompt: `<div class="title">${name}</div>${text}<div class="hint">${join}</div>` });
    if (race) {
      const head = `Proga ${tr.number}/${race.tracks.length}: <b>${tr.name}</b> · ${(tr.length / 1000).toFixed(2).replace('.', ',')} km`;
      if (race.state === 'lobby') return none ? title('DIRKA', head) : { big: false, prompt: `${head} · ${laps(race.laps)}` };
      if (race.state === 'racing' && race.clock >= 1) return { big: false, prompt: `${tr.name} · ${formatTime(race.clock)}` +
        (race.finishTimer != null ? ` · do konca ${Math.ceil(Math.max(0, race.finishTimer))} s` : '') };
    } else if (game.mode === 'battle') {
      return none ? title(MAP.title, 'Način igre izberi levo zgoraj.')
        : big ? { big, prompt: '<div class="title">Bitka se še ni začela</div><div class="hint">Pritisni ▶ ZAČNI, potem lahko streljaš.</div>' }
          : { big, prompt: game.running() ? '' : '<b>BITKA</b> · ▶ ZAČNI, ko ste vsi tu' };
    } else if (game.mode === 'coop') {
      const c = game.coop, route = `Pot ${tr.number}/${game.race.tracks.length}: <b>${tr.name}</b>`;
      if (c.state === 'lobby') return none ? title('ZOMBIJI', `Skupaj proti zombijem. Ne zaostanite za kamero!<br>${route}`) : { big: false, prompt: route };
      if (c.state === 'play') return { big: false, prompt: `${Math.round(c.d)} m · ustavljeni: ${c.kills}` };
    } else {
      const c = game.castle, pct = Math.ceil(c.strength * 100), next = BOSS_TEXT[c.bossOf(Math.max(1, c.wave || 1))];
      const lives = MAP.defence === 'wall' ? ` · Mesto ${'❤️'.repeat(c.lives)}` : '';
      if (c.state === 'lobby') return none ? title(MAP.words.title, MAP.words.goal)
        : { big: false, prompt: 'Z dvigalom (rumena ploščad) se pelješ na obzidje in nazaj.' };
      if (c.state === 'prepare') return { big: false, prompt: `<b>${c.wave}. val čez ${Math.ceil(Math.max(0, c.timer))} s</b> · šef: ${next.icon} ${next.name} · nastavi mine in pasti · obzidje ${pct} %${lives}` };
      if (c.state === 'wave') return { big: false, prompt: `<b>${c.wave}. VAL</b>${c.boss ? ` · 👑 ${BOSS_TEXT[c.boss.kind].name}` : ''} · še ${c.zombies.length + c.queue.length} pošasti · obzidje ${pct} %${lives}` };
    }
    return { big, prompt: prompt.replace(/<div class="hint keys">.*?<\/div>/, '') };   // countdown and results
  }

  // battle and castle defence: each player's questions and shop in their own corner, out of the others' way; closed, a small tab
  // there says how to open it. Nobody stops while it is open (Game.toggleDesk)
  drawDesks(game) {
    const blink = Math.floor(game.time * 3) % 2 === 0;
    const seats = this.seats(game);
    const html = game.players.map((p, k) => {
      const pad = game.livePad(p), at = seats.get(p);
      if (!pad || p.padId.startsWith('demo') || !(game.shopOpen() || p.desk instanceof Workshop)) return '';
      const finger = pad.kind === 'touch', kb = pad.kind !== 'pad' && !finger, key = finger ? 'dotik' : pad.kind === 'kb1' ? 'M' : pad.kind === 'kb2' ? 'L' : btn('back') || '–';
      if (!p.desk) return `<div class="desk tab d${k}" data-desk="${p.padId}">🛒 ${p.shown} · 🪙 ${game.bank.coins(p.name)} · <b>${key}</b>: ${game.mode === 'battle' && game.armoury.ok ? 'vprašanja' : 'trgovina'}</div>`;
      if (p.desk instanceof Workshop) {
        const card = s => this.quiz.card(s, true, game.bank, q => game.livePad(q), blink);
        const how = finger ? (p.desk.quiz ? '' : `<span class="shut buy" data-g="choose">${p.desk.mixing ? 'Prebarvaj' : p.desk instanceof Counter && p.desk.slot ? 'Kupi' : p.desk.slot ? 'Kupi ali namesti' : 'Vprašanje'}</span> `) + `<span class="shut" data-g="back">✕ ${p.desk.quiz || p.desk.mixing ? 'Nazaj' : 'Zapri'}</span>`
          : p.desk.mixing ? (kb ? '<b>1–6</b>: manj ali več barve (drži) · <b>Enter</b>: prebarvaj · Esc: nazaj' : `<b>D-križ</b>: gor / dol barva, levo / desno manj ali več (drži) · <b>${YES()}</b>: prebarvaj · <b>${btn('b')}</b>: nazaj`)
          : p.desk.quiz ? (kb ? 'številke in Enter: odgovor · Esc: nazaj' : `<b>D-križ</b>, <b>${YES()}</b>: odgovor · <b>${btn('b')}</b>: nazaj`)
          : p.desk instanceof Counter ? (kb ? '<b>1–9, 0</b>: orožje, še enkrat: kupi · <b>⌫</b>: vprašanje · Esc: zapri' : `<b>◀ ▶</b> orožje · <b>▼</b> vprašanje · <b>${YES()}</b> potrdi · <b>${btn('b')}</b> zapri`)
          : kb ? '<b>1–9</b>: del, še enkrat: naslednji · <b>Enter</b>: kupi, namesti · <b>0</b>: vprašanje · Esc: zapri'
            : `<b>▲ ▼</b> del · <b>◀ ▶</b> izbira · <b>${YES()}</b> kupi, namesti · <b>${btn('b')}</b> zapri`;
        return `<div class="desk d${k}${finger ? ' finger' : ''}${at ? ' seat' : ''}" data-k="${k}"${at ? ` style="${at}"` : ''}>${p.desk.html(card, k, kb, finger)}<div class="deskhint">${how}</div></div>`;
      }
      const hint = finger ? '<span class="shut" data-desk="touch">✕ Zapri</span>' : kb ? `številke, <b>Enter</b>: potrdi · <b>${key}</b>, Esc: zapri`
        : `<b>D-križ</b> izbira · <b>${YES()}</b> potrdi · <b>${btn('b')}</b>: zapri`;
      return `<div class="desk d${k}${at ? ' seat' : ''}"${at ? ` style="${at}"` : ''}>${this.quiz.card(p.desk.slots[0], true, game.bank, q => game.livePad(q), blink, !!at)}<div class="deskhint">${hint}</div></div>`;
    }).join('');
    if (html === this.lastDesks) return;
    this.lastDesks = html;
    const down = $('.desk.finger')?.scrollTop || 0;
    $('#desks').innerHTML = html;
    // every open panel has its place (seats); the tabs of those who have none open are out of the way meanwhile
    $('#desks').classList.toggle('seats', seats.size > 0);
    // by touch: two on one side of the screen don't fit over each other: from the third on, everybody has a column of their own
    const all = document.querySelectorAll('#desks .desk'), cols = !seats.size && all.length > 2 && [...all].some(e => !e.classList.contains('tab'));
    $('#desks').classList.toggle('cols', cols);
    $('#desks').style.setProperty('--n', all.length);
    if (down) $('.desk.finger')?.scrollTo(0, down);
  }

  // where on the screen each open panel is, as CSS. Eight places, four on each side, laid out as the bays in the halls are and numbered
  // like them (odd ones left, the first two pairs below); who is not in a bay gets a free one. With nobody in the next places a panel
  // grows into them, from its own corner. By touch the panel lies over everything (index.html)
  seats(game) {
    const open = game.players.filter(p => p.desk && game.livePad(p) && game.livePad(p).kind !== 'touch'), at = new Map(), taken = new Set();
    const take = (p, s) => { at.set(p, s); taken.add(s); };
    for (const p of open) if (p.desk instanceof Workshop && p.tank?.bay >= 0 && !taken.has(p.tank.bay)) take(p, p.tank.bay);
    for (const p of open) if (!at.has(p)) take(p, [game.players.indexOf(p), 0, 1, 4, 5, 2, 3, 6, 7].find(s => !taken.has(s)));
    for (const [p, s] of at) {
      const right = s % 2, inner = (s >> 1) % 2, up = s >> 2, wide = !taken.has(s ^ 2), tall = !taken.has(s ^ 4) && !taken.has(s ^ 6);
      const col = wide ? (right ? '4 / 6' : '1 / 3') : right ? 5 - inner : 1 + inner, row = tall ? '2 / 4' : up ? 2 : 3;
      at.set(p, `grid-column:${col};grid-row:${row};justify-self:${right ? 'end' : 'start'};align-self:${up ? 'start' : 'end'};--end:${up ? 'flex-start' : 'flex-end'}`);
    }
    return at;
  }

  castlePrompt(game, free) {
    const c = game.castle, pct = Math.ceil(c.strength * 100);
    const bar = `<div class="walls">Obzidje ${c.walls.map(h => `<i style="--k:${Math.round(h / 25 * 100)}%"></i>`).join('')} ${pct} %</div>`;
    const shop = `${SHOP()}: vprašanja in trgovina`;
    const town = MAP.defence === 'wall', name = MAP.words.title;
    const lives = town ? ` · Mesto ${'❤️'.repeat(c.lives)}${'🖤'.repeat(LIVES - c.lives)}` : '';
    if (c.state === 'lobby') {
      return { big: !game.players.length, prompt: game.players.length
        ? `<b>${name}</b> · ${START()}: začni · ${MODE()}: bitka<br>${CHANGE_CASTLE()}` + (free ? ` · ${JOIN_SMALL()}` : '') +
          '<br>Z dvigalom (rumena ploščad) se pelješ na obzidje in nazaj.'
        : `<div class="title">${name}</div>${MAP.words.goal}<div class="hint">${JOIN_BIG()}</div>` +
          `<div class="hint">${MODE()}: bitka</div>` };
    }
    if (c.state === 'prepare') {
      const next = BOSS_TEXT[c.bossOf(c.wave)];
      return { big: false, prompt: `<b>PRIPRAVA na ${c.wave}. val: ${Math.ceil(Math.max(0, c.timer))} s</b> · šef: ${next.icon} ${next.name} · nastavi mine in pasti (${SPECIAL()}; naslednja: ${CYCLE()}) ${MAP.words.round}, nato z dvigalom na obzidje${lives}` +
        `<br>${shop} · ${START()}: val takoj${bar}` };
    }
    if (c.state === 'wave') {
      const b = c.boss, bt = b && BOSS_TEXT[b.kind];
      const boss = b ? ` · 👑 ${bt.icon} ${bt.name} <span class="bosshp">${'█'.repeat(Math.ceil(Math.max(0, b.hp) / b.maxHp * 10))}${'░'.repeat(10 - Math.ceil(Math.max(0, b.hp) / b.maxHp * 10))}</span>` : '';
      return { big: false, prompt: `<b>${c.wave}. VAL</b>${boss} · še ${c.zombies.length + c.queue.length} pošasti${lives} · ${shop} · ${START()}: prekini${bar}` };
    }
    const rows = [...game.players].sort((a, b) => b.score - a.score).map(p => `<div class="row">${p.shown} · ${p.score}</div>`).join('');
    return { big: true, prompt: `<div class="title">${(town ? c.lives > 0 : c.strength > 0) ? 'KONEC' : MAP.words.fallen}</div>` +
      `${town ? (c.lives > 0 ? 'Vsi tanki so uničeni.' : 'Pošasti so zavzele Tartinijev trg.') : c.strength > 0 ? 'Vsi tanki so uničeni.' : 'Obzidje je v ruševinah.'} Prišli ste do ${c.wave}. vala in ustavili pošasti: ${c.kills}.${rows}` +
      `<div class="hint keys">${START()}: znova · ${MODE()}: bitka</div>` };
  }

  coopPrompt(game, free) {
    const c = game.coop, tr = game.race.track, route = `Pot ${tr.number}/${game.race.tracks.length}: <b>${tr.name}</b>`;
    const metres = `${Math.round(c.d)} m · ${c.kills} ${c.kills === 1 ? 'zombi' : c.kills === 2 ? 'zombija' : c.kills === 3 || c.kills === 4 ? 'zombiji' : 'zombijev'}`;
    if (c.state === 'lobby') {
      return { big: !game.players.length, prompt: game.players.length
        ? `<b>ZOMBIJI</b> · ${route}<br>${START()}: začni · ${or(LBRB(), '1–0')}: pot · ${MODE()}: ${MAP.words.title.toLowerCase()}<br>${CHANGE()}` +
          (free ? ` · ${JOIN_SMALL()}` : '')
        : `<div class="title">ZOMBIJI</div>Skupaj proti zombijem. Kamera vas vodi po mestu: ne zaostanite!` +
          `<div class="hint">${route} · ${or(LBRB(), '1–0')}: pot · ${MODE()}: ${MAP.words.title.toLowerCase()}</div><div class="hint">${JOIN_BIG()}</div>` };
    }
    const news = c.state === 'play' && c.extras.news();
    if (news) {
      const [p, kind] = news, fire = game.livePad(p)?.kind === 'pad' ? btn('fire') : 'strel';
      return { big: false, prompt: `<div class="news"><b>${p.shown}</b>: ` + (kind === 'strike' ? `✈️ letalski napad! <b>${fire}</b> pokliče letalo (vsakih ${STRIKE_EVERY} s), palica ga vodi, <b>${fire}</b> spusti bombo na merek.`
        : kind === 'beast' ? `👹 najmočnejša pošast je tvoja! Palica jo vodi, <b>${fire}</b> udari druge pošasti.`
        : `🚌 avtobus LPP! Poberi ${BUS_FULL} zombijev, potem ga zapelji med pošasti: eksplodira!`) + '</div>' };
    }
    if (c.state === 'play') return { big: false, prompt: `${route} · ${metres}` + ` · ${START()}: prekini` };
    const rows = [...game.players].sort((a, b) => b.score - a.score)
      .map(p => `<div class="row">${p.shown} · ${p.score}</div>`).join('');
    const k = c.kills % 100, stopped = `${c.kills} ${k === 1 || k === 2 ? 'zombija' : k === 3 || k === 4 ? 'zombije' : 'zombijev'}`;
    return { big: true, prompt: `<div class="title">KONEC</div>Prišli ste ${Math.round(c.d)} m daleč in ` +
      `ustavili ${stopped}.${rows}` +
      `<div class="hint keys">${START()}: znova · ${LBRB() || '1–0'}: druga pot · ${MODE()}: ${MAP.words.title.toLowerCase()}</div>` };
  }

  // the track (or co-op route) and every tank on it, top left; zombies too
  drawMinimap(game, race) {
    const c = this.map;
    const coop = game.mode === 'coop';
    c.hidden = !race && !coop;
    if (!race && !coop) return;
    race = race || game.race;
    const tr = race.track, size = 170, dpr = Math.min(2, devicePixelRatio || 1);
    if (this.mapTrack !== tr) {
      this.mapTrack = tr;
      c.width = c.height = size * dpr;
      c.style.width = c.style.height = size + 'px';
      const xs = tr.pts.map(p => p[0]), ys = tr.pts.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const k = (size - 24) / Math.max(x1 - x0, y1 - y0);
      const ox = (size - (x1 - x0) * k) / 2, oy = (size - (y1 - y0) * k) / 2;
      this.mapXY = (x, y) => [(ox + (x - x0) * k) * dpr, (size - oy - (y - y0) * k) * dpr];
    }
    const g = c.getContext('2d'), P = this.mapXY;
    g.clearRect(0, 0, c.width, c.height);
    g.lineJoin = 'round';
    g.beginPath();
    tr.pts.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y))));
    g.closePath();
    g.strokeStyle = 'rgba(244, 241, 232, 0.85)';
    g.lineWidth = 3 * dpr;
    g.stroke();
    const [sx, sy] = P(...tr.pts[0]);
    g.fillStyle = '#fff';
    g.fillRect(sx - 4 * dpr, sy - 4 * dpr, 8 * dpr, 8 * dpr);
    if (coop) {
      const dot = { zombie: ['#9fd07a', 3], bunny: ['#ffffff', 3], sheep: ['#ffd9e0', 6], dino: ['#6fdc3c', 8], worm: ['#c89a6a', 5], spider: ['#ff8a2a', 6], alien: ['#c86bff', 7],
                    hermit: ['#f4f0e0', 5], santa: ['#ff2a2a', 7], mosquito: ['#ff8080', 3], yeti: ['#d8efff', 7],
                    snake: ['#8fd03a', 5], beetle: ['#5a7dff', 5] };
      for (const z of game.coop.zombies) {
        if (z.under) continue;   // a worm under the ground doesn't show
        const [x, y] = P(z.x, z.y), [color, size] = dot[z.kind];
        g.fillStyle = z.rider ? `rgb(${z.rider.color})` : color;
        g.fillRect(x - size / 2 * dpr, y - size / 2 * dpr, size * dpr, size * dpr);
      }
      const [x0, y0, x1, y1] = game.coop.bounds(), [ax, ay] = P(x0, y1), [bx, by] = P(x1, y0);
      g.strokeStyle = 'rgba(255, 230, 120, 0.9)';
      g.lineWidth = 1.5 * dpr;
      g.strokeRect(ax, ay, bx - ax, by - ay);
    }
    for (const p of game.players) {
      if (!p.tank || !p.tank.alive) continue;
      const [x, y] = P(p.tank.x, p.tank.y);
      g.beginPath();
      g.arc(x, y, 5 * dpr, 0, Math.PI * 2);
      g.fillStyle = `rgb(${p.color.join(',')})`;
      g.fill();
      g.lineWidth = 1.5 * dpr;
      g.strokeStyle = '#000';
      g.stroke();
    }
  }
}

function setupFullscreen() {
  const btn = $('#fullscreen');
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request) {   // iPhone Safari: use "Add to Home Screen" instead
    btn.remove();
    return;
  }
  btn.addEventListener('click', () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      request.call(el);
    }
  });
}

// no pinch-zoom, double-tap zoom or page scrolling on touch screens
for (const ev of ['gesturestart', 'touchmove', 'dblclick']) {
  document.addEventListener(ev, e => {
    if (!e.target.closest?.('#help, #settings, #trophies, #quiz, .desk') || ev !== 'touchmove') e.preventDefault();   // these scroll
  }, { passive: false });
}

setupFullscreen();
$('#loading').textContent = MAP.loading;
document.title = MAP.title[0] + MAP.title.slice(1).toLowerCase();
const game = new Game($('#view'), new Hud());
new Help($('#help'), $('#helpbtn'), game);
new SettingsPanel($('#settings'), $('#setbtn'), game);
game.hud.trophies = new Trophies($('#trophies'), $('#trophy'), $('#trophybtn'), game);
applySound();
touch.start(game);
// questions, shops and the mechanic by finger or mouse: number keys and the mechanic's act at once, since a card is redrawn as
// its cursor blinks
for (const [ev, only] of [['pointerdown', '[data-pad], [data-g]'], ['click', '[data-opt], [data-tile], [data-desk]']]) {
  document.addEventListener(ev, e => {
    const el = e.target.closest?.(only);
    if (!el) return;
    const padOf = p => game.livePad(p), desk = el.closest('.desk');
    if (el.dataset.desk) { const p = game.players.find(p => p.padId === el.dataset.desk); if (p) game.toggleDesk(p); }
    else if (el.dataset.g) game.players[desk.dataset.k]?.desk?.tap?.(el.dataset.g);
    else if (desk) {
      const d = game.players.find(p => p.padId === el.closest('.qcard').dataset.who)?.desk;
      (d instanceof Workshop ? d.quiz : d)?.tap(el, padOf);   // a question at the mechanic's is a quiz within his menu
    }
    else game.quiz?.tap(el, padOf);
  });
}
// a controller alone doesn't keep an iPad's screen on
let lock = null;
setInterval(() => {
  if (!lock && !document.hidden && game.players.length) navigator.wakeLock?.request('screen').then(l => { lock = l; l.onrelease = () => { lock = null; }; }, () => {});
}, 5000);
game.start().then(() => {
  $('#loading').remove();
  $('#credit').textContent = game.map.attribution;
}).catch(err => {
  $('#loading').textContent = 'Napaka pri nalaganju: ' + err.message;
  console.error('start failed', err?.stack || err?.type || err, err?.target?.src);
});
