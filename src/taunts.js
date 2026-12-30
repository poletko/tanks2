// Short victory dances ("taunts"). A monster that has destroyed a tank, or in Piran's defence got to the square, stops
// for a moment and shows off, each kind in its own way, with a shout in a bubble over it; it can be shot meanwhile.
// When the game is over, all of them that are left celebrate (`Coop.celebrate`). A tank that has destroyed another one
// spins its turret and hops (`cheerPose`): drawn only, it drives and shoots as always.
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { BODY_UP } from './monsters.js';

export const CHEER = 1.5;            // seconds a tank celebrates
const EASE = 0.25;                   // seconds into a taunt and out of it
const BUBBLE = 7, BUBBLE_VIEW = 0.095;   // a bubble's width: metres, and at least this share of the view
const TAUNTS = {   // seconds, shouts, sound
  zombie: [2.0, ['MOŽGANI!', 'NJAM!', 'HA HA HA!'], 'laugh'],
  bunny: [2.0, ['JUHU!', 'HOP HOP!'], 'laugh'],
  sheep: [2.2, ['BEEEE!', 'BE-HE-HE!'], 'baa'],
  dino: [2.4, ['ROAAAR!'], 'roar'],
  worm: [2.2, ['CMOK!', 'NJAM!'], 'slurp'],
  hermit: [2.6, ['HA HA HA!', 'MOJE!'], 'laugh'],
  santa: [2.4, ['HO HO HO!'], 'hoho'],
  alien: [2.4, ['BLUB BLUB!', 'ZMAGA!'], 'warble'],
  mosquito: [2.0, ['BZZZZ!', 'NJAM!'], 'buzz'],
  yeti: [2.4, ['UAAARGH!', 'HU HU HU!'], 'yeti'],
  snake: [2.2, ['SSSSS!'], 'hiss'],
  beetle: [2.2, ['HI HI HI!', 'FUJ!'], 'laugh'],
  spider: [2.2, ['MLASK!', 'HI HI HI!'], 'laugh'],
};
const CHEERS = ['BUM!', 'HA!', 'ADIJO!', 'JUHU!', 'ZADETEK!'];

const pick = a => a[Math.floor(Math.random() * a.length)];
const bubbles = new Map();   // text -> texture

function bubbleTexture(text) {
  if (bubbles.has(text)) return bubbles.get(text);
  const c = document.createElement('canvas'), W = c.width = 512, H = c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = '#fffdf2';
  g.strokeStyle = '#2a1a1a';
  g.lineWidth = 10;
  g.lineJoin = 'round';
  g.beginPath();   // rounded, with a tail down to the one shouting
  g.moveTo(50, 8);
  g.arcTo(W - 8, 8, W - 8, 140, 42);
  g.arcTo(W - 8, 140, 8, 140, 42);
  g.lineTo(W / 2 + 34, 140);
  g.lineTo(W / 2, H - 10);
  g.lineTo(W / 2 - 22, 140);
  g.arcTo(8, 140, 8, 8, 42);
  g.arcTo(8, 8, W - 8, 8, 42);
  g.closePath();
  g.fill();
  g.stroke();
  let size = 92;
  do g.font = `900 ${size}px system-ui, sans-serif`; while (g.measureText(text).width > W - 70 && (size -= 4) > 20);
  g.fillStyle = '#c8141e';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, W / 2, 78);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  bubbles.set(text, t);
  return t;
}

// monster z starts its taunt; loud: with its sound and a bubble
export function startTaunt(game, z, loud = true) {
  const [time, shouts, voice] = TAUNTS[z.kind];
  endTaunt(game, z);
  Object.assign(z, { taunt: time, tauntTime: 0, tauntFor: time, tauntScale: z.mesh ? z.mesh.scale.x : 1 });
  if (z.kind === 'hermit') Object.assign(z, { charge: 0, spot: null });
  if (z.kind === 'bunny') z.rig.root.rotation.order = 'ZYX';   // so it can turn over backwards whichever way it faces
  if (!loud) return;
  z.bubble = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.375),
    new THREE.MeshBasicMaterial({ map: bubbleTexture(pick(shouts)), transparent: true, depthWrite: false, depthTest: false }));
  z.bubble.renderOrder = 20;
  game.scene.add(z.bubble);
  sound[voice]();
}

export function endTaunt(game, z) {
  if (z.tauntTime == null) return;
  if (z.bubble) {
    game.scene.remove(z.bubble);
    z.bubble.geometry.dispose();
    z.bubble.material.dispose();
    z.bubble = null;
  }
  if (z.kind === 'zombie' && z.mesh) z.mesh.scale.setScalar(z.tauntScale);
  if (z.kind === 'bunny' && z.rig) z.rig.root.rotation.y = 0;
  z.taunt = 0;
  z.tauntTime = null;
}

// one step of z's taunt: what goes on in the monster itself (drawn with poseTaunt)
export function updateTaunt(game, z, dt, groundAt) {
  z.taunt -= dt;
  z.tauntTime += dt;
  if (z.taunt <= 0) return endTaunt(game, z);
  const T = z.tauntTime;
  if (z.kind === 'zombie') z.walk += dt * 14;
  else if (z.kind === 'bunny') z.walk += dt * 1.5;
  else if (z.kind === 'dino') {   // roaring and stamping
    z.gape = 1;
    z.low = 0;
    z.walk += dt * 9;
    if (Math.floor(T / 0.45) !== Math.floor((T - dt) / 0.45)) {
      game.cam.shake = Math.max(game.cam.shake || 0, 0.12);
      game.burst(z.x, z.y, 6, [150, 130, 100], 7, 0.4, 1.6);
    }
  } else if (z.kind === 'worm') z.angle += 5 * dt;   // its head going round and round
  else if (z.kind === 'hermit') z.angle += 1.5 * dt;
  else if (z.kind === 'santa') {
    z.arms = 1.1 + 0.25 * Math.sin(T * 14);
    z.walk += dt * 7;
  } else if (z.kind === 'alien') {
    z.angle += 6 * dt;
    z.pulse += 12 * dt;
  } else if (z.kind === 'mosquito') {   // looping round
    z.angle += 7 * dt;
    z.z += (5.5 + 1.2 * Math.sin(T * 8) - z.z) * Math.min(1, dt * 6);
    z.sits = Math.max(0, z.sits - dt * 4);
  } else if (z.kind === 'yeti') {   // drumming on its chest
    z.arms = 0.35 + 0.35 * Math.sin(T * 22);
    z.walk += dt * 7;
  } else if (z.kind === 'snake') z.walk += dt * 14;   // writhing
  else if (z.kind === 'beetle') {   // round and round with its ball
    z.angle += 5 * dt;
    z.walk += dt * 9;
  } else if (z.kind === 'spider') {   // whirling round on drumming legs
    z.angle += 4.5 * dt;
    z.vx = z.vy = 0;
    z.z = Math.max(groundAt(z.x, z.y), z.rig.feetHeight() - 1) + BODY_UP + 0.7 * Math.abs(Math.sin(T * 9));
    z.rig.update(z, dt, groundAt);
  }
}

// after z has been drawn as usual: the dance on top
export function poseTaunt(game, z) {
  const T = z.tauntTime, k = Math.max(0, Math.min(1, T / EASE, z.taunt / EASE));
  const hop = Math.abs(Math.sin(T * 6)) * k, root = z.rig && z.rig.root;
  if (z.kind === 'zombie') {   // jumping (nearer the camera) and swinging from side to side
    z.mesh.scale.setScalar(z.tauntScale * (1 + 0.4 * hop));
    z.mesh.rotation.z = z.angle + 0.9 * k * Math.sin(T * 6);
  } else if (z.kind === 'bunny') {   // somersaults
    root.position.z += 2.2 * Math.abs(Math.sin(T * Math.PI)) * k;
    root.rotation.y = -2 * Math.PI * (T % 1);   // it lasts a whole number of them
  } else if (z.kind === 'sheep') {   // a pirouette
    root.position.z += 1.4 * hop;
    root.rotation.z += 4 * Math.PI * smooth(T / z.tauntFor);
  } else if (z.kind === 'dino') {
    root.position.z += 0.6 * hop;
    root.rotation.z += 0.35 * k * Math.sin(T * 5);
  } else if (z.kind === 'hermit') {   // rising off the ground, arms to the sky, eyes ablaze
    root.position.z += 1.3 * k;
    for (const a of z.rig.arms) a.rotation.y += (-1.9 + 0.25 * Math.sin(T * 10) - a.rotation.y) * k;
    z.glow.position.z += 1.3 * k;
    z.glow.scale.multiplyScalar(1 + 3 * k);
  } else if (z.kind === 'santa') root.position.z += 0.8 * hop;   // shaking with laughter
  else if (z.kind === 'alien') root.position.z += 1.2 * hop;
  else if (['yeti', 'beetle', 'snake'].includes(z.kind)) root.position.z += 0.8 * hop;
  if (z.bubble) {
    const w = Math.max(BUBBLE, game.cam.view * BUBBLE_VIEW) * (0.6 + 0.4 * k) * (1 + 0.05 * Math.sin(T * 12));
    z.bubble.scale.set(w, w, 1);
    z.bubble.position.set(z.x, z.y + z.r + 1 + w * 0.2, 12);
    z.bubble.material.opacity = k;
  }
}

const smooth = u => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };

// a tank has destroyed another one
export function startCheer(game, t) {
  t.cheer = CHEER;
  t.player.label = { text: pick(CHEERS), time: game.time };
  game.burst(t.x, t.y, 18, t.player.color, 10, 0.8, 1.6);
  sound.cheer();
}

// how far its turret has spun and how high it is, `left` seconds before the end: two turns, two hops
export function cheerPose(left) {
  if (!(left > 0)) return [0, 0];
  const u = 1 - left / CHEER;
  return [4 * Math.PI * smooth(u), 0.9 * Math.abs(Math.sin(2 * Math.PI * u))];
}
