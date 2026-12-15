import { Game, PLAYER_COLORS } from './game.js';
import { formatTime } from './race.js';
import { QuizView } from './quiz.js';
import { ITEMS } from './bank.js';
import { iconURL } from './icons.js';
import { sound } from './audio.js';

const $ = sel => document.querySelector(sel);
const showFps = new URLSearchParams(location.search).has('fps');

const JOIN_BIG = 'Pritisni <b>A</b> na kontrolerju, <b>preslednico</b> (WASD) ali <b>desni Ctrl</b> (puščice)';
// 1 krog, 2 kroga, 3 krogi, 5 krogov
const laps = n => `${n} ${n % 100 === 1 ? 'krog' : n % 100 === 2 ? 'kroga' : n % 100 === 3 || n % 100 === 4 ? 'krogi' : 'krogov'}`;
const JOIN_SMALL = 'Pridruži se: A na kontrolerju · preslednica · desni Ctrl';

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
  }

  update(game) {
    const race = game.mode === 'race' ? game.race : null;
    const players = race ? [...game.players].sort((a, b) => a.race.position - b.race.position) : game.players;
    const bar = players.map(p => {
      const t = p.tank, alive = t && t.alive;
      const hp = alive ? '●'.repeat(t.hp) + '○'.repeat(Math.max(0, t.maxHp - t.hp))
        : p.out ? 'izpadel' : `${Math.ceil(Math.max(0, p.respawn))} s`;
      const [r, g, b] = p.color;
      // shells left, and the one coming back filling up
      const ammo = alive ? `<span class="ammo">${'▮'.repeat(t.ammo)}${'▯'.repeat(5 - t.ammo)}</span>` : '';
      // coins, and the selected special item with how many are left
      const key = game.weapons.selected(p), n = key ? game.bank.count(p.name, key) : 0;
      const extra = `<span class="coins">🪙${game.bank.coins(p.name)}</span>` +
                    (key ? `<span class="item"><img src="${iconURL(key)}" alt="">${ITEMS[key].label}${n > 1 ? ' ×' + n : ''}</span>` : '');
      let info = `<span class="score">${p.score}</span><span class="hp">${hp}</span>${ammo}${extra}`;
      if (game.mode === 'coop' && p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${p.label.text}</span>`;
      if (race) {
        const pr = p.race, lap = Math.min(race.laps, Math.max(1, pr.lap + 1));
        const where = pr.finished != null ? `cilj ${formatTime(pr.finished)}` : `krog ${lap}/${race.laps}`;
        info = `<span class="score">${pr.position}.</span><span class="lap">${where}</span>${ammo}` +
               (pr.best != null ? `<span class="hp">${formatTime(pr.best)}</span>` : '') +
               (p.boost > 0.05 ? `<span class="boost">+${Math.round(p.boost * 20) * 5} %</span>` : '') + extra;
        if (p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${p.label.text}</span>`;
      }
      return `<div class="chip" style="--c:rgb(${r},${g},${b})"><span class="dot"></span><b>${p.name}</b>${info}</div>`;
    }).join('');
    if (bar !== this.lastBar) {
      this.bar.innerHTML = bar;
      this.lastBar = bar;
    }
    let prompt = '', big = !game.players.length;
    const free = game.players.length < PLAYER_COLORS.length;
    if (game.mode === 'coop') {
      ({ prompt, big } = this.coopPrompt(game, free));
    } else if (!race) {
      if (!game.players.length) prompt = `<div class="title">TROMOSTOVJE</div>${JOIN_BIG}<div class="hint">Y ali Tab: dirka po mestu, nato zombiji</div>`;
      else prompt = (free ? JOIN_SMALL + ' · ' : '') + 'Y ali Tab: dirka' +
                    '<br>X, F ali /: kupljeno orožje · LB, R ali desni Shift: naslednje · M ali Back: trgovina';
    } else {
      const tr = race.track, head = `Proga ${tr.number}/${race.tracks.length}: <b>${tr.name}</b>`;
      if (race.state === 'lobby') {
        const km = (tr.length / 1000).toFixed(2).replace('.', ',') + ' km · ' + laps(race.laps);
        prompt = game.players.length
          ? `${head} · ${km}<br>LB/RB ali 1–0: proga · <b>Start</b> ali <b>Enter</b>: začni · Y ali Tab: zombiji` +
            '<br>X, F ali /: zamenjaj ime · M ali Back: trgovina' +
            (free ? ` · ${JOIN_SMALL}` : '')
          : `<div class="title">DIRKA</div>${head}<br>${km}<div class="hint">LB/RB ali 1–0: proga · Y ali Tab: zombiji</div>` +
            `<div class="hint">${JOIN_BIG}</div>`;
      } else if (race.state === 'countdown') {
        big = true;
        prompt = `<div class="count">${Math.ceil(race.timer)}</div>`;
      } else if (race.state === 'racing') {
        prompt = race.clock < 1 ? '<div class="count">START!</div>' : `${head} · ${formatTime(race.clock)}` +
                 (race.finishTimer != null ? ` · do konca ${Math.ceil(Math.max(0, race.finishTimer))} s` : '') +
                 ' · <b>Start</b> ali <b>Enter</b>: prekini';
        big = race.clock < 1;
      } else {
        big = true;
        const rows = [...game.players].filter(p => p.race.finished != null)
          .sort((a, b) => a.race.finished - b.race.finished)
          .map((p, k) => `<div class="row">${k + 1}. ${p.name} · ${formatTime(p.race.finished)}` +
                         ` · najboljši krog ${formatTime(p.race.best)}</div>`).join('');
        prompt = `<div class="title">CILJ</div>${rows || 'Nihče ni prišel do cilja.'}` +
                 '<div class="hint"><b>Start</b> ali <b>Enter</b>: nova dirka · LB/RB: druga proga · Y ali Tab: zombiji</div>';
      }
    }
    if (!game.input.gamepadsAvailable && big) prompt += '<div class="warn">Kontrolerji delujejo le prek https ali localhost.</div>';
    if (prompt !== this.lastPrompt) {
      this.prompt.innerHTML = prompt;
      this.prompt.className = big ? 'big' : 'small';
      this.lastPrompt = prompt;
    }
    this.drawMinimap(game, race);
    this.soundHint.hidden = sound.ready() || !game.players.length;
    this.quiz.update(game.quiz, game.bank, p => game.livePad(p), game.time);
    if (showFps && game.profile) {
      const pr = game.profile;
      this.fps.textContent = `${game.fps.toFixed(0)} FPS · najdaljša sličica ${pr.gap.toFixed(0)} ms · ` +
                             `posodobitev ${pr.upd.toFixed(1)} ms · izris ${pr.ren.toFixed(1)} ms`;
    }
  }

  coopPrompt(game, free) {
    const c = game.coop, tr = game.race.track, route = `Pot ${tr.number}/${game.race.tracks.length}: <b>${tr.name}</b>`;
    const metres = `${Math.round(c.d)} m · ${c.kills} ${c.kills === 1 ? 'zombi' : c.kills === 2 ? 'zombija' : c.kills === 3 || c.kills === 4 ? 'zombiji' : 'zombijev'}`;
    if (c.state === 'lobby') {
      return { big: !game.players.length, prompt: game.players.length
        ? `<b>ZOMBIJI</b> · ${route}<br><b>Start</b> ali <b>Enter</b>: začni · LB/RB ali 1–0: pot · Y ali Tab: bitka · M ali Back: trgovina` +
          (free ? ` · ${JOIN_SMALL}` : '')
        : `<div class="title">ZOMBIJI</div>Skupaj proti zombijem. Kamera vas vodi po mestu: ne zaostanite!` +
          `<div class="hint">${route} · LB/RB ali 1–0: pot · Y ali Tab: bitka</div><div class="hint">${JOIN_BIG}</div>` };
    }
    if (c.state === 'play') return { big: false, prompt: `${route} · ${metres}` + (free ? ` · ${JOIN_SMALL}` : '') + ' · <b>Start</b> ali <b>Enter</b>: prekini' };
    const rows = [...game.players].sort((a, b) => b.score - a.score)
      .map(p => `<div class="row">${p.name} · ${p.score}</div>`).join('');
    const k = c.kills % 100, stopped = `${c.kills} ${k === 1 || k === 2 ? 'zombija' : k === 3 || k === 4 ? 'zombije' : 'zombijev'}`;
    return { big: true, prompt: `<div class="title">KONEC</div>Prišli ste ${Math.round(c.d)} m daleč in ` +
      `ustavili ${stopped}.${rows}` +
      '<div class="hint"><b>Start</b> ali <b>Enter</b>: znova · LB/RB: druga pot · Y ali Tab: bitka</div>' };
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
      for (const z of game.coop.zombies) {
        const [x, y] = P(z.x, z.y);
        g.fillStyle = '#9fd07a';
        g.fillRect(x - 1.5 * dpr, y - 1.5 * dpr, 3 * dpr, 3 * dpr);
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
  document.addEventListener(ev, e => e.preventDefault(), { passive: false });
}

setupFullscreen();
const game = new Game($('#view'), new Hud());
game.start().then(() => {
  $('#loading').remove();
  $('#credit').textContent = game.map.attribution;
}).catch(err => {
  $('#loading').textContent = 'Napaka pri nalaganju: ' + err.message;
  console.error('start failed', err?.stack || err?.type || err, err?.target?.src);
});
