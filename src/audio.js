// Sounds synthesised at runtime (no asset files). Browsers only allow audio after a tap, click or key.
let ctx = null;
let noise = null;
let master = null;      // everything but the music goes through here: the sound volume
let loud = 1;

function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = loud;
    const limit = ctx.createDynamicsCompressor();   // several explosions at once would crackle otherwise
    limit.threshold.value = -4;
    limit.knee.value = 4;
    limit.ratio.value = 16;
    limit.attack.value = 0.002;
    master.connect(limit).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {});   // an iPad also says 'interrupted'
}
// music.js plays through the same audio context
window.tankAudio = () => { unlock(); return ctx; };
// no engines droning on while the page is out of sight
document.addEventListener('visibilitychange', () => { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {}); });
for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, unlock, { passive: true });

function burst(dur, freq, gain, q = 1, delay = 0) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.15), t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur);
}

function thump(dur, f0, gain, delay = 0) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(30, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur);
}

// a plain tone sliding from f0 to f1 (type: an OscillatorNode type), starting after delay seconds
function tone(dur, f0, f1, gain, type = 'sine', delay = 0) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur);
}

// V4: the engines to choose from in the settings. Each makes its sound into `out` and returns what to stop at the end and
// update(v, t): v is the speed, 1 = normal top speed. The recorded-like ones play short loops made once, below.
let engineKind = 'diesel', cornerKind = 'gravel';
const loops = {};

// a seamless loop of `count` strokes, each written by stroke(add, k): add(seconds after its start, value)
function loop(name, length, count, stroke) {
  const key = name + ctx.sampleRate;
  if (loops[key]) return loops[key];
  const sr = ctx.sampleRate, n = Math.round(length * sr), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  for (let k = 0; k < count; k++) {
    const at = Math.round(k / count * n), v = stroke(k);
    for (let i = 0; i < n; i++) d[(at + i) % n] += v(i / sr);   // its end wraps round to the beginning
  }
  let mean = 0, top = 0;
  for (const x of d) mean += x / n;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(d[i] -= mean));
  for (let i = 0; i < n; i++) d[i] /= top;
  return (loops[key] = buf);
}

const node = (type, set) => { const x = ctx[type](); for (const [k, v] of Object.entries(set)) { if (x[k] instanceof AudioParam) x[k].value = v; else x[k] = v; } return x; };
const playing = (buffer, t) => { const s = node('createBufferSource', { buffer, loop: true }); s.start(t, Math.random() * buffer.duration); return s; };
const glide = (param, v, t, time = 0.12) => param.setTargetAtTime(v, t, time);

// steel tracks: links clacking over the wheels, faster with the speed
function tracks(out, t, loud) {
  const s = playing(loop('tracks', 0.72, 8, k => { const a = 0.7 + 0.3 * Math.sin(k * 2.4); let low = 0;
    return x => { if (x > 0.06) return 0; low += (Math.random() * 2 - 1 - low) * 0.45;
      return a * (low * Math.exp(-x * 110) + 0.3 * Math.sin(x * 6.283 * (830 + 40 * (k % 3))) * Math.exp(-x * 90)); }; }), t);
  const g = node('createGain', { gain: 0 });
  s.connect(g).connect(out);
  return { nodes: [s], update(v, t) { glide(s.playbackRate, 0.5 + 0.9 * v, t); glide(g.gain, loud * Math.min(1, v), t, 0.08); } };
}

const VOICES = {
  // a big slow diesel: every stroke a soft low thud, no two quite alike
  diesel(out, t) {
    const s = playing(loop('diesel', 0.8, 12, k => { const a = [1, 0.78, 0.92, 0.72, 0.97, 0.8][k % 6], f = 58 + (k % 4) * 1.5; let low = 0;
      return x => { if (x > 0.4) return 0; low += (Math.random() * 2 - 1 - low) * 0.12;
        return a * Math.min(1, x * 300) * ((Math.sin(6.283 * f * x) + 0.5 * Math.sin(6.283 * 2.02 * f * x) + 0.22 * Math.sin(6.283 * 4.1 * f * x)) * Math.exp(-x * 26) + 1.1 * low * Math.exp(-x * 45)); }; }), t);
    const f = node('createBiquadFilter', { type: 'lowpass', frequency: 420, Q: 0.4 }), g = node('createGain', { gain: 2 }), tr = tracks(out, t, 0.3);
    s.connect(f).connect(g).connect(out);
    return { nodes: [s, ...tr.nodes], update(v, t) { glide(s.playbackRate, 0.85 + 0.85 * v, t, 0.18); glide(f.frequency, 380 + 620 * v, t); tr.update(v, t); } };
  },
  // a gas turbine: rushing air and a whistle that climbs
  turbine(out, t) {
    const air = playing(noise, t), band = node('createBiquadFilter', { type: 'bandpass', frequency: 320, Q: 0.6 }), g = node('createGain', { gain: 0.9 });
    const whine = [1, 1.503].map(m => { const o = node('createOscillator', { type: 'sine', frequency: 420 * m }); o.start(t); return [o, m]; }), wg = node('createGain', { gain: 0.05 });
    air.connect(band).connect(g).connect(out);
    for (const [o] of whine) o.connect(wg);
    wg.connect(out);
    const tr = tracks(out, t, 0.18);
    return { nodes: [air, ...whine.map(w => w[0]), ...tr.nodes], update(v, t) { glide(band.frequency, 300 + 420 * v, t, 0.25);
      for (const [o, m] of whine) glide(o.frequency, (420 + 380 * v) * m, t, 0.3); glide(wg.gain, 0.05 + 0.05 * Math.min(1, v), t, 0.2); tr.update(v, t); } };
  },
  // an electric motor: a quiet soft hum
  electric(out, t) {
    const all = node('createGain', { gain: 0.1 });
    all.connect(out);
    const o = [[1, 0.55], [2, 0.28], [3.01, 0.1], [6.02, 0.05]].map(([m, a]) => { const x = node('createOscillator', { type: 'sine', frequency: 70 * m }), g = node('createGain', { gain: a });
      x.connect(g).connect(all); x.start(t); return [x, m]; });
    return { nodes: o.map(x => x[0]), update(v, t) { glide(all.gain, 0.12 + 0.9 * Math.min(1, v), t, 0.15); for (const [x, m] of o) glide(x.frequency, (70 + 85 * v) * m, t, 0.2); } };
  },
  // the one of V3 and the original: a low sawtooth rumble with a chugging beat, and a tread rattle while moving
  original(out, t) {
    const filter = node('createBiquadFilter', { type: 'lowpass', frequency: 260 }), chug = node('createGain', { gain: 0.6 });
    filter.connect(chug).connect(out);
    const oscs = [['sawtooth', 1], ['square', 0.5]].map(([type, mul]) => {   // two detuned oscillators through a lowpass
      const o = node('createOscillator', { type, frequency: 42 * mul });
      o.connect(filter);
      o.start(t);
      return [o, mul];
    });
    const lfo = node('createOscillator', { type: 'square', frequency: 9 }), depth = node('createGain', { gain: 0.35 });
    lfo.connect(depth).connect(chug.gain);   // the beat
    lfo.start(t);
    const hiss = playing(noise, t), band = node('createBiquadFilter', { type: 'bandpass', frequency: 1400, Q: 0.9 }), tread = node('createGain', { gain: 0 });
    hiss.connect(band).connect(tread).connect(out);
    return { nodes: [...oscs.map(o => o[0]), lfo, hiss], update(v, t) {
      for (const [o, mul] of oscs) glide(o.frequency, (38 + 30 * v) * mul, t);
      glide(lfo.frequency, 8 + 10 * v, t);
      glide(filter.frequency, 220 + 260 * v, t);
      glide(tread.gain, 0.5 * Math.min(1, v), t, 0.08);
    } };
  },
  none() { return { nodes: [], update() {} }; },
};

// V4: what a sharp turn at speed sounds like; update(k, v, t): k 0-1 is how hard the tank corners
const CORNERS = {
  // tracks sliding over gravel: a low rush, no tone
  gravel(out, t) {
    const n = playing(noise, t), f = node('createBiquadFilter', { type: 'bandpass', frequency: 420, Q: 0.7 }), top = node('createBiquadFilter', { type: 'lowpass', frequency: 1300 }), g = node('createGain', { gain: 0 });
    n.connect(f).connect(top).connect(g).connect(out);
    return { nodes: [n], update(k, v, t) { glide(g.gain, k * 1.5, t, k > 0 ? 0.07 : 0.12); glide(f.frequency, 330 + 220 * k, t, 0.1); } };
  },
  // rubber giving way softly: a low muffled moan with a little rush
  soft(out, t) {
    const o = node('createOscillator', { type: 'triangle', frequency: 430 }), wave = node('createOscillator', { frequency: 11 }), depth = node('createGain', { gain: 14 });
    const n = playing(noise, t), f = node('createBiquadFilter', { type: 'bandpass', frequency: 700, Q: 1.2 }), mute = node('createBiquadFilter', { type: 'lowpass', frequency: 850 });
    const low = node('createGain', { gain: 0.3 }), g = node('createGain', { gain: 0 });
    wave.connect(depth).connect(o.frequency);
    o.connect(low).connect(mute);
    n.connect(f).connect(mute);
    mute.connect(g).connect(out);
    o.start(t);
    wave.start(t);
    return { nodes: [o, wave, n], update(k, v, t) { glide(g.gain, k * 0.9, t, k > 0 ? 0.07 : 0.12); glide(o.frequency, 390 + 90 * k, t, 0.1); } };
  },
  // V3's and the original's: a high, fluttering tone plus a narrow band of noise
  original(out, t) {
    const squeal = node('createGain', { gain: 0 }), screech = node('createOscillator', { type: 'triangle', frequency: 1900 });
    const flutter = node('createOscillator', { frequency: 23 }), depth = node('createGain', { gain: 70 }), level = node('createGain', { gain: 0.5 });
    const n = playing(noise, t), hiss = node('createBiquadFilter', { type: 'bandpass', frequency: 2700, Q: 6 });
    squeal.connect(out);
    flutter.connect(depth).connect(screech.frequency);
    screech.connect(level).connect(squeal);
    n.connect(hiss).connect(squeal);
    screech.start(t);
    flutter.start(t);
    return { nodes: [screech, flutter, n], update(k, v, t) { glide(squeal.gain, k * 1.6, t, k > 0 ? 0.04 : 0.09); glide(screech.frequency, 1700 + 500 * k + 150 * v, t, 0.05); } };
  },
  none() { return { nodes: [], update() {} }; },
};

// A tank's running engine.
// update(speed, pan, share): speed 0 idle, 1 full normal speed (more when boosted); pan -1..1 from where the
// tank is on screen; share: 1 / number of tanks, so six engines aren't six times as loud.
class Engine {
  constructor() {
    const t = ctx.currentTime;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    (this.pan ? this.out.connect(this.pan) : this.out).connect(master);
    this.kind = engineKind + cornerKind;
    this.voice = VOICES[engineKind](this.out, t);
    this.corner = CORNERS[cornerKind](this.out, t);
  }

  // speed: 1 = normal top speed; squeal 0-1: how hard the tank is cornering
  update(speed, pan, share, squeal = 0) {
    const t = ctx.currentTime, v = Math.min(2.2, Math.max(0, speed));
    this.voice.update(v, t);
    this.corner.update(squeal, Math.min(1, v), t);
    this.out.gain.setTargetAtTime((0.05 + 0.07 * Math.min(1.5, v)) * Math.sqrt(share), t, 0.1);
    if (this.pan) this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)) * 0.7, t, 0.1);
  }

  stop() {
    const t = ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.05);
    for (const n of [...this.voice.nodes, ...this.corner.nodes]) n.stop(t + 0.4);
    setTimeout(() => (this.pan || this.out).disconnect(), 600);
  }
}

// V4, for tools/engine_test.py: `seconds` of an engine at one speed, as samples
export async function renderEngine(kind, speed, corner = 'none', seconds = 2) {
  const keep = [ctx, noise, master, engineKind, cornerKind], c = new OfflineAudioContext(1, 48000 * (seconds + 1), 48000);
  ctx = c;
  noise = c.createBuffer(1, 48000, 48000);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  master = c.destination;
  engineKind = kind;
  cornerKind = corner;
  new Engine().update(speed, 0, 1, corner === 'none' ? 0 : 1);
  [ctx, noise, master, engineKind, cornerKind] = keep;
  return (await c.startRendering()).getChannelData(0).slice(48000);
}

let trying = null;
export const sound = {
  unlock,
  // V4: which engine the tanks have, and which sound in sharp corners
  engineKind() { return engineKind + cornerKind; },
  setEngine(kind, corner) { engineKind = VOICES[kind] ? kind : 'diesel'; cornerKind = CORNERS[corner] ? corner : 'gravel'; },
  // off, up to speed and to a stop again, to hear it in the settings
  tryEngine(corner = false) {   // corner: with a long sharp turn in it
    trying?.stop();
    trying = null;
    if (!ctx || ctx.state !== 'running') return;
    const e = trying = new Engine(), start = performance.now(), T = 2600;
    const step = () => {
      if (trying !== e) return;
      const k = (performance.now() - start) / T;
      if (k >= 1) { e.stop(); trying = null; return; }
      e.update(Math.min(1, k * 3, (1 - k) * 4), 0, 1, corner && k > 0.25 && k < 0.8 ? Math.min(1, (k - 0.25) * 6) : 0);
      setTimeout(step, 50);
    };
    step();
  },
  volume(v) { loud = v; if (master) master.gain.value = v; },
  // false until the browser lets audio play: it needs a click, tap or key press first (a controller isn't enough)
  ready() { return !!ctx && ctx.state === 'running'; },
  // a new engine voice, or null until the browser lets audio play (after the first tap, click or key)
  engine() { return ctx && ctx.state === 'running' ? new Engine() : null; },
  shot() { burst(0.18, 2400, 0.25); thump(0.12, 160, 0.3); },
  hit() { burst(0.25, 1600, 0.3); },
  wall() { burst(0.12, 900, 0.15); },
  boom() { burst(0.9, 1200, 0.6, 0.7); thump(0.6, 90, 0.6); },
  join() { thump(0.15, 440, 0.2); },
  collapse() { burst(1.6, 500, 0.7, 0.6); thump(1.2, 70, 0.7); },
  gate() { tone(0.09, 1320, 1320, 0.07, 'triangle'); tone(0.12, 1760, 1760, 0.06, 'triangle', 0.06); },
  tick() { tone(0.06, 900, 900, 0.08, 'square'); },
  good() { [523, 659, 784].forEach((f, i) => tone(0.25, f, f, 0.15, 'triangle', i * 0.08)); },
  bad() { tone(0.3, 220, 140, 0.15, 'square'); },
  buy() { tone(0.12, 988, 988, 0.12, 'triangle'); tone(0.3, 1319, 1319, 0.12, 'triangle', 0.08); },
  rocket() { burst(0.6, 3200, 0.3, 2); tone(0.5, 300, 900, 0.08, 'sawtooth'); },
  mortar() { thump(0.35, 140, 0.55); burst(0.3, 1500, 0.25); },
  zap() { tone(0.35, 120, 90, 0.18, 'sawtooth'); burst(0.3, 5000, 0.25, 3); },
  flame() { burst(0.45, 1100, 0.22, 0.7); burst(0.3, 260, 0.25, 0.6); },   // repeated while it burns
  laser() { tone(0.35, 1800, 250, 0.15, 'sawtooth'); },
  hoho() { for (let k = 0; k < 3; k++) { tone(0.22, 130, 95, 0.12, 'sawtooth', k * 0.28); tone(0.22, 195, 140, 0.05, 'square', k * 0.28); } },   // a bad Santa
  whoosh() { tone(0.45, 300, 70, 0.08, 'triangle'); },
  charge() { tone(0.55, 140, 620, 0.05, 'sawtooth'); tone(0.55, 143, 630, 0.04, 'square'); },   // a hermit's eyes
  groan() { tone(0.7, 150, 80, 0.12, 'sawtooth'); burst(0.5, 400, 0.08, 2); },
  splat() { burst(0.3, 900, 0.35, 0.8); thump(0.2, 90, 0.3); },
  splatSmall() { burst(0.12, 1200, 0.15); },
  baa() { for (let k = 0; k < 6; k++) tone(0.1, 390 - k * 12, 330 - k * 12, 0.16, 'sawtooth', k * 0.075); },
  lift() { tone(1.6, 90, 150, 0.1, 'sawtooth'); burst(0.2, 900, 0.15); },
  thud() { thump(0.25, 90, 0.4); burst(0.15, 700, 0.2); },
  roar() { tone(1.0, 170, 58, 0.3, 'sawtooth'); tone(0.9, 236, 80, 0.16, 'sawtooth', 0.04); burst(1.0, 900, 0.35, 1.5); },
  rumble() { thump(1.1, 45, 0.5); burst(1.0, 180, 0.25, 0.5); },             // a worm closing in under the ground
  erupt() { burst(0.9, 600, 0.6, 0.6); thump(0.7, 60, 0.7); tone(0.6, 220, 90, 0.15, 'sawtooth', 0.05); },
  warble() { for (let k = 0; k < 5; k++) tone(0.16, 520 + 260 * (k % 2), 760 - 200 * (k % 2), 0.08, 'sine', k * 0.13); },   // an alien
  slurp() { tone(0.35, 140, 420, 0.14, 'sawtooth'); burst(0.25, 600, 0.2, 0.7); },   // a tentacle grabbing
  // deaths (remains.js): a dinosaur's last roar and its pieces thudding down, a spider's crunching shell and legs
  // clattering, a bad Santa's puff of smoke with a fading laugh, a hermit's rising choir of light
  fallApart() {
    tone(1.3, 150, 40, 0.28, 'sawtooth'); tone(1.1, 210, 60, 0.14, 'sawtooth', 0.05); burst(0.5, 1400, 0.4, 0.8);
    for (let k = 0; k < 7; k++) { thump(0.3, 110 - k * 6, 0.35, 0.45 + k * 0.13 + Math.random() * 0.05); burst(0.15, 800, 0.15, 1, 0.45 + k * 0.13); }
  },
  crunch() {
    for (let k = 0; k < 6; k++) burst(0.08, 3800 - k * 300, 0.3, 2, k * 0.045);
    tone(0.5, 900, 140, 0.1, 'square', 0.05);
    for (let k = 0; k < 8; k++) burst(0.06, 2600, 0.14, 3, 0.4 + k * 0.07 + Math.random() * 0.04);   // legs clattering down
  },
  poof() {
    burst(1.4, 700, 0.45, 0.5); burst(0.9, 2500, 0.12, 0.7, 0.05);
    for (let k = 0; k < 3; k++) tone(0.3, 120 - k * 18, 80 - k * 12, 0.1 * (1 - k * 0.3), 'sawtooth', 0.3 + k * 0.35);
  },
  ascend() {
    [262, 330, 392, 523].forEach((f, i) => { tone(2.4, f, f * 2, 0.07, 'sine', i * 0.12); tone(2.4, f * 1.005, f * 2.01, 0.04, 'triangle', i * 0.12); });
    for (let k = 0; k < 10; k++) tone(0.18, 1800 + k * 220, 2400 + k * 220, 0.03, 'sine', 0.2 + k * 0.18);   // sparkles
  },
  freeze() { tone(0.6, 2400, 3600, 0.06, 'sine'); tone(0.5, 3200, 1800, 0.05, 'triangle', 0.05); burst(0.5, 6000, 0.25, 4); },   // an ice mine
  snap() { burst(0.08, 3000, 0.5, 2); thump(0.12, 220, 0.4); tone(0.1, 1400, 900, 0.1, 'square'); },   // a bear trap shutting
  fall() { tone(0.7, 500, 90, 0.12, 'triangle'); thump(0.3, 70, 0.4, 0.55); },   // into a pit
  splash() { burst(0.7, 700, 0.45, 0.5); thump(0.35, 120, 0.3); },
};
