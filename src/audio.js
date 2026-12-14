// Sounds synthesised at runtime (no asset files). Browsers only allow audio after a tap, click or key.
let ctx = null;
let noise = null;

function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, unlock, { passive: true });

function burst(dur, freq, gain, q = 1) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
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
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t, Math.random() * 0.5, dur);
}

function thump(dur, f0, gain) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(30, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination);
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
    (this.pan ? this.out.connect(this.pan) : this.out).connect(ctx.destination);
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
  }

  update(speed, pan, share) {
    const t = ctx.currentTime, v = Math.min(2.2, Math.max(0, speed));
    for (const [o, mul] of this.oscs) o.frequency.setTargetAtTime((38 + 30 * v) * mul, t, 0.12);
    this.lfo.frequency.setTargetAtTime(8 + 10 * v, t, 0.12);
    this.filter.frequency.setTargetAtTime(220 + 260 * v, t, 0.12);
    this.tread.gain.setTargetAtTime(0.5 * Math.min(1, v), t, 0.08);
    this.out.gain.setTargetAtTime((0.05 + 0.07 * Math.min(1.5, v)) * Math.sqrt(share), t, 0.1);
    if (this.pan) this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)) * 0.7, t, 0.1);
  }

  stop() {
    const t = ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.05);
    for (const n of [...this.oscs.map(o => o[0]), this.lfo, this.noise]) n.stop(t + 0.4);
    setTimeout(() => (this.pan || this.out).disconnect(), 600);
  }
}

export const sound = {
  // a new engine voice, or null until the browser lets audio play (after the first tap, click or key)
  engine() { return ctx && ctx.state === 'running' ? new Engine() : null; },
  shot() { burst(0.18, 2400, 0.25); thump(0.12, 160, 0.3); },
  hit() { burst(0.25, 1600, 0.3); },
  wall() { burst(0.12, 900, 0.15); },
  boom() { burst(0.9, 1200, 0.6, 0.7); thump(0.6, 90, 0.6); },
  join() { thump(0.15, 440, 0.2); },
  collapse() { burst(1.6, 500, 0.7, 0.6); thump(1.2, 70, 0.7); },
  splash() { burst(0.7, 700, 0.45, 0.5); thump(0.35, 120, 0.3); },
};
