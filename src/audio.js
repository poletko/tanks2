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

// A tank's running engine: a low sawtooth rumble with a chugging beat, and a tread rattle while moving.
// update(speed, pan, share): speed 0 idle, 1 full normal speed (more when boosted); pan -1..1 from where the
// tank is on screen; share: 1 / number of tanks, so six engines aren't six times as loud.
class Engine {
  constructor() {
    const t = ctx.currentTime;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    (this.pan ? this.out.connect(this.pan) : this.out).connect(master);
    // engine: two detuned oscillators through a lowpass, amplitude-modulated by a square-wave "chug"
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 260;
    this.chug = ctx.createGain();
    this.chug.gain.value = 0.6;
    this.filter.connect(this.chug).connect(this.out);
    this.oscs = [['sawtooth', 1], ['square', 0.5]].map(([type, mul]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 42 * mul;
      o.connect(this.filter);
      o.start(t);
      return [o, mul];
    });
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'square';
    this.lfo.frequency.value = 9;
    const depth = ctx.createGain();
    depth.gain.value = 0.35;
    this.lfo.connect(depth).connect(this.chug.gain);
    this.lfo.start(t);
    // treads: looped noise through a band-pass, only while moving
    this.noise = ctx.createBufferSource();
    this.noise.buffer = noise;
    this.noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1400;
    band.Q.value = 0.9;
    this.tread = ctx.createGain();
    this.tread.gain.value = 0;
    this.noise.connect(band).connect(this.tread).connect(this.out);
    this.noise.start(t, Math.random());
    // tyre squeal for sharp turns at speed: a high, fluttering tone plus a narrow band of noise
    this.squeal = ctx.createGain();
    this.squeal.gain.value = 0;
    this.squeal.connect(this.out);
    this.screech = ctx.createOscillator();
    this.screech.type = 'triangle';
    this.screech.frequency.value = 1900;
    const flutter = ctx.createOscillator(), flutterDepth = ctx.createGain();
    flutter.frequency.value = 23;
    flutterDepth.gain.value = 70;
    flutter.connect(flutterDepth).connect(this.screech.frequency);
    const tone = ctx.createGain();
    tone.gain.value = 0.5;
    this.screech.connect(tone).connect(this.squeal);
    const hiss = ctx.createBiquadFilter();
    hiss.type = 'bandpass';
    hiss.frequency.value = 2700;
    hiss.Q.value = 6;
    this.noise.connect(hiss).connect(this.squeal);
    this.screech.start(t);
    flutter.start(t);
    this.flutter = flutter;
  }

  // speed: 1 = normal top speed; squeal 0-1: how hard the tank is cornering
  update(speed, pan, share, squeal = 0) {
    const t = ctx.currentTime, v = Math.min(2.2, Math.max(0, speed));
    for (const [o, mul] of this.oscs) o.frequency.setTargetAtTime((38 + 30 * v) * mul, t, 0.12);
    this.lfo.frequency.setTargetAtTime(8 + 10 * v, t, 0.12);
    this.filter.frequency.setTargetAtTime(220 + 260 * v, t, 0.12);
    this.tread.gain.setTargetAtTime(0.5 * Math.min(1, v), t, 0.08);
    this.squeal.gain.setTargetAtTime(squeal * 1.6, t, squeal > 0 ? 0.04 : 0.09);
    this.screech.frequency.setTargetAtTime(1700 + 500 * squeal + 150 * Math.min(1, v), t, 0.05);
    this.out.gain.setTargetAtTime((0.05 + 0.07 * Math.min(1.5, v)) * Math.sqrt(share), t, 0.1);
    if (this.pan) this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)) * 0.7, t, 0.1);
  }

  stop() {
    const t = ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.05);
    for (const n of [...this.oscs.map(o => o[0]), this.lfo, this.noise, this.screech, this.flutter]) n.stop(t + 0.4);
    setTimeout(() => (this.pan || this.out).disconnect(), 600);
  }
}

export const sound = {
  unlock,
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
  propeller() { tone(0.26, 92, 88, 0.06, 'sawtooth'); tone(0.26, 138, 131, 0.03, 'square'); },   // repeated while a plane flies
  gun() { burst(0.05, 2600, 0.14); },
  honk() { tone(0.35, 311, 311, 0.09, 'square'); tone(0.35, 392, 392, 0.09, 'square'); },   // the bus
  doors() { burst(0.25, 3800, 0.14, 1.5); tone(0.1, 620, 820, 0.06, 'triangle', 0.12); },   // somebody gets on
  whistle() { tone(0.7, 1500, 420, 0.08, 'sine'); },
  teleport() { tone(0.35, 300, 1800, 0.12, 'sine'); tone(0.35, 1500, 260, 0.08, 'triangle', 0.12); },
  mortar() { thump(0.35, 140, 0.55); burst(0.3, 1500, 0.25); },
  zap() { tone(0.35, 120, 90, 0.18, 'sawtooth'); burst(0.3, 5000, 0.25, 3); },
  flame() { burst(0.45, 1100, 0.22, 0.7); burst(0.3, 260, 0.25, 0.6); },   // repeated while it burns
  laser() { tone(0.35, 1800, 250, 0.15, 'sawtooth'); },
  hoho() { for (let k = 0; k < 3; k++) { tone(0.22, 130, 95, 0.12, 'sawtooth', k * 0.28); tone(0.22, 195, 140, 0.05, 'square', k * 0.28); } },   // a bad Santa
  laugh() { for (let k = 0; k < 5; k++) tone(0.11, 330 - k * 22, 235 - k * 18, 0.11, 'sawtooth', k * 0.13); },   // a monster gloating
  cheer() { [659, 784, 1047, 784, 1047].forEach((f, i) => tone(0.14, f, f, 0.1, 'square', i * 0.1)); },   // a tank that got another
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
  buzz() { for (let k = 0; k < 3; k++) tone(0.3, 620 + 60 * (k % 2), 560 + 110 * (k % 2), 0.05, 'sawtooth', k * 0.22); },   // a mosquito
  sip() { tone(0.28, 380, 900, 0.09, 'triangle'); burst(0.15, 2200, 0.08, 2); },
  hiss() { burst(0.8, 5200, 0.22, 1.5); burst(0.5, 7000, 0.1, 2, 0.15); },   // a snake
  yeti() { tone(0.9, 95, 210, 0.2, 'sawtooth'); tone(0.8, 140, 95, 0.14, 'sawtooth', 0.35); burst(0.9, 500, 0.2, 1); },
  roll() { thump(0.7, 70, 0.4); burst(0.6, 320, 0.3, 0.8); },   // a dung beetle's ball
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
