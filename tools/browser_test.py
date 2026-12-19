#!/usr/bin/env python3
"""Headless browser test: runs the game in Chrome via the DevTools protocol.

Checks that the game loads without errors, that demo bots drive and shoot for a while without ever
ending up inside a building, that a keyboard player can join and drive, that a (simulated) controller can
join, drive and aim, the editor, falling into the river, a bot lap of every race track, ammo and catch-up,
and shooting a house down (and it coming back).
Prints OK at the end, or exits with an error.

    python3 tools/browser_test.py [--shots DIR] [--seconds 20] [--only SECTION]
"""
import argparse
import asyncio
import base64
import functools
import http.server
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

import websockets

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
TANK_R = 1.5 * 0.7   # src/game.js TANK_R

# a fake controller in the W3C standard layout, driven from window.__pad
FAKE_PAD = """
window.__pad = null;
navigator.getGamepads = () => {
  const p = window.__pad;
  if (!p) return [];
  return [{ index: 0, id: 'Test Xbox Controller', connected: true, mapping: 'standard', axes: p.axes,
            buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!p.buttons[i], value: p.buttons[i] ? 1 : 0 })) }];
};
"""


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


CORRECTIONS = os.path.join(tempfile.mkdtemp(prefix='tank-corrections-'), 'corrections.json')
CUSTOM_TRACKS = os.path.join(os.path.dirname(CORRECTIONS), 'custom_tracks.json')


def serve(port):
    """the game's own server (tools/server.py), saving editor corrections to a temporary file"""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import server
    srv = server.make_server(port, CORRECTIONS, quiet=True, tracks=CUSTOM_TRACKS)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class Page:
    def __init__(self, ws):
        self.ws = ws
        self.next_id = 0
        self.errors = []
        self.logs = []
        self.pending = {}
        self.reader = asyncio.create_task(self.read())

    async def read(self):
        async for raw in self.ws:
            msg = json.loads(raw)
            if 'id' in msg and msg['id'] in self.pending:
                self.pending.pop(msg['id']).set_result(msg)
            elif msg.get('method') == 'Runtime.exceptionThrown':
                d = msg['params']['exceptionDetails']
                self.errors.append(d.get('exception', {}).get('description') or d.get('text'))
            elif msg.get('method') == 'Runtime.consoleAPICalled':
                p = msg['params']
                text = ' '.join(str(a.get('value', a.get('description', ''))) for a in p['args'])
                (self.errors if p['type'] == 'error' else self.logs).append(text)

    async def send(self, method, **params):
        self.next_id += 1
        fut = asyncio.get_running_loop().create_future()
        self.pending[self.next_id] = fut
        await self.ws.send(json.dumps({'id': self.next_id, 'method': method, 'params': params}))
        msg = await asyncio.wait_for(fut, 60)
        if 'error' in msg:
            raise RuntimeError(f"{method}: {msg['error']}")
        return msg['result']

    async def eval(self, expr):
        r = await self.send('Runtime.evaluate', expression=expr, returnByValue=True, awaitPromise=True)
        if 'exceptionDetails' in r:
            raise RuntimeError(f"eval failed: {expr}: {r['exceptionDetails']}")
        return r['result'].get('value')

    async def wait_for(self, expr, timeout=30):
        end = time.time() + timeout
        while time.time() < end:
            if await self.eval(expr):
                return
            await asyncio.sleep(0.2)
        raise AssertionError(f'timed out waiting for {expr}; errors: {self.errors}')

    async def key(self, code, key, vk, down):
        await self.send('Input.dispatchKeyEvent', type='keyDown' if down else 'keyUp', code=code, key=key,
                        windowsVirtualKeyCode=vk)

    async def advance(self, seconds):
        """wait until the game has simulated this many seconds (the software renderer is slow)"""
        start = await self.eval('window.game.time')
        await self.wait_for(f'window.game.time >= {start + seconds}', timeout=60)

    async def mouse(self, x, y, button='left', kind='click'):
        for t in (['mousePressed', 'mouseReleased'] if kind == 'click' else [kind]):
            await self.send('Input.dispatchMouseEvent', type=t, x=x, y=y, button=button, clickCount=1,
                            buttons=1 if button == 'left' else 2)

    async def press(self, code, key, vk=0):
        await self.key(code, key, vk, True)
        await self.key(code, key, vk, False)

    async def shot(self, path):
        r = await self.send('Page.captureScreenshot', format='png')
        with open(path, 'wb') as f:
            f.write(base64.b64decode(r['data']))


STATS = """(() => {
  const g = window.game, ts = g.players.map(p => p.tank).filter(t => t && t.alive);
  return { fps: g.fps, shots: g.shots, tanks: ts.length, bullets: g.bullets.length, particles: g.particles.length,
           clear: ts.length ? Math.min(...ts.map(t => g.map.tank.at(t.x, t.y))) : 99,
           scores: g.players.map(p => p.score), pos: ts.map(t => [t.x, t.y, t.angle, t.turret]) };
})()"""


async def open_page(cdp_port, url):
    req = urllib.request.Request(f'http://127.0.0.1:{cdp_port}/json/new?about:blank', method='PUT')
    target = json.load(urllib.request.urlopen(req))
    ws = await websockets.connect(target['webSocketDebuggerUrl'], max_size=64 * 2 ** 20)
    page = Page(ws)
    await page.send('Runtime.enable')
    await page.send('Page.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', source=FAKE_PAD)
    await page.send('Page.bringToFront')
    await page.send('Page.navigate', url=url)
    await page.wait_for('window.game && window.game.fps > 0 && !document.querySelector("#loading")', timeout=60)
    return page


async def destruction(args, base, cdp_port):
    """8. destruction: shells wear a house down until it collapses into rubble; everything comes back"""
    page = await open_page(cdp_port, base + '?demo=0')
    await page.wait_for('!!(window.game && window.game.destruction)')
    # a free-standing house near Tromostovje: 80-400 m2, its centroid inside its own outer ring
    # (window.__house is reused by the later steps of this section)
    r = await page.eval("""(() => { const g = window.game, d = g.destruction, B = g.map.buildings;
      const area = r => Math.abs(r.reduce((s, p, k) => k ? s + r[k - 1][0] * p[1] - p[0] * r[k - 1][1] : s, 0) / 2);
      const cen = r => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
      const i = B.findIndex(b => !b.k && area(b.o[0]) > 80 && area(b.o[0]) < 400 &&
                                 Math.hypot(cen(b.o[0])[0] - 490, cen(b.o[0])[1] - 555) < 200 &&
                                 g.map.tank.at(...cen(b.o[0])) < -1);
      const [cx, cy] = cen(B[i].o[0]);
      window.__house = { i, cx, cy };
      const castle = B.findIndex(b => b.k === 'castle');
      return { i, found: d.buildingAt(cx, cy, 0), none: d.buildingAt(10, 10, 0),
               hp: d.state[i].hp, max: d.state[i].max, castleSafe: d.state[castle].max === Infinity }; })()""")
    print(f"destruction: house {r['i']}, {r['max']} hit points")
    assert r['i'] >= 0 and r['found'] == r['i'] and r['none'] == -1, r
    assert 2 <= r['max'] <= 30 and r['hp'] == r['max'] and r['castleSafe'], r

    # a tank 5-10 m from the house with a clear line to it; the game stands still apart from what we step
    spot = await page.eval("""(() => { const g = window.game, d = g.destruction, h = window.__house;
      g.updateDemoPads = () => {};
      g.addDemoPlayer();
      for (let r = 5; r <= 10; r += 0.5) for (let a = 0; a < 6.3; a += 0.05) {
        const x = h.cx + Math.cos(a) * 30, y = h.cy + Math.sin(a) * 30;
        // walk in from 30 m out until the street gets narrow, then look along the ray
        for (let s = 30; s > 2; s -= 0.5) {
          const px = h.cx + Math.cos(a) * s, py = h.cy + Math.sin(a) * s;
          if (g.map.tank.at(px, py) < 2.5 || d.distance(h.i, px, py) > r) continue;
          let k = 0, qx = px, qy = py;
          while (k++ < 60 && g.map.shot.at(qx, qy) > 0.4) { qx -= Math.cos(a) * 0.3; qy -= Math.sin(a) * 0.3; }
          if (d.buildingAt(qx, qy) === h.i) return [px, py, a + Math.PI];
          break;
        } } })()""")
    assert spot, 'no spot to shoot the house from'
    window_tank = "(() => { const t = window.game.players[0].tank; t.x = %f; t.y = %f; t.turret = %f; t.invuln = 99; return true; })()" % tuple(spot)
    fire = """(() => { const g = window.game, t = g.players[0].tank; t.ammo = 5; g.fire(t);
      for (let k = 0; k < 60 * 5 && (k < 60 || g.bullets.length); k++) g.update(1 / 60);   // until it is gone
      return g.destruction.state[window.__house.i].hp; })()"""
    await page.eval(window_tank)
    hp1 = await page.eval(fire)
    await page.eval("window.game.setMode('race')")
    await page.eval(window_tank)
    assert await page.eval("window.game.mode") == 'race', 'no race tracks loaded'
    hp_race = await page.eval('window.game.destruction.state[window.__house.i].hp')   # whole again for the race
    hp2 = await page.eval(fire)
    await page.eval("window.game.setMode('battle')")
    print(f"destruction: one shell -> {hp1}/{r['max']} hit points, whole again for a race, then {hp2} there")
    # it bounces once: the house may take both; buildings fall in races too
    assert 1 <= r['max'] - hp1 <= 2 and hp_race == r['max'] and 1 <= hp_race - hp2 <= 2, (hp1, hp_race, hp2)
    # the shared wall of two houses: a hit there counts for one of them only
    r2 = await page.eval("""(() => { const g = window.game, d = g.destruction, B = g.map.buildings, seen = new Map();
      for (let i = 0; i < B.length; i++) {
        if (B[i].k || i === window.__house.i || d.state[i].max < 2) continue;
        for (const [x, y] of B[i].o[0]) {
          const key = x.toFixed(2) + ',' + y.toFixed(2), j = seen.get(key);
          if (j != null && j !== i) {
            const a = d.state[i].hp, b = d.state[j].hp;
            d.hit(x, y);
            return { lost: (a - d.state[i].hp) + (b - d.state[j].hp), i, j };
          }
          seen.set(key, i);
        } } })()""")
    print(f"destruction: shared wall of {r2['i']} and {r2['j']}: {r2['lost']} hit point lost")
    assert r2['lost'] == 1, r2
    # shoot the house down: it falls in COLLAPSE_TIME, uploading only its own vertices, and leaves open rubble
    r3 = await page.eval("""(() => { const g = window.game, d = g.destruction, h = window.__house, i = h.i;
      const ring = g.map.buildings[i].o[0], [x0, y0] = ring[0], [x1, y1] = ring[1];
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, l = Math.hypot(x1 - x0, y1 - y0);
      let nx = (y1 - y0) / l, ny = -(x1 - x0) / l;
      if (d.distance(i, mx + nx * 0.3, my + ny * 0.3) === 0) { nx = -nx; ny = -ny; }
      while (d.state[i].phase === 'standing') d.hit(mx + nx * 0.3, my + ny * 0.3);
      const city = g.world.city, R = city.ranges[i], pos = city.walls.geometry.attributes.position;
      g.update(1 / 60);
      const ranges = pos.updateRanges.map(u => [u.start, u.count]);
      const inside = ranges.every(([s, c]) => s >= R.wallStart * 3 && s + c <= R.wallEnd * 3);
      for (let k = 0; k < 120; k++) g.update(1 / 60);
      return { phase: d.state[i].phase, ranges: ranges.length, inside, tank: g.map.tank.at(h.cx, h.cy),
               shot: g.map.shot.at(h.cx, h.cy), top: pos.getZ(R.wallStart + 2), rubble: d.areas().length }; })()""")
    print(f"destruction: collapsed to {r3['phase']}, {r3['ranges']} upload range(s) inside its own, "
          f"field at the centre {r3['tank']:.1f} m (shells {r3['shot']:.1f} m), wall top {r3['top']:.2f} m")
    assert r3['phase'] == 'ruin' and r3['ranges'] > 0 and r3['inside'], r3
    assert r3['tank'] > 0 and r3['shot'] > 0 and r3['top'] == 0 and r3['rubble'] >= 1, r3
    if args.shots:
        await page.shot(os.path.join(args.shots, 'rubble.png'))
    # everything comes back: on switching to a race, after REBUILD_TIME with nobody on the rubble, on opening
    # the editor, and from the middle of a fall
    await page.eval("""(() => { const g = window.game, d = g.destruction, h = window.__house, i = h.i;
      const ring = g.map.buildings[i].o[0], [x0, y0] = ring[0], [x1, y1] = ring[1];
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, l = Math.hypot(x1 - x0, y1 - y0);
      let nx = (y1 - y0) / l, ny = -(x1 - x0) / l;
      if (d.distance(i, mx + nx * 0.3, my + ny * 0.3) === 0) { nx = -nx; ny = -ny; }
      window.__down = () => { while (d.state[i].phase === 'standing') d.hit(mx + nx * 0.3, my + ny * 0.3); };
      window.__step = s => { for (let k = 0; k < s * 60; k++) g.update(1 / 60); };
      window.__whole = () => { const s = d.state[i], c = g.world.city, R = c.ranges[i];
        return { phase: s.phase, full: s.hp === s.max, tank: g.map.tank.at(h.cx, h.cy), shot: g.map.shot.at(h.cx, h.cy),
                 top: c.walls.geometry.attributes.position.getZ(R.wallStart + 2), areas: d.areas().length,
                 meshes: g.scene.children.filter(m => m.material && m.material.map === d.texture).length }; };
      return 1; })()""")
    h = await page.eval('window.game.destruction.state[window.__house.i].h0')   # its height before the fall
    await page.wait_for('window.game.editor.available')
    await page.eval("window.game.setMode('race')")
    a = await page.eval('window.__whole()')
    await page.eval("window.game.setMode('battle')")
    b = await page.eval(f"""(() => {{ const g = window.game, h = window.__house, t = g.players[0].tank;
      window.__down(); window.__step(2);
      t.x = h.cx; t.y = h.cy; t.invuln = 999;
      window.__step(121);
      const parked = window.__whole().phase;
      t.x = {spot[0]}; t.y = {spot[1]};
      window.__step(1);
      return {{ parked, after: window.__whole().phase }}; }})()""")
    await page.eval('window.__down(); window.__step(2); window.game.editor.toggle()')
    c = await page.eval('window.__whole()')
    await page.eval('window.game.editor.toggle()')
    await page.eval("window.__down(); window.__step(0.5); window.game.setMode('race')")
    e = await page.eval('window.__whole()')
    print(f"destruction: race -> {a['phase']}; rubble with a tank on it after 121 s -> {b['parked']}, "
          f"tank gone -> {b['after']}; editor -> {c['phase']}; race mid-fall -> {e['phase']}, wall top {e['top']:.1f} m")
    assert a['phase'] == 'standing' and a['full'] and a['tank'] < 0 and a['shot'] < 0 and a['meshes'] == 0, a
    assert b == {'parked': 'ruin', 'after': 'standing'}, b
    assert c['phase'] == 'standing' and c['full'] and c['tank'] < 0 and c['areas'] == 0, c
    assert e['phase'] == 'standing' and e['areas'] == 0 and e['meshes'] == 0 and abs(e['top'] - h) < 0.01, (e, h)
    # a ruin doesn't count for hits: with one of two terraced houses down, a hit on their shared wall goes to the other
    await page.eval("window.game.setMode('battle')")
    f = await page.eval("""(() => { const g = window.game, d = g.destruction, B = g.map.buildings;
      const a = Math.min(%d, %d), b = Math.max(%d, %d);
      const shared = B[a].o[0].find(p => B[b].o[0].some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01));
      while (d.state[a].phase === 'standing') d.hit(shared[0], shared[1]);
      window.__step(2);
      const before = d.state[b].hp;
      d.hit(shared[0], shared[1]);
      return { ruin: d.state[a].phase, lost: before - d.state[b].hp }; })()""" % (r2['i'], r2['j'], r2['i'], r2['j']))
    # a tank somewhere only rubble could have let it in (off the intact city's reach): the ruin waits for it
    g = await page.eval("""(() => { const g = window.game, d = g.destruction, h = window.__house, t = g.players[0].tank;
      const n = g.map.tank.n, R = 0.5;
      let pocket = null;
      for (let c = 0; c < n * n && !pocket; c += 7) {
        const x = (c %% n + 0.5) * R, y = (Math.floor(c / n) + 0.5) * R;
        if (!g.reach[c] && g.map.tank.at(x, y) > 2 && g.map.water.at(x, y) > 2 && Math.hypot(x - h.cx, y - h.cy) > 60) pocket = [x, y];
      }
      window.__down(); window.__step(2);
      t.x = pocket[0]; t.y = pocket[1]; t.invuln = 999;
      window.__step(121);
      const waited = window.__whole().phase;
      t.x = %f; t.y = %f;
      window.__step(1);
      return { pocket, waited, after: window.__whole().phase }; })()""" % (spot[0], spot[1]))
    print(f"destruction: shared wall next to a ruin ({f['ruin']}) -> neighbour lost {f['lost']}; "
          f"tank off the city's reach at {g['pocket'][0]:.0f},{g['pocket'][1]:.0f} -> {g['waited']}, back -> {g['after']}")
    assert f == {'ruin': 'ruin', 'lost': 1}, f
    assert g['waited'] == 'ruin' and g['after'] == 'standing', g
    assert not page.errors, page.errors
    await page.ws.close()


async def step(page, frames):
    """run the game this many 1/60 s steps right away (the software renderer can be very slow)"""
    await page.eval(f'(() => {{ for (let i = 0; i < {frames}; i++) window.game.update(1 / 60); }})()')


async def step_until(page, cond, seconds=10):
    ok = await page.eval(f'''(() => {{ const g = window.game;
      for (let i = 0; i < {int(seconds * 60)} && !({cond}); i++) g.update(1 / 60); return !!({cond}); }})()''')
    assert ok, f'never true within {seconds} s of game time: {cond}; errors: {page.errors}'


async def tap(page, code, key, vk):
    """hold a key for a couple of game steps, so the game's polling sees the press"""
    await page.key(code, key, vk, True)
    await step(page, 2)
    await page.key(code, key, vk, False)
    await step(page, 2)


async def pad_press(page, buttons):
    """hold controller buttons for a couple of game steps"""
    await page.eval(f"window.__pad = {{ axes: [0, 0, 0, 0], buttons: {{ {', '.join(f'{b}: true' for b in buttons)} }} }}")
    await step(page, 2)
    await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
    await step(page, 2)


async def shop(args, base, cdp_port):
    """9. math break after a race: names, questions, coins, the shop; then every special weapon"""
    page = await open_page(cdp_port, base + '?race=1&laps=1')
    # 5000 questions: whole answers within 0-30 that fit the two digit wheels
    r = await page.eval("""import('./src/quiz.js').then(m => { let bad = [], longest = 0;
      for (let i = 0; i < 5000; i++) { const q = m.makeQuestion();
        longest = Math.max(longest, q.text.length);
        if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 30 || !q.text) bad.push(q); }
      return { bad: bad.slice(0, 3), longest }; })""")
    print(f"quiz: 5000 questions, longest {r['longest']} characters, bad {r['bad']}")
    assert not r['bad'], r
    # the choice deck (social studies or English): every question once per round, three different options, the right one among them
    r = await page.eval("""import('./src/quiz.js').then(m => { const d = m.CHOICES;
      const n = d.length, seen = new Set(), bad = [];
      for (let i = 0; i < n; i++) { const q = m.makeChoice(); seen.add(q.text);
        if (q.options.length !== 3 || new Set(q.options).size !== 3 || !(q.answer >= 0) ||
            q.options[q.answer] !== d.find(e => e[0] === q.text)[1]) bad.push(q); }
      return { n, seen: seen.size, bad: bad.slice(0, 3), subject: m.QUIZ_SUBJECT }; })""")
    print(f"quiz: {r['n']} choice questions, {r['seen']} different in one round, bad {r['bad']}; asking {r['subject']}")
    assert r['seen'] == r['n'] and not r['bad'], r
    choice = r['subject'] != 'math'
    # a controller without the standard layout (a Shanwan PS3 clone): its D-pad as a hat axis, or as the last two axes
    r = await page.eval("""import('./src/input.js').then(({ Pad }) => {
      const run = (frames) => { const p = new Pad('x', 'pad', 0, 'SHANWAN PS3 GamePad'), out = [];
        for (const axes of frames) { p.poll([{ connected: true, mapping: '', buttons: [], axes }]); out.push([...p.held].filter(h => ['dup', 'ddown', 'dleft', 'dright'].includes(h)).join()); }
        return out; };
      const rest = 9 / 7, hat = [[0, 0, 0, 0, 0, 0, 0, 0, 0, rest], [0, 0, 0, 0, 0, 0, 0, 0, 0, -1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1 / 7],
                                 [0, 0, 0, 0, 0, 0, 0, 0, 0, 5 / 7], [0, 0, 0, 0, 0, 0, 0, 0, 0, rest]];
      const pair = [[0, 0, -1, 0, 0, -1, 0, 0], [0, 0, -1, 0, 0, -1, 0, 1], [0, 0, -1, 0, 0, -1, 1, 0]];
      const trig = [[0, 0, 0, 0, 0.4, 0], [0, 0, 0, 0, 0, 1]];   // a trigger part way: not a D-pad
      return { hat: run(hat), pair: run(pair), trig: run(trig) }; })""")
    print(f"non-standard controller D-pad: {r}")
    assert r['hat'] == ['', 'dup', 'ddown', 'dleft', ''] and r['pair'] == ['', 'ddown', 'dright'] and r['trig'] == ['', ''], r

    # names: the keyboard joins as Klara (pink); the controller as Žiga; X switches Žiga to the next free name
    await tap(page, 'Space', ' ', 32)
    await pad_press(page, [0])
    names = await page.eval('window.game.players.map(p => p.name).join(",")')
    await pad_press(page, [2])
    renamed = await page.eval('window.game.players[1].name + " " + window.game.players[1].color.join(",")')
    print(f"names: joined as {names}; X in the race lobby -> {renamed}")
    assert names == 'Klara,Žiga' and renamed.startswith('Tilen '), (names, renamed, await page.eval(
        'JSON.stringify([window.game.mode, window.game.race.state, [...window.game.input.pads.keys()], window.game.players.map(p => p.padId)])'))
    # the controller leaves, so only the keyboard player answers below
    await pad_press(page, [1])
    assert await page.eval('window.game.players.length') == 1

    # a race ends: the math break opens and holds the game
    await page.eval("""(() => { const g = window.game, p = g.players[0];
      g.quizClock = 600; g.startRace(); g.race.state = 'racing'; p.race.finished = 61; })()""")
    await step_until(page, '!!g.quiz')
    await page.wait_for('!document.querySelector("#quiz").hidden && document.querySelectorAll(".qcard").length === 1')
    answer = lambda: page.eval('window.game.quiz.slots[0].answer')
    coins = lambda: page.eval('window.game.bank.coins("Klara")')

    async def type_answer(n):
        for ch in (str(n + 1) if choice else f'{n:02d}'):   # a choice: its key 1-3
            await page.press(f'Digit{ch}', ch, 48 + int(ch))
        await page.press('Enter', 'Enter', 13)

    a = await answer()
    await type_answer(a)
    c1 = await coins()
    msg = await page.eval('window.game.quiz.slots[0].msg[0]')
    print(f"quiz: right answer {a} -> {c1} coins ({msg})")
    assert c1 == 3, c1
    # three wrong tries on one question (two on a choice, both wrong options): a coin less, the solution shown, a new question
    await step_until(page, 'g.quiz.slots[0].solved <= 0')
    a = await answer()
    if choice:
        right = await page.eval('window.game.quiz.slots[0].options[window.game.quiz.slots[0].answer]')
        for w in [i for i in range(3) if i != a]:
            await type_answer(w)
        await page.eval("window.game.bank.mistake('Klara')")   # the third mistake costs the coin
        expect = 'Pravilno je: ' + right.rstrip('.')
    else:
        for _ in range(3):
            await type_answer((a + 1) % 31)
        expect = f'Pravilno je {a}'
    c2 = await coins()
    msg = await page.eval('window.game.quiz.slots[0].msg[0]')
    print(f"quiz: wrong tries -> {c2} coins ({msg})")
    assert c2 == 2 and msg.startswith(expect), (c2, msg)
    # two more right answers (the second one with the digit wheels: up/down and left/right, A to submit)
    a = await answer()
    await type_answer(a)
    await step_until(page, 'g.quiz.slots[0].solved <= 0')
    a = await answer()
    if choice:   # down (S) from the first option to the right one
        for _ in range(a):
            await tap(page, 'KeyS', 's', 83)
    else:
        await page.press('Backspace', 'Backspace', 8)
        await page.press('Backspace', 'Backspace', 8)
        tens, ones = divmod(a, 10)
        for _ in range(ones):
            await tap(page, 'KeyW', 'w', 87)
        await tap(page, 'KeyA', 'a', 65)
        for _ in range(tens):
            await tap(page, 'KeyW', 'w', 87)
    shown = await page.eval('window.game.quiz.slots[0].value()')
    await tap(page, 'Space', ' ', 32)
    await step_until(page, 'g.quiz.slots[0].mode === "shop"')
    c3 = await coins()
    print(f"quiz: {'picked option' if choice else 'wheels showed'} {shown} for {a}; after 3 right answers {c3} coins, the shop is open")
    assert shown == a and c3 == 8, (shown, a, c3)
    if args.shots:
        await page.shot(os.path.join(args.shots, 'quiz.png'))
    # buy a rocket (the first tile), try a laser without enough coins, then NAPREJ
    await tap(page, 'Space', ' ', 32)
    await tap(page, 'KeyD', 'd', 68)
    await tap(page, 'KeyD', 'd', 68)
    for _ in range(4):
        await tap(page, 'KeyS', 's', 83)   # down to the last row, onto NAPREJ
    r = await page.eval("""(() => { const g = window.game, s = g.quiz.slots[0];
      return [g.bank.coins('Klara'), g.bank.count('Klara', 'raketa'), s.tile, JSON.parse(localStorage['tromostovje.bank']).people.Klara.coins]; })()""")
    print(f"shop: bought a rocket -> {r[0]} coins, {r[1]} rockets, saved {r[3]} coins; on tile {r[2]}")
    assert r[0] == 4 and r[1] == 3 and r[3] == 4 and r[2] == 11, r
    race_clock = await page.eval('window.game.race.state')
    await tap(page, 'Space', ' ', 32)
    await step_until(page, '!g.quiz', 1)
    assert race_clock == 'done', race_clock
    print("quiz: closed after NAPREJ")
    assert not page.errors, page.errors
    await page.ws.close()

    # the weapons, in battle: tanks parked on an open street, everyone facing east
    page = await open_page(cdp_port, base + '?demo=4')
    r = await page.eval("""(() => { const g = window.game, f = g.map.tank;
      g.updateDemoPads = () => {};
      for (const pad of g.fakePads) { pad.move = [0, 0]; pad.held = new Set(); pad.aim = null; }
      // a straight stretch: 60 m east of the spot clear of walls (for tanks and shells)
      let spot = null;
      for (let r = 0; r < 300 && !spot; r += 3) for (let a = 0; a < 6.3 && !spot; a += 0.2) {
        const x = 490 + Math.cos(a) * r, y = 555 + Math.sin(a) * r;
        let ok = true;
        for (let d = 0; d <= 60 && ok; d += 1) ok = f.at(x + d, y) > 3.5 && g.map.shot.at(x + d, y) > 3 && g.map.water.at(x + d, y) > 3;
        if (ok) spot = [x, y];
      }
      window.__spot = spot;
      const [x, y] = spot, ts = g.players.map(p => p.tank);
      // shooter at x; targets 20 m and 22.5 m east (side by side), 30 m east, 45 m east
      [[0, 0], [20, 0], [22.5, 0], [45, 0]].forEach(([dx, dy], i) => {
        Object.assign(ts[i], { x: x + dx, y: y + dy, angle: 0, turret: 0, invuln: 0, hp: 3 }); });
      // shells the demo bots fired before they were stopped would otherwise hit the targets now and then
      window.__reset = () => { for (const b of g.bullets) g.scene.remove(b.mesh); g.bullets = []; g.weapons.clear(); }
      const place = () => g.players.forEach((p, i) => { const t = p.tank;
        if (!t || !t.alive) { g.spawn(p); }
        const k = [[0, 0], [20, 0], [22.5, 0], [45, 0]][i];
        Object.assign(p.tank, { x: x + k[0], y: y + k[1], angle: 0, turret: 0, invuln: 0, hp: 3, shield: 0, sinking: 0 }); });
      const clear = window.__reset;
      window.__reset = () => { clear(); place(); };
      window.__step = s => { for (let i = 0; i < s * 60; i++) { g.update(1 / 60); g.players.forEach(p => p.respawn = 99); } };
      window.__hp = () => g.players.map(p => p.tank && p.tank.alive ? p.tank.hp : 0);
      const bank = g.bank, me = g.players[0].name;
      bank.person(me).items = { raketa: 1, mina: 1, minomet: 1, tesla: 1, laser: 1 };
      return [spot, me]; })()""")
    assert r[0], 'no open stretch of street'
    results = {}
    for key, steps in (('laser', 0.2), ('raketa', 1.0), ('tesla', 0.2)):
        results[key] = await page.eval(f"""(() => {{ const g = window.game, t = g.players[0].tank;
          window.__reset(); g.weapons.use(t, '{key}'); window.__step({steps});
          return window.__hp(); }})()""")
    # the mortar: held for 30 m of range ... no: aimed straight at the third tank, 45 m away
    results['minomet'] = await page.eval("""(() => { const g = window.game, t = g.players[0].tank;
      window.__reset(); t.aim = 45; g.weapons.release(t, false); window.__step(1.5); return window.__hp(); })()""")
    # the mine: dropped behind the shooter, then the 20 m tank drives over it once it is armed
    results['mina'] = await page.eval("""(() => { const g = window.game, t = g.players[0].tank;
      window.__reset(); g.weapons.use(t, 'mina'); const m = g.weapons.mines[0];
      const v = g.players[1].tank; window.__step(0.5); v.x = m.x; v.y = m.y; window.__step(0.1);
      const early = window.__hp()[1]; window.__step(0.6); v.x = m.x; v.y = m.y; window.__step(0.2);
      return [...window.__hp(), early]; })()""")
    # the flamethrower: 2 damage at 10 m, none at 20 m or beside the cone, and it burns out; then walls stop it
    fire = await page.eval("""(() => { const g = window.game, [t, v, w, u] = g.players.map(p => p.tank), W = g.weapons;
      g.bank.person(t.player.name).items.plamen = 2; window.__reset();
      const ts = g.players.map(p => p.tank), [x, y] = window.__spot;
      ts[1].x = x + 10; ts[3].x = x + 6; ts[3].y = y + 6 ; ts[2].x = x + 21;
      W.use(ts[0], 'plamen'); window.__step(0.5); const puffs = W.flames.puffs.length; window.__step(2.1);
      const hp = window.__hp(), out = { hp, puffs, burning: W.streams.length }; window.__step(1.2); out.left = W.flames.puffs.length;
      // facing a wall: nothing burns behind it, and the house takes hits
      window.__reset();
      const a0 = g.players[0].tank, b = g.players[1].tank, shot = g.map.shot;
      find: for (let a = 0; a < 6.3; a += 0.05) for (let r = 4; r < 60; r += 0.5) {
        const X = x + Math.cos(a) * r, Y = y + Math.sin(a) * r;
        if (shot.at(X, Y) > 0.4) continue;
        const i = g.destruction.buildingAt(X, Y, 1, true);
        if (i < 0 || !(g.destruction.state[i].hp > 5) || g.destruction.state[i].max === Infinity) continue find;
        const k = r - 5;
        Object.assign(a0, { x: x + Math.cos(a) * k, y: y + Math.sin(a) * k, turret: a });
        Object.assign(b, { x: x + Math.cos(a) * (r + 4), y: y + Math.sin(a) * (r + 4) });
        const h0 = g.destruction.state[i].hp;
        W.streams = []; W.use(a0, 'plamen');
        for (let n = 0; n < 160; n++) W.updateStreams(1 / 60);
        out.wall = [b.hp, h0 - g.destruction.state[i].hp]; break find; }
      window.__reset(); delete g.bank.person(a0.player.name).items.plamen;
      return out; })()""")
    print(f"weapons: flamethrower {fire}")
    assert fire['hp'] == [3, 1, 3, 3] and fire['puffs'] > 30 and fire['burning'] == 0 and fire['left'] == 0, fire
    assert fire['wall'] == [3, 3], fire
    # a mine nobody touches goes off by itself after 10 s
    fuse = await page.eval("""(() => { const g = window.game, t = g.players[0].tank;
      g.bank.person(t.player.name).items.mina = 1; window.__reset(); g.weapons.use(t, 'mina');
      window.__step(9.8); const before = g.weapons.mines.length; window.__step(0.4);
      return [before, g.weapons.mines.length]; })()""")
    print(f"weapons: untouched mine at 9.8 s / 10.2 s: {fuse}")
    assert fuse == [1, 0], fuse
    # a destroyed tank comes back on screen, not at Tromostovje
    seen = await page.eval("""(() => { const g = window.game, [hw, hh] = g.halfView(g.cam.view);
      for (let k = 0; k < 20; k++) { const [x, y] = g.spawnPoint();
        if (Math.abs(x - g.cam.x) > hw || Math.abs(y - g.cam.y) > hh) return [x, y, g.cam.x, g.cam.y, hw, hh]; }
      return true; })()""")
    print(f"respawn on screen: {seen}")
    assert seen is True, seen
    left = await page.eval('JSON.stringify(window.game.bank.person(window.game.players[0].name).items)')
    print(f"weapons (hp of shooter, 20 m, 22.5 m, 45 m): {results}; left {left}")
    assert results['laser'][:4] == [3, 1, 1, 1], results     # the beam goes through all three: 2 damage each
    assert results['raketa'][:4] == [3, 1, 1, 3], results    # blast at the first tank catches the one beside it
    assert results['tesla'][:4] == [3, 2, 2, 3], results     # jumps from the first tank to the one 2.5 m away
    assert results['minomet'][:4] == [3, 3, 3, 1], results   # lands on the far tank
    assert results['mina'][4] == 3 and results['mina'][1] == 1, results   # not before it is armed, then 2 damage
    assert left == '{"raketa":0,"mina":0,"minomet":0,"tesla":0,"laser":0}', left
    # a rocket into a house: three hits off it (destruction.js)
    r = await page.eval("""(() => { const g = window.game, d = g.destruction, t = g.players[0].tank;
      let best = null;
      for (let i = 0; i < d.state.length && !best; i++) { const s = d.state[i];
        if (s.max === Infinity || s.max < 8 || s.phase !== 'standing') continue;
        const b = g.map.buildings[i], ring = b.rings ? b.rings[0] : b.pts;
        if (!ring) continue; }
      // aim from the shooter at the nearest standing building along any direction
      for (let a = 0; a < 6.3 && !best; a += 0.05) {
        for (let r = 2; r < 60; r += 0.5) { const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
          if (g.map.shot.at(x, y) < 0.4) { const i = d.buildingAt(x, y, 1.0, true);
            if (i >= 0 && d.state[i].max !== Infinity && d.state[i].hp > 4) best = [a, i]; break; } } }
      if (!best) return null;
      const [a, i] = best, hp0 = d.state[i].hp;
      t.turret = a; g.bank.person(t.player.name).items.raketa = 1; g.weapons.use(t, 'raketa'); window.__step(1.5);
      return [i, hp0, d.state[i].hp]; })()""")
    print(f"weapons: rocket into building {r[0]}: hit points {r[1]} -> {r[2]}")
    assert r and r[1] - r[2] == 3, r
    if args.shots:   # with an item each, so their icons show beside the tanks and on the chips
        await page.eval("""(() => { const g = window.game, keys = ['laser', 'tesla', 'mina', 'shield'];
          g.players.forEach((p, k) => { g.bank.person(p.name).items[keys[k % 4]] = 2; p.item = null; });
          g.update(1 / 60); return 1; })()""")
        await page.shot(os.path.join(args.shots, 'weapons.png'))
    assert not page.errors, page.errors
    await page.ws.close()


async def castle(args, base, cdp_port):
    """castle defence: the elevator, a full circle of the walls with overtaking, mines without a timer, a player's own
    questions while the others play, waves, walls that fall, and the end"""
    page = await open_page(cdp_port, base + '?castle=1&demo=3')
    r = await page.eval("""(() => { const g = window.game, c = g.castle, real = g.update.bind(g);
      g.update = () => {}; g.updateDemoPads = () => {};
      const st = window.__st = (s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(i); real(1 / 60); } };
      const pads = window.__pads = g.fakePads; pads.forEach(p => { p.move = [0, 0]; p.held = new Set(); p.aim = null; });
      const still = () => pads.forEach(p => { p.move = [0, 0]; });
      const go = window.__go = (p, x, y, k = 1) => { const t = p.tank, a = Math.atan2(y - t.y, x - t.x); g.pad(p).move = [Math.cos(a) * k, -Math.sin(a) * k]; };
      const D = c.deck, L = c.lift, [a, b, d] = g.players, out = { mode: g.mode, state: c.state };
      st(0.2); c.start(); out.start = [c.state, c.wave, g.weapons.count(a, 'mina'), g.players.map(p => +g.map.tank.at(p.tank.x, p.tank.y).toFixed(1))];
      out.liftRoom = +g.map.tank.at(L.x + L.out[0] * 3, L.y + L.out[1] * 3).toFixed(1);
      // a mine outlasts its usual fuse
      g.weapons.use(a.tank, 'mina'); a.tank.x += L.out[0] * 4; a.tank.y += L.out[1] * 4;
      c.timer = 99; st(13); out.mines = [g.weapons.mines.length, g.weapons.count(a, 'mina')]; g.weapons.clear();
      // up: all three drive onto the platform one after another
      out.up = [];
      for (const p of g.players) {
        let n = 0;
        while (p.tank.z < 8 && n++ < 1500) { c.timer = 99; if (Math.hypot(p.tank.x - L.x, p.tank.y - L.y) > 0.8 && !p.tank.riding && !L.moving && L.z === 0) go(p, L.x, L.y); else still(); st(1 / 60); }
        still(); const m = n; n = 0;
        const gi = D.lift, to = D.pts[(gi + g.players.indexOf(p) * 5 + 4) % D.n];
        while (D.at(p.tank.x, p.tank.y) < 2 && n++ < 400) { c.timer = 99; go(p, ...D.pts[gi]); st(1 / 60); }
        while (Math.hypot(p.tank.x - to[0], p.tank.y - to[1]) > 0.8 && n++ < 800) { c.timer = 99; go(p, ...to); st(1 / 60); }
        still(); out.up.push([+p.tank.z.toFixed(1), +D.at(p.tank.x, p.tank.y).toFixed(1), m]);
      }
      // a full circle both ways: b stands on the centreline, d drives at half speed, a has to pass both
      for (const dir of [1, -1]) {
        const N = D.n, at = t => D.nearest(t.x, t.y), set = (p, i) => { [p.tank.x, p.tank.y] = D.pts[((i % N) + N) % N]; };
        set(a, 0); set(d, dir * 12); set(b, dir * 150);
        let done = 0, slow = 0, last = at(a.tank), lastD = at(d.tank), n = 0, clear = 9, passed = 0, gap = 12, steer = 0;
        const fall = [];
        while (done < N && n++ < 60 * 60) {
          c.timer = 99;
          const turn = (p, lane, k) => { const i = at(p.tank), j = (((i + dir * 4) % N) + N) % N, [x, y] = D.pts[j], [ox, oy] = D.out[j]; go(p, x + ox * lane, y + oy * lane, k); };
          const near = [b, d].some(q => Math.hypot(q.tank.x - a.tank.x, q.tank.y - a.tank.y) < 11);
          turn(a, near ? 2.2 : 0, 1); turn(d, -1.6, 0.5);
          st(1 / 60);
          const i = at(a.tank), j = at(d.tank), w = v => ((v * dir + N * 1.5) % N) - N / 2;
          done += w(i - last); slow += w(j - lastD); last = i; lastD = j;
          clear = Math.min(clear, D.at(a.tank.x, a.tank.y));
          if (a.tank.z < 8) fall.push(n);
        }
        out[dir > 0 ? 'circle' : 'back'] = { secs: +(n / 60).toFixed(1), done: done >= N, passedSlow: done - slow > 12, clear: +clear.toFixed(2), fell: fall.length };
      }
      out.length = Math.round(D.length);
      // down again
      still(); let n = 0; [a.tank.x, a.tank.y] = D.pts[D.lift];
      while (a.tank.z > 0 && n++ < 1500) { c.timer = 99; if (L.up) { if (!a.tank.riding) go(a, L.x, L.y); } else still(); st(1 / 60); }
      still(); st(0.5); n = 0; while (Math.hypot(a.tank.x - L.x, a.tank.y - L.y) < 7 && n++ < 300) { c.timer = 99; go(a, L.x + L.out[0] * 20, L.y + L.out[1] * 20); st(1 / 60); }
      still(); out.down = [a.tank.z, +g.map.tank.at(a.tank.x, a.tank.y).toFixed(1), n < 300];
      return out; })()""")
    print(f"castle: {r}")
    assert r['mode'] == 'castle' and r['state'] == 'lobby' and r['start'][:3] == ['prepare', 1, 6] and min(r['start'][3]) > 1, r
    assert r['mines'] == [1, 5], r
    assert all(u[0] > 8 and u[1] > 1 for u in r['up']), r
    for way in ('circle', 'back'):
        assert r[way]['done'] and r[way]['passedSlow'] and r[way]['clear'] > TANK_R - 0.15 and not r[way]['fell'], r
    assert r['down'][0] == 0 and r['down'][1] > 1 and r['down'][2], r
    if args.shots:
        await page.eval("window.__st(0.1)")
        await asyncio.sleep(2)   # game.update is replaced here: game.time doesn't move on its own
        await page.shot(os.path.join(args.shots, 'castle_prepare.png'))
    # a wave: shells from the walls hit what is seen under the aim, monsters wear the walls down, then the next wave
    r = await page.eval("""(() => { const g = window.game, c = g.castle, st = window.__st, D = c.deck, [a, b, d] = g.players, out = {};
      g.players.forEach((p, k) => { const i = k * 60; [p.tank.x, p.tank.y] = D.pts[i]; p.tank.z = 8.4; });
      c.startWave(); out.wave = [c.state, c.waveSize];
      c.spawnTimer = 99;   // nothing else comes while the aim is checked
      // a zombie 25 m out, where the screen shows it straight ahead of the barrel
      const i = D.nearest(632, 278), [ox, oy] = D.out[i]; [a.tank.x, a.tank.y] = D.pts[i]; a.tank.turret = Math.atan2(oy, ox); a.tank.cooldown = 0;
      const [gx, gy] = c.below(a.tank.x, a.tank.y, 9.4), z = c.addZombie(gx + ox * 25, gy + oy * 25); z.speed = 0;
      for (let k = 0; k < 2; k++) { g.fire(a.tank); st(0.8); }
      out.shot = z.dead;
      c.spawnTimer = 0; const w0 = c.strength;
      let n = 0; const kinds = new Set();
      while (c.state === 'wave' && n++ < 90) { st(1, () => g.players.forEach(p => { p.tank.hp = 5; })); c.zombies.forEach(z => kinds.add(z.kind));
        if (n > 45) c.zombies.forEach(z => g.damage(z, 99, a.tank)); }
      out.after = [c.state, c.wave, +w0.toFixed(2), +c.strength.toFixed(2), n, [...kinds]];
      // a later wave with everything in it: nobody at the guns, so the walls come down and the castle with them
      c.wave = 7; c.startWave(); n = 0; kinds.clear(); let rocks = 0, hurt = 0;
      while (c.state === 'wave' && n++ < 400) { st(1, () => { rocks = Math.max(rocks, c.rocks.length); g.players.forEach(p => { if (p.tank.hp < 5) { hurt++; p.tank.hp = 5; } }); }); c.zombies.forEach(z => kinds.add(z.kind));
        if (n === 25) out.mid = +c.strength.toFixed(2); }
      out.end = [c.state, +c.strength.toFixed(2), n, [...kinds].sort(), rocks, hurt, g.players.map(p => p.out)];
      st(2); out.fallen = g.destruction.state[c.main].phase;
      // again, and everyone destroyed
      c.start(); out.again = [c.state, c.strength, g.destruction.state[c.main].phase, g.players.map(p => p.tank.alive)];
      c.startWave(); for (const p of g.players) g.killTank(p.tank); st(0.1); out.dead = [c.state, c.strength > 0.9];
      g.setMode('battle'); st(0.2);
      out.battle = [g.mode, g.players.map(p => [p.tank.maxHp, p.tank.z]), +g.map.shot.at(630, 270).toFixed(1) < 0];
      return out; })()""")
    print(f"castle: {r}")
    assert r['wave'][0] == 'wave' and r['shot'] and r['after'][:2] == ['prepare', 2] and r['after'][4] > 45, r
    assert r['end'][0] == 'over' and r['end'][1] == 0 and r['end'][3] == ['bunny', 'dino', 'hermit', 'santa', 'spider', 'zombie'], r
    assert r['end'][4] > 0 and r['end'][5] > 0 and all(r['end'][6]) and r['fallen'] == 'ruin', r
    assert r['again'][0] == 'prepare' and r['again'][1] == 1 and r['again'][2] == 'standing' and all(r['again'][3]), r
    assert r['dead'] == ['over', True] and r['battle'] == ['battle', [[3, 0]] * 3, True], r
    # every boss in turn: it comes with a banner and a golden glow, does its harm to the walls or the tanks on them,
    # and dies its own death
    r = await page.eval("""(() => { const g = window.game, c = g.castle, st = window.__st, D = c.deck, out = {};
      g.setMode('castle'); c.start(); st(0.1);
      out.queued = []; out.boss = {};
      const hitWall = c.hitWall.bind(c); let wall = 0;
      c.hitWall = (seg, n) => { if (c.state === 'wave' && c.walls[seg] > 0) wall += n; hitWall(seg, n); };
      for (let n = 1; n <= 7; n++) {
        c.wave = n; c.startWave(); out.queued.push(c.queue.filter(k => k.startsWith('boss:')).join());
        c.queue = []; c.spawnTimer = 99;
        for (const z of c.zombies) z.dead = true;
        g.players.forEach((p, k) => { const i = 10 + k * 70; [p.tank.x, p.tank.y] = D.pts[i]; p.tank.z = 8.4; p.tank.hp = 5; });
        const kind = c.bossOf(n), z = c.arrive('boss:' + kind), crowned = !!z.crown && c.boss === z;
        let hurt = 0, sec = 0; wall = 0;
        while (sec++ < 50 && !z.dead && !wall && !hurt) {
          st(1, () => g.players.forEach(p => { if (p.tank.alive && p.tank.hp < 5) { hurt++; p.tank.hp = 5; } }));
        }
        const news = c.bossNews && c.bossNews.kind, c0 = c.remains.corpses.length;
        g.damage(z, 99, g.players[0].tank); st(0.5);
        out.boss[kind] = [news === kind, crowned, sec, wall, hurt, z.dead, c.boss, c.remains.corpses.length - c0];
        g.players.forEach(p => { if (!p.tank.alive) { p.out = false; c.place(p, 0); } });
        c.walls = c.walls.map(() => 25);
      }
      c.hitWall = hitWall; c.leave(); g.setMode('battle'); st(0.1);
      return out; })()""")
    print(f"castle bosses: queued {r['queued']}")
    for kind, v in r['boss'].items():
        print(f"  {kind}: [banner, glow, seconds, walls lost, tanks hit, killed, boss left, remains] {v}")
    assert r['queued'] == ['boss:' + k for k in ['sheep', 'worm', 'hermit', 'spider', 'santa', 'alien', 'dino']], r
    for kind, v in r['boss'].items():
        assert v[0] and v[1] and (v[3] > 0 or v[4] > 0) and v[5] and v[6] is None, (kind, v)
    assert [r['boss'][k][7] for k in ['spider', 'santa', 'dino']] == [1, 1, 1], r
    # traps from the shop: each laid by a tank west of the castle, then a monster walked onto it
    r = await page.eval("""(() => { const g = window.game, c = g.castle, st = window.__st, T = c.traps, W = g.weapons, out = {};
      g.setMode('castle'); c.start(); st(0.1);
      const p = g.players[0], t = p.tank;
      p.free = { top: 2, ledmina: 1, past: 1, jama: 1, zica: 1 };
      out.battleOwned = (() => { g.mode = 'battle'; const o = W.owned(p); g.mode = 'castle'; return o; })();
      const lay = (key, x) => { t.x = x; t.y = 283; t.z = 0; t.angle = 0; W.use(t, key); return T.list[T.list.length - 1]; };
      const top = lay('top', 600), wire = lay('zica', 586), pit = lay('jama', 572), bear = lay('past', 560), ice = lay('ledmina', 550);
      out.laid = T.list.map(x => x.key); out.free = ['top', 'ledmina', 'past', 'jama', 'zica'].map(k => p.free[k]);
      [t.x, t.y] = c.deck.pts[c.deck.lift + 20]; t.z = 8.4; t.angle = 0; W.use(t, 'top'); out.onWall = T.list[T.list.length - 1].z;
      [t.x, t.y] = c.deck.pts[c.deck.lift + 6];
      c.startWave(); c.queue = []; c.spawnTimer = 1e9;
      const still = z => { z.speed = 0; return z; }, s0 = p.score;
      // the pit: a zombie falls in, a dinosaur gets stuck
      const zp = still(c.addMonster('zombie', pit.x, pit.y)), dp = c.addMonster('dino', pit.x + 1, pit.y);
      st(0.2); out.pit = [zp.dead, c.zombies.includes(zp), dp.stop > 0, T.stats.fell, T.stats.stuck, p.score - s0];
      dp.dead = true; st(1);
      out.fallen = T.falling.length;
      // the bear trap holds a zombie where it is
      const zb = c.addMonster('zombie', bear.x + 0.5, bear.y); st(0.1); const [bx, by] = [zb.x, zb.y]; st(1.5);
      out.bear = [T.stats.snapped, zb.stop > 0, Math.hypot(zb.x - bx, zb.y - by) < 0.1, zb.hp];
      zb.dead = true;
      // ice: two zombies near the mine don't move for a while
      const zi = [c.addMonster('zombie', ice.x + 1.5, ice.y), c.addMonster('zombie', ice.x - 7, ice.y)]; st(1);
      const iced = zi.map(z => [z.x, z.y]); st(2);
      out.ice = [T.stats.frozen, zi.every((z, k) => Math.hypot(z.x - iced[k][0], z.y - iced[k][1]) < 0.01), T.list.includes(ice)];
      zi.forEach(z => { z.dead = true; });
      // barbed wire slows and tears
      const zw = still(c.addMonster('zombie', wire.x, wire.y + 2)); zw.hp = 99; st(2);
      out.wire = [T.stats.torn >= 2, zw.slow > 0, wire.wear < 30];
      zw.dead = true; st(0.1);
      // the gun shoots a zombie it can see
      const zt = still(c.addMonster('zombie', top.x - 3, top.y + 18)); st(4);
      out.top = [T.stats.shots > 0, zt.dead, top.ammo < 70];
      // shells from the walls fly over the low walls and roofs just below them (these spots used to stop every shot)
      T.clear(); c.zombies.forEach(z => { z.dead = true; }); st(0.1);
      const D = c.deck; out.overLow = [36, 84, 132, 144].map(i => {
        [t.x, t.y] = D.pts[i]; t.z = 8.4; const [ox, oy] = D.out[i]; t.turret = Math.atan2(oy, ox); t.cooldown = 0; t.ammo = 5; t.hp = 5;
        const [bx, by] = c.below(t.x, t.y, 9.4), z = still(c.addZombie(bx + ox * 9, by + oy * 9)); z.hp = 1;
        g.bullets.forEach(b => { b.dead = true; }); g.fire(t); st(1); return z.dead; });
      c.leave(); out.cleared = T.list.length; g.setMode('battle'); st(0.1);
      return out; })()""")
    print(f"castle traps: {r}")
    assert r['battleOwned'] == ['mina'] or not any(k in r['battleOwned'] for k in ['top', 'ledmina', 'past', 'jama', 'zica']), r
    assert r['laid'] == ['top', 'zica', 'jama', 'past', 'ledmina'] and r['free'] == [1, 0, 0, 0, 0] and r['onWall'] > 8, r
    assert r['pit'] == [True, False, True, 1, 1, 1] and r['fallen'] == 0, r
    assert r['bear'][0] == 1 and r['bear'][1] and r['bear'][2], r
    assert r['ice'] == [2, True, False] and all(r['wire']) and all(r['top']) and r['cleared'] == 0, r
    assert all(r['overLow']), r
    # towers: each fights a zombie or two; monsters go for a tower and wreck it; the wall under attack glows; a hidden
    # monster has an outline
    r = await page.eval("""(() => { const g = window.game, c = g.castle, st = window.__st, T = c.traps, W = g.weapons, out = {};
      g.setMode('castle'); c.start(); st(0.1);
      const p = g.players[0], t = p.tank, s = T.stats;
      p.free = { strelovod: 1, ogenj: 1, mozar: 1, led: 1 };
      const lay = key => { t.x = 600; t.y = 283; t.z = 0; t.angle = 0; W.use(t, key); return T.list[T.list.length - 1]; };
      const still = z => { z.speed = 0; return z; }, park = () => { [t.x, t.y] = c.deck.pts[c.deck.lift + 6]; t.z = 8.4; };
      c.startWave(); c.queue = []; c.spawnTimer = 1e9;
      const clear = () => { c.zombies.forEach(z => { z.dead = true; }); st(0.05); T.clear(); };
      let w = lay('strelovod'); park(); const zs = [still(c.addMonster('zombie', w.x - 3, w.y + 18)), still(c.addMonster('zombie', w.x - 6, w.y + 20))];
      zs.forEach(z => { z.hp = 99; }); st(2); out.tesla = [w.key, s.zaps >= 2]; clear();
      w = lay('ogenj'); park(); let z = still(c.addMonster('zombie', w.x - 1.3, w.y + 7.9)); z.hp = 99; st(1.5);
      out.fire = [w.key, s.burns >= 2]; clear();
      w = lay('mozar'); park(); z = still(c.addMonster('zombie', w.x - 3, w.y + 18)); st(4.5);
      out.mortar = [w.key, s.lobs >= 1, z.dead]; clear();
      w = lay('led'); park(); z = still(c.addMonster('zombie', w.x - 1.5, w.y + 9)); z.hp = 99; st(1.5);
      out.frost = [w.key, z.slow > 0, s.chilled >= 1]; clear();
      // a zombie walks up to the gun and bites it until it falls
      p.free = { top: 1 }; w = lay('top'); park(); w.ammo = 0.5; w.cool = 1e9;
      z = c.addMonster('zombie', w.x + 6, w.y); z.hp = 99; st(3);
      out.bitten = [s.towerHits > 0, w.hp < w.maxHp, w.bar.visible];
      w.hp = 1; st(2); out.wrecked = [s.wrecked, T.list.includes(w)]; clear();
      // the wall glows where it is hit; a zombie has its outline
      c.state = 'prepare'; c.startWave(); c.queue = []; c.spawnTimer = 1e9; c.hitWall(3, 1); st(0.05); out.alarm = [c.alarm[3].glows.length > 0, c.alarm[3].glows.every(m => m.visible), c.alarm[5].glows.some(m => m.visible)];
      z = c.addMonster('zombie', 650, 330); const h = c.addMonster('hermit', 640, 330); st(0.1); out.ghost = [!!z.ghost, !!h.ghost];
      st(3); out.alarmOff = c.alarm[3].glows.some(m => m.visible);
      c.leave(); g.setMode('battle'); st(0.1);
      return out; })()""")
    print(f"castle towers: {r}")
    assert r['tesla'] == ['strelovod', True] and r['fire'] == ['ogenj', True] and r['mortar'] == ['mozar', True, True], r
    assert r['frost'] == ['led', True, True] and all(r['bitten']) and r['wrecked'] == [1, False], r
    assert r['alarm'] == [True, True, False] and all(r['ghost']) and not r['alarmOff'], r
    if args.shots:
        await page.eval("""(() => { const g = window.game, c = g.castle, D = c.deck; g.setMode('castle'); c.start(); c.wave = 5; c.startWave();
          g.players.forEach((p, k) => { const i = 10 + k * 70; [p.tank.x, p.tank.y] = D.pts[i]; p.tank.z = 8.4; p.tank.turret = Math.atan2(D.out[i][1], D.out[i][0]); });
          const t0 = g.players[0].tank; g.players[0].free = { strelovod: 1, ogenj: 1, mozar: 1, led: 1 };
          [['strelovod', 600, 283], ['ogenj', 640, 345], ['mozar', 700, 225], ['led', 735, 290]].forEach(([k, x, y]) => {
            const [sx, sy, sz] = [t0.x, t0.y, t0.z]; t0.x = x; t0.y = y; t0.z = 0; g.weapons.use(t0, k); [t0.x, t0.y, t0.z] = [sx, sy, sz]; });
          window.__st(12, i => { if (i % 40 === 0) g.players.forEach(p => { p.tank.hp = p.tank.ammo = 5; g.fire(p.tank); }); }); })()""")
        await asyncio.sleep(2)
        await page.shot(os.path.join(args.shots, 'castle_wave.png'))
    assert not page.errors, page.errors
    await page.ws.close()

    # a player's own panel: the others and the clock go on, the panel takes the keys, B closes it without leaving
    page = await open_page(cdp_port, base + '?castle=1&demo=1')
    await tap(page, 'Space', ' ', 32)
    await page.wait_for('window.game.players.length === 2')
    await pad_press(page, [0])   # a controller joins too, in the lobby (not once the game is on)
    await page.wait_for('window.game.players.length === 3')
    await page.press('Enter', 'Enter', 13)
    await page.wait_for("window.game.castle.state === 'prepare'")
    await pad_press(page, [1])   # and can't leave during it
    late = await page.eval('window.game.players.length')
    await page.press('KeyM', 'm', 77)
    await page.wait_for("!!document.querySelector('.desk')")
    t0 = await page.eval('[window.game.castle.timer, window.game.players[1].tank.x]')
    await page.eval("window.game.players[1].desk.slots[0].pick = window.game.players[1].desk.slots[0].answer; 1")
    await page.press('Enter', 'Enter', 13)
    await asyncio.sleep(1)
    r = await page.eval("""(() => { const g = window.game, p = g.players[1], e = document.querySelector('.desk').getBoundingClientRect();
      return [g.castle.state, g.castle.timer, !!g.quiz, p.desk.slots[0].done, g.bank.coins(p.name), e.left > innerWidth * 0.7 || e.right < innerWidth * 0.3]; })()""")
    if args.shots:
        await page.eval("window.game.players[1].desk.slots[0].mode = 'shop'; 1")
        await page.advance(0.4)
        await page.shot(os.path.join(args.shots, 'castle_desk.png'))
    # nobody stops for the panel: the keyboard player drives on with it open, and a digit buys in its shop
    await page.eval("""(() => { const g = window.game, p = g.players[1]; p.desk.slots[0].mode = 'shop'; g.bank.earn(p.name, 6);
      window.__x0 = [p.tank.x, p.tank.y, g.bank.count(p.name, 'top')]; })()""")
    await page.press('Digit1', '1', 49)
    await page.key('KeyD', 'd', 68, True)
    await step(page, 60)
    await page.key('KeyD', 'd', 68, False)
    await step(page, 2)
    drove = await page.eval("""(() => { const g = window.game, p = g.players[1], [x, y, n] = window.__x0;
      return [+Math.hypot(p.tank.x - x, p.tank.y - y).toFixed(1), g.bank.count(p.name, 'top') - n, !!p.desk,
              ]; })()""")
    print(f"castle: drove {drove[0]} m with the panel open, bought {drove[1]} gun from the keyboard")
    assert drove[0] > 2 and drove[1:] == [1, True], drove
    await page.wait_for("!!document.querySelector('.desk .hot')")   # the digits that buy, on the shop's tiles
    await tap(page, 'KeyX', 'x', 88)
    shut = await page.eval('[window.game.players.length, !!window.game.players[1].desk]')
    await page.wait_for("!!document.querySelector('.desk.tab')")   # closed: a small tab says how to open it
    # a controller: Back opens its panel, the D-pad moves in the shop and A buys while the left stick drives north
    await pad_press(page, [8])
    r2 = await page.eval("""(() => { const g = window.game, p = g.players[2]; if (!p.desk) return null;
      p.desk.slots[0].mode = 'shop'; p.desk.slots[0].tile = 0; g.bank.earn(p.name, 10);
      window.__c0 = [p.tank.x, p.tank.y, g.bank.count(p.name, 'strelovod')]; return true; })()""")
    await page.eval("window.__pad = { axes: [0, -1, 0, 0], buttons: { 15: true } }")
    await step(page, 40)
    await page.eval("window.__pad = { axes: [0, -1, 0, 0], buttons: { 0: true } }")
    await step(page, 2)
    await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
    await step(page, 2)
    r2 = await page.eval("""(() => { const g = window.game, p = g.players[2], [x, y, n] = window.__c0;
      return [!!p.desk, p.desk && p.desk.slots[0].tile, g.bank.count(p.name, 'strelovod') - n, +(p.tank.y - y).toFixed(1), +Math.abs(p.tank.x - x).toFixed(1)]; })()""") if r2 else r2
    print(f"castle: controller panel [open, tile, bought, metres north, metres east] {r2}")
    assert r2 and r2[:3] == [True, 1, 1] and r2[3] > 2 and r2[4] < r2[3], r2
    print(f"castle: own questions {r}, closed {shut}")
    assert r[0] == 'prepare' and r[1] < t0[0] and not r[2] and r[3] == 1 and r[4] == 3 and r[5] and shut == [3, False] and late == 3, (t0, r, shut, late)
    assert not page.errors, page.errors
    await page.ws.close()


async def coop(args, base, cdp_port):
    """10. co-op: the camera leads along the route, zombies trickle in off screen, shells (not tanks) kill them,
    the screen edge crushes a tank left behind a wall, and the game ends when everyone is out"""
    page = await open_page(cdp_port, base + '?demo=0')
    modes = []
    for _ in range(3):
        await page.press('Tab', 'Tab', 9)
        modes.append(await page.eval('window.game.mode'))
    print(f"modes: Tab -> {' -> '.join(modes)}")
    assert modes == ['race', 'coop', 'castle'], modes
    await page.ws.close()

    page = await open_page(cdp_port, base + '?coop=1')
    await tap(page, 'Space', ' ', 32)
    await pad_press(page, [0])
    await page.press('Enter', 'Enter', 13)
    r = await page.eval("""(() => { const g = window.game, c = g.coop;
      // every zombie appears off screen
      const add = c.addZombie.bind(c); window.__onscreen = 0;
      c.addZombie = (x, y) => { const [x0, y0, x1, y1] = c.bounds(); if (x > x0 && x < x1 && y > y0 && y < y1) window.__onscreen++; return add(x, y); };
      g.updateDemoPads = () => {};
      const d0 = c.d; let worst = 99;
      for (let i = 0; i < 60 * 20; i++) {
        // the tanks keep up: parked at the camera's centre, out of the zombies' reach
        for (const p of g.players) if (p.tank && p.tank.alive) { const [x, y] = g.coop.spawnSpot(0); p.tank.x = x; p.tank.y = y; p.tank.invuln = 9; }
        g.update(1 / 60);
      }
      return { state: c.state, players: g.players.length, metres: c.d - d0, spawned: c.spawned, onscreen: window.__onscreen,
               hp: g.players.map(p => p.tank && p.tank.hp), out: g.players.map(p => !!p.out) }; })()""")
    print(f"coop: {r['players']} tanks, camera {r['metres']:.0f} m in 20 s, {r['spawned']} zombies trickled in "
          f"({r['onscreen']} on screen), hp {r['hp']}")
    assert r['state'] == 'play' and r['players'] == 2 and 100 < r['metres'] < 130, r
    assert 6 <= r['spawned'] <= 12 and r['onscreen'] == 0, r

    # shells: a zombie 12 m in front of the first tank, the second tank beyond it: two shells kill the zombie,
    # none hurts the other tank; then a zombie next to a tank bites it
    r = await page.eval("""(() => { const g = window.game, c = g.coop, [a, b] = g.players.map(p => p.tank);
      for (const z of c.zombies) g.scene.remove(z.mesh);
      c.zombies = []; c.spawnTimer = 1e9;
      const f = g.map.tank; let spot = null;
      for (let r = 0; r < 200 && !spot; r += 2) for (let k = 0; k < 6.3 && !spot; k += 0.3) {
        const x = c.centre()[0] + Math.cos(k) * r, y = c.centre()[1] + Math.sin(k) * r;
        let ok = true; for (let d = 0; d <= 25 && ok; d++) ok = f.at(x + d, y) > 3 && g.map.shot.at(x + d, y) > 2 && g.map.water.at(x + d, y) > 3;
        if (ok) spot = [x, y]; }
      const [x, y] = spot;
      Object.assign(a, { x, y, turret: 0, angle: 0, ammo: 5, cooldown: 0, invuln: 0, hp: 5 });
      Object.assign(b, { x: x + 22, y, invuln: 0, hp: 5 });
      const z = c.addZombie(x + 12, y); z.speed = 0;
      const pin = () => { a.x = x; a.y = y; b.x = x + 22; b.y = y; z.x = x + 12; z.y = y; };
      const kills0 = c.kills;
      for (let s = 0; s < 2; s++) { g.fire(a); for (let i = 0; i < 30; i++) { g.update(1 / 60); pin(); } }
      const killed = c.kills - kills0, hpB = b.hp, score = a.player.score;
      const z2 = c.addZombie(b.x + 1.8, b.y); z2.speed = 0; b.invuln = 0;
      for (let i = 0; i < 20; i++) { g.update(1 / 60); b.x = x + 22; b.y = y; z2.x = b.x + 1.8; z2.y = b.y; }
      return { killed, hpB, score, bitten: hpB - b.hp, zombies: c.zombies.length }; })()""")
    print(f"coop: two shells -> {r['killed']} zombie killed (score {r['score']}), tank beyond it at {r['hpB']} hp; "
          f"a zombie next to a tank bit it {r['bitten']} time(s)")
    assert r['killed'] == 1 and r['score'] >= 1 and r['hpB'] == 5 and r['bitten'] >= 1, r

    # the tesla hits zombies only
    r = await page.eval("""(() => { const g = window.game, c = g.coop, [a, b] = g.players.map(p => p.tank);
      for (const z of c.zombies) g.scene.remove(z.mesh);
      c.zombies = [];
      b.x = a.x + 6; b.y = a.y; b.invuln = 0; const hp = b.hp;
      const z = c.addZombie(a.x + 10, a.y); z.speed = 0;
      g.bank.person(a.player.name).items.tesla = 1;
      g.weapons.use(a, 'tesla');
      return { zhp: z.hp, tank: b.hp - hp }; })()""")
    print(f"coop: tesla -> zombie at {r['zhp']} hp, the other tank lost {r['tank']}")
    assert r['zhp'] == 1 and r['tank'] == 0, r

    # crushed: the trailing screen edge pushes a tank into a building with open ground only behind it
    r = await page.eval("""(() => { const g = window.game, c = g.coop, f = g.map.tank, t = g.players[1].tank;
      const [hw, hh] = g.halfView(105), m = g.tankR + 0.5;
      for (let y = 300; y < 900; y += 3) for (let x = 300; x < 900; x += 3) {
        const d = f.at(x, y); if (d > -2.5 || d < -3.5) continue;
        const [nx, ny] = f.normal(x, y); if (nx > -0.95) continue;
        // screen's left edge (plus margin) right here; the tank just off screen to the left, on open ground
        const tx = x - 2.5 - 3.5; if (f.at(tx, y) < 2) continue;
        g.cam.x = x - m + hw; g.cam.y = y;
        t.x = tx; t.y = y; t.alive = true;
        c.holdTanks();
        return { crushed: c.crushed, alive: t.alive, out: !!t.player.out, at: [x, y] };
      }
      return null; })()""")
    print(f"coop: a tank pushed into a wall by the screen edge at {r and [round(v) for v in r['at']]} -> crushed {r and r['crushed']}, out {r and r['out']}")
    assert r and r['crushed'] == 1 and not r['alive'] and r['out'], r
    await step(page, 60 * 5)
    r = await page.eval("""(() => { const g = window.game; return { out: g.players.map(p => !!p.out),
      alive: g.players.map(p => !!(p.tank && p.tank.alive)), state: g.coop.state }; })()""")
    print(f"coop: 5 s later {r}")
    assert r['out'] == [False, True] and r['alive'] == [True, False], r

    # review fixes: an out player who leaves and joins again stays out; the river costs a hit point, no repair
    await pad_press(page, [1])
    await pad_press(page, [0])
    r = await page.eval("""(() => { const g = window.game, p = g.players[1], t = g.players[0].tank;
      const rejoined = [!!p.out, !!(p.tank && p.tank.alive)];
      t.hp = 3; g.fallIn(t); for (let i = 0; i < 120; i++) g.update(1 / 60);
      const back = g.players[0].tank, [x0, y0, x1, y1] = g.coop.bounds();
      return { rejoined, hp: back.hp, alive: back.alive, onscreen: back.x > x0 && back.x < x1 && back.y > y0 && back.y < y1 }; })()""")
    print(f"coop: out player left and rejoined -> out/alive {r['rejoined']}; river -> back at {r['hp']} hp, on screen {r['onscreen']}")
    assert r['rejoined'] == [True, False] and r['hp'] == 2 and r['alive'] and r['onscreen'], r

    # the last tank destroyed: game over; Enter starts again with everyone in
    await page.eval("""(() => { const g = window.game, t = g.players[0].tank; t.invuln = 0; t.shield = 0; g.hitTank(t, null, 9); g.update(1 / 60); })()""")
    over = await page.eval('window.game.coop.state')
    await page.press('Enter', 'Enter', 13)
    r = await page.eval("""(() => { const g = window.game; return { state: g.coop.state, d: g.coop.d, zombies: g.coop.zombies.length,
      alive: g.players.map(p => !!(p.tank && p.tank.alive) && !p.out), hp: g.players.map(p => p.tank.hp) }; })()""")
    print(f"coop: everyone out -> {over}; Enter -> {r}")
    # (real frames run between the key and the check, so the camera may already have moved a little)
    assert over == 'over' and r['state'] == 'play' and r['d'] < 2 and r['alive'] == [True, True] and r['hp'] == [5, 5], r
    if args.shots:
        await step(page, 60 * 8)
        await page.advance(0.3)
        await page.shot(os.path.join(args.shots, 'coop.png'))
    # the other monsters: a bunny goes off next to a tank (2 hit points, a fountain of blood), a worm
    # leaves a trail, bursts up where it felt a tank and is hurt twice as much there as under the
    # ground, a spider climbs onto a roof and can be shot down, an alien floats over it and grabs a tank
    r = await page.eval("""(() => { const g = window.game, c = g.coop, t = g.players[0].tank, out = {};
      const st = n => { for (let i = 0; i < n; i++) g.update(1 / 60); };
      const fresh = () => { for (const p of g.players) Object.assign(p.tank, { hp: 5, invuln: 0 }); };
      for (const z of c.zombies) z.dead = true;
      c.spawnTimer = 1e9; st(1); fresh();
      // 8 m away along an open line (a fixed spot could be inside a building)
      const room = a => Math.min(...[2, 3, 4, 5, 6, 7, 8].map(d => g.map.tank.at(t.x + Math.cos(a) * d, t.y + Math.sin(a) * d)));
      let way = 0;
      for (let a = 0; a < 6.3; a += 0.2) if (room(a) > room(way)) way = a;
      out.room = [room(0), room(way)];
      const b = c.addMonster('bunny', t.x + Math.cos(way) * 8, t.y + Math.sin(way) * 8);
      let i = 0;
      while (!b.dead && i < 300) { st(1); i++; }
      out.bunny = [Math.min(...g.players.map(p => p.tank.hp)), c.gore.drops.length];
      fresh();
      // a sheep: calm with the tanks away, then off in blood and wool once one is close; shot, it goes off too
      const was = g.players.map(p => [p.tank.x, p.tank.y]);
      const s = c.addMonster('sheep', t.x + Math.cos(way) * 12, t.y + Math.sin(way) * 12);
      for (const p of g.players) if (p.tank !== t) [p.tank.x, p.tank.y] = [t.x, t.y - 0.1];
      c.gore.clear(); st(60);
      out.sheepCalm = !s.dead && !s.fuse;
      s.x = t.x + Math.cos(way) * 5; s.y = t.y + Math.sin(way) * 5;
      i = 0;
      while (!s.dead && i < 120) { st(1); i++; }
      out.sheep = [s.dead, i, t.hp, c.gore.drops.filter(d => d.fur).length, c.gore.drops.filter(d => !d.fur).length];
      const s2 = c.addMonster('sheep', t.x + Math.cos(way) * 12, t.y + Math.sin(way) * 12);
      for (let k = 0; k < 3; k++) g.damage(s2, 1, t);
      out.sheepShot = s2.dead;
      g.players.forEach((p, k) => { [p.tank.x, p.tank.y] = was[k]; });
      c.gore.clear(); st(1); fresh();
      c.met.add('sheep');
      const d0 = c.d; out.placed = 0;   // the game's own placing, all along the route: in a street, off screen
      for (c.d = 0; c.d < 1800; c.d += 60) {
        const n = c.zombies.length;
        if (!c.spawnSheep(110)) continue;
        const z = c.zombies[n], gap = g.map.tank.at(z.x, z.y);
        if (gap >= 2.5 && gap <= 7) out.placed++; else out.placed = -1e9;
        z.dead = true;
      }
      c.d = d0; st(1);
      // a dinosaur: roars and charges at a tank it has a clear run at, bites; off line, it runs into a wall
      let run = null;
      for (let r = 0; r < 120 && !run; r += 3) for (let a = 0; a < 6.3 && !run; a += 0.2) {
        const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
        for (let e = 0; e < 6.3 && !run; e += 0.2) {
          let ok = true;
          for (let d = 0; d <= 25 && ok; d++) { const X = x + Math.cos(e) * d, Y = y + Math.sin(e) * d;
            ok = g.map.tank.at(X, Y) > 3 && g.map.water.at(X, Y) > 3; }
          if (ok) run = [x, y, e]; } }
      const [dx, dy, de] = run, dino = c.addMonster('dino', dx, dy), bait = { x: dx + Math.cos(de) * 22, y: dy + Math.sin(de) * 22, r: t.r };
      dino.facing = de; dino.rest = 0;
      const seen = [], real = g.targets.bind(g), bitten = [], hitTank = g.hitTank.bind(g);
      bait.player = t.player;   // stands in for a tank, so the camera's edge doesn't get in the way
      g.targets = () => [bait]; g.hitTank = (o, by, n) => bitten.push(n);
      const go = n => { for (let k = 0; k < n; k++) { c.updateDino(dino, 1 / 60, bait, Math.hypot(bait.x - dino.x, bait.y - dino.y));
        dino.bite -= 1 / 60; c.draw(dino); if (seen[seen.length - 1] !== dino.state) seen.push(dino.state); } };
      go(180);
      out.dino = [seen.slice(), bitten.slice(0, 1)];
      seen.length = 0; dino.state = 'charge'; dino.timer = 60; bait.x = dino.x + Math.cos(de) * 500; bait.y = dino.y + Math.sin(de) * 500;
      for (let k = 0; k < 1500 && dino.state === 'charge'; k++) go(1);
      out.dinoWall = [dino.state, g.map.tank.at(dino.x, dino.y) > 1.5, Math.hypot(dino.head[0] - dino.x, dino.head[1] - dino.y)];
      g.targets = real; g.hitTank = hitTank;
      const s1 = g.players[0].score; g.damage(dino, 15, t); out.dinoDead = [!!dino.dead]; g.damage(dino, 1, t);
      out.dinoDead.push(dino.dead, g.players[0].score - s1); c.gore.clear(); st(1); fresh();
      out.bits = { dino: c.remains.corpses.length && c.remains.corpses[c.remains.corpses.length - 1].objects.length };
      const w = c.addMonster('worm', t.x + 40, t.y);
      out.wormHittable = g.targets().includes(w);
      const under0 = w.hp; c.hurt(c.zombieAt(w.x, w.y, 0.3), 1, t); const under1 = w.hp;
      w.goal = [t.x, t.y]; w.cool = 0;
      i = 0;
      while (w.state === 'under' && i < 600) { st(1); i++; }
      out.worm = [w.state, t.hp, g.targets().includes(w)];
      out.trail = c.trail.parts.length;
      const h0 = w.hp; g.damage(w, 1, t); out.soft = [under0 - under1, h0 - w.hp];
      const s0 = g.players[0].score;
      g.damage(w, 99, t);
      out.wormDead = [w.dead, g.players[0].score - s0];
      fresh();
      let roof = null;
      for (let r = 5; r < 80 && !roof; r += 2) for (let a = 0; a < 6.3; a += 0.2) {
        const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
        if (c.groundAt(x, y) > 6 && c.groundAt(x + 4, y) > 6 && c.groundAt(x - 4, y) > 6) { roof = [x, y]; break; } }
      const sp = c.addMonster('spider', ...roof);
      const keep = sp.rig.update.bind(sp.rig);
      for (i = 0; i < 40; i++) { sp.x = roof[0]; sp.y = roof[1]; st(1); }
      out.spider = [c.groundAt(...roof), sp.z, sp.rig.legs.filter(l => l.foot).length];
      g.damage(sp, 99, t);
      out.spiderDead = sp.dead;
      out.bits.spider = c.remains.corpses[c.remains.corpses.length - 1].objects.length;
      // an alien floats over the roof, grabs a tank, holds it however it drives, squeezes, lets go when shot
      const al = c.addMonster('alien', ...roof);
      for (i = 0; i < 90; i++) { al.x = roof[0]; al.y = roof[1]; al.cool = 1; st(1); }
      out.alienRoof = [c.groundAt(...roof), al.z];
      fresh();
      al.x = t.x + Math.cos(way) * 8; al.y = t.y + Math.sin(way) * 8; al.cool = 0;
      i = 0;
      while (!al.prey && i < 120) { st(1); i++; }
      const held = al.prey && al.prey.player ? al.prey : t, hold = al.hold && al.hold.slice();
      held.x += 5; st(1);
      out.alienHold = [!!al.prey, hold && Math.hypot(held.x - al.hold[0], held.y - al.hold[1]) < 0.01];
      for (i = 0; i < 150; i++) { held.invuln = 0; st(1); }
      out.alienSqueeze = held.hp;
      for (let k = 0; k < 3; k++) g.damage(al, 1, t);
      st(1);
      out.alienLet = [al.prey, !!al.dead];
      const a0 = g.players[0].score; g.damage(al, 99, t); out.alienDead = [al.dead, g.players[0].score - a0];
      st(2); fresh();
      // a hermit: fires at a tank standing still; at where a tank was 2 s before, not where it is
      const he = c.addMonster('hermit', t.x + Math.cos(way) * 8, t.y + Math.sin(way) * 8);
      he.cool = 0; i = 0;
      while (t.hp === 5 && i < 180) { st(1); i++; }
      out.hermitHit = [t.hp, i, c.beams.length > 0];
      st(30); fresh();
      const fake = [t.x + Math.cos(way) * 4, t.y + Math.sin(way) * 4];
      t.past = [[g.time - 1.6, ...fake]];
      he.cool = 0; st(1);
      out.hermitAim = [he.charge > 0, he.spot && Math.hypot(he.spot[0] - fake[0], he.spot[1] - fake[1]), he.mark.visible];
      st(60);
      out.hermitMiss = t.hp;
      const e0 = g.players[0].score; g.damage(he, 99, t); out.hermitDead = [he.dead, g.players[0].score - e0];
      st(30); out.light = [c.remains.pillars.length, c.remains.fading.length > 0];
      st(2); fresh();
      // a bad Santa: grabs a tank, lifts it over his head and throws it at a house (or the ground)
      const sa = c.addMonster('santa', t.x + Math.cos(way) * 5, t.y + Math.sin(way) * 5);
      sa.cool = 0; i = 0;
      while (sa.prey !== t && i < 180) { st(1); i++; }
      out.santaGrab = [sa.prey === t, i];
      let top = 0;
      for (i = 0; i < 240 && (t.carried || c.flights.length || i < 5); i++) { st(1); top = Math.max(top, t.lift || 0); }
      out.santaThrow = [top, t.lift, !!t.carried, t.hp, !!(sa.goal && sa.goal.wall), g.map.tank.at(t.x, t.y) > 0];
      fresh(); sa.cool = 0; sa.x = t.x + Math.cos(way) * 5; sa.y = t.y + Math.sin(way) * 5; i = 0;
      while (sa.prey !== t && i < 180) { st(1); i++; }
      st(10);
      g.damage(sa, 1, t); g.damage(sa, 1, t); g.damage(sa, 1, t);
      for (i = 0; i < 40; i++) st(1);
      out.santaDrop = [sa.prey, t.lift, !!t.carried, t.hp];
      // turning fast (t.spin, the turn rate for the tyre squeal) keeps the tank upright
      t.spin = 3; t.sync(); out.upright = [t.model.root.rotation.x, t.model.root.rotation.y]; t.spin = 0;
      const s5 = g.players[0].score; g.damage(sa, 99, t); out.santaDead = [sa.dead, g.players[0].score - s5];
      const suit = c.remains.corpses[c.remains.corpses.length - 1].objects[0];
      st(20); out.smoke = [c.remains.puffs.length > 20, suit.visible]; st(60); out.smoke.push(suit.visible);
      // everything that fell apart lies still on the ground (or a roof) by now, and the light has gone up
      st(180);
      const low = c.remains.lowest((x, y) => c.groundAt(x, y));
      out.rest = [c.remains.pieces.length, c.remains.pillars.length, c.remains.fading.length, +Math.min(...low).toFixed(2), +Math.max(...low).toFixed(2)];
      st(2); fresh();
      out.left = c.zombies.length;
      return out; })()""")
    print(f"coop monsters: bunny (room {r['room'][1]:.1f} m, due east {r['room'][0]:.1f}) -> lowest tank hp {r['bunny'][0]}, {r['bunny'][1]} drops; worm under hittable {r['wormHittable']}, "
          f"then {r['worm']}, damage under/up {r['soft']}, trail {r['trail']}, shot {r['wormDead']}; spider on a {r['spider'][0]:.0f} m roof at {r['spider'][1]:.1f} m, "
          f"{r['spider'][2]} feet, shot {r['spiderDead']}; alien on a {r['alienRoof'][0]:.0f} m roof at {r['alienRoof'][1]:.1f} m, "
          f"[grabs, holds] {r['alienHold']}, hp after 2.5 s squeezing {r['alienSqueeze']}, shot 3x [prey, dead] {r['alienLet']}, killed {r['alienDead']}")
    assert r['bunny'][0] == 3 and r['bunny'][1] > 100, r
    print(f"coop dinosaur: {r['dino']}, straight on {r['dinoWall']}, shot {r['dinoDead']}")
    assert r['dino'][0][:2] == ['roar', 'charge'] and r['dino'][1] == [2], r
    assert r['dinoWall'][0] in ('stun', 'stalk') and r['dinoWall'][1] and r['dinoDead'] == [False, True, 6], r
    print(f"coop sheep: calm at 12 m {r['sheepCalm']}, at 5 m [gone, frames, tank hp, wool, blood] {r['sheep']}, "
          f"shot {r['sheepShot']}, placed {r['placed']} along the route")
    assert r['sheepCalm'] and r['sheep'][0] and 20 < r['sheep'][1] < 45 and r['sheep'][2] == 3, r
    assert r['sheep'][3] > 100 and r['sheep'][4] > 100 and r['sheepShot'] and r['placed'] > 3, r
    assert r['wormHittable'] and r['soft'] == [1, 2] and r['trail'] > 10 and r['worm'] == ['up', 3, True] and r['wormDead'] == [True, 3], r
    assert r['spider'][1] > r['spider'][0] + 1 and r['spider'][2] == 8 and r['spiderDead'] and r['left'] == 0, r
    assert r['alienRoof'][1] > r['alienRoof'][0] + 3 and r['alienHold'] == [True, True] and r['alienSqueeze'] <= 3, r
    assert r['alienLet'] == [None, False] and r['alienDead'] == [True, 5], r
    print(f"coop hermit: [hp, frames, beam] standing still {r['hermitHit']}, [charging, aim off by, marked] {r['hermitAim']}, "
          f"hp aiming 2 s back {r['hermitMiss']}, killed {r['hermitDead']}")
    assert r['hermitHit'][0] == 4 and r['hermitHit'][2] and r['hermitAim'][0] and r['hermitAim'][1] < 0.01, r
    assert r['hermitAim'][2] and r['hermitMiss'] == 5 and r['hermitDead'] == [True, 3], r
    print(f"coop santa: grabs {r['santaGrab']}, [highest, lift, carried, hp, at a house, on open ground] {r['santaThrow']}, "
          f"shot 3x while holding [prey, lift, carried, hp] {r['santaDrop']}, killed {r['santaDead']}")
    assert r['santaGrab'][0] and r['santaThrow'][0] > 4 and r['santaThrow'][1:3] == [0, False], r
    assert r['santaThrow'][3] == (3 if r['santaThrow'][4] else 4) and r['santaThrow'][5], r
    assert r['santaDrop'] == [None, 0, False, 5] and r['santaDead'] == [True, 5], r
    assert r['upright'] == [0, 0], r
    print(f"coop deaths: pieces {r['bits']}, hermit [columns of light, fading] {r['light']}, santa [smoke, suit at 0.3 s, suit at 1.3 s] {r['smoke']}, "
          f"3 s later [flying, columns, fading, lowest, highest above the ground] {r['rest']}")
    assert r['bits']['dino'] >= 12 and r['bits']['spider'] == 17 and r['light'] == [1, True], r
    assert r['smoke'] == [True, False, True] and r['rest'][:3] == [0, 0, 0] and -0.3 < r['rest'][3] and r['rest'][4] < 1.5, r
    # during a game only Start (Enter) stops it: Tab, Y, Back and Esc do nothing
    await page.press('Tab', 'Tab', 9)
    await page.press('Escape', 'Escape', 27)
    await pad_press(page, [3])
    await pad_press(page, [8])
    still = await page.eval('[window.game.mode, window.game.coop.state, !!window.game.quiz]')
    assert still == ['coop', 'play', False], still
    await page.press('Enter', 'Enter', 13)
    assert await page.eval('window.game.coop.state') == 'lobby'
    # back to battle (through castle defence): normal tanks again
    for _ in range(3):
        await page.press('Tab', 'Tab', 9)
        if await page.eval('window.game.mode') == 'battle':
            break
    r = await page.eval("""(() => { const g = window.game; return [g.mode, g.players.map(p => p.tank && p.tank.maxHp), g.coop.zombies.length]; })()""")
    print(f"coop: Tab -> {r}")
    assert r[0] == 'battle' and r[1] == [3, 3] and r[2] == 0, r
    assert not page.errors, page.errors
    await page.ws.close()


def saved_tracks(check, seconds=15):
    """data the track editor saved, once check(tracks) holds (saving is delayed and can be slow under load)"""
    end = time.time() + seconds
    while True:
        try:
            tracks = json.load(open(CUSTOM_TRACKS))['tracks']
        except (OSError, ValueError):
            tracks = {}
        if check(tracks) or time.time() > end:
            return tracks
        time.sleep(0.2)


async def tracks(args, base, cdp_port):
    """checkpoint gates in a race, and the track editor (tool 4 of the F2 editor)"""
    page = await open_page(cdp_port, base + '?race=1&demo=1')
    r = await page.eval("""(() => { const g = window.game, p = g.players[0];
      g.abortRace(); g.selectTrack(0); g.startRace();
      const passed = [], orig = g.gatePassed.bind(g);
      g.gatePassed = (q, cp) => { passed.push(cp); orig(q, cp); };
      for (let i = 0; i < 60 * 3; i++) g.update(1 / 60);   // the countdown
      const next = g.gates.next[0], lit = !!next && next.bar.visible;
      const at = lit ? [next.bar.position.x, next.bar.position.y] : null;
      const want = g.race.track.pts[g.race.track.checkpoints[p.race.next]];
      for (let i = 0; i < 60 * 15; i++) g.update(1 / 60);
      g.gatePassed = orig;
      return { gates: g.gates.group.children.length, lit, at, want, passed, next: p.race.next }; })()""")
    off = ((r['at'][0] - r['want'][0]) ** 2 + (r['at'][1] - r['want'][1]) ** 2) ** 0.5 if r['at'] else 99
    print(f"gates: {r['gates']} meshes, next gate lit {r['lit']} ({off:.1f} m from its checkpoint), "
          f"{len(r['passed'])} driven through in 15 s")
    assert r['lit'] and off < 3 and len(r['passed']) >= 3 and r['passed'][:3] == sorted(r['passed'][:3]), r
    # one lap, then into the river: the lap count stays when the tank comes back on the bank
    r = await page.eval("""(() => { const g = window.game, m = g.map, p = g.players[0], pad = g.fakePads[0];
      const st = n => { for (let i = 0; i < n; i++) g.update(1 / 60); };
      g.abortRace(); g.selectTrack(0); g.startRace(); st(60 * 3.2);
      const orig = g.updateDemoPads; g.updateDemoPads = () => {};
      const T = g.race.track;
      for (const cp of [...T.checkpoints, 0, ...T.checkpoints.slice(1, 4)]) {
        const [x, y] = T.pts[cp]; p.tank.x = x; p.tank.y = y; p.tank.safe = [x, y]; st(2); }
      const before = [p.race.lap, p.race.next], t = p.tank;
      let spot = null;
      for (let r = 2; r < 500 && !spot; r++) for (let a = 0; a < 6.3; a += 0.03) {
        const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r, w = m.water.at(x, y);
        if (w > 3.5 && w < 4.5 && m.tank.at(x, y) > 2) { spot = [x, y]; break; } }
      const [nx, ny] = m.water.normal(...spot);
      Object.assign(t, { x: spot[0], y: spot[1], angle: Math.atan2(-ny, -nx) });
      pad.move = [-nx, ny]; g.splashes = 0;
      for (let i = 0; i < 600 && !g.splashes; i++) st(1);
      pad.move = [0, 0]; st(60 * 4);
      g.updateDemoPads = orig;
      return { before, after: [p.race.lap, p.race.next], splashes: g.splashes, alive: p.tank.alive, state: g.race.state }; })()""")
    print(f"lap and river: lap/next {r['before']} -> fell in ({r['splashes']}) -> {r['after']}, {r['state']}")
    assert r['splashes'] == 1 and r['alive'] and r['after'] == r['before'] == [1, 4] and r['state'] == 'racing', r
    if args.shots:
        await page.eval('window.game.abortRace(); window.game.selectTrack(0); window.game.startRace()')
        await step(page, 60 * 5)
        await page.advance(0.3)
        await page.shot(os.path.join(args.shots, 'gates.png'))
    # markings all the way round: amber through corners, at most STRAIGHT_GAP (16 m) apart on straights, and on
    # the roof where a track runs through a building
    m = await page.eval("""(() => { const g = window.game, out = [];
      g.abortRace();
      g.race.tracks.forEach((t, k) => { g.selectTrack(k); const s = g.marks.spots;
        let gap = 0;
        for (let j = 0; j < s.length; j++) gap = Math.max(gap, ((s[(j + 1) % s.length][0] - s[j][0] + t.n) % t.n) * t.step);
        out.push({ n: s.length, gap, corner: s.filter(x => x[1] === 1 || x[1] === 2).length,
                   roofs: g.marks.roofs.length, roofMarks: s.filter(x => x[1] === 3).length }); });
      g.selectTrack(0); return out; })()""")
    print('marks (count, widest gap, in corners, roofs):', [(x['n'], x['gap'], x['corner'], x['roofs']) for x in m])
    assert all(x['gap'] <= 22 and x['corner'] > 10 for x in m), m
    assert any(x['roofs'] for x in m), m
    if args.shots:   # the first roof over a track, from above
        k = next(k for k, x in enumerate(m) if x['roofs'])
        await page.eval(f"""(() => {{ const g = window.game; g.abortRace(); g.selectTrack({k});
        const t = g.race.track, i = g.marks.spots.find(s => s[1] === 3)[0];
        g.players.forEach(p => {{ p.tank.x = t.pts[0][0]; p.tank.y = t.pts[0][1]; }});
        g.cam.x = t.pts[i][0]; g.cam.y = t.pts[i][1]; g.cam.view = 120; g.applyCamera(); return 1; }})()""")
        await page.shot(os.path.join(args.shots, 'roof-marks.png'))
    assert not page.errors, page.errors
    await page.ws.close()

    # the track editor: drag a control point, hide the track, back to the automatic line
    page = await open_page(cdp_port, base)
    await page.wait_for('window.game.editor.available')
    await page.press('F2', 'F2', 113)
    await page.wait_for('window.game.editor.active')
    await page.press('Digit4', '4')
    await page.wait_for("window.game.editor.tool === 'track' && window.game.editor.ctrl")
    name, n0, len0 = await page.eval('(() => { const t = window.game.editor.trackObj; '
                                     'return [t.auto.name, window.game.editor.ctrl.length, t.length]; })()')
    # centre the camera on control point 1 and drag it 4 m sideways
    px, py = await page.eval("""(() => { const e = window.game.editor, g = window.game, p = e.ctrl[1];
      g.cam.x = p[0]; g.cam.y = p[1]; g.cam.view = 120; g.applyCamera(); g.camera.updateMatrixWorld(); return p; })()""")
    sx, sy = await page.eval(f'window.game.editor.screen({px}, {py})')
    tx, ty = await page.eval(f'window.game.editor.screen({px + 4}, {py})')
    await page.mouse(sx, sy, 'left', 'mousePressed')
    for k in range(1, 6):
        await page.mouse(sx + (tx - sx) * k / 5, sy + (ty - sy) * k / 5, 'left', 'mouseMoved')
    await page.mouse(tx, ty, 'left', 'mouseReleased')
    saved = saved_tracks(lambda t: name in t)
    moved = saved.get(name, {}).get('ctrl', [None, None])[1]
    print(f"track editor: {name}, {n0} control points, point 1 dragged to {moved} (from {px:.1f}, {py:.1f})")
    assert moved and abs(moved[0] - (px + 4)) < 0.5 and abs(moved[1] - py) < 0.5, saved
    edited = await page.eval('(() => { const t = window.game.editor.trackObj; '
                             'return [t.edited, t.n, t.checkpoints.length, t.corners.length, t.length]; })()')
    assert edited[0] and edited[1] > 100 and edited[2] == -(-edited[1] // 25), edited
    # a click on the line between two points adds one; a right click on it removes it again
    # the middle of a segment on screen, away from every control point
    mx, my = await page.eval("""(() => { const e = window.game.editor, n = e.ctrl.length;
      for (let i = 0; i < n; i++) {
        const a = e.ctrl[i], b = e.ctrl[(i + 1) % n], [x, y] = e.screen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        if (x > 50 && y > 150 && x < innerWidth - 50 && y < innerHeight - 50 && e.pointAt(x, y) < 0 && e.segmentAt(x, y) === i)
          return [x, y];
      } })()""")
    await page.mouse(mx, my)
    await page.wait_for(f'window.game.editor.ctrl.length === {n0 + 1}')
    await page.mouse(mx, my, 'right')
    await page.wait_for(f'window.game.editor.ctrl.length === {n0}')
    await page.press('KeyH', 'h')
    assert saved_tracks(lambda t: t.get(name, {}).get('hidden')).get(name, {}).get('hidden'), 'not saved as hidden'
    await page.press('KeyR', 'r')
    await page.press('KeyH', 'h')
    saved = saved_tracks(lambda t: name not in t)
    back = await page.eval('window.game.editor.trackObj.length')
    print(f"track editor: hidden, then back to the automatic line ({back} m, was {len0} m), saved {saved}")
    assert name not in saved and back == len0, saved
    if args.shots:
        await page.shot(os.path.join(args.shots, 'track-editor.png'))
    await page.press('F2', 'F2', 113)
    await page.wait_for('!window.game.editor.active')
    assert not page.errors, page.errors
    await page.ws.close()


async def run(args, base, cdp_port):
    want = lambda name: not args.only or args.only == name
    if want('demo'):
        # 1. demo bots: drive and shoot, never inside walls
        page = await open_page(cdp_port, base + '?demo=4')
        worst, samples = 99, []
        end = time.time() + args.seconds
        while time.time() < end:
            s = await page.eval(STATS)
            samples.append(s)
            worst = min(worst, s['clear'])
            await asyncio.sleep(0.25)
        if args.shots:
            await page.shot(os.path.join(args.shots, 'demo.png'))
        fps = [s['fps'] for s in samples if s['fps']] or [0]
        moved = samples[0]['pos'] != samples[-1]['pos']
        print(f"demo: {len(samples)} samples, fps {min(fps):.0f}-{max(fps):.0f}, min wall clearance {worst:.2f} m, "
              f"max bullets {max(s['bullets'] for s in samples)}, scores {samples[-1]['scores']}")
        assert moved, 'demo tanks did not move'
        assert worst >= TANK_R - 0.15, f'a tank got inside a wall (clearance {worst:.2f})'
        assert max(s['bullets'] for s in samples) > 0, 'nobody fired'
        assert not page.errors, page.errors
        await page.ws.close()

    if want('keyboard'):
        # 2. keyboard player joins with Space and drives with D (east), then Q turns the turret
        page = await open_page(cdp_port, base)
        await page.key('Space', ' ', 32, True)
        await page.wait_for('window.game.players.length === 1')
        await page.key('Space', ' ', 32, False)
        await asyncio.sleep(0.3)
        a = await page.eval(STATS)
        for code, key, vk in (('KeyD', 'd', 68), ('KeyW', 'w', 87)):
            await page.key(code, key, vk, True)
            await page.advance(1.0)
            await page.key(code, key, vk, False)
        await page.key('KeyQ', 'q', 81, True)
        await page.advance(0.5)
        await page.key('KeyQ', 'q', 81, False)
        b = await page.eval(STATS)
        dist = ((a['pos'][0][0] - b['pos'][0][0]) ** 2 + (a['pos'][0][1] - b['pos'][0][1]) ** 2) ** 0.5
        print(f"keyboard: moved {dist:.1f} m, turret {a['pos'][0][3]:.2f} -> {b['pos'][0][3]:.2f}, clearance {b['clear']:.2f}")
        assert dist > 3, 'keyboard tank did not move'
        assert abs(a['pos'][0][3] - b['pos'][0][3]) > 0.5, 'keyboard turret did not turn'
        assert b['clear'] >= TANK_R - 0.15
        if args.shots:
            await page.shot(os.path.join(args.shots, 'keyboard.png'))

        # 3. controller: A joins as a second player, left stick drives, right stick aims, RT fires
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: { 0: true } }")
        await page.wait_for('window.game.players.length === 2')
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
        # it comes back somewhere on screen: put it where it has 35 m of open street to the south (no river)
        await page.eval("""(() => { const g = window.game, t = g.players[1].tank;
          for (let r = 0; r < 300; r += 2) for (let a = 0; a < 6.3; a += 0.3) {
            const x = g.cam.x + Math.cos(a) * r, y = g.cam.y + Math.sin(a) * r;
            let ok = true;
            for (let d = 0; d <= 35 && ok; d += 0.5) ok = g.map.tank.at(x, y - d) > 2.5 && g.map.water.at(x, y - d) > 2.5;
            if (ok) { t.x = x; t.y = y; t.invuln = 99; return [x, y]; } }
          return null; })()""")
        await asyncio.sleep(0.3)
        a = await page.eval(STATS)
        # stick down = south on screen; right stick right = aim east (angle 0)
        await page.eval("window.__pad = { axes: [0, 1, 1, 0], buttons: { 7: true } }")
        await page.advance(1.2)
        b = await page.eval(STATS)
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
        p0, p1 = a['pos'][1], b['pos'][1]
        dist = ((p0[0] - p1[0]) ** 2 + (p0[1] - p1[1]) ** 2) ** 0.5
        print(f"controller: moved {dist:.1f} m (dy {p1[1] - p0[1]:.1f}), turret {p1[3]:.2f}, "
              f"bullets {b['bullets']}, clearance {b['clear']:.2f}")
        assert dist > 1, 'controller tank did not move'
        assert abs(p1[3]) < 0.05, 'right stick did not aim the turret east'
        assert b['shots'] > a['shots'], 'controller did not fire'
        # B leaves
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: { 1: true } }")
        await page.wait_for('window.game.players.length === 1')
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
        if args.shots:
            await page.shot(os.path.join(args.shots, 'controller.png'))
        assert not page.errors, page.errors
        await page.ws.close()

    if want('editor'):
        # 4. editor: block an area on an open street, then delete it; raise a building, then reset it
        page = await open_page(cdp_port, base)
        await page.wait_for('window.game.editor.available')
        await page.press('F2', 'F2', 113)
        await page.wait_for('window.game.editor.active')
        # an open spot near the middle of the screen
        spot = await page.eval("""(() => { const g = window.game, f = g.map.tank;
          for (let r = 0; r < 400; r += 4) for (let a = 0; a < 6.3; a += 0.5) {
            const x = g.cam.x + Math.cos(a) * r * 0.25, y = g.cam.y + Math.sin(a) * r * 0.25;
            if (f.at(x, y) > 6) return [x, y]; } })()""")
        x, y = spot
        before = await page.eval('window.game.corrections.areas.length')   # the user's own corrections, if any
        corners = [[x - 3, y - 3], [x + 3, y - 3], [x + 3, y + 3], [x - 3, y + 3]]
        for cx, cy in corners:
            sx, sy = await page.eval(f'window.game.editor.screen({cx}, {cy})')
            await page.mouse(sx, sy)
        await page.press('Enter', 'Enter', 13)
        blocked = await page.eval(f'window.game.map.tank.at({x}, {y})')
        await asyncio.sleep(1.0)
        saved = json.load(open(CORRECTIONS))
        print(f"editor: blocked area, field at centre {blocked:.2f} m, saved {len(saved['areas'])} area(s)")
        assert blocked < 0, 'the drawn area did not block tanks'
        assert len(saved['areas']) == before + 1 and saved['areas'][-1]['kind'] == 'block', saved
        sx, sy = await page.eval(f'window.game.editor.screen({x}, {y})')
        await page.mouse(sx, sy, 'right')
        await asyncio.sleep(1.0)
        free = await page.eval(f'window.game.map.tank.at({x}, {y})')
        saved = json.load(open(CORRECTIONS))
        assert free > 5 and len(saved['areas']) == before, (free, saved)
        print(f"editor: deleted area, field at centre {free:.2f} m")
        # height tool: click a roof near the centre of the screen
        await page.press('Digit3', '3')
        target = await page.eval("""(() => { const e = window.game.editor;
          for (let r = 0; r < 300; r += 10) for (let a = 0; a < 6.3; a += 0.4) {
            const sx = innerWidth / 2 + Math.cos(a) * r, sy = innerHeight / 2 + Math.sin(a) * r;
            const i = e.pickBuilding(sx, sy); if (i >= 0) return [sx, sy, i]; } })()""")
        sx, sy, idx = target
        await page.mouse(sx, sy)
        await page.wait_for(f'window.game.editor.selected === {idx}')
        h0 = await page.eval('window.game.editor.selectedInfo()[1]')
        await page.press('NumpadAdd', '+')
        await page.press('NumpadAdd', '+')
        await asyncio.sleep(1.0)
        saved = json.load(open(CORRECTIONS))
        bid = await page.eval(f'window.game.map.buildings[{idx}].id')
        roof = await page.eval(f'window.game.world.city.roofs.geometry.attributes.position.getZ('
                               f'window.game.world.city.ranges[{idx}].roofStart)')
        print(f"editor: building {bid} {h0:.1f} m -> saved {saved['heights'].get(bid)} m, roof at {roof:.1f} m")
        assert saved['heights'].get(bid) == round((h0 + 2) * 2) / 2 and abs(roof - (h0 + 2)) < 0.6
        if args.shots:
            await page.shot(os.path.join(args.shots, 'editor.png'))
        await page.press('Digit0', '0')
        await asyncio.sleep(1.0)
        saved = json.load(open(CORRECTIONS))
        assert bid not in saved['heights'], saved
        assert not page.errors, page.errors
        await page.ws.close()

    if want('river'):
        # 5. the river: a controller drives off the bank, sinks, and comes back on the same bank where it fell in
        page = await open_page(cdp_port, base)
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: { 0: true } }")
        await page.wait_for('window.game.players.length === 1')
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
        # a spot on land 5 m from the water with room to drive, facing the river
        spot = await page.eval("""(() => { const g = window.game, m = g.map;
          for (let r = 5; r < 300; r += 2) for (let a = 0; a < 6.3; a += 0.1) {
            const x = 490 + Math.cos(a) * r, y = 555 + Math.sin(a) * r, w = m.water.at(x, y);
            if (w > 4.5 && w < 5.5 && m.tank.at(x, y) > 4) {
              const [nx, ny] = m.water.normal(x, y);
              if (m.tank.at(x - nx * 5, y - ny * 5) > 2) return [x, y, nx, ny];
            } } })()""")
        x, y, nx, ny = spot
        await page.eval(f"(() => {{ const t = window.game.players[0].tank; t.x = {x}; t.y = {y}; t.safe = [{x}, {y}]; }})()")
        await page.eval(f"window.__pad = {{ axes: [{-nx}, {ny}, 0, 0], buttons: {{}} }}")   # stick y is down
        await page.wait_for('window.game.splashes >= 1', timeout=30)
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
        # sinking and the respawn delay, stepped directly (a busy machine can drop to a frame a second)
        await step_until(page, 'window.game.players[0].tank.alive && !window.game.players[0].tank.sinking '
                               '&& window.game.players[0].tank.invuln > 0', 10)
        back = await page.eval("""(() => { const g = window.game, t = g.players[0].tank;
          return [t.x, t.y, g.map.water.at(t.x, t.y), g.map.tank.at(t.x, t.y)]; })()""")
        d = ((back[0] - x) ** 2 + (back[1] - y) ** 2) ** 0.5
        print(f"river: fell in, back on the bank {d:.1f} m from the start of the run, "
              f"{back[2]:.1f} m from the water, {back[3]:.1f} m from walls")
        assert d < 6 and back[2] > TANK_R and back[3] > TANK_R - 0.15, back
        assert not page.errors, page.errors
        await page.ws.close()

    if want('help'):
        # the mode switcher and banner, and the help: it pauses the game and keeps keys from it
        page = await open_page(cdp_port, base + '?demo=2')
        look = """(() => { const on = document.querySelectorAll('#modes .on');
          return [window.game.mode, on.length, on[0].textContent.trim(), document.querySelector('#modebanner').className,
                  document.querySelector('#modebanner').textContent, document.querySelectorAll('#modes button').length]; })()"""
        seen = []
        await page.wait_for("!!document.querySelector('#modes .on')")
        seen.append(await page.eval(look))
        for mode in ('race', 'coop'):
            await page.eval(f"document.querySelector('#modes [data-mode={mode}]').click()")
            await page.wait_for(f"document.querySelector('#modes .on').dataset.mode === '{mode}'")
            seen.append(await page.eval(look))
        print(f"modes shown: {seen}")
        assert [s[0] for s in seen] == ['battle', 'race', 'coop'] and all(s[1] == 1 and s[5] == 4 for s in seen), seen
        assert [s[2].split()[-1] for s in seen] == ['BITKA', 'DIRKA', 'ZOMBIJI'], seen
        assert seen[0][3] == 'off' and seen[1][3] == '' and 'DIRKA' in seen[1][4], seen
        await page.press('KeyH', 'h', 72)
        t0 = await page.eval('window.game.time')
        await page.press('Tab', 'Tab', 9)
        await asyncio.sleep(0.6)
        r = await page.eval("""[!document.querySelector('#help').hidden, window.game.time, window.game.mode,
          document.querySelectorAll('#help section').length, document.querySelector('#help').innerText.includes('NAVODILA')]""")
        if args.shots:
            await page.shot(os.path.join(args.shots, 'help.png'))
        await page.press('Escape', 'Escape', 27)
        shut = await page.eval("[document.querySelector('#help').hidden, window.game.paused]")
        await page.wait_for(f'window.game.time > {t0}')
        print(f"help: {r} -> closed {shut}")
        assert r == [True, t0, 'coop', 7, True] and shut == [True, None], (r, t0, shut)
        assert not page.errors, page.errors
        await page.ws.close()

    if want('respawn'):
        # a tank lost in a race comes back on the track, up with the others
        page = await open_page(cdp_port, base + '?race=1&demo=3&laps=2')
        await page.wait_for('window.game && window.game.players.length === 3')
        r = await page.eval("""(() => { const g = window.game, R = g.race;
          g.update = g.update.bind(g); const real = g.update; g.update = () => {};   // only stepped from here
          const step = s => { for (let i = 0; i < s * 60; i++) real(1 / 60); };
          if (R.state !== 'countdown' && R.state !== 'racing') g.startRace();
          while (R.state === 'countdown') step(0.1);
          const t = R.track, cps = t.checkpoints, [a, b, c] = g.players;
          const put = (p, i, k) => { p.race.lap = 0; p.race.next = k; [p.tank.x, p.tank.y] = t.pts[i]; p.tank.invuln = 0; };
          const back = p => { g.spawn(p); const i = R.nearest(p.tank.x, p.tank.y);
            return { i, off: Math.hypot(t.pts[i][0] - p.tank.x, t.pts[i][1] - p.tank.y), next: p.race.next, lap: p.race.lap }; };
          const out = { step: t.step, cps: cps.slice(0, 6) };
          // far behind both others
          put(a, cps[1] + 3, 2); put(b, cps[4] + 8, 5); put(c, cps[5] + 8, 6); out.b = cps[4] + 8;
          g.killTank(a.tank); out.behind = back(a);
          // leading: where it was lost, not the last checkpoint
          put(a, cps[5] + 12, 6); put(b, cps[2] + 3, 3); put(c, cps[1] + 3, 2); out.a = cps[5] + 12;
          g.killTank(a.tank); out.leading = back(a);
          // drowned well off the track
          put(b, cps[2] + 3, 3); b.tank.x += 12; g.fallIn(b.tank);
          while (b.tank.alive) g.sink(b.tank, 0.1);
          out.river = back(b);
          // two lost together don't come back inside each other
          put(a, cps[4] + 8, 5); put(b, cps[1] + 3, 2); put(c, cps[1] + 3, 2);
          g.killTank(b.tank); g.killTank(c.tank); back(b); back(c);
          out.apart = Math.hypot(b.tank.x - c.tank.x, b.tank.y - c.tank.y);
          return out; })()""")
        print('respawn:', r)
        gap = (r['b'] - r['behind']['i']) * r['step']
        assert 5 < gap < 12 and r['behind']['next'] in (4, 5) and r['behind']['lap'] == 0, r
        assert abs(r['leading']['i'] - r['a']) <= 1 and r['leading']['next'] == 6, r
        assert max(r[k]['off'] for k in ('behind', 'leading', 'river')) < 0.01, r
        assert r['apart'] >= TANK_R * 2 - 0.01, r
        assert not page.errors, page.errors
        await page.ws.close()

    if want('races'):
        # 6. races: a bot drives one lap of every track (simulated at 60 Hz without drawing)
        page = await open_page(cdp_port, base + '?race=1&demo=1&laps=1')
        n = await page.eval('window.game.race.tracks.length')   # hidden ones (track editor) left out
        assert await page.eval('window.game.race.all.length') == 10, 'tracks.json should hold 10 tracks'
        times = []
        for k in range(n):
            r = await page.eval(f"""(() => {{ const g = window.game, p = g.players[0];
              g.abortRace(); g.selectTrack({k}); g.startRace(); g.splashes = 0;
              let steps = 0, worst = 99;
              while (p.race.finished == null && steps < 60 * 200) {{
                g.update(1 / 60); steps++;
                if (p.tank && p.tank.alive) worst = Math.min(worst, g.map.tank.at(p.tank.x, p.tank.y));
              }}
              return [p.race.finished, g.splashes, worst, g.race.track.name, g.race.track.length]; }})()""")
            lap, splashes, worst, name, length = r
            times.append(lap)
            print(f"race {k + 1:2d}: {length} m, bot lap {lap if lap is None else round(lap, 1)} s, "
                  f"{splashes} falls, clearance {worst:.2f} m · {name}")
            assert lap is not None and 50 <= lap <= 95, f'track {k + 1}: lap {lap}'
            assert worst >= TANK_R - 0.15 and splashes == 0
        picked = await page.eval('window.game.powerups.picked')
        print(f"power-ups picked up by the bot: {picked}")
        assert picked > 0, 'the bot never drove over a power-up box'

        # 7. ammo and catch-up: two bots, the second held on the grid; the first fires all the time
        r = await page.eval("""(() => { const g = window.game;
          g.abortRace(); g.selectTrack(0); g.addDemoPlayer();
          const [a, b] = g.players;
          const orig = g.updateDemoPads.bind(g);
          g.updateDemoPads = dt => { orig(dt); g.fakePads[0].held = new Set(['fire']); };
          g.startRace();
          for (const x of g.powerups.boxes) g.scene.remove(x.mesh);
          g.powerups.boxes = [];   // no refills from power-ups here
          const s0 = g.shots;
          for (let i = 0; i < 60 * 3; i++) g.update(1 / 60);   // the countdown
          const hold = [b.tank.x, b.tank.y];
          let shots1 = 0;
          for (let i = 0; i < 60 * 12; i++) {
            g.update(1 / 60);
            if (b.tank) [b.tank.x, b.tank.y] = hold;
            if (i === 60 * 4) shots1 = g.shots - s0;
          }
          const out = { shots: g.shots - s0 + 0, first4: shots1, boostA: a.boost, boostB: b.boost,
                        gap: g.race.metres(a, a.tank.x, a.tank.y) - g.race.metres(b, b.tank.x, b.tank.y), ammo: a.tank.ammo };
          g.updateDemoPads = orig;
          return out; })()""")
        print(f"ammo: {r['first4']} shells in 4 s, {r['shots']} in 12 s with fire held; "
              f"catch-up {r['gap']:.0f} m behind: boost {r['boostB']:.2f} (leader {r['boostA']:.2f})")
        # 10 shells, then one every 1.5 s, unless a bounced shell destroyed the leader
        assert 10 <= r['first4'] <= 12 and 15 <= r['shots'] <= 22, r
        assert r['boostA'] == 0 and r['boostB'] > 0.8 and r['gap'] > 150, r
        if args.shots:
            await page.eval('window.game.abortRace(); window.game.selectTrack(0)')
            await page.advance(0.5)
            await page.shot(os.path.join(args.shots, 'race.png'))
        assert not page.errors, page.errors
        await page.ws.close()

    if want('destruction'):
        await destruction(args, base, cdp_port)

    if want('shop'):
        await shop(args, base, cdp_port)

    if want('castle'):
        await castle(args, base, cdp_port)

    if want('coop'):
        await coop(args, base, cdp_port)

    if want('tracks'):
        await tracks(args, base, cdp_port)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--shots', help='directory for screenshots')
    ap.add_argument('--seconds', type=float, default=20)
    ap.add_argument('--only', choices=['demo', 'keyboard', 'editor', 'river', 'help', 'respawn', 'races', 'destruction', 'shop', 'castle', 'coop',
                                       'tracks'],
                    help='run one section (keyboard includes the controller, races the ammo check, shop the weapons)')
    args = ap.parse_args()
    if args.shots:
        os.makedirs(args.shots, exist_ok=True)
    http_port, cdp_port = free_port(), free_port()
    srv = serve(http_port)
    profile = tempfile.mkdtemp(prefix='tank-test-')
    chrome = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--use-angle=swiftshader',
                               '--enable-unsafe-swiftshader', '--window-size=1280,720', '--mute-audio',
                               '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
                               '--disable-backgrounding-occluded-windows',
                               f'--remote-debugging-port={cdp_port}', f'--user-data-dir={profile}', 'about:blank'],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(f'http://127.0.0.1:{cdp_port}/json/version')
                break
            except OSError:
                time.sleep(0.1)
        asyncio.run(run(args, f'http://127.0.0.1:{http_port}/', cdp_port))
    finally:
        chrome.terminate()
        chrome.wait()
        srv.shutdown()
    print('OK')


if __name__ == '__main__':
    main()
