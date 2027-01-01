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
import math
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
// no music, unless the test has set something itself (`controls`)
try { if (!localStorage.getItem('tromostovje.settings')) localStorage.setItem('tromostovje.settings', '{"music":0}'); } catch (e) {}
window.__pad = null;
navigator.getGamepads = () => {
  const p = window.__pad;
  if (!p) return [];
  return [{ index: 0, id: 'Test Xbox Controller', connected: true, mapping: 'standard', axes: p.axes,
            buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!p.buttons[i], value: p.buttons[i] ? 1 : 0 })) }];
};
"""


# a demo bot's lap of track number %d (from 0), simulated at 60 Hz: [time or null, falls in the water, least clearance, name, length]
BOT_LAP = """(() => { const g = window.game, p = g.players[0];
  g.abortRace(); g.selectTrack(%d); g.startRace(); g.splashes = 0;
  let steps = 0, worst = 99;
  while (p.race.finished == null && steps < 60 * 200) {
    g.update(1 / 60); steps++;
    if (p.tank && p.tank.alive) worst = Math.min(worst, g.map.tank.at(p.tank.x, p.tank.y));
  }
  return [p.race.finished, g.splashes, worst, g.race.track.name, g.race.track.length]; })()"""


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
    srv = server.make_server(port, CORRECTIONS, quiet=True, tracks=CUSTOM_TRACKS, bank=CUSTOM_TRACKS + '.bank')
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


async def open_page(cdp_port, url, ready='window.game.fps > 0'):
    """ready: what to wait for besides loading; a test that steps the game itself needs only the first frame (`window.game.last`)"""
    if 'maps=' not in url:   # every map (maps.js, ONLY)
        url += ('&' if '?' in url else '?') + 'maps=1'
    req = urllib.request.Request(f'http://127.0.0.1:{cdp_port}/json/new?about:blank', method='PUT')
    target = json.load(urllib.request.urlopen(req))
    ws = await websockets.connect(target['webSocketDebuggerUrl'], max_size=64 * 2 ** 20)
    page = Page(ws)
    await page.send('Runtime.enable')
    await page.send('Page.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', source=FAKE_PAD)
    await page.send('Page.bringToFront')
    await page.send('Page.navigate', url=url)
    await page.wait_for(f'window.game && {ready} && !document.querySelector("#loading")', timeout=60)
    return page


async def mechanic(args, base, cdp_port):
    """the workshop in the church: the door, the roof, the menu, buying and keeping parts"""
    page = await open_page(cdp_port, base + '?map=ljubljana')
    r = await page.eval("""(() => { const g = window.game, real = g.update.bind(g), out = {}; g.update = () => {}; window.step = t => { for (let i = 0; i < t * 60; i++) real(1 / 60); };
      const pad = window.padM = { id: 'gpM', kind: 'pad', move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} };
      g.input.poll = () => {}; g.input.pads.set(pad.id, pad); g.join(pad.id); const p = g.players[0], G = g.garage, [dx, dy] = G.at.door;
      window.press = k => { pad.pressed = new Set([k]); step(1 / 60); pad.pressed = new Set(); step(1 / 60); };
      const to = (x, y) => { for (let i = 0; i < 600; i++) { const t = p.tank, d = Math.hypot(x - t.x, y - t.y); if (d < 0.9) break; const m = Math.min(1, d / 3 + 0.2); pad.move = pad.stick = [(x - t.x) / d * m, -(y - t.y) / d * m]; step(1 / 60); } pad.move = pad.stick = [0, 0]; step(0.5); };
      window.driveTo = to; step(0.1); out.lobby = g.map.tank.at(dx, dy + 3); g.startBattle(); step(0.1); out.open = g.map.tank.at(dx, dy + 3); out.shells = g.map.shot.at(dx, dy + 3);
      Object.assign(p.tank, { x: dx, y: dy - 10, invuln: 0 }); g.cam.x = dx; g.cam.y = dy; step(0.1); out.cutBefore = G.cut; to(dx, G.bays[0][1]); to(...G.bays[0]);
      out.cut = G.cut; out.menu = p.desk?.constructor.name; g.hitTank(p.tank, null, 1); out.hp = [p.tank.hp, p.tank.maxHp];
      g.bank.person(p.name).coins = 200; press('ddown'); press('dright'); press('a'); out.under = p.tank.player.fit.under; out.coins = g.bank.coins(p.name);
      for (let i = 0; i < 6; i++) { press('ddown'); press('dright'); press('a'); } g.bank.person(p.name).fit.mix = [120, 60, 20]; press('ddown'); press('dright'); press('a'); press('dright'); press('ddown'); press('dright'); press('a'); press('ddown'); press('dright'); press('a'); out.fit = p.fit; out.color = p.color; return out; })()""")
    print('mechanic:', r)
    assert r['lobby'] > 0 and r['open'] > 0 and r['shells'] < 0 and r['cutBefore'] == 0 and r['cut'] == 1, r
    assert r['menu'] == 'Workshop' and r['hp'][0] == r['hp'][1] and r['under'] == 'wheels' and r['coins'] == 180, r
    assert r['fit'] == {'body': 'std', 'under': 'wheels', 'engine': 'strong', 'gear': 'long', 'gun': 'quick', 'extra': 'aim', 'repair': 'auto', 'aerial': 'avatar', 'paint': 'mix', 'camo': 'gozd', 'sticker': 'std', 'mix': [135, 75, 20]} and r['color'] == [135, 75, 20], r
    await asyncio.sleep(1)
    view = await page.eval("(() => { const b = document.querySelector('#desks .gview')?.getBoundingClientRect(); return b && [b.width, b.height]; })()")
    assert view and view[0] > 50 and view[1] > 50, view
    if args.shots:
        await page.shot(os.path.join(args.shots, 'mechanic.png'))
    await seats(args, page, 'garage')
    out = await page.eval("""(() => { const g = window.game, p = g.players[0], G = g.garage; g.players.slice(1).forEach((q, i) => { q.tank.x = G.at.door[0] - 30; q.tank.y = G.at.door[1] - 30 - 5 * i; }); step(0.2); driveTo(G.at.door[0], G.bays[0][1]); const closed = !p.desk; driveTo(G.at.door[0], G.at.door[1] - 4);
      step(0.5); const cut = G.cut; g.setMode('race'); return { closed, cut, shut: g.map.tank.at(G.at.door[0], G.at.door[1] + 3) }; })()""")
    print('mechanic, out again:', out)
    assert out['closed'] and out['shut'] < 0, out
    assert not page.errors, page.errors
    await page.ws.close()
    page = await open_page(cdp_port, base + '?map=ljubljana')   # kept over a reload
    kept = await page.eval("Object.values(window.game.bank.data.people).map(p => p.fit?.gun)")
    assert 'quick' in kept, kept
    await page.ws.close()


async def armoury(args, base, cdp_port):
    """the weapon shop in the Palača Urbanc: the door in the west, no harm inside, buying, questions; the only place a battle's weapons are sold"""
    page = await open_page(cdp_port, base + '?map=ljubljana&snow=0')
    r = await page.eval("""(() => { const g = window.game, real = g.update.bind(g), out = {}; g.update = () => {}; window.step = t => { for (let i = 0; i < Math.max(1, Math.round(t * 60)); i++) real(1 / 60); };
      g.input.poll = () => {}; const mk = window.mk = (id, kind = 'pad') => { const pad = { id, kind, move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} }; g.input.pads.set(id, pad); return pad; };
      const pad = mk('gpS'); g.join('gpS'); const p = g.players[0], A = g.armoury, [dx, dy] = A.at.door, f = g.map.tank;
      const press = window.press = k => { pad.pressed = new Set([k]); step(1 / 60); pad.pressed = new Set(); step(1 / 60); };
      const to = (x, y) => { for (let i = 0; i < 700; i++) { const t = p.tank, d = Math.hypot(x - t.x, y - t.y); if (d < 0.9) break; const m = Math.min(1, d / 3 + 0.2); pad.move = pad.stick = [(x - t.x) / d * m, -(y - t.y) / d * m]; step(1 / 60); } pad.move = pad.stick = [0, 0]; step(0.5); };
      step(0.1); out.halls = g.halls.length; g.startBattle(); step(0.1); out.open = f.at(dx + 4, dy); out.shells = g.map.shot.at(dx + 4, dy);
      out.bays = A.bays.map(b => +f.at(...b).toFixed(1)); out.apart = Math.min(...A.bays.flatMap((a, i) => A.bays.slice(i + 1).map(b => Math.hypot(a[0] - b[0], a[1] - b[1]))));
      // from the square, by itself: along the street and in
      Object.assign(p.tank, { x: dx - 9, y: dy, invuln: 0 }); g.cam.x = dx; g.cam.y = dy; g.cam.view = 120; step(0.1); out.before = A.cut; to(A.bays[0][0], dy); to(...A.bays[0]);
      out.cut = A.cut; out.menu = p.desk?.constructor.name; out.housed = p.tank.housed === A; g.hitTank(p.tank, null, 1); out.hp = p.tank.maxHp - p.tank.hp;
      const B = g.bank, n = p.name; B.person(n).coins = 0; press('a'); out.poor = [B.count(n, 'raketa'), /Manjka/.test(p.desk.msg?.[0])]; B.person(n).coins = 20; press('a'); out.rocket = [B.count(n, 'raketa'), B.coins(n)];
      press('dright'); press('a'); out.mine = [B.count(n, 'mina'), B.coins(n)]; press('dleft'); press('dleft'); press('a'); out.last = [B.count(n, 'repair'), B.coins(n)];
      press('ddown'); press('a'); out.asks = !!p.desk.quiz; press('b'); out.back = !!p.desk && !p.desk.quiz; press('b'); out.shut = !p.desk; press('back'); out.again = p.desk?.constructor.name;
      // can't be shot down, and the way out
      const S = g.destruction.state[A.i]; out.max = S.max === Infinity; to(A.bays[0][0], dy); out.left = !p.desk; to(dx - 9, dy); step(0.5); out.outside = [A.cut, p.tank.housed, p.tank.grace > 0];
      // elsewhere in battle: questions only, one after another
      press('back'); const s = p.desk.slots[0]; out.desk = [p.desk.constructor.name, s.shop, s.mode]; for (let i = 0; i < 4; i++) { if (s.options) s.pick = s.answer; else s.digits = String(s.answer).padStart(s.digits.length, '0').split('').map(Number); press('a'); step(2); } out.on = [!!p.desk, s.mode, B.coins(n)]; press('b'); out.closed = !p.desk;
      // a keyboard: the digit looks at a weapon and then buys it, Backspace goes to the question
      const kb = mk('kb1', 'kb1'); g.battle = 'lobby'; g.join('kb1'); const q = g.players[1]; Object.assign(q.tank, { x: A.bays[3][0], y: A.bays[3][1] }); g.battle = 'play'; step(0.3); B.person(q.name).coins = 12; const key = code => g.onKey({ code, repeat: false, preventDefault() {} });
      key('Digit4'); out.looked = B.count(q.name, 'tesla'); key('Digit4'); key('Enter'); out.kb = [B.count(q.name, 'tesla'), B.coins(q.name)]; key('Backspace'); out.row = q.desk.row; key('Enter'); out.kbAsks = !!q.desk.quiz; q.desk = null; return out; })()""")
    print('armoury:', r)
    assert r['halls'] == 2 and r['open'] > 2 and r['shells'] < 0 and min(r['bays']) > 1.6 and r['apart'] > 4.9, r
    assert r['before'] == 0 and r['cut'] == 1 and r['menu'] == r['again'] == 'Counter' and r['housed'] and r['hp'] == 0, r
    assert r['poor'] == [0, True] and r['rocket'] == [3, 16] and r['mine'] == [3, 13] and r['last'] == [1, 10], r
    assert r['asks'] and r['back'] and r['shut'] and r['max'] and r['left'] and r['outside'][:2] == [0, None], r
    assert r['desk'] == ['Quiz', None, 'question'] and r['on'] == [True, 'question', 22] and r['closed'], r
    assert r['looked'] == 0 and r['kb'] == [4, 2] and r['row'] == 1 and r['kbAsks'], r
    # the statue's corner is shut, every bay can be got to, and a box of shells looks like one and gives only that
    r = await page.eval("""(() => { const g = window.game, A = g.armoury, f = g.map.tank, [x, y] = A.statueAt, P = g.powerups, out = { statue: f.at(x, y), aisle: f.at(A.room[2] - 8, A.at.door[1]), seen: !!A.statue.root.parent && !!A.poster.parent };
      P.show(null); const t = { x: 0, y: 0, player: {} }, got = { true: new Set(), false: new Set() }, looks = new Set(); P.add(0, 0); const b = P.boxes[0]; let shells = 0;
      for (let i = 0; i < 2000; i++) { b.wait = 0; if (i % 2) P.fill(b, i % 4 === 1); const a = b.ammo; looks.add(a + (b.box.material === P.ammoMaterial ? ' crate' : ' ?')); got[a].add(P.update(0.01, 0, [t], () => i % 3 / 2)[0][1]); P.update(9, 0, [], () => 0); if (b.ammo) shells++; }
      P.show(null); return { ...out, crate: [...got.true], mystery: [...got.false].sort(), looks: [...looks].sort(), share: shells / 2000 }; })()""")
    print('armoury: on show, boxes', r)
    assert r['statue'] < 0 and r['aisle'] > 3 and r['seen'], r
    assert r['crate'] == ['ammo'] and r['mystery'] == ['repair', 'shield', 'triple', 'turbo'] and r['looks'] == ['false ?', 'true crate'] and 0.15 < r['share'] < 0.25, r
    if args.shots:
        await page.eval("""(() => { const g = window.game, A = g.armoury, [dx, dy] = A.at.door; g.players.forEach((p, i) => { p.desk = null; Object.assign(p.tank, { x: dx + 6, y: dy - 1.8 + i * 3.6 }); });
          for (let k = 0; k < 4; k++) { g.powerups.add(dx - 5, dy - 6 + k * 4); g.powerups.fill(g.powerups.boxes[k], k % 2 === 1); } g.powerups.update(0.01, 1, [], () => 0); window.step(0.6);
          g.camera.position.set(dx + 9, dy, 14 / Math.tan(g.camera.fov * Math.PI / 360)); })()""")
        await asyncio.sleep(0.5)
        await page.shot(os.path.join(args.shots, 'armoury-show.png'))
        await page.eval("document.head.insertAdjacentHTML('beforeend', '<style id=bare>body * { visibility: hidden !important; } canvas { visibility: visible !important; }</style>')")
        for name, y in (('south', 'A.room[1] + 2.5'), ('north', 'A.room[3] - 2.5')):
            await page.eval("(() => { const g = window.game, A = g.armoury; g.camera.position.set((A.room[0] + A.room[2]) / 2, %s, 7.5 / Math.tan(g.camera.fov * Math.PI / 360)); })()" % y)
            await asyncio.sleep(0.3)
            await page.shot(os.path.join(args.shots, f'armoury-{name}.png'))
        await page.eval("document.getElementById('bare').remove(); window.game.powerups.show(null)")
    await seats(args, page, 'armoury')
    await page.eval("window.game.setMode('race')")
    assert await page.eval("window.game.map.tank.at(window.game.armoury.at.door[0] + 4, window.game.armoury.at.door[1])") < 0
    assert not page.errors, page.errors
    await page.ws.close()


async def seats(args, page, hall):
    """everybody in a hall at once: each panel in its own place, whatever else is open, nothing cut off, and the text large enough"""
    for n in (1, 2, 3, 5, 8):
        await page.eval("""(([n, hall]) => { const g = window.game, H = g[hall];
          for (let i = g.players.length; i < n; i++) { const pad = { id: 'gpZ' + i, kind: 'pad', move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} };
            g.input.pads.set(pad.id, pad); g.battle = 'lobby'; g.join(pad.id); g.battle = 'play'; }
          g.players.forEach((p, i) => { p.desk = null; const b = i < n ? H.bays[i] : [H.at.door[0] - 6 * i, H.at.door[1] - 60]; if (p.tank) Object.assign(p.tank, { x: b[0], y: b[1], invuln: 0, bay: -1, served: false }); }); step(1.5); })(%s)""" % json.dumps([n, hall]))
        for w, h in ((1920, 1080), (1280, 720), (1024, 768)):
            await page.send('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=False)
            await asyncio.sleep(0.5)
            for part in ('menu', 'quiz') if n in (1, 8) else ('menu',):
                if part == 'quiz':   # the longest question of each kind there is
                    await page.eval("""(() => { const g = window.game; g.players.forEach((p, i) => { if (!(p.desk?.at >= 0 || p.desk?.fit)) return; p.desk.row = p.desk.constructor.name === 'Counter' ? 1 : 11; p.desk.choose(); const s = p.desk.quiz.slots[0];
                      Object.assign(s, i % 2 ? { options: ['37 in 38', 'petkotnik ali šestkotnik', 'sedemnajst'], answer: 0, text: 'Katero od naštetih je pravilno, če prišteješ vsa števila iz naloge?' } : { options: null, answer: 7, unit: '€', text: 'Žiga ima 19 sličic, Klara pa 12 sličic. Koliko sličic ima Žiga več kot Klara?' }); }); })()""")
                    await asyncio.sleep(0.4)
                m = await page.eval("""(() => { const all = [...document.querySelectorAll('#desks .desk.seat')], r = all.map(e => e.getBoundingClientRect()), bad = [];
                  const hud = [...document.querySelectorAll('.chip, #setbtn, #modes button.on')].map(e => e.getBoundingClientRect()), hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
                  const box = all.map(e => { const k = [...e.children].map(c => c.getBoundingClientRect()); return { left: Math.min(...k.map(b => b.left)), right: Math.max(...k.map(b => b.right)), top: Math.min(...k.map(b => b.top)), bottom: Math.max(...k.map(b => b.bottom)) }; });
                  box.forEach((a, i) => { if (a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight) bad.push(['off', i]); if (hud.some(b => hit(a, b))) bad.push(['hud', i]); box.slice(i + 1).forEach((b, j) => { if (hit(a, b)) bad.push(['over', i, i + 1 + j]); }); });
                  const panels = all.map(e => e.querySelector('.garage')), view = [...document.querySelectorAll('.seat .gview, .seat .gware')].map(e => Math.round(e.getBoundingClientRect().height));
                  return { n: all.length, bad, font: +Math.min(...panels.map(e => parseFloat(getComputedStyle(e).fontSize))).toFixed(1), cut: panels.filter(e => e.scrollHeight > e.clientHeight + 1).length, view: view.length ? Math.min(...view) : null,
                           side: box.map(a => a.left + a.right < innerWidth ? 0 : 1).join(''), num: all.map(e => e.querySelector('.gbay')?.textContent).join('') }; })()""")
                print(f'{hall}, {n} players, {part} on {w}x{h}:', m)
                if args.shots:
                    await page.shot(os.path.join(args.shots, f'{hall}-{n}-{part}-{w}.png'))
                assert m['n'] == n and not m['bad'] and not m['cut'] and m['side'] == '01010101'[:n] and m['num'] == '12345678'[:n], m
                assert m['font'] >= (11 if w == 1024 else 14 if w == 1280 else 20) and (part == 'quiz' or m['view'] > 30), m
            await page.eval("window.game.players.forEach(p => { if (p.desk) p.desk.quiz = null; })")
    await page.send('Emulation.clearDeviceMetricsOverride')


async def fallen(args, base, cdp_port):
    """co-op: the first one out flies a bomber every half a minute, the second one the bus that fills up with zombies and blows up"""
    page = await open_page(cdp_port, base + '?map=ljubljana&snow=0')
    r = await page.eval("""(() => { const g = window.game, real = g.update.bind(g), out = {}; g.update = () => {}; const pads = [], st = window.step = (t, f) => { for (let i = 0; i < Math.max(1, Math.round(t * 60)); i++) { if (f) f(); real(1 / 60); } };
      g.input.poll = () => {}; g.quizClock = 0; for (let i = 0; i < 4; i++) { const pad = { id: 'gpF' + i, kind: 'pad', move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} }; pads.push(pad); g.input.pads.set(pad.id, pad); g.join(pad.id); }
      g.setMode('coop'); st(0.1); g.startCoop(); st(0.1); const c = g.coop, F = c.extras, P = g.players, f = g.map.tank;
      // a roomy place on the route, the camera there
      let D = null; for (let d = 0; d < 1800 && D == null; d += 4) { const [x, y] = c.at(d); let ok = true; for (let k = -14; k <= 24 && ok; k++) ok = f.at(x + k, y) > 3.2 && g.map.water.at(x + k, y) > 5; if (ok) D = d; }
      const [X, Y] = c.at(D); let n = 0; const quiet = window.quiet = () => { if (!window.beasts && F.of(P[1])) F.of(P[1]).wait = 9; c.d = D; c.speed = 0; c.spawnTimer = 9; P.forEach((p, i) => { if (p.tank?.alive) Object.assign(p.tank, { x: X + 4 * i - 8, y: Y, invuln: 9 }); }); }; window.at = [X, Y]; window.F = F; window.pads = pads;
      const fresh = () => { for (const z of c.zombies) z.dead = true; st(0.05, quiet); }, press = (i, k) => { pads[i].pressed = new Set([k]); st(1 / 60, quiet); pads[i].pressed = new Set(); }; window.fresh = fresh; st(3, quiet); fresh();
      const kill = i => { P[i].tank.invuln = 0; g.killTank(P[i].tank); st(1 / 60, quiet); }; out.none = F.roles.size; kill(2); kill(0); kill(1); out.roles = [2, 0, 1].map(i => F.of(P[i]).kind); out.chips = [2, 0, 1].map(i => F.status(P[i])); st(0.6, quiet);
      // the airstrike: fire calls the plane, in from the edge the stick points away from; the same press drops no bomb
      { const a = F.of(P[2]), grip = s => { pads[2].held = new Set(s ? ['fire'] : []); }, fly = (x, y, k) => Object.assign(a.plane, { x, y, a: k }), B = () => c.bounds(), LEAD = 19.5; pads[2].move = [-1, 0]; grip(1); press(2, 'fire');
      out.called = [a.plane?.bombs, a.wait > 29, a.plane.x > B()[2], Math.abs(a.plane.a) > 3]; st(1.5, quiet); out.kept = a.plane.bombs; grip(0); st(0.1, quiet);
      // the stick turns it; with bombs left it goes out on one side and comes in on the other, every way, and is never long out of sight
      fly(X, Y, 0); pads[2].move = [0, -1]; st(1, quiet); out.turned = Math.abs(a.plane.a - Math.PI / 2) < 0.05; pads[2].move = [0, 0];
      out.round = [0, 1, 2, 3].map(k => { fly(X, Y, k * Math.PI / 2); let hops = 0, far = 0, [px, py] = [X, Y]; st(8, () => { quiet(); const q = a.plane, [x0, y0, x1, y1] = B(); if (Math.hypot(q.x - px, q.y - py) > 20) hops++; [px, py] = [q.x, q.y]; far = Math.max(far, x0 - q.x, q.x - x1, y0 - q.y, q.y - y1); }); return hops > 0 && far < 9 && a.plane.bombs === 7; });
      fly(B()[2] - 5, Y, 0); press(2, 'fire'); out.unseen = a.plane.bombs;
      // a bomb comes down on the cross hairs: what is there dies, a tank there doesn't
      fresh(); const z = [c.addMonster('zombie', X + 8, Y), c.addMonster('zombie', X, Y + 30)], hold = () => { quiet(); z.forEach((m, i) => Object.assign(m, { x: X + [8, 0][i], y: Y + [0, 30][i] })); }, hp = P[3].tank.hp, score = P[2].score;
      fly(X + 7.5 - LEAD, Y, 0); pads[2].pressed = new Set(['fire']); st(1 / 60, hold); pads[2].pressed = new Set(); g.frame && F.sync(); out.mark = Math.hypot(a.plane.mark.position.x - X - 8, a.plane.mark.position.y - Y) < 1; st(0.5, hold); out.falling = [F.bombs.length, !!z[0].dead]; st(0.3, hold); out.hit = [z[0].dead, !!z[1].dead, hp - P[3].tank.hp, P[2].score - score, a.plane.bombs];
      // held down: the rest in a row; then it flies off by itself, whatever the stick says, and is gone until the half minute is over
      fly(X - 30, Y, 0); grip(1); st(1.6, quiet); grip(0); out.empty = a.plane?.bombs; pads[2].move = [-1, 0]; let t = 0; while (a.plane && t < 9) { st(1 / 60, quiet); t += 1 / 60; } out.left = [t > 0.3 && t < 4, F.bombs.length]; pads[2].move = [0, 0];
      fresh(); a.wait = 20; press(2, 'fire'); out.early = !!a.plane; a.wait = 0.5; st(1, quiet); press(2, 'fire'); out.again = a.plane?.bombs; const kids = g.scene.children.length; F.rest(a); out.gone = [!a.plane, kids - g.scene.children.length]; }
      // the bus: drives, stays off the walls and the water, picks up zombies only
      st(1, quiet); const r = F.of(P[0]), b = r.bus; out.bus = !!b; fresh(); Object.assign(b, { x: X - 6, y: Y, a: 0, ra: 0, rx: X - 13, ry: Y, v: 0 }); pads[0].move = [1, 0]; const x = b.x; st(0.8, quiet); out.drove = b.x - x;
      let bent = 0, wall = 9, wet = 9; for (let k = 0; k < 40; k++) { const q = k * 1.9; pads[0].move = [Math.cos(q), Math.sin(q)]; st(0.25, quiet); bent = Math.max(bent, Math.abs(Math.atan2(Math.sin(b.a - b.ra), Math.cos(b.a - b.ra)))); wall = Math.min(wall, f.at(b.x, b.y)); wet = Math.min(wet, g.map.water.at(b.x, b.y)); } pads[0].move = [0, 0]; out.course = [bent, wall, wet];
      fresh(); Object.assign(b, { x: X, y: Y, a: 0, ra: 0, rx: X - 7, ry: Y, v: 0 }); c.addMonster('spider', X + 1, Y); st(1 / 60, quiet); out.spider = b.riders; fresh(); const kills = c.kills, score = P[0].score;
      for (let k = 0; k < 4; k++) { c.addMonster('zombie', b.x + 2, b.y); st(0.05, quiet); } out.four = [b.riders, b.fuse, c.kills - kills, F.status(P[0])]; c.addMonster('zombie', b.rx, b.ry); st(0.05, quiet); out.full = [b.riders, b.fuse > 2];
      const near = c.addMonster('dino', X + 9, Y), far = c.addMonster('spider', X, Y + 34), dhp = near.hp; c.addMonster('zombie', b.x + 2, b.y); let lit = new Set(); window.hold2 = () => { quiet(); Object.assign(near, { x: X + 9, y: Y, state: 'stalk' }); Object.assign(far, { x: X, y: Y + 34 }); lit.add(!!b.lit); };
      st(1.2, hold2); out.more = b.riders; const t3 = P[3].tank.hp; st(1.6, hold2); out.blown = [!r.bus, lit.size, near.dead || dhp - near.hp, !!far.dead, t3 - P[3].tank.hp, P[0].score - score >= 5, r.wait > 10]; fresh(); r.wait = 0.2; st(0.5, quiet); out.next = [!!r.bus, r.bus?.riders];
      // somebody who leaves takes theirs along, and it is theirs again when they come back
      return out; })()""")
    print('fallen:', r)
    assert r['none'] == 0 and r['roles'] == ['strike', 'bus', 'beast'] and r['chips'][0] == '✈️ NAPAD!' and r['chips'][2] == '👹 čaka pošast', r
    assert r['called'] == [7, True, True, True] and r['kept'] == 7 and r['turned'] and r['round'] == [True] * 4 and r['unseen'] == 7, r
    assert r['mark'] and r['falling'] == [1, False] and r['hit'] == [True, False, 0, 1, 6], r
    assert r['empty'] == 0 and r['left'] == [True, 0] and not r['early'] and r['again'] == 7 and r['gone'] == [True, 3], r
    assert r['bus'] and r['drove'] > 7 and 0.3 < r['course'][0] <= 1.11 and r['course'][1] > 1.5 and r['course'][2] > 0.5, r
    assert r['spider'] == 0 and r['four'] == [4, 0, 0, '🚌 4/5'] and r['full'] == [5, True] and r['more'] == 5, r
    assert r['blown'][0] and r['blown'][1] == 2 and (r['blown'][2] is True or r['blown'][2] >= 8) and r['blown'][3:] == [False, 0, True, True] and r['next'] == [True, 0], r
    if args.shots:
        await page.send('Emulation.setDeviceMetricsOverride', width=1280, height=720, deviceScaleFactor=2, mobile=False)
        await page.eval("""(() => { const g = window.game, c = g.coop, [X, Y] = at, b = F.of(g.players[0]).bus, a = F.of(g.players[2]); Object.assign(b, { x: X + 4, y: Y + 1, a: 0.9, ra: 0.1, rx: X - 1.2, ry: Y - 1.9, v: 0 }); for (let i = 0; i < 7; i++) c.addMonster('zombie', X + 14 + i * 2, Y - 3 + i); a.wait = 0; a.since = g.time - 2; step(0.05, quiet); })()""")
        await asyncio.sleep(0.5)
        await page.shot(os.path.join(args.shots, 'fallen-bus.png'))
        await page.eval("pads[2].pressed = new Set(['fire']); step(1 / 60, quiet); pads[2].pressed = new Set(); step(0.1, quiet); Object.assign(F.of(game.players[2]).plane, { x: at[0] - 12, y: at[1] + 4, a: 0.1 }); pads[2].held = new Set(['fire']); step(0.75, quiet); pads[2].held = new Set()")
        await asyncio.sleep(0.3)
        await page.shot(os.path.join(args.shots, 'fallen-strike.png'))
    # the third one: each kind of monster in turn is driven, strikes the others and is worn by it, leaves teammates alone and is left alone by them
    r = await page.eval("""(() => { const g = window.game, c = g.coop, [X, Y] = at, p = g.players[1], r = F.of(p), t = g.players[3].tank, out = { kinds: {} }, pad = pads[1]; window.beasts = true; g.players[0].out = g.players[2].out = false;
      const clear = () => { r.wait = 9; for (const z of c.zombies) { z.rider = null; z.dead = true; } step(0.05, quiet); };
      for (const kind of ['dino', 'spider', 'alien', 'yeti', 'santa', 'snake', 'beetle', 'hermit', 'zombie']) {
        clear(); const z = c.addMonster(kind, X - 4, Y), hp = z.hp; c.addMonster('zombie', X + 14, Y); r.wait = 0; step(0.05, quiet); const mine = r.z === z, lines = r.edge?.made.length;
        pad.move = [1, 0]; z.x = X - 4; z.y = Y; z.angle = 0; step(0.5, quiet); const went = z.x - X + 4; pad.move = [0, 0]; let hurt = 0; const hitTank = g.hitTank; g.hitTank = (o, by, ...k) => { if (by === z) hurt++; else if (o !== t) hitTank.call(g, o, by, ...k); };
        z.x = X - 4; z.y = Y; z.angle = 0; const foe = c.addMonster('dino', X - 4 + z.r + 3.2, Y), fhp = foe.hp; pad.pressed = new Set(['fire']); step(1 / 60, () => { foe.x = X - 4 + z.r + 3.2; foe.y = Y; }); pad.pressed = new Set();
        g.damage(z, 5, t); const shot = c.zombieAt(z.x, z.y, 0.3) === z || g.foe(t, z); delete g.hitTank; foe.dead = true; out.kinds[kind] = [mine, lines > 0, went > 4, fhp - foe.hp, hp - z.hp, shot, hurt, c.zombies.every(o => o === z || !o.rider)]; }
      // the strongest of several, not one off the screen; worn out, then the next one
      clear(); const b = c.bounds(), far = c.addMonster('dino', b[2] + 8, Y), weak = c.addMonster('zombie', X, Y), strong = c.addMonster('spider', X + 6, Y); r.wait = 0; step(1 / 60, quiet); out.pick = r.z === strong; far.dead = true; step(1 / 60, quiet);
      pad.move = [1, 0]; step(4, quiet); out.edge = strong.x < b[2]; pad.move = [0, 0]; strong.hp = 1; const foe = c.addMonster('yeti', strong.x - 1, strong.y), n = g.scene.children.length; pad.pressed = new Set(['fire']); step(1 / 60, quiet); pad.pressed = new Set(); out.worn = [strong.dead, !r.z, r.wait > 4, F.status(p)]; for (const o of c.zombies) if (o.kind !== 'yeti') o.dead = true; r.wait = 0.1; Object.assign(foe, { x: X, y: Y }); step(0.3, quiet); out.next = r.z === foe;
      // one that leaves it: it is by itself again
      F.rest(r); out.freed = [!foe.rider, foe.rig.root.children.length > 0]; clear(); return out; })()""")
    print('fallen, monsters:', r)
    assert all(v == [True, True, True, 3, 1, False, 0, True] for v in r['kinds'].values()), r
    assert r['pick'] and r['edge'] and r['worn'][:3] == [True, True, True] and r['worn'][3] == '👹 5 s' and r['next'] and r['freed'] == [True, True], r
    if args.shots:
        for kind in ('dino', 'spider', 'alien', 'santa', 'snake', 'zombie'):
            await page.eval("(() => { const g = window.game, c = g.coop, [X, Y] = at, r = F.of(g.players[1]); F.rest(r); for (const z of c.zombies) z.dead = true; r.wait = 9; step(0.05, quiet); const z = c.addMonster('%s', X, Y + 1); r.wait = 0; step(0.1, quiet); pads[1].move = [1, 0.15]; step(0.5, quiet); pads[1].move = [0, 0]; c.addMonster('zombie', z.x + 5, z.y + 2); step(0.05, quiet); g.camera.position.set(z.x, z.y, 12 / Math.tan(g.camera.fov * Math.PI / 360)); })()" % kind)
            await asyncio.sleep(0.4)
            await page.shot(os.path.join(args.shots, f'beast-{kind}.png'))
    await page.eval("(() => { const g = window.game; for (const z of g.coop.zombies) z.dead = true; F.rest(F.of(g.players[1])); g.players[0].out = g.players[2].out = true; })()")
    # over with the last one; nothing left behind, and a new game starts without them
    r = await page.eval("""(() => { const g = window.game, c = g.coop, n = () => g.scene.children.length; g.players[3].tank.invuln = 0; g.killTank(g.players[3].tank); step(0.1); const out = { state: c.state, roles: F.roles.size, strikes: F.bombs.length };
      g.startCoop(); step(0.2); out.back = [c.state, g.players.every(p => !p.out), F.roles.size]; g.setMode('battle'); step(0.1); return out; })()""")
    print('fallen, over:', r)
    assert r == {'state': 'over', 'roles': 0, 'strikes': 0, 'back': ['play', True, 0]}, r
    assert not page.errors, page.errors
    await page.ws.close()


async def air(args, base, cdp_port):
    """the two prizes that move a player about: the plane and the teleporter"""
    page = await open_page(cdp_port, base + '?map=ljubljana&snow=0')
    r = await page.eval("""(() => { const g = window.game, real = g.update.bind(g), out = {}; g.update = () => {}; window.step = t => { for (let i = 0; i < Math.max(1, Math.round(t * 60)); i++) real(1 / 60); };
      const mk = id => { const pad = { id, kind: 'pad', move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} }; g.input.pads.set(id, pad); return pad; };
      g.input.poll = () => {}; const pad = window.padF = mk('gpA'); mk('gpB'); g.join('gpA'); g.join('gpB'); const [p, q] = g.players, W = g.weapons, B = g.bank;
      window.press = k => { pad.pressed = new Set([k]); step(1 / 60); pad.pressed = new Set(); };
      const free = () => { for (const t of [p.tank, q.tank]) Object.assign(t, { invuln: 0, shield: 0, grace: 0 }); };
      // one is won now, the other was before it gave anything
      B.person(p.name).won = ['route1000']; g.startBattle(); step(0.1); out.settled = B.owns(p.name, 'extra', 'teleport'); out.none = W.owned(p);
      g.deeds.most(p, 'houses', 200); out.plane = [B.owns(p.name, 'extra', 'letalo'), W.owned(p)]; B.fitPart(p.name, 'extra', 'letalo'); g.dress(p); out.plane.push(W.owned(p), W.owned(q), B.fitPart(q.name, 'extra', 'letalo') === Infinity);
      Object.assign(p.tank, { x: 490, y: 555 }); Object.assign(q.tank, { x: 505, y: 555 }); step(2); free(); q.tank.hp = q.tank.maxHp = 9; const at = [p.tank.x, p.tank.y];
      p.item = 'letalo'; press('special'); const f = p.tank.flight; out.call = [!!f, f?.bombs, p.flown, W.owned(p)]; pad.move = pad.stick = [1, 0]; step(1); out.still = Math.hypot(p.tank.x - at[0], p.tank.y - at[1]);
      // guns: whoever is ahead, never through the owner's own tank; bombs: three
      Object.assign(f, { x: q.tank.x - 18, y: q.tank.y, a: 0 }); pad.held = new Set(['fire']); step(0.1); out.guns = 9 - q.tank.hp; pad.held = new Set(); step(1.2);
      free(); const hp = q.tank.hp, own = p.tank.hp; Object.assign(f, { x: q.tank.x, y: q.tank.y }); press('special'); step(0.9); out.bomb = [hp - q.tank.hp, own - p.tank.hp]; for (let i = 0; i < 4; i++) press('special'); out.bombs = [f.bombs, W.planes.bombs.length];
      let seen = true; pad.move = pad.stick = [0, 0]; const left = f.left; let flew = 0; while (p.tank.flight && flew < 20) { step(1 / 60); flew += 1 / 60; const [a, b, c, d] = W.planes.view(); if (f.x < a - 1 || f.y < b - 1 || f.x > c + 1 || f.y > d + 1) seen = false; }
      out.time = [left, flew, seen]; press('special'); out.again = !!p.tank.flight;
      pad.move = pad.stick = [1, 0]; const x = p.tank.x; step(0.5); out.drives = Math.abs(p.tank.x - x) > 0.5; pad.move = pad.stick = [0, 0];
      // over with the tank, and with the game
      p.flown = false; p.item = 'letalo'; press('special'); free(); p.tank.hp = 1; const t = p.tank; g.hitTank(t, q.tank, 1); step(0.1); out.dead = [!!t.flight, W.planes.flights.length]; step(5);
      p.flown = false; press('special'); out.up = W.planes.flights.length; g.stopBattle(); out.stopped = [W.planes.flights.length, !!p.tank.flight, p.flown]; return out; })()""")
    print('plane:', r)
    assert r['settled'] and r['none'] == [] and r['plane'] == [True, [], ['letalo'], [], True] and r['call'] == [True, 3, True, []] and r['still'] < 0.3, r
    assert r['guns'] == 1 and r['bomb'] == [2, 0] and r['bombs'] == [0, 2] and abs(r['time'][0] - r['time'][1]) < 0.1 and r['time'][2] and not r['again'] and r['drives'], r
    assert r['dead'] == [False, 0] and r['up'] == 1 and r['stopped'] == [0, False, False], r
    if args.shots:
        await page.eval("""(() => { const g = window.game, [p, q] = g.players; g.startBattle(); step(1); p.item = 'letalo'; press('special'); step(1.2); const f = p.tank.flight; Object.assign(f, { x: g.cam.x - 12, y: g.cam.y + 14, a: 0.5 }); press('special'); padF.held = new Set(['fire']); step(0.2); padF.held = new Set(); })()""")
        await asyncio.sleep(0.6)
        await page.shot(os.path.join(args.shots, 'plane.png'))
        await page.eval("game.stopBattle()")
    # fitted from the list of achievements, on any map; one of the two at a time
    r = await page.eval("""(() => { const g = window.game, [p] = g.players, el = document.querySelector('#trophies'), out = []; g.stopBattle(); g.hud.trophies.toggle(true);
      for (const id of ['std', 'letalo', 'teleport']) { el.querySelector(`[data-t="extra ${id}"]`).click(); out.push(p.fit.extra); } return out; })()""")
    assert r == ['std', 'letalo', 'teleport'], r
    if args.shots:
        await page.eval('document.querySelector(`#trophies [data-t="extra letalo"]`).scrollIntoView({ block: "center" })')
        await asyncio.sleep(0.5)
        await page.shot(os.path.join(args.shots, 'extras.png'))
    await page.eval("game.hud.trophies.toggle(false)")
    r = await page.eval("""(() => { const g = window.game, [p, q] = g.players, W = g.weapons, out = {}; g.startBattle(); step(0.1); const t = p.tank;
      Object.assign(q.tank, { x: 505, y: 590 }); const set = (x, y, a) => { Object.assign(t, { x, y, angle: a, turret: a, go: 0, safe: [x, y] }); }, M = g.map.tank;
      p.item = 'teleport'; out.owned = W.owned(p); const hop = s => { p.hopAt = 0; padF.held = new Set(['special']); press('special'); step(s); const aim = t.aim; t.aim = Math.min(60, aim + 35 / 60); const l = W.landing(t); t.aim = aim; padF.held = new Set(); step(1 / 60); return l; };
      // all round: it lands where it said and only where a tank can be, or stays
      let ok = 0, bad = 0, wrong = 0; for (let k = 0; k < 48; k++) { set(490, 555, k * Math.PI / 24); /* (the ring as it is when the button is let go) */ const l = hop(0.1 + (k % 6) * 0.25), moved = Math.hypot(t.x - 490, t.y - 555) > 3;
        if (l[2]) ok++; else bad++; if (l[2] !== moved || M.at(t.x, t.y) < 1 || g.map.water.at(t.x, t.y) < 0.5 || !g.reachable(t.x, t.y)) { wrong++; out.why = [k, l, moved, t.x, t.y, M.at(t.x, t.y), g.map.water.at(t.x, t.y), g.reachable(t.x, t.y)]; } } out.round = [ok, bad, wrong];
      set(490, 555, 0); let a = 0; while (a < 6.3) { set(490, 555, a); if (hop(0.4)[2]) break; a += 0.1; } const here = [t.x, t.y]; out.rest = W.rest(p); padF.held = new Set(['special']); press('special'); step(0.5); padF.held = new Set(); step(0.1); out.again = [t.aim, Math.hypot(t.x - here[0], t.y - here[1])]; step(20); out.charged = W.rest(p);
      const G = g.garage, [dx, dy] = G.at.door; t.aim = 12; t.hop = true; set(dx, dy - 3, Math.PI / 2); out.church = [W.landing(t)[2], g.reachable(dx, dy + 9)]; t.aim = null; t.hop = false;
      g.stopBattle(); g.setMode('race'); out.race = W.owned(p); g.setMode('castle'); const fit = id => { g.bank.fitPart(p.name, 'extra', id); g.dress(p); }; fit('letalo'); g.startOrAbort(); step(0.1); const c = g.castle; p.flown = false; p.item = 'letalo'; press('special'); out.prepare = [c.state, !!p.tank.flight, !!p.flown];
      c.startWave(); step(0.1); p.item = 'letalo'; press('special'); out.wave = [c.state, !!p.tank.flight]; step(1); p.flown = true; W.planes.clear(); c.prepare(); out.next = p.flown; fit('teleport');
      p.tank.z = 12; p.item = 'teleport'; p.hopAt = 0; padF.held = new Set(['special']); press('special'); out.wall = p.tank.aim; padF.held = new Set(); return out; })()""")
    print('teleporter:', r)
    assert r['owned'] == ['teleport'] and r['round'][0] > 5 and r['round'][1] > 5 and r['round'][2] == 0, r
    assert 19 < r['rest'] < 20.001 and r['again'] == [None, 0] and r['charged'] == 0 and r['church'][0] is False and r['race'] == [], r
    assert r['prepare'] == ['prepare', False, False] and r['wave'] == ['wave', True] and r['next'] is False and r['wall'] is None, r
    assert not page.errors, page.errors
    await page.ws.close()


async def eight(args, base, cdp_port):
    """eight players at eight controllers: names, colours, questions, places to start in every mode, and what is on the screen"""
    page = await open_page(cdp_port, base + '?map=ljubljana&snow=0')
    r = await page.eval("""(async () => { const g = window.game, real = g.update.bind(g), out = {}; g.update = () => {}; const st = window.step = t => { for (let i = 0; i < Math.max(1, Math.round(t * 60)); i++) real(1 / 60); }; g.input.poll = () => {};
      const pads = window.pads8 = []; for (let i = 0; i < 9; i++) { const pad = { id: 'gp' + i, kind: 'pad', move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} }; pads.push(pad); g.input.pads.set(pad.id, pad); g.join(pad.id); }
      const q = await import('./src/questions.js'), parts = await import('./src/parts.js'), lang = await import('./src/lang.js'), P = g.players; st(0.2);
      out.names = P.map(p => p.name); out.shown = P.map(p => p.shown); out.alike = P.flatMap((p, i) => P.slice(i + 1).filter(o => parts.alike(p.own, o.own)).map(o => p.name + o.name));
      out.asked = P.slice(5).map(p => [q.langOf(p.name), q.titleOf(p.name), q.questionsOf(p.name).cards.length > 5, q.questionsOf(p.name).errors.length]);
      const apart = () => { let d = 1e9; P.forEach((p, i) => P.slice(i + 1).forEach(o => { d = Math.min(d, Math.hypot(p.tank.x - o.tank.x, p.tank.y - o.tank.y)); })); return +d.toFixed(1); };
      const room = () => +Math.min(...P.map(p => g.map.tank.at(p.tank.x, p.tank.y))).toFixed(1); window.spread = () => [apart(), room(), P.every(p => p.tank.alive)];
      g.startBattle(); st(0.5); out.battle = window.spread();
      const G = g.garage; P.forEach((p, i) => Object.assign(p.tank, { x: G.bays[i][0], y: G.bays[i][1], invuln: 0 })); st(0.5); out.bays = [G.bays.length, P.filter(p => p.desk?.constructor.name === 'Workshop').length, ...window.spread()];
      g.setMode('race'); st(0.3); out.race = window.spread(); g.setMode('coop'); st(0.1); g.startCoop(); st(1); out.coop = window.spread();
      g.setMode('castle'); st(0.2); out.castle = window.spread(); g.castle.start(); st(0.2); g.castle.wave = 2; g.castle.startWave(); P.forEach((p, k) => g.castle.place(p, k)); st(0.3); out.wall = [apart(), P.every(p => p.tank.z > 0)];
      g.setMode('battle'); st(0.5); return out; })()""")
    print('eight:', r)
    assert r['names'] == ['Klara', 'Žiga', 'Tilen', 'Eva', 'Filip', 'Fando', 'Boss', 'Biba'] and not r['alike'], r
    assert r['asked'] == [['sl', 'Matematika', True, 0]] * 3, r
    assert r['bays'][:2] == [8, 8] and all(r[k][-3] > 2 and r[k][-2] > 0.9 and r[k][-1] for k in ('battle', 'bays', 'race', 'coop', 'castle')) and r['wall'][0] > 2 and r['wall'][1], r
    # nothing on the screen over anything else, on a TV and on a small one
    see = """(() => { const box = s => [...document.querySelectorAll(s)].filter(e => e.offsetParent || getComputedStyle(e).position === 'fixed').map(e => e.getBoundingClientRect()), bad = [];
      const all = box('%s'); all.forEach((a, i) => { if (a.left < 0 || a.top < 0 || a.right > innerWidth + 1 || a.bottom > innerHeight + 1) bad.push(['off', i]);
        all.slice(i + 1).forEach((b, j) => { if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(['over', i, i + 1 + j]); }); }); return [all.length, bad]; })()"""
    for w, h in ((1920, 1080), (1280, 720)):
        await page.send('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=False)
        for name, do, what, n in (
                ('hud', "g.startBattle(); step(0.3)", '.chip', 8), ('tabs', "", '#desks .desk, #prompt.small, #setbtn, .chip', 18),
                ('shops', "g.players.forEach(p => g.toggleDesk(p)); step(0.1)", '#desks .desk', 8),
                ('garage', "g.players.forEach((p, i) => { p.desk = null; Object.assign(p.tank, { x: g.garage.bays[i][0], y: g.garage.bays[i][1], served: false, bay: -1 }); }); step(0.5)", '#desks .desk', 8),
                ('quiz', "g.players.forEach(p => { p.desk = null; }); g.quizClock = 9999; g.setMode('coop'); g.startCoop(); step(0.1); g.quizClock = 9999; g.checkQuiz()", '.qcard', 8),
                ('castle', "g.quiz = null; g.quizClock = 0; g.setMode('castle'); g.castle.start(); step(0.2)", '.chip', 8)):
            await page.eval("(() => { const g = window.game; %s; })()" % do)
            await asyncio.sleep(0.7)
            m = await page.eval(see % what)
            print(f'eight, {name} on {w}x{h}:', m)
            if args.shots:
                await page.shot(os.path.join(args.shots, f'eight-{name}-{w}.png'))
            assert m[0] == n and not m[1], (name, w, m)
        await page.eval("(() => { const g = window.game; g.setMode('battle'); step(0.2); })()")
    await page.send('Emulation.clearDeviceMetricsOverride')
    # the castle's shop, one's or two people's or everybody's: all of it on the screen, clear of the other panels
    for w, h in ((1920, 1080), (1280, 720)):
        await page.send('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=False)
        for n in (1, 2, 8):
            await page.eval("(() => { const g = window.game; g.quizClock = 0; g.setMode('castle'); if (!g.castle.playing) g.castle.start(); step(0.1); g.players.forEach((p, i) => { p.desk = null; if (i < %d) { g.toggleDesk(p); p.desk.slots[0].mode = 'shop'; } }); step(0.05); })()" % n)
            await asyncio.sleep(0.6)
            m = await page.eval(see % '#desks .seat > *, .chip, #setbtn')
            tall = await page.eval("Math.max(...[...document.querySelectorAll('#desks .desk:not(.tab)')].map(e => Math.round(e.getBoundingClientRect().height)))")
            print(f'eight, castle shop of {n} on {w}x{h}:', m, tall)
            if args.shots:
                await page.shot(os.path.join(args.shots, f'castle-shop-{n}-{w}.png'))
            assert not m[1] and m[0] == 2 * n + 9 and tall > 200, (n, w, m)
        await page.eval("(() => { const g = window.game; g.players.forEach(p => { p.desk = null; }); g.setMode('battle'); step(0.2); })()")
    await page.send('Emulation.clearDeviceMetricsOverride')
    # six players (and eight): the button goes through every name, one somebody has is swapped, and they get it back when it goes on;
    # who is busy at their panel is left alone
    r = await page.eval("""(() => { const g = window.game, out = {}, press = (i, k) => { pads8[i].pressed = new Set([k]); step(1 / 60); pads8[i].pressed = new Set(); step(0.05); };
      const names = () => g.players.map(p => p.name).join(); g.quiz = null; g.quizClock = 0;
      for (const n of [6, 8]) for (const mode of ['battle', 'race', 'coop', 'castle']) { while (g.players.length) g.leave(g.players[0]); g.bank.data.pads = {}; g.setMode(mode); step(0.1);
        for (let i = 0; i < n; i++) press(i, 'a'); step(0.5); const log = [names()]; for (let k = 0; k < 8; k++) { press(0, 'rename'); log.push(names()); }
        out[n + mode] = [log, g.players.every(p => p.tank?.alive && p.tank.player === p), g.players.every(p => g.bank.padName(p.padId) === p.name)]; }
      g.setMode('battle'); step(0.1); g.players[1].desk = {}; g.rename(g.players[0]); out.busy = [g.players[0].name, g.players[1].name]; g.players[1].desk = null; return out; })()""")
    print('eight, other names:', r)
    every = ['Klara', 'Žiga', 'Tilen', 'Eva', 'Filip', 'Fando', 'Boss', 'Biba']
    for n in (6, 8):
        want = [every[:n]]
        for k in [*range(1, 8), 0]:
            now = every[:n]
            now[0] = every[k]
            if 0 < k < n:
                now[k] = 'Klara'
            want.append(now)
        for mode in ('battle', 'race', 'coop', 'castle'):
            assert r[f'{n}{mode}'] == [[','.join(w) for w in want], True, True], (n, mode, r[f'{n}{mode}'])
    assert r['busy'] == ['Tilen', 'Žiga'], r['busy']
    assert not page.errors, page.errors
    await page.ws.close()


async def beasts(args, base, cdp_port):
    """the mosquito, the yeti, the snake and the dung beetle in co-op and at the castle, and the vehicles"""
    page = await open_page(cdp_port, base + '?map=ljubljana&snow=0')
    r = await page.eval("""(async () => { const g = window.game, real = g.update.bind(g), out = {}; g.update = () => {}; const pads = window.padsB = [];
      const st = window.step = (t, f) => { for (let i = 0; i < Math.max(1, Math.round(t * 60)); i++) { if (f) f(); real(1 / 60); } }; g.input.poll = () => {};
      for (const id of ['gpA', 'gpB']) { const pad = { id, kind: 'pad', move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} }; pads.push(pad); g.input.pads.set(id, pad); g.join(id); }
      g.setMode('coop'); st(0.1); g.startCoop(); st(0.1); const c = g.coop, [p, q] = g.players, [a, b] = [p.tank, q.tank], f = g.map.tank;
      // a roomy place on the route: 24 m free due east of it, and the camera there
      let spot = null; for (let d = 0; d < 1800 && !spot; d += 4) { const [x, y] = c.at(d); let ok = true; for (let k = -4; k <= 24 && ok; k++) ok = f.at(x + k, y) > 3.2 && g.map.water.at(x + k, y) > 4; if (ok) spot = [x, y, d]; }
      out.spot = spot; const [X, Y, D] = spot; window.quiet = () => { c.d = D; c.speed = 0; c.spawnTimer = 9; }; g.cam.x = X; g.cam.y = Y;
      const fresh = window.fresh = () => { for (const z of c.zombies) z.dead = true; st(0.1, quiet); for (const [t, dx] of [[a, 0], [b, 14]]) Object.assign(t, { x: X + dx, y: Y, hp: 5, invuln: 0, shield: 0, dirt: 0, angle: 0, turret: 0, way: 0, ammo: 10, cooldown: 0 }); g.bullets.forEach(b => { b.life = 0; }); st(1 / 60, quiet); };
      // the mosquito: lands, drinks, its host can't hurt it by any means, the other one can
      fresh(); let z = c.addMonster('mosquito', X - 9, Y); st(4, quiet); const host = z.host; out.host = host === a; const other = host === a ? b : a; g.hitTank(host, null, 0); host.hp = 5; host.invuln = 0;
      const h0 = z.hp; g.damage(z, 9, host, 'laser'); g.fire(host); st(0.3, quiet); const h1 = z.hp, foes = [g.foe(host, z), g.foe(other, z)]; host.hp = 5; st(6.5, quiet); out.drunk = [host.hp, z.full > 0.4];
      other.turret = Math.atan2(host.y - other.y, host.x - other.x); other.cooldown = 0; for (let i = 0; i < 3 && !z.dead; i++) { g.fire(other); st(0.5, quiet); } out.mosquito = [h0 === h1, foes, z.dead, host.hp > 0 && host.alive];
      z = c.addMonster('mosquito', X - 9, Y); st(3, quiet); q.out = true; const was = b.alive; b.alive = false; st(2.4, quiet); out.alone = [c.zombies.includes(z), a.alive]; q.out = false; b.alive = was;
      c.clock = 1000; c.met = new Set(['bunny', 'sheep', 'worm', 'beetle', 'hermit', 'mosquito', 'spider', 'santa', 'snake', 'dino', 'yeti', 'alien']); const picks = () => { const s = new Set(); for (let i = 0; i < 1500; i++) s.add(c.pickKind()); return s; };
      const two = picks(); q.out = true; const one = picks(); q.out = false; out.picks = [two.size, two.has('mosquito'), one.size, one.has('mosquito')]; c.clock = 0;
      // the snake: holds, squeezes, takes whatever the tank fires, wherever that points
      fresh(); z = c.addMonster('snake', X - 8, Y); st(2.5, quiet); out.bound = a.bound === z; pads[0].move = [1, 0]; const x0 = a.x; st(0.5, quiet); out.held = Math.abs(a.x - x0) < 0.01; pads[0].move = [0, 0]; a.invuln = 0; a.hp = 5; st(2.4, quiet); out.squeezed = a.hp;
      a.turret = 1; const s0 = z.hp, n0 = g.bullets.length; g.fire(a); out.shot = [s0 - z.hp, g.bullets.length - n0]; for (let i = 0; i < 12 && !z.dead; i++) g.fire(a); st(0.2, quiet); pads[0].move = [1, 0]; const x1 = a.x; st(0.3, quiet); pads[0].move = [0, 0]; out.freed = [z.dead, a.bound, a.x - x1 > 1];
      fresh(); z = c.addMonster('snake', X - 6, Y); st(2, quiet); g.damage(z, 99, b); st(0.1, quiet); out.helped = a.bound;
      // the yeti: takes a zombie, throws it at a tank that stands still; dodged, the zombie lives on; shot, it drops the one it holds
      fresh(); const near = () => { const y = c.addMonster('yeti', X + 24, Y); y.cool = 0; const o = c.addMonster('zombie', X + 21, Y); o.speed = 0; return [y, o]; }; let [y, o] = near(), top = 0, held = false; st(2.4, () => { quiet(); b.y = Y; b.x = X + 8; a.x = X; held ||= y.prey === o; top = Math.max(top, o.lift || 0); });
      out.yeti = [held, top > 3, o.dead, a.hp + b.hp]; fresh(); [y, o] = near(); for (let i = 0; i < 300 && !o.air; i++) st(1 / 60, quiet); a.x = b.x = X - 3; a.y = Y - 1; b.y = Y + 1.5; const aim = o.air && [o.air.x1, o.air.y1]; if (o.air) { o.air.x1 = X + 14; o.air.y1 = Y; } for (let i = 0; i < 200 && o.air; i++) st(1 / 60, quiet); out.dodged = [!!aim, !!o.dead, o.lift, a.hp + b.hp, !!o.mark];
      fresh(); [y, o] = near(); for (let i = 0; i < 300 && !y.prey; i++) st(1 / 60, quiet); g.damage(y, 99, a); st(1, quiet); out.dropped = [!!o.held, !!o.air, o.lift, y.dead];
      // the beetle: its ball rolls at a tank, which is dirty then: turns half as fast, for ten seconds; not with a shield; a new ball grows
      fresh(); b.y = Y + 200; b.x = X; z = c.addMonster('beetle', X + 20, Y); z.angle = Math.PI; z.size = 2; let rolled = 0; st(2.4, () => { quiet(); rolled = Math.max(rolled, c.balls.length); }); out.beetle = [rolled, a.dirt > 5, z.size < 1.3, a.hp];
      z.dead = true; st(0.1, quiet); const spin = () => { a.angle = a.way = 0; pads[0].move = [0, -1]; st(0.1, quiet); pads[0].move = [0, 0]; return a.angle; }; const slow = spin(); a.dirt = 0; out.turn = slow / spin(); a.dirt = 3; a.sync(); const seen = a.model.mess[0].visible; st(3.2, quiet); a.sync(); out.clean = seen && a.dirt <= 0 && !!a.model.mess?.every(m => !m.visible);
      const { soil } = await import('./src/beasts.js'); a.shield = 3; a.dirt = 0; soil(g, a); out.shield = a.dirt; a.shield = 0;
      // a new game: nothing left behind
      c.addMonster('snake', X - 3, Y); c.addMonster('beetle', X + 9, Y).size = 2; st(1.5, quiet); c.enter(); out.left = [c.zombies.length, c.balls.length, g.players.some(p => p.tank.bound)]; return out; })()""")
    print('beasts:', r)
    assert r['host'] and r['drunk'][0] in (2, 3) and r['drunk'][1] and r['mosquito'] == [True, [False, True], True, True] and r['alone'] == [False, True], r
    assert r['picks'] == [13, True, 12, False], r
    assert r['bound'] and r['held'] and r['squeezed'] == 4 and r['shot'] == [1, 0] and r['freed'] == [True, None, True] and r['helped'] is None, r
    assert r['yeti'] == [True, True, True, 9] and r['dodged'] == [True, False, 0, 10, False] and r['dropped'] == [False, False, 0, True], r
    assert r['beetle'] == [1, True, True, 5] and 0.4 < r['turn'] < 0.6 and r['clean'] and r['shield'] == 0 and r['left'] == [0, 0, False], r
    if args.shots:
        for kind, more in (('snake', 'z.x = a.x - 6; step(3, quiet); a.hp = 5; a.invuln = 0;'), ('yeti', "const o = c.addMonster('zombie', z.x - 3, z.y); for (let i = 0; i < 200 && !(z.prey && o.lift > 4); i++) step(1 / 60, quiet);"),
                           ('mosquito', 'step(4, quiet); a.invuln = 0;'), ('beetle', 'z.size = 1.25; a.dirt = 9; a.x -= 3; z.angle = Math.PI; step(0.05, quiet);')):
            await page.eval("""(() => { const g = window.game, c = g.coop; g.startCoop(); const a = g.players[0].tank, X = %f, Y = %f; for (const z of c.zombies) z.dead = true; step(0.1, quiet); g.players.forEach((p, i) => Object.assign(p.tank, { x: X + i * 9, y: Y, invuln: 0 }));
              const z = c.addMonster('%s', X + 5, Y + 1); %s g.updateCamera = () => { g.cam.view = 22; g.cam.x = X + 3; g.cam.y = Y; g.applyCamera(); }; g.updateCamera(); })()""" % (r['spot'][0], r['spot'][1], kind, more))
            await asyncio.sleep(0.6)
            await page.shot(os.path.join(args.shots, f'beast-{kind}.png'))
            await page.eval("delete window.game.updateCamera")
    # the vehicles: bought at the mechanic's, more or fewer hit points in every mode, swapping heals nobody, faster and slower
    out = await page.eval("""(() => { const g = window.game, p = g.players[0], out = {}; g.setMode('battle'); g.startBattle(); step(0.1);
      const on = body => { g.bank.person(p.name).coins = 99; g.bank.fitPart(p.name, 'body', body); g.dress(p); return [p.tank.hp, p.tank.maxHp]; };
      const cost = () => 99 - g.bank.coins(p.name); out.std = [p.tank.hp, p.tank.maxHp]; out.buggy = [on('buggy'), cost()]; out.heavy = [on('heavy'), cost()]; p.tank.hp = 2; out.swap = [on('buggy'), on('heavy'), on('std')];
      out.speed = {}; for (const b of ['std', 'buggy', 'heavy']) { on(b); out.speed[b] = p.stats.speed; } g.stopBattle(); g.setMode('coop'); on('heavy'); g.startCoop(); out.coop = p.tank.maxHp; on('buggy'); g.startCoop(); out.coop2 = p.tank.maxHp; return out; })()""")
    print('beasts, vehicles:', out)
    assert out['std'] == [3, 3] and out['buggy'] == [[2, 2], 40] and out['heavy'] == [[5, 5], 40] and out['swap'][0] == [1, 2] and out['swap'][1][0] <= 2 and out['swap'][2][0] == 1, out
    assert out['speed']['buggy'] > 1.1 and out['speed']['heavy'] < 0.9 and out['coop'] == 7 and out['coop2'] == 4, out
    if args.shots:
        await page.eval("""(async () => { const g = window.game, { TankModel } = await import('./src/tankmodel.js'), { STANDARD } = await import('./src/parts.js'), X = %f, Y = %f; g.startCoop(); for (const p of g.players) p.tank.x -= 300;
          const rows = [['std', 'std'], ['buggy', 'std'], ['heavy', 'std'], ['buggy', 'wide'], ['heavy', 'wheels'], ['buggy', 'wheels']]; rows.forEach(([body, under], i) => { const m = new TankModel(g.scene, [[255, 125, 195], [225, 50, 45], [80, 200, 80], [145, 80, 235], [55, 135, 245], [240, 180, 40]][i], 1, i === 5, { ...STANDARD, body, under, sticker: i === 2 ? 'lev' : 'std' });
            m.pose(X + (i %% 3) * 6.5 - 3, Y + 3 - Math.floor(i / 3) * 6, 0.3, 0.3); }); g.updateCamera = () => { g.cam.view = 13; g.cam.x = X + 3.5; g.cam.y = Y; g.applyCamera(); }; g.updateCamera(); document.querySelectorAll('#prompt, #modes, #players').forEach(e => e.style.display = 'none'); })()""" % (r['spot'][0], r['spot'][1]))
        await asyncio.sleep(0.6)
        await page.shot(os.path.join(args.shots, 'vehicles.png'))
        await page.eval("delete window.game.updateCamera")
    # at the castle, tanks up on the walls: the mosquito gets there, the yeti throws up there, the ball and the snake go for the walls
    out = await page.eval("""(() => { const g = window.game, out = {}; g.setMode('castle'); step(0.1); const c = g.castle; c.start(); step(0.1); c.wave = 1; c.startWave(); c.queue = []; g.players.forEach((p, k) => c.place(p, k)); const [a, b] = g.players.map(p => p.tank); out.up = [a.z > 0, b.z > 0];
      const hold = f => () => { c.spawnTimer = 9; for (const t of [a, b]) { t.hp = Math.max(t.hp, 3); } if (f) f(); }; const at = (kind, d) => { let best = null; for (const s of c.foot) for (let k = 0; k < 16 && !best; k++) { const x = s.x + Math.cos(k * 0.4) * d, y = s.y + Math.sin(k * 0.4) * d; if (g.map.tank.at(x, y) > 2.5 && c.nearFoot(x, y, d + 1) === s && c.clearRun({ x, y, r: 1.5 }, s)) best = [x, y]; } return c.addMonster(kind, ...(best || c.wayIn(2.4))); };
      const keep = c.addMonster('zombie', ...c.wayIn(1.2)); keep.stop = 1e9;   // so the wave goes on
      let z = c.addMonster('mosquito', a.x + 6, a.y); step(4, hold()); out.mosquito = !!z.host && z.z > c.game.players[0].tank.z; z.dead = true; step(0.1, hold());
      const w = () => c.walls.reduce((s, v) => s + v, 0); let w0 = w(); z = at('beetle', 12); z.size = 2; step(8, hold(() => { z.size = Math.max(z.size, 1.2); })); out.beetle = w0 - w(); z.dead = true; step(0.1, hold()); w0 = w(); z = at('snake', 6); step(10, hold()); out.snake = w0 - w(); z.dead = true; step(0.1, hold());
      c.foot.sort((s, v) => Math.hypot(s.x - a.x, s.y - a.y) - Math.hypot(v.x - a.x, v.y - a.y));   // in sight of a tank
      const y = at('yeti', 14); out.far = Math.hypot(y.x - a.x, y.y - a.y); const o = c.addMonster('zombie', y.x + 2, y.y); y.cool = 0; let high = 0; step(9, hold(() => { if (o.air) high = o.air.z1; })); out.yeti = high; return out; })()""")
    print('beasts, castle:', out)
    assert out['up'] == [True, True] and out['mosquito'] and out['beetle'] > 0 and out['snake'] > 0 and out['yeti'] > 0, out
    assert not page.errors, page.errors
    await page.ws.close()


async def achievements(args, base, cdp_port):
    """what is counted and won, the guns and stickers it gives, what those guns' shells do, the panel, keeping it all"""
    page = await open_page(cdp_port, base + '?map=ljubljana&snow=0')
    r = await page.eval("""(async () => { const g = window.game, real = g.update.bind(g), out = {}; g.update = () => {}; const step = window.step = t => { for (let i = 0; i < Math.max(1, Math.round(t * 60)); i++) real(1 / 60); };
      const { ACHIEVEMENTS } = await import('./src/achievements.js'), { HISTORIC } = await import('./src/historic.js');
      const mk = (id, kind) => { const pad = { id, kind, move: [0, 0], stick: [0, 0], aim: null, turretRot: 0, held: new Set(), pressed: new Set(), connected: true, rumble() {} }; g.input.pads.set(id, pad); return pad; };
      g.input.poll = () => {}; const pad = window.padA = mk('gpA', 'pad'); mk('gpB', 'pad'); g.join('gpA'); g.join('gpB'); g.addDemoPlayer(); g.updateDemoPads = () => {};
      const [p, q, bot] = g.players, won = window.won = () => g.bank.person(p.name).won || [], D = g.deeds, B = g.map.buildings, S = g.destruction.state;
      out.n = [ACHIEVEMENTS.length, ACHIEVEMENTS.filter(a => a.part?.slot === 'gun').length, ACHIEVEMENTS.filter(a => a.part?.slot === 'sticker').length];
      const here = B.filter(b => HISTORIC.has(b.id)); out.historic = [here.length, here.filter(b => S[B.indexOf(b)].max === Infinity).length];
      // nothing counts before the start
      const shell = i => { for (let k = 0; k < 40; k++) g.destruction.hit(...B[i].o[0][0], p.tank); };
      p.tank.x += 0; D.did(p, 'houses'); out.lobby = won().length; g.startBattle(); step(0.1); out.maps = [g.bank.person(p.name).seen.maps, g.bank.person(p.name).seen.modes];
      // the user's own two: a historic building in a battle, and later ten bad Santas
      const hist = B.findIndex(b => b.id === 'w176486012'), c0 = g.bank.coins(p.name); g.destruction.collapse(hist, p.tank); out.house = [won(), g.bank.coins(p.name) - c0, g.bank.owns(p.name, 'gun', 'plecnik'), g.bank.owns(q.name, 'gun', 'plecnik')];
      g.destruction.collapse(B.findIndex((b, i) => S[i].phase === 'standing' && S[i].max < 9), bot.tank); out.bot = g.bank.data.people[bot.name]?.won ?? null;
      // tanks: one shot down, with a bounced shell, by one with a single hit point left
      const kill = (t, by, shell) => { t.invuln = t.shield = 0; t.hp = 1; t.grace = 0; g.hitTank(t, by, 1, shell); }; p.tank.hp = 1; kill(q.tank, p.tank, { bounced: true }); out.kill = ['tank1', 'bounce1', 'last'].every(k => won().includes(k));
      step(4); kill(p.tank, q.tank); step(4); kill(q.tank, p.tank); out.revenge = won().includes('revenge'); step(4);
      // every gun: fits, fires, and its shells do what they should
      const open = [490, 555]; const fire = (gun, there = null) => { g.bank.award(p.name, 'gun', gun); g.bank.fitPart(p.name, 'gun', gun); g.dress(p); const t = p.tank; for (const b of g.bullets) g.scene.remove(b.mesh); g.bullets = [];
        [t.x, t.y] = open; t.angle = t.turret = 0; t.cooldown = 0; t.triple = 0; t.ammo = 10; t.hp = 3; t.shield = 0; if (there) { [q.tank.x, q.tank.y] = there; Object.assign(q.tank, { hp: 3, maxHp: 3, invuln: 0, shield: 0, chill: 0, grace: 0 }); } g.fire(t); return g.bullets; };
      const speed = b => Math.hypot(b.vx, b.vy); bot.tank.x = 420; bot.tank.y = 620; out.fired = {};
      out.fired.std = [fire('std').length, speed(g.bullets[0])]; out.fired.dvocevka = fire('dvocevka').length; out.fired.dvosmerni = fire('dvosmerni').map(b => Math.sign(b.vx)); out.fired.ostro = speed(fire('ostro')[0]); out.fired.gumi = fire('gumi')[0].bounces;
      fire('ledomet', [open[0] + 9, open[1]]); step(0.4); out.fired.ledomet = [q.tank.hp, q.tank.chill > 0];
      fire('zmajev', [open[0] + 9, open[1]]); step(0.3); out.fired.zmajev = [q.tank.hp, g.bullets.length];
      fire('vesoljski', [open[0] + 18, open[1] + 6]); step(1); out.fired.vesoljski = q.tank.hp;
      fire('havbica', [open[0] + 9, open[1] + 3.5]); const b = g.bullets[0]; step(0.2); g.splash(b); out.fired.havbica = q.tank.hp;
      const wall = B.findIndex((x, i) => S[i].max > 12 && S[i].max < Infinity && S[i].phase === 'standing'), w0 = S[wall].hp; fire('plecnik'); const e = B[wall].o[0], m = [(e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2], [nx, ny] = g.map.shot.normal(...m);
      Object.assign(g.bullets[0], { x: m[0] + nx * 1.5, y: m[1] + ny * 1.5, vx: -nx * 30, vy: -ny * 30 }); step(0.1); out.fired.plecnik = w0 - S[wall].hp;
      fire('strojnica'); out.fired.strojnica = p.tank.cooldown; return out; })()""")
    print('achievements:', r)
    assert r['n'][0] == 100 and r['n'][1] >= 8 and r['n'][2] >= 20 and r['historic'][0] > 25 and r['historic'][1] == 0, r
    assert r['lobby'] == 0 and r['maps'] == [['ljubljana'], ['battle']], r
    assert 'historic1' in r['house'][0] and 'house1' in r['house'][0] and r['house'][1] >= 10 and r['house'][2:] == [True, False] and not r['bot'], r
    assert r['kill'] and r['revenge'], r
    f = r['fired']
    assert f['std'][0] == 1 and f['dvocevka'] == 3 and sorted(f['dvosmerni']) == [-1, 1] and f['ostro'] > f['std'][1] * 1.5 and f['gumi'] == 4, f
    assert f['ledomet'] == [2, True] and f['zmajev'] == [2, 1] and f['vesoljski'] == 2 and f['havbica'] == 2 and f['plecnik'] == 3 and f['strojnica'] < 0.2, f
    out = await page.eval("""(() => { const g = window.game, p = g.players[0], out = {}; g.stopBattle(); g.setMode('coop'); g.startCoop(); step(0.1); const c = g.coop;
      for (const [kind, n] of [['santa', 10], ['bunny', 2], ['alien', 1]]) for (let i = 0; i < n; i++) { const z = c.addMonster(kind, p.tank.x + 60, p.tank.y + 40); if (kind === 'bunny') z.x += 40; c.hurt(z, 99, p.tank); }
      const z = c.addMonster('zombie', p.tank.x + 60, p.tank.y - 40); g.how = null; g.damage(z, 99, p.tank, 'laser'); out.how = [g.how, g.bank.person(p.name).tally.by_laser];
      out.won = won(); out.led = g.bank.owns(p.name, 'gun', 'ledomet'); step(0.5); c.enter(); g.setMode('battle'); g.stopBattle(); g.hud.update(g); out.note = document.querySelector('#trophy').innerText; return out; })()""")
    print('achievements, monsters:', out)
    assert 'santa10' in out['won'] and 'santa1' in out['won'] and 'alien1' in out['won'] and out['led'] and out['how'] == [None, 1], out
    assert 'DOSEŽEK' in out['note'], out
    if args.shots:
        await asyncio.sleep(1)
        await page.shot(os.path.join(args.shots, 'trophy-note.png'))
    out = await page.eval("""(() => { const g = window.game, p = g.players[0], out = {}, el = document.querySelector('#trophies'), key = code => dispatchEvent(new KeyboardEvent('keydown', { code, cancelable: true })), press = k => { padA.pressed = new Set([k]); step(1 / 60); padA.pressed = new Set(); };
      g.bank.fitPart(p.name, 'gun', 'std'); g.bank.award(p.name, 'sticker', 'sova'); g.dress(p); key('KeyT'); out.open = [!el.hidden, !!g.paused, el.querySelectorAll('.deed').length, el.querySelectorAll('.deed.won').length === won().length];
      const tap = t => el.querySelector(`[data-t="${t}"]`).click(); tap('gun ledomet'); tap('sticker sova'); out.fit = [p.fit.gun, p.fit.sticker]; tap('sticker lev'); out.locked = [p.fit.sticker, el.querySelector('.msg').textContent.includes('🔒')];
      el.querySelector('.panel').scrollTop = 0; key('Escape'); out.shut = [el.hidden, g.paused]; press('back'); out.pad = !el.hidden; const at = () => el.querySelector('.sel').dataset.t, a = at(); press('down'); press('down'); press('right'); out.moved = [a, at()]; press('rb'); out.next = at(); press('b'); out.shut2 = el.hidden;
      g.bank.merge({ [p.name]: { coins: 0, items: {}, t: Date.now() + 1e6, won: ['km1'], tally: { shots: 3, tanks: 999 }, seen: { zoo: ['worm'] } } }); const o = g.bank.person(p.name); out.merged = [o.won.includes('km1') && o.won.includes('santa10'), o.tally.tanks, o.tally.shots > 3, o.seen.zoo.includes('santa') && o.seen.zoo.includes('worm')];
      g.bank.fitPart(p.name, 'gun', 'ledomet'); g.bank.fitPart(p.name, 'sticker', 'sova'); g.deeds.save(); return out; })()""")
    print('achievements, the panel:', out)
    assert out['open'] == [True, True, 100, True] and out['fit'] == ['ledomet', 'sova'] and out['locked'] == ['sova', True], out
    assert out['shut'] == [True, None] and out['pad'] and out['shut2'] and out['moved'][0] != out['moved'][1] and out['next'].startswith('who'), out
    assert out['merged'] == [True, 999, True, True], out
    if args.shots:
        await page.eval("game.hud.trophies.toggle(true)")
        await asyncio.sleep(1)
        await page.shot(os.path.join(args.shots, 'trophies.png'))
    assert not page.errors, page.errors
    await page.ws.close()
    page = await open_page(cdp_port, base + '?map=ljubljana')   # kept over a reload
    kept = await page.eval("(() => { const g = window.game, n = Object.keys(g.bank.data.people).find(n => g.bank.owns(n, 'gun', 'ledomet')); return n && [g.bank.fitOf(n).gun, g.bank.fitOf(n).sticker, g.deeds.has(n, 'santa10')]; })()")
    assert kept == ['ledomet', 'sova', True], kept
    await page.ws.close()


async def controls(args, base, cdp_port):
    """the settings with other keys, music, and touch: joining, driving, firing, the bar, questions, shop and the mechanic"""
    page = await open_page(cdp_port, base + '?map=ljubljana&snow=0', ready='window.game.last')
    await page.eval("""(() => { const g = window.game, real = g.update.bind(g); g.update = () => {}; g.renderer.setAnimationLoop(null); window.draw = () => g.frame(performance.now()); window.step = (n = 1) => { for (let i = 0; i < n; i++) real(1 / 60); g.hud.update(g); };
      window.at = (sel, kind, id = 5, dx = 0, dy = 0) => { const el = document.querySelector(sel); if (!el) throw new Error('missing ' + sel); const b = el.getBoundingClientRect();
        const o = { pointerId: id, pointerType: 'touch', bubbles: true, cancelable: true, clientX: b.left + b.width / 2 + dx, clientY: b.top + b.height / 2 + dy };
        el.dispatchEvent(new PointerEvent(kind, o)); if (kind === 'pointerup' && el.isConnected) el.dispatchEvent(new MouseEvent('click', o)); };
      window.tapOn = sel => { at(sel, 'pointerdown', 9); if (document.querySelector(sel)) at(sel, 'pointerup', 9); else dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'touch' })); step(3); };
      window.keyOn = (code, kind = 'keydown') => document.body.dispatchEvent(new KeyboardEvent(kind, { code, bubbles: true, cancelable: true })); })()""")
    # ---- the settings: a taken key is refused, a used one swaps, all of it is remembered; N is still the snow
    r = await page.eval("""(() => { const g = window.game, $ = s => document.querySelector(s), out = {}, saved = () => JSON.parse(localStorage.getItem('tromostovje.settings'));
      const snow = g.snow.on; keyOn('KeyN'); out.snow = g.snow.on !== snow && $('#settings').hidden; keyOn('KeyN'); keyOn('KeyN', 'keyup');
      keyOn('KeyO'); out.open = !$('#settings').hidden && !!g.paused;
      const set = (k, code) => { $(`[data-key="${k}"]`).click(); keyOn(code); };
      set('kb1.fire', 'KeyM'); out.refused = $('#settings .note').textContent; set('kb1.fire', 'KeyG'); set('kb1.up', 'KeyS');
      const b = $('[data-slide=breakMinutes]'); b.value = 3; b.dispatchEvent(new Event('input', { bubbles: true }));
      out.keys = [saved().keys.kb1.fire, saved().keys.kb1.up, saved().keys.kb1.down, saved().breakMinutes];
      keyOn('KeyO'); out.closed = $('#settings').hidden && !g.paused; step();
      out.prompt = $('#prompt').textContent;
      keyOn('KeyG'); step(2); keyOn('KeyG', 'keyup'); step(); out.joined = g.players.map(p => p.padId).join();
      g.quizClock = 179; step(90); out.quiz = !!g.quiz; g.quiz = null; g.leave(g.players[0]); return out; })()""")
    print('settings:', r)
    assert r['snow'] and r['open'] and r['closed'] and 'že v rabi' in r['refused'] and r['keys'] == ['KeyG', 'KeyS', 'KeyW', 3], r
    assert 'tipko G' in r['prompt'] and r['joined'] == 'kb1' and r['quiz'], r
    # ---- names: only shown, everything is kept under the first one; two may swap. Controller buttons: given, taken, removed
    r = await page.eval("""(async () => { const g = window.game, $ = s => document.querySelector(s), out = {}, saved = () => JSON.parse(localStorage.getItem('tromostovje.settings'));
      const N = await import('./src/names.js'), B = (await import('./src/pads.js')).buttons, kb = [...g.input.pads.values()][0];
      const name = (who, text) => { const i = $(`[data-name="${who}"]`); i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); return i.classList.contains('bad'); };
      g.join(kb.id); const p = g.players[0], was = p.name, other = N.PLAYER_COLORS.map(q => q[1]).find(n => n !== was); g.bank.person(was).coins = 77; keyOn('KeyO');
      out.bad = [name(was, other), name(was, ' '), name(was, 'Ana <b>')]; out.shown = [p.shown, p.name === was, g.bank.coins(p.name)];
      name(other, was); name(was, other); out.swapped = [p.shown === other, N.shownName(other) === was]; N.loadNames(saved().names); out.swapKept = p.shown === other; step(); out.chip = $('#players').textContent.includes(other);
      $('[data-names]').click(); out.reset = p.shown === was; name(was, 'Ana'); $(`[data-name="${was}"]`).focus(); keyOn('KeyO'); g.leave(p);
      if (!$('#settings').hidden) keyOn('KeyO'); if ($('#settings').hidden) keyOn('KeyO');
      const pad = (...on) => { window.__pad = { axes: [0, 0, 0, 0], buttons: Object.fromEntries(on.map(i => [i, 1])) }; step(); }, set = (id, i) => { $(`[data-pad="${id}"]`).click(); pad(i); const h = [...g.input.pads.get('pad0').held]; pad(); return h; };
      pad(); out.quiet = set('fire', 2); out.fire = [B.map.fire, B.map.special]; $('[data-pad=fire]').click(); pad(12); out.dpad = [B.waiting, $('#settings .padnote').textContent]; keyOn('Escape'); out.cancel = [B.waiting, $('#settings').hidden]; pad();
      set('start', 6); out.start = [B.map.start, B.map.special, $('#settings .padnote').textContent]; set('b', 9); pad(9); out.closed = $('#settings').hidden; pad();
      out.prompt = $('#prompt').textContent; pad(0); out.joined = g.players.length; pad(); pad(6); out.battle = g.battle; pad(); g.players[0].tank.invuln = 0; step(60); const s = g.shots; pad(0); step(20); out.oldFire = g.shots - s; pad(2); step(20); out.newFire = g.shots - s; pad();
      out.saved = saved().pad.fire; keyOn('KeyH'); out.help = $('#help').textContent; keyOn('KeyH'); keyOn('KeyO'); $('[data-padreset]').click(); out.back = B.map.fire; set('cycle', 11); keyOn('KeyO'); g.stopBattle(); g.leave(g.players[0]); window.__pad = null; step(); return out; })()""")
    print('names and buttons:', {k: v for k, v in r.items() if k != 'help'})
    assert r['bad'] == [True, True, False] and r['shown'] == ['Ana b', True, 77] and all(r['swapped']) and r['swapKept'] and r['chip'] and r['reset'], r
    assert r['quiet'] == [] and r['fire'] == [[2], [6]] and r['dpad'][0] == 'fire' and 'D-križ' in r['dpad'][1] and r['cancel'] == [None, False], r
    assert r['start'][:2] == [[6], []] and 'Orožje' in r['start'][2] and r['closed'], r
    assert r['joined'] == 1 and r['battle'] == 'play' and r['oldFire'] == 0 and r['newFire'] > 0 and r['saved'] == [2] and r['back'] == [7, 5, 0], r
    assert 'LT ali Enter' in r['help'] and '{' not in r['help'], r['help']
    if args.shots:
        await page.eval("keyOn('KeyO')")
        await page.shot(os.path.join(args.shots, 'settings.png'))
        await page.eval("document.querySelector('#settings .panel').scrollTo(0, 9999)")
        await page.shot(os.path.join(args.shots, 'settings2.png'))
        await page.eval("keyOn('KeyO')")
    # ---- the list of maps: by key, controller and mouse; big ones tagged; the game holds still, nobody joins, and it stays shut during a battle
    r = await page.eval("""(() => { const g = window.game, $ = s => document.querySelector(s), out = {}, M = g.hud.maps, open = () => !$('#maps .list').hidden && !!g.paused, sel = () => $('#maps .sel').dataset.map;
      const pad = (...on) => { window.__pad = { axes: [0, 0, 0, 0], buttons: Object.fromEntries(on.map(i => [i, 1])) }; step(); };
      keyOn('KeyP'); out.key = [open(), sel()]; out.maps = [...document.querySelectorAll('#maps [data-map]')].map(b => b.dataset.map + (b.querySelector('.big')?.textContent === 'VELIK' ? '*' : '')).join();
      keyOn('ArrowDown'); out.down = sel(); keyOn('KeyP'); keyOn('KeyP'); out.round = sel(); keyOn('KeyW'); out.up = sel(); keyOn('Escape'); out.esc = !open() && !g.paused;
      pad(); pad(10); out.pad = [open(), sel()]; pad(); pad(13); out.padDown = sel(); pad(); pad(12); pad(); pad(12); out.padUp = sel(); pad(); pad(0); pad(); out.same = [open(), g.players.length]; pad(10); pad(); pad(1); out.b = open(); pad(); window.__pad = null; step();
      const b = $('#maps > button').getBoundingClientRect(); $('#maps > button').click(); out.mouse = [open(), sel()]; const l = $('#maps .list').getBoundingClientRect(); out.inside = l.left >= 0 && l.right <= innerWidth && l.bottom <= innerHeight;
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); out.away = open();
      g.join('kb1'); g.startBattle(); step(); keyOn('KeyP'); out.battle = open(); g.stopBattle(); g.leave(g.players[0]); step(); return out; })()""")
    print('maps:', r)
    assert r == {'key': [True, 'piran'], 'maps': 'ljubljana,piran,ljubljana3*,zeliv*', 'down': 'ljubljana3', 'round': 'ljubljana', 'up': 'zeliv', 'esc': True, 'pad': [True, 'piran'],
                 'padDown': 'ljubljana3', 'padUp': 'ljubljana', 'same': [False, 0], 'b': False, 'mouse': [True, 'ljubljana'], 'inside': True, 'away': False, 'battle': False}, r
    if args.shots:
        await page.eval("document.querySelector('#maps > button').click()")
        await page.shot(os.path.join(args.shots, 'maps.png'))
        await page.send('Emulation.setDeviceMetricsOverride', width=740, height=360, deviceScaleFactor=1, mobile=False)
        await page.eval("keyOn('Escape'); document.body.classList.add('touching'); document.querySelector('#maps > button').click()")
        await page.shot(os.path.join(args.shots, 'maps-phone.png'))
        await page.send('Emulation.clearDeviceMetricsOverride')
        await page.eval("keyOn('Escape'); document.body.classList.remove('touching')")
    # a Shanwan's own numbering goes through too
    r = await page.eval("""(async () => { const { Pad } = await import('./src/input.js'), p = new Pad('x', 'pad', 0, 'ShanWan (Vendor: 2563 Product: 0526)'), out = [];
      for (const i of [0, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14]) { const g = { connected: true, mapping: '', axes: [0, 0, 0, 0, -1, -1, 0, 0], buttons: Array.from({ length: 15 }, (_, k) => ({ pressed: k === i, value: +(k === i) })) }; p.poll([g]); out.push([...p.held].sort().join()); } return out; })()""")
    print('Shanwan:', r)
    assert r == ['a,fire', 'special', 'y', 'lb', 'fire,rb,shoot', 'special', 'fire,shoot', 'back', 'start', 'map', 'cycle,rename'], r
    # ---- music: a tune for what is going on; quiet at volume 0
    r = await page.eval("""(async () => { const out = {}; step(); window.tankMusicVolume(0.5); for (let i = 0; i < 50 && !/built-in|own/.test(window.tankMusicInfo()); i++) await new Promise(r => setTimeout(r, 200));
      out.on = window.tankMusicInfo(); window.tankMusicVolume(0); out.off = window.tankMusicInfo(); out.tunes = await Promise.all(['lobby', 'battle', 'race'].map(n => fetch(`tunes/${n}.mp3`).then(r => r.status))); return out; })()""")
    print('music:', r)
    assert 'lobby' in r['on'] and r['off'].startswith('off') and r['tunes'] == [200] * 3, r
    # ---- touch, in battle
    r = await page.eval("""(() => { const g = window.game, $ = s => document.querySelector(s), out = {}, who = () => g.players.map(p => p.padId).join(), press = (sel, id, dx, dy) => at(sel, 'pointerdown', id, dx, dy);
      const up = id => dispatchEvent(new PointerEvent('pointerup', { pointerId: id, pointerType: 'touch' }));
      out.hidden = $('#touch').hidden; at('#view', 'pointerdown'); at('#view', 'pointerup'); step(); out.shown = !$('#touch').hidden;
      tapOn('#touch .ring.fire'); out.joined = who(); const p = g.players[0], was = p.name; step(30);
      tapOn('#touch [data-b=rename]'); out.renamed = p.name !== was; const s0 = g.shots; tapOn('#touch .ring.fire'); step(5); out.lobbyShots = g.shots - s0; out.told = $('#prompt').textContent;
      tapOn('#touch [data-b=start]'); out.battle = g.battle; step(30);
      const t = p.tank; let best = null; for (let y = 480; y < 640; y += 2) for (let x = 420; x < 560; x += 2) if (g.reachable(x, y)) { const d = Math.min(g.map.tank.at(x, y), g.map.water.at(x, y)); if (!best || d > best[2]) best = [x, y, d]; }
      [t.x, t.y] = best; t.angle = 0; const x0 = t.x; press('#touch [data-r=drive]', 6, 60, 0); step(20); up(6); out.drove = [t.x - x0, Math.abs(t.angle)]; step(5);
      const s1 = g.shots; press('#touch [data-r=fire]', 7); step(3); const b = $('[data-r=fire]').getBoundingClientRect();
      dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, pointerType: 'touch', clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 - 70 })); step(50); out.turret = p.tank.turret; up(7); step(3);
      out.shots = g.shots - s1; const s2 = g.shots; step(40); out.after = g.shots - s2;
      for (const k of ['raketa', 'mina']) g.bank.person(p.name).items[k] = 2; step(2); const first = g.weapons.selected(p); tapOn('#touch [data-b=cycle]'); out.cycled = g.weapons.selected(p) !== first;
      tapOn('#touch [data-b=special]'); out.left = ['raketa', 'mina'].reduce((n, k) => n + g.bank.count(p.name, k), 0);
      return out; })()""")
    print('touch, battle:', r)
    assert r['hidden'] and r['shown'] and r['joined'] == 'touch' and r['renamed'] and r['lobbyShots'] == 0 and 'ZAČNI' in r['told'] and r['battle'] == 'play', r
    assert r['drove'][0] > 1 and r['drove'][1] < 0.1 and abs(r['turret'] - math.pi / 2) < 0.05 and r['shots'] >= 2 and r['after'] == 0, r
    assert r['cycled'] and r['left'] == 3, r
    if args.shots:
        await page.eval('draw()')
        await page.shot(os.path.join(args.shots, 'touch.png'))
    # the shop: three right answers (options tapped, numbers on the keypad), then something bought; and the break
    r = await page.eval("""(() => { const g = window.game, $ = s => document.querySelector(s), out = {}, p = g.players[0];
      const answer = (s, root) => { const n = s.options ? null : String(s.answer).padStart(2, '0'); if (s.options) tapOn(`${root} [data-opt="${s.answer}"]`); else { for (const d of n) tapOn(`${root} [data-pad="${d}"]`); tapOn(`${root} [data-pad="OK"]`); } step(90); };
      window.answer = answer; g.armoury.ok = false; tapOn('.desk.tab'); out.open = !!p.desk; const s = p.desk.slots[0]; Object.assign(s, { options: null, text: '7 + 5 = ?', answer: 12, unit: '' }); step();
      for (let i = 0; i < 3; i++) answer(s, '.desk'); out.mode = s.mode; g.bank.person(p.name).coins = 200; step();
      const i = s.shop.indexOf('raketa'), n = g.bank.count(p.name, 'raketa'); tapOn(`.desk [data-tile="${i}"]`); out.bought = g.bank.count(p.name, 'raketa') - n; tapOn('.shut'); out.closed = !p.desk; g.armoury.ok = true;
      // the weapon shop by touch: an icon, buying, closing
      const A = g.armoury; Object.assign(p.tank, { x: A.bays[0][0], y: A.bays[0][1], invuln: 0 }); g.cam.x = p.tank.x; g.cam.y = p.tank.y; step(60); out.counter = p.desk?.constructor.name; const mines = g.bank.count(p.name, 'mina'); tapOn('.desk [data-g="ware 1"]'); tapOn('.desk [data-g=choose]'); out.mines = g.bank.count(p.name, 'mina') - mines;
      tapOn('.desk [data-g=back]'); out.counterShut = !p.desk; Object.assign(p.tank, { x: A.at.door[0] - 8, y: A.at.door[1] }); step(5);
      g.openQuiz(); step(); out.over = $('#touch').hidden; for (let i = 0; i < 3 && g.quiz; i++) answer(g.quiz.slots[0], '#quiz'); step(5); out.done = !g.quiz; return out; })()""")
    print('touch, shop and break:', r)
    assert r['counter'] == 'Counter' and r['mines'] == 3 and r['counterShut'], r
    assert r['open'] and r['mode'] == 'shop' and r['bought'] > 0 and r['closed'] and r['over'] and r['done'], r
    # the mechanic: rows, arrows, buying, the mixer, a question, closing and opening again
    r = await page.eval("""(() => { const g = window.game, $ = s => document.querySelector(s), out = {}, p = g.players[0], G = g.garage; g.bank.person(p.name).coins = 200;
      Object.assign(p.tank, { x: G.bays[0][0], y: G.bays[0][1], invuln: 0 }); g.cam.x = p.tank.x; g.cam.y = p.tank.y; step(120); out.menu = p.desk?.constructor.name;
      tapOn('.desk [data-g="row 1"]'); tapOn('.desk [data-g="leaf 1"]'); tapOn('.desk [data-g=choose]'); out.under = p.fit.under;
      tapOn('.desk [data-g="row 8"]'); while (p.desk.fit.paint !== 'mix') tapOn('.desk [data-g="leaf 1"]'); tapOn('.desk [data-g=choose]'); out.mixing = p.desk.mixing;
      const c = p.desk.fit.mix[0]; tapOn(`.desk [data-g="mix 0 ${c > 128 ? -1 : 1}"]`); out.mixed = Math.abs(p.desk.fit.mix[0] - c); tapOn('.desk [data-g=choose]'); out.paint = [p.fit.paint, p.desk.msg?.[0]];
      tapOn('.desk [data-g="row 11"]'); tapOn('.desk [data-g=choose]'); out.asks = !!p.desk.quiz; const s = p.desk.quiz?.slots[0]; if (s) answer(s, '.desk'); out.answered = s?.done === 1 && !p.desk.quiz;
      const box = $('.desk [data-g=choose]').getBoundingClientRect(); out.seen = box.top > 0 && box.bottom <= innerHeight; tapOn('.desk [data-g=back]'); out.closed = !p.desk; tapOn('#touch [data-b=back]'); out.again = p.desk?.constructor.name; out.rows = document.querySelectorAll('.desk .grow').length; return out; })()""")
    print('touch, mechanic:', r)
    assert r['menu'] == r['again'] == 'Workshop' and r['under'] == 'wheels' and r['mixing'] and r['mixed'] == 15 and r['paint'][0] == 'mix', r
    assert r['asks'] and r['answered'] and r['closed'] and r['seen'], r
    if args.shots:
        await page.eval('draw()')
        await page.shot(os.path.join(args.shots, 'touch-mechanic.png'))
    # a race and castle defence with the bar; stopping asks once more
    r = await page.eval("""(() => { const g = window.game, out = {}, p = g.players[0]; p.desk = null; step(); tapOn('#touch [data-b=stop]'); out.sure = g.battle; tapOn('#touch [data-b=stop]'); out.stopped = g.battle;
      tapOn('#modes [data-mode=race]'); const i = g.race.index; tapOn('#touch [data-b=rb]'); out.track = g.race.index - i; tapOn('#touch [data-b=start]'); step(240); out.race = g.race.state;
      tapOn('#touch [data-b=stop]'); tapOn('#touch [data-b=stop]'); out.lobby = g.race.state; tapOn('#modes [data-mode=castle]'); const was = p.name; tapOn('#touch [data-b=rename]'); out.renamed = p.name !== was;
      tapOn('#touch [data-b=start]'); step(30); out.castle = g.castle.state; tapOn('.desk.tab'); out.desk = !!p.desk; tapOn('.shut'); tapOn('#touch [data-b=start]'); step(5); out.wave = g.castle.state; return out; })()""")
    print('touch, race and castle:', r)
    assert r == {'sure': 'play', 'stopped': 'lobby', 'track': 1, 'race': 'racing', 'lobby': 'lobby', 'renamed': True, 'castle': 'prepare', 'desk': True, 'wave': 'wave'}, r
    assert not page.errors, page.errors
    await page.eval('location.reload()')
    await asyncio.sleep(1)
    await page.wait_for('window.game && window.game.last && !document.querySelector("#loading")', timeout=60)
    kept = await page.eval("import('./src/input.js').then(async m => [m.KB_MAPS.kb1.fire, m.KB_MAPS.kb1.up, (await import('./src/pads.js')).buttons.map.cycle[0], Object.values((await import('./src/names.js')).ownNames()).join()])")
    assert kept == ['KeyG', 'KeyS', 11, 'Ana'], kept
    # picking another map from the list loads it
    await page.eval("(() => { document.querySelector('#maps > button').click(); setTimeout(() => document.querySelector('#maps [data-map=piran]').click(), 50); })()")
    await asyncio.sleep(1)
    await page.wait_for('location.search.includes("map=piran") && window.game && window.game.last && !document.querySelector("#loading")', timeout=60)
    assert 'PIRAN' in await page.eval("document.querySelector('#maps > button').textContent")
    # locked to the small Ljubljana: whatever the address and the last game say, and nothing opens the list
    await page.eval("localStorage.setItem('tromostovje.map', 'zeliv')")
    await page.ws.close()
    for q in ('?map=piran&maps=0', '?maps=0'):
        page = await open_page(cdp_port, base + q)
        r = await page.eval("""import('./src/maps.js').then(m => { const g = window.game, k = m.MAP_KEY; const key = code => { for (const t of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(t, { code, bubbles: true })); }; key('KeyP'); g.pickMap(true); m.switchMap('piran');
          const held = !!g.paused; key('KeyH'); const help = document.querySelector('#help').textContent; key('KeyH');
          return [k, !!document.querySelector('#maps'), held, /Želiv|Piran|zemljevid izbere/i.test(help), help.length > 1000, /izbira zemljevida/.test(document.querySelector('#prompt').textContent), location.search]; })""")
        assert r == ['ljubljana', False, False, False, True, False, q] and not page.errors, (r, page.errors)
        await page.ws.close()


async def city(args, base, cdp_port):
    """the 3 km map: the same as the small one where that is, walls, water and houses beyond it, photos, snow, ruins, every mode and track"""
    probe = """(() => { const g = window.game, m = g.map, out = []; for (let x = 30; x < 1000; x += 23) for (let y = 30; y < 1000; y += 23) out.push([+m.tank.at(x, y).toFixed(1), +m.water.at(x, y).toFixed(1), +g.reachable(x, y)]); return out; })()"""
    small = await open_page(cdp_port, base + '?map=ljubljana&snow=0', ready='window.game.last')
    a = await small.eval(probe)
    looks = "(() => { const c = window.game.world.city, w = c.walls.geometry.attributes.wall; return c.ranges.slice(0, 1241).map(r => [w.getX(r.wallStart), +w.getY(r.wallStart).toFixed(2)].join()); })()"
    la = await small.eval(looks)
    await small.ws.close()
    page = await open_page(cdp_port, base + '?map=ljubljana3&snow=0', ready='window.game.last')
    b, lb = await page.eval(probe), await page.eval(looks)
    off = sum(abs(p[0] - q[0]) > 0.6 or abs(p[1] - q[1]) > 0.6 for p, q in zip(a, b))
    reach = sum(p[2] != q[2] for p, q in zip(a, b))
    looksoff = sum(p != q for p, q in zip(la, lb))
    print(f'city: of {len(a)} spots {off} with other walls or water, {reach} reachable on one map only; {looksoff} of {len(la)} houses look different')
    assert off < len(a) * 0.03 and reach < len(a) * 0.04 and looksoff < 15, (off, reach, looksoff)
    r = await page.eval("""(async () => { const g = window.game, real = g.update.bind(g), out = {}, m = g.map; g.update = () => {}; g.renderer.setAnimationLoop(null);
      const st = t => { for (let i = 0; i < t * 60; i++) real(1 / 60); }, wait = t => new Promise(r => setTimeout(r, t));
      const draw = () => { m.photos.update(g.cam.x, g.cam.y, ...g.halfView(g.cam.view), 0.3); g.snow.draw(g.renderer, g.camera, g.halfView(g.cam.view), 0); g.renderer.render(g.scene, g.camera); };
      const gl = g.renderer.getContext(), px = new Uint8Array(4), look = (x, y) => { Object.assign(g.cam, { x, y, view: 60, shake: 0 }); g.applyCamera(); g.camera.updateMatrixWorld(); draw(); gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [...px].slice(0, 3); };
      window.look = look; out.edges = [m.x0, m.y0, m.size, m.tank.at(-1030, 0) < 0, m.tank.at(2060, 0) < 0]; out.n = m.buildings.length; out.editor = g.editor.available;
      // a photo in place of the plan, where there is one
      const have = async (c, r) => (await fetch(`data/photo/${c}_${r}.webp`, { method: 'HEAD' })).ok; out.photo = await have(0, 0);
      for (let i = 0; i < 40; i++) { look(600, 520); await wait(50); } out.faded = m.photos.of.some(v => v.z >= 1);
      let far = null; for (let x = -900; x < -100 && !far; x += 7) for (let y = 200; y < 900; y += 7) if (g.reachable(x, y) && m.tank.at(x, y) > 5 && m.water.at(x, y) > 5) { far = [x, y]; break; }
      out.far = far; out.gl = gl.getError(); out.plain = look(...far);
      // snow lies there too, a tank's marks show in it and in no other place on the map
      g.snow.toggle(true); g.snow.level = 1; out.white = look(...far); g.snow.clear(...far, 4); out.cleared = look(...far); out.at = [g.snow.at(...far), g.snow.at(far[0] + 30, far[1])]; g.snow.toggle(false); g.snow.level = 0;
      // a house out there comes down, tanks can drive over it, and it rises again
      g.join('kb1'); g.startBattle(); const D = g.destruction, i = m.buildings.findIndex((q, k) => k > 1241 && q.o[0].length === 5 && D.state[k].max < 30 && Math.hypot(q.o[0][0][0] - far[0], q.o[0][0][1] - far[1]) < 400);
      const o = m.buildings[i].o[0].slice(0, 4), c = [0, 1].map(k => o.reduce((s, p) => s + p[k] / 4, 0)); out.wall = m.tank.at(...c); D.collapse(i); st(6); out.ruin = [D.state[i].phase, m.tank.at(...c)]; D.restoreAll(); out.again = m.tank.at(...c);
      // a tank out there comes back out there
      const t = g.players[0].tank; [t.x, t.y] = far; t.invuln = 0; g.join('kb2'); [g.players[1].tank.x, g.players[1].tank.y] = [far[0] + 3, far[1]]; Object.assign(g.cam, { x: far[0], y: far[1] }); st(0.2); g.killTank(g.players[1].tank); st(4); const u = g.players[1].tank; out.back = Math.hypot(u.x - far[0], u.y - far[1]);
      out.garage = [g.garage.ok, m.buildings[g.garage.i]?.id]; g.stopBattle(); g.setMode('castle'); out.castle = g.castle.ok; g.startOrAbort(); st(3); out.prepare = g.castle.state;
      g.castle.enter?.(); g.setMode('coop'); g.selectTrack(3); st(0.1); g.startOrAbort(); st(10); out.coop = [g.coop.state, Math.round(g.coop.d), g.coop.zombies.length]; g.abortRace(); g.setMode('race'); out.tracks = g.race.tracks.length; out.start = g.players.map(p => m.tank.at(p.tank.x, p.tank.y) > 1);
      while (g.players.length) g.leave(g.players[0]); g.update = real; return out; })()""")
    print('city:', r)
    assert r['edges'] == [-1024, -1024, 3072, True, True] and r['n'] == 6134 and not r['editor'] and r['gl'] == 0, r
    assert r['faded'] == r['photo'] and min(r['white']) > min(r['plain']) + 30 and min(r['white']) > min(r['cleared']) + 15 and r['at'] == [0, 1], r
    assert r['wall'] < 0 and r['ruin'][0] == 'ruin' and r['ruin'][1] > 0 and r['again'] < 0 and r['back'] < 150, r
    assert r['garage'] == [True, 'w176487479'] and r['castle'] and r['prepare'] == 'prepare' and r['coop'][0] == 'play' and r['coop'][1] > 5 and r['tracks'] == 20 and all(r['start']), r
    assert not page.errors, page.errors
    await page.ws.close()
    page = await open_page(cdp_port, base + '?map=ljubljana3&snow=0&race=1&laps=1&demo=1', ready='window.game.last')
    await page.eval('window.game.renderer.setAnimationLoop(null)')
    for i in range(10):
        time_, wet, clear, name, length = await page.eval(BOT_LAP % i)
        print(f'city lap {i + 1}: {name} {length} m, {time_} s, {wet} falls, clear {clear:.2f}')
        assert time_ and wet <= 1 and clear > 0.5, (name, time_, wet, clear)
    if args.shots:
        await page.eval("(() => { const g = window.game; g.abortRace(); g.setMode('battle'); })()")
        for k, (x, y) in enumerate([(-300, 700), (1300, 1000), (500, 560)]):
            await page.eval(f"(async () => {{ const g = window.game; g.update = () => {{}}; for (let i = 0; i < 60; i++) {{ Object.assign(g.cam, {{ x: {x}, y: {y}, view: 130, shake: 0 }}); g.applyCamera(); g.frame(performance.now()); await new Promise(r => setTimeout(r, 40)); }} }})()")
            await page.shot(os.path.join(args.shots, f'city{k}.png'))
    assert not page.errors, page.errors
    await page.ws.close()


async def zeliv(args, base, cdp_port):
    """Želiv: loads by itself, its monastery is defended all the way round, every mode, a bot lap of its ten tracks"""
    page = await open_page(cdp_port, base + '?map=zeliv&snow=0', ready='window.game.last')
    r = await page.eval("""(async () => { const g = window.game, real = g.update.bind(g), m = g.map, out = {}, c = g.castle; g.update = () => {};
      const st = t => { for (let i = 0; i < t * 60; i++) real(1 / 60); };
      out.map = [m.x0, m.size, m.buildings.length, g.editor.available, g.race.tracks.length, g.garage.ok]; out.credit = document.querySelector('#credit').textContent;
      const D = g.destruction, i = m.buildings.findIndex((q, k) => q.k !== 'castle' && D.state[k].max < 40 && q.o[0].length === 5 && m.tank.at(...[0, 1].map(a => (q.o[0][0][a] + q.o[0][2][a]) / 2)) < -1);
      const o = m.buildings[i].o[0], at = [0, 1].map(k => (o[0][k] + o[2][k]) / 2); out.wall = m.tank.at(...at); D.collapse(i); st(6); out.ruin = m.tank.at(...at); D.restoreAll(); out.again = m.tank.at(...at);
      g.join('kb1'); g.join('kb2'); g.startBattle(); st(1); out.battle = g.players.map(p => [Math.hypot(p.tank.x - 555, p.tank.y - 494) < 160, m.tank.at(p.tank.x, p.tank.y) > 1, m.water.at(p.tank.x, p.tank.y) > 1]); g.stopBattle();
      // the monastery: every stretch of wall has a foot the monsters can get to, and left alone they do; none in the courtyard
      g.setMode('castle'); out.castle = [c.ok, c.parts.length, c.walled.length];
      const near = f => [0, 1, 2, 3, 4, 5, 6, 7].some(q => g.reachable(f.x + Math.cos(q * 0.785) * 3, f.y + Math.sin(q * 0.785) * 3));
      out.foot = Array.from({ length: 12 }, (_, s) => c.foot.filter(f => f.segment === s && near(f)).length);
      g.startOrAbort(); st(1); out.prepare = c.state; c.timer = 0; st(0.2); out.wave = c.state;
      let yard = 0, hit = null; for (let s = 0; s < 100 && c.state === 'wave'; s++) { for (const p of g.players) if (p.tank) p.tank.invuln = 9; st(1); yard += c.zombies.filter(z => c.courtyard(z.x, z.y)).length; if (hit == null && c.strength < 1) hit = s; }
      out.hit = hit; out.yard = yard; if (c.state !== 'over') { c.state = 'wave'; for (let s = 0; s < 12; s++) c.hitWall(s, 99); } st(1); out.end = [c.state, c.strength];
      g.setMode('coop'); g.selectTrack(0); st(0.1); g.startOrAbort(); st(8); out.coop = [g.coop.state, Math.round(g.coop.d), g.coop.zombies.length]; g.abortRace(); g.setMode('battle');
      while (g.players.length) g.leave(g.players[0]); g.update = real; return out; })()""")
    print('zeliv:', r)
    assert r['map'] == [-1024, 3072, 751, False, 10, False] and 'ČÚZK' in r['credit'], r
    assert r['wall'] < 0 < r['ruin'] and r['again'] < 0 and all(all(b) for b in r['battle']), r
    assert r['castle'] == [True, 2, 2] and min(r['foot']) > 1 and r['prepare'] == 'prepare' and r['wave'] == 'wave', r
    assert r['hit'] is not None and r['yard'] == 0 and r['end'] == ['over', 0] and r['coop'][0] == 'play' and r['coop'][1] > 5, r
    # a tank up on the wall-walk drives all the way round it
    walk = await page.eval("""(() => { const g = window.game, real = g.update.bind(g), c = g.castle, D = c.deck; g.update = () => {}; g.join('kb1'); g.setMode('castle'); g.startOrAbort(); real(1 / 60);
      const t = g.players[0].tank; [t.x, t.y] = D.pts[0]; t.z = 8.4; const F = c.fieldFor(t);
      const out = [Math.min(...D.pts.map(p => F.at(...p))), D.length]; g.startOrAbort(); g.setMode('battle'); while (g.players.length) g.leave(g.players[0]); g.update = real; return out; })()""")
    print('zeliv walk: narrowest to the edge, length', walk)
    assert walk[0] > 2 and walk[1] > 150, walk
    # co-op in open country, with no narrow street for a sheep: the others come all the same, as many as pace() says
    r = await page.eval("""(() => { const g = window.game, c = g.coop, real = g.update.bind(g), kill = g.killTank, out = []; g.update = () => {}; g.killTank = () => {}; g.join('kb1'); g.setMode('coop');
      for (const i of [5, 7]) { g.selectTrack(i); for (let k = 0; k < 300; k++) real(1 / 60); g.startOrAbort(); c.clock = 24; const kinds = new Set(); let want = 0;
        for (let k = 0; k < 3600; k++) { const t = g.players[0].tank; [t.x, t.y] = c.spawnSpot(0); t.invuln = 9; t.carried = null; real(1 / 60); want += 1 / 60 / c.pace().every; for (const z of c.zombies) { kinds.add(z.kind); if (k % 300 === 0) z.hp = 0, z.dead = true; } }
        out.push([c.spawned, Math.round(want), kinds.size]); g.abortRace(); }
      g.killTank = kill; g.setMode('battle'); while (g.players.length) g.leave(g.players[0]); g.update = real; return out; })()""")
    print('zeliv co-op, open country: monsters come, due, kinds:', r)
    assert all(came > due * 0.75 and came <= due + 2 and kinds >= 3 for came, due, kinds in r), r
    if args.shots:
        for k, (x, y, view, mode) in enumerate([(560, 520, 130, 'battle'), (1000, 500, 130, 'battle'), (597, 532, 168, 'castle')]):
            await page.eval(f"(async () => {{ const g = window.game; g.setMode('{mode}'); g.update = () => {{}}; for (let i = 0; i < 50; i++) {{ Object.assign(g.cam, {{ x: {x}, y: {y}, view: {view}, shake: 0 }}); g.applyCamera(); g.frame(performance.now()); await new Promise(r => setTimeout(r, 40)); }} }})()")
            await page.shot(os.path.join(args.shots, f'zeliv{k}.png'))
    assert not page.errors, page.errors
    await page.ws.close()
    page = await open_page(cdp_port, base + '?map=zeliv&snow=0&race=1&laps=1&demo=1', ready='window.game.last')
    await page.eval('window.game.renderer.setAnimationLoop(null)')
    for i in range(10):
        time_, wet, clear, name, length = await page.eval(BOT_LAP % i)
        print(f'zeliv lap {i + 1}: {name} {length} m, {time_} s, {wet} falls, clear {clear:.2f}')
        assert time_ and wet <= 1 and clear > 0.5, (name, time_, wet, clear)
    assert not page.errors, page.errors
    await page.ws.close()


async def snow(args, base, cdp_port):
    """snowfall: covers land but not water, tracks and blasts clear it, it fills in again, can be picked up and melts"""
    page = await open_page(cdp_port, base + '?map=ljubljana&demo=1&snow=1')
    r = await page.eval("""(() => { const g = window.game, s = g.snow, real = g.update.bind(g), out = {}, gl = g.renderer;
      g.update = () => {}; g.updateDemoPads = () => {}; gl.setAnimationLoop(null);
      const st = t => { for (let i = 0; i < t * 60; i++) real(1 / 60); };
      const pad = g.fakePads[0], t = g.players[0].tank; pad.held = new Set(); pad.aim = null; pad.move = [0, 0];
      const draw = () => { s.draw(gl, g.camera, g.halfView(g.cam.view), 0); gl.render(g.scene, g.camera); };
      const bare = (x, y) => { const px = new Uint8Array(4), k = s.bare.width / s.size; gl.readRenderTargetPixels(s.bare, Math.floor(x * k), Math.floor(y * k), 1, 1, px); return px[0]; };
      // a pixel of the picture at a spot on the ground
      const look = (x, y) => { g.cam.x = x; g.cam.y = y; g.cam.shake = 0; g.applyCamera(); g.camera.updateMatrixWorld(); s.flakes.material.uniforms.share.value = 0; const was = s.thick; s.thick = 0; draw(); s.thick = was;
        const c = gl.getContext(), px = new Uint8Array(4); c.readPixels(c.drawingBufferWidth >> 1, c.drawingBufferHeight >> 1, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); return Math.min(px[0], px[1], px[2]); };
      let land = null, wet = null;   // open land and open water away from the edges, and a tiled roof
      for (let y = 480; y < 640; y += 2) for (let x = 420; x < 560; x += 2) {
        if (!land && g.reachable(x, y) && g.map.tank.at(x, y) > 6 && g.map.water.at(x, y) > 6) land = [x, y];
        if (!wet && g.map.water.at(x, y) < -8) wet = [x, y]; }
      const b = g.map.buildings.find((q, i) => q.rt > 0.9 && q.o[0].length === 5 && !q.i.length && Math.hypot(q.o[0][0][0] - 490, q.o[0][0][1] - 555) < 300);
      const roof = [0, 1].map(k => b.o[0].slice(0, 4).reduce((a, p) => a + p[k] / 4, 0));
      s.level = 0; out.before = [land, wet, roof].map(p => look(...p));
      st(10); out.ten = s.level; st(65); out.full = [s.level, s.at(...land), s.at(...wet), s.at(-5, 5)];
      out.after = [land, wet, roof].map(p => look(...p));
      // a tank's tread marks, seen and filled in again
      [t.x, t.y] = land; t.angle = 0; pad.move = [1, 0]; const x0 = t.x, y0 = t.y; st(0.25); pad.move = [0, 0]; draw();
      out.moved = t.x - x0; const m = [t.x - 0.7, t.y]; // both treads, all the way along
      const side = s0 => { let min = 255; for (let x = x0 + 1; x < m[0]; x += 0.25) { let deep = 0; for (let d = 0.6; d <= 1.4; d += 0.1) deep = Math.max(deep, bare(x, m[1] + s0 * d)); min = Math.min(min, deep); } return min; };
      out.tread = Math.min(side(-1), side(1)); out.between = bare(m[0] - 2, m[1]);
      // a snowball's worth picked up: not twice from the same spot, never from the water
      out.take = [s.take(...land), s.take(...land), s.take(...wet)]; draw(); out.scoop = bare(...land); out.left = s.at(...land);
      st(50); draw(); out.filled = [s.at(...land), bare(...land)];
      g.scorches.add(land[0], land[1], 0, 9, 9); draw(); out.blast = [s.at(...land), bare(...land)];
      // while the game is paused nothing falls; N turns it off and it melts, and that is remembered
      const f = s.fallen; g.paused = () => {}; st(1); out.paused = s.fallen === f; g.paused = null;
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' })); out.off = [s.on, localStorage.getItem('tromostovje.snow')];
      st(26); draw(); out.melted = [s.level, s.flakes.visible, bare(...land)]; out.again = look(...roof);   // the blast's scorch stays on the ground
      return out; })()""")
    print(f"snow: {r}")
    assert 0.1 < r['ten'] < 0.2 and r['full'] == [1, 1, 0, 0], r
    (land0, wet0, roof0), (land1, wet1, roof1) = r['before'], r['after']
    assert land1 > land0 + 10 and roof1 > roof0 + 60 and abs(wet1 - wet0) < 6, (r['before'], r['after'])
    assert r['moved'] > 1 and r['tread'] > 120 and r['between'] < 12, r
    assert r['take'] == [True, False, False] and r['scoop'] > 200 and r['left'] < 0.1, r
    assert r['filled'][0] > 0.95 and r['filled'][1] < 12 and r['blast'][0] < 0.1 and r['blast'][1] > 200, r
    assert r['paused'] and r['off'] == [False, '0'] and r['melted'] == [0, False, 0] and abs(r['again'] - roof0) < 6, r
    assert not page.errors, page.errors
    await page.ws.close()


async def facades(args, base, cdp_port):
    """real houses (data/facades.json): each known one gets its own colours, storeys and window spacing, the rest stay generated"""
    for name in ('ljubljana', 'piran', 'ljubljana3', 'zeliv'):   # the files themselves
        print(subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'facades.py'), 'check', '--map', name], check=True, capture_output=True, text=True).stdout.strip())
    for name, folder in (('ljubljana', ''), ('piran', 'piran/')):
        with open(os.path.join(ROOT, 'data', folder, 'facades.json'), encoding='utf-8') as f:
            data = json.load(f)
        page = await open_page(cdp_port, base + f'?map={name}&demo=1&snow=0')
        r = await page.eval("""(() => { const g = window.game, w = g.world.city, a = w.walls.geometry.attributes, tex = w.walls.material.uniforms.atlas.value.image;
          g.update = () => {}; g.updateDemoPads = () => {}; g.renderer.setAnimationLoop(null);
          const ctx = tex.getContext('2d'), out = { known: {}, others: [], size: [tex.width, tex.height] }, C = tex.width / 32;
          g.map.buildings.forEach((b, i) => { const v = w.ranges[i].wallStart, s = a.wall.getX(v);
            if (!b.real) { out.others.push(s); return; }
            // the plain wall at the bottom of its column in the atlas is see-through, and so is some of the bay above, but not all
            const alpha = row => { const px = ctx.getImageData((s % 32) * C, (Math.floor(s / 32) * 5 + row) * C, C, C).data; let n = 0;
              for (let k = 3; k < px.length; k += 4) n += px[k] / 255 / (C * C); return +n.toFixed(3); };
            const paint = q => [q.getX(v), q.getY(v), q.getZ(v)].map(c => Math.round(c * 255));
            out.known[b.id] = { style: s, floors: a.wall.getZ(v), rgb: paint(a.paint), base: paint(a.paintBase), trim: paint(a.paintTrim), plain: alpha(4), bay: alpha(1) }; });
          out.others = [...new Set(out.others)]; return out; })()""")
        known, houses = r['known'], data['houses']
        rgb = lambda c: [int(c[k:k + 2], 16) for k in (1, 3, 5)]
        off = [i for i, h in houses.items() if i in known and [known[i][k] for k in ('rgb', 'base', 'trim')]
               != [rgb(h['wall']), rgb(h.get('base') or h['wall']), rgb(h.get('trim') or '#ffffff')]]
        print(f"facades: {name}: {len(known)} real houses, {len({k['style'] for k in known.values()})} looks, atlas {r['size']}, wrong colours: {len(off)}")
        assert set(known) == set(houses) and len(houses) >= 20, set(houses) ^ set(known)
        assert not {k['style'] for k in known.values()} & set(r['others']), 'a generated house has a real one\'s look'
        assert not off, off
        assert all(k['plain'] == 0 and (k['bay'] < 1 or houses[i].get('kind')) for i, k in known.items()), known
        assert all(k['bay'] > 0.05 for i, k in known.items() if houses[i].get('window') != 'blank'), known
        assert all(known[i]['floors'] in (-h['floors'], 1) for i, h in houses.items() if 'floors' in h), known
        assert all(h['src'] in data['photos'] for h in houses.values())
        assert r['size'][0] <= 4096 and r['size'][0] * r['size'][1] <= 16777216, r['size']   # what an iPad's canvas can take
        assert not page.errors, page.errors
        await page.ws.close()


async def piran(args, base, cdp_port):
    """Piran: the jumps, the loot boxes, facades that differ, and a bot lap of every track"""
    page = await open_page(cdp_port, base + '?map=piran&demo=1')
    r = await page.eval("""(() => { const g = window.game, real = g.update.bind(g), out = {};
      g.update = () => {}; g.updateDemoPads = () => {};
      const st = window.__st = (s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(i); real(1 / 60); } };
      const pad = g.fakePads[0], p = g.players[0]; pad.held = new Set(); pad.aim = null; pad.move = [0, 0];
      // every ramp from 14 m back (or as far as there is room): at full speed across, slowly into the water
      const run = (r, k) => { const t = p.tank; let back = 1; while (back < 6 && !g.reachable(r.x - r.ux * back, r.y - r.uy * back)) back++; while (back < 14 && g.reachable(r.x - r.ux * (back + 1), r.y - r.uy * (back + 1)) && g.map.tank.at(r.x - r.ux * (back + 1), r.y - r.uy * (back + 1)) > 1.1 && g.map.water.at(r.x - r.ux * (back + 1), r.y - r.uy * (back + 1)) > 1.1) back++;
        t.x = r.x - r.ux * back; t.y = r.y - r.uy * back; t.angle = Math.atan2(r.uy, r.ux); t.fly = null; t.sinking = 0; t.alive = true; t.safe = [t.x, t.y];
        g.cam.x = t.x; g.cam.y = t.y;
        const home = g.reachable(t.x, t.y), s0 = g.splashes || 0, f0 = g.jumps.flown; let top = 0, wall = 9;
        pad.move = [r.ux * k, -r.uy * k];
        for (let i = 0; i < 60 * 8 && g.jumps.flown === f0 && (g.splashes || 0) === s0; i++) { st(1 / 60); top = Math.max(top, t.lift || 0); }
        pad.move = [0, 0];
        const over = (t.x - r.x) * r.ux + (t.y - r.y) * r.uy - r.gap;
        const res = { home, back, flown: g.jumps.flown - f0, splash: (g.splashes || 0) - s0, top: +top.toFixed(1), over: +over.toFixed(1), room: +g.map.tank.at(t.x, t.y).toFixed(1), land: g.reachable(t.x, t.y) };
        st(3); return res; };
      out.gaps = g.jumps.ramps.map(r => Math.round(r.gap));
      out.fast = g.jumps.ramps.map(r => run(r, 1)); out.slow = g.jumps.ramps.map(r => run(r, 0.4));
      // loot: strewn all over, somewhere a tank gets to; a taken box turns up elsewhere; coins and items are kept
      const L = g.loot, b = L.boxes;
      out.loot = { n: b.length, ok: b.every(o => g.reachable(o.x, o.y)), spread: Math.round(Math.max(...b.map(o => o.x)) - Math.min(...b.map(o => o.x))) };
      const o = b[0], was = [o.x, o.y], n0 = L.picked; [p.tank.x, p.tank.y] = was; g.jumps.show(false); st(0.1);
      out.moved = [L.picked - n0, Math.round(Math.hypot(o.x - was[0], o.y - was[1])) > 5, o.wait > 0, !!p.label];
      p.padId = 'x'; const c0 = g.bank.coins(p.name), r0 = g.bank.count(p.name, 'raketa');
      g.powerUp(p.tank, 'coins'); g.powerUp(p.tank, 'raketa');
      out.kept = [g.bank.coins(p.name) - c0, g.bank.count(p.name, 'raketa') - r0]; p.padId = pad.id;
      // facades: the style of each house, and how many of the houses close by look the same
      const look = (a, v) => [a.wall.getX(v), a.paint.getX(v), a.paint.getY(v), a.paint.getZ(v)].join();   // its style and its wall's colour
      const w = g.world.city, at = g.map.buildings.map((q, i) => { const s = q.o[0]; return [s.reduce((a, v) => a + v[0], 0) / s.length, s.reduce((a, v) => a + v[1], 0) / s.length, look(w.walls.geometry.attributes, w.ranges[i].wallStart)]; });
      const old = at.filter((_, i) => !g.map.buildings[i].k); let same = 0, pairs = 0;
      for (const a of old) for (const c of old) if (a !== c && Math.hypot(a[0] - c[0], a[1] - c[1]) < 15) { pairs++; same += a[2] === c[2]; }
      out.facades = [new Set(old.map(a => a[2])).size, +(same / pairs).toFixed(3)];
      g.setMode('race'); out.race = [L.boxes.length, g.jumps.on]; g.setMode('coop'); out.coop = g.jumps.on; g.setMode('battle'); out.again = L.boxes.length;
      return out; })()""")
    print(f"piran: {r}")
    for j in r['fast']:
        assert j['home'] and j['flown'] == 1 and not j['splash'] and j['land'] and j['room'] > 1 and j['top'] > 1.5, j
    assert all(j['splash'] == 1 and not j['flown'] for j in r['slow']), r['slow']
    assert len(r['gaps']) == 2 and min(r['gaps']) > 20, r['gaps']   # one jump, a ramp at either end
    assert r['loot']['n'] >= 30 and r['loot']['ok'] and r['loot']['spread'] > 300, r['loot']
    assert r['moved'] == [1, True, True, True] and r['kept'] == [3, 1], r
    assert r['facades'][0] >= 15 and r['facades'][1] < 0.08, f"facades too much alike: {r['facades']}"
    assert r['race'] == [0, True] and r['coop'] is False and r['again'] >= 30, r
    if args.shots:
        await page.shot(os.path.join(args.shots, 'piran.png'))
    assert not page.errors, page.errors
    await page.ws.close()
    page = await open_page(cdp_port, base + '?map=piran&race=1&demo=1&laps=1')
    n = await page.eval('window.game.race.tracks.length')
    assert n >= 5, f'only {n} tracks in Piran'
    laps = []
    for k in range(n):
        lap, splashes, worst, name, length = await page.eval(BOT_LAP % k)
        laps.append(round(lap or 0, 1))
        print(f"piran {k + 1}: {length} m, bot lap {laps[-1]} s, {splashes} falls, clearance {worst:.2f} m · {name}")
        assert lap and 22 <= lap <= 60 and worst >= TANK_R - 0.15 and splashes == 0, name
    print(f"piran: bot laps {laps}")
    assert not page.errors, page.errors
    await page.ws.close()


async def taunts(args, base, cdp_port):
    """the red line round a tank behind a building; a tank that gets another one celebrates, and so does every kind of
    monster (and can be shot meanwhile), and all of them when the game is over"""
    page = await open_page(cdp_port, base + '?demo=2')
    r = await page.eval("""(() => { const g = window.game, real = g.update.bind(g), out = {};
      g.update = () => {}; g.updateDemoPads = () => {};
      const st = window.__st = (s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(i); real(1 / 60); } };
      g.fakePads.forEach(p => { p.move = [0, 0]; p.held = new Set(); p.aim = null; });
      st(0.3); const fit = t => t && t.alive && !t.sinking && !t.housed;
      for (let i = 0; i < 80 && !g.players.every(p => fit(p.tank)); i++) st(0.1);   // one in the river, or shot before this began: back with a new tank
      const [a, b] = g.players.map(p => p.tank), line = a.outline; b.grace = 0;
      out.line = [line.parent === a.ghost, a.ghost.visible, line.material.depthFunc === a.ghost.material.depthFunc, !!line.material.map];
      b.invuln = b.shield = 0; b.hp = 1; const turret = a.turret, score = a.player.score; g.hitTank(b, a);
      let spun = 0, high = 0; st(1.4, () => { a.sync(); spun = Math.max(spun, Math.abs(a.model.turret.rotation.z - (a.turret - a.angle))); high = Math.max(high, a.model.root.position.z); });
      out.tank = [b.alive, a.cheer > 0, spun > 6, high > 0.6, a.turret === turret, a.player.score - score, !!a.player.label]; st(0.3); a.sync();
      out.after = [a.cheer > 0, Math.abs(a.model.turret.rotation.z - (a.turret - a.angle)) < 1e-6, a.model.root.position.z < 0.01];
      return out; })()""")
    print(f"taunts: {r}")
    assert r['line'] == [True] * 4 and r['tank'] == [False, True, True, True, True, 1, True] and r['after'] == [False, True, True], r
    assert not page.errors, page.errors
    await page.ws.close()
    page = await open_page(cdp_port, base + '?coop=1&demo=2')
    r = await page.eval("""(() => { const g = window.game, c = g.coop, real = g.update.bind(g), out = {};
      g.update = () => {}; g.updateDemoPads = () => {};
      const st = window.__st = (s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(i); real(1 / 60); } };
      g.fakePads.forEach(p => { p.move = [0, 0]; p.held = new Set(); p.aim = null; });
      st(0.2); c.start(); st(0.2); c.speed = 0; const quiet = () => { c.spawnTimer = 9; c.speed = 0; };
      const [a, b] = g.players, [cx, cy] = c.centre(); out.kinds = {};
      const scene = () => g.scene.children.length;
      for (const kind of ['zombie', 'bunny', 'sheep', 'dino', 'worm', 'hermit', 'santa', 'alien', 'spider', 'mosquito', 'yeti', 'snake', 'beetle']) {
        for (const z of c.zombies) z.dead = true; st(0.1, quiet);
        for (const p of [a, b]) if (!p.tank || !p.tank.alive) { p.out = false; g.spawn(p); }
        const before = scene(), z = c.addMonster(kind, cx, cy), t = b.tank;
        if (kind === 'worm') Object.assign(z, { under: false, state: 'up', upTime: 2 });
        t.invuln = t.shield = 0; t.hp = 1; g.hitTank(t, z);
        const top = z.taunt, x = z.x, y = z.y; let n = 0, bubble = 0;
        while (z.taunt > 0 && n++ < 300) { quiet(); a.tank.hp = 5; a.tank.invuln = 1; bubble = Math.max(bubble, z.bubble ? z.bubble.material.opacity : 0); st(1 / 60); }
        const hp = z.hp; c.taunt(z); const again = z.taunt > 0; if (kind !== 'bunny' && kind !== 'sheep') c.hurt(z, 0.5, null);
        out.kinds[kind] = [t.alive, top > 1.5 && n / 60 > 1.5 && n < 299, Math.hypot(z.x - x, z.y - y) < 0.1, bubble > 0.9, again, kind === 'bunny' || kind === 'sheep' || z.hp < hp];
        z.dead = true; st(0.05, quiet);
        out.kinds[kind].push(z.bubble === null);
      }
      // one that kills by itself: a zombie biting the last tanks, then the game is over and all of them dance
      for (const p of [a, b]) if (!p.tank || !p.tank.alive) { p.out = false; g.spawn(p); }
      const all = ['zombie', 'bunny', 'sheep', 'dino', 'hermit', 'santa', 'alien', 'spider'].map((k, i) => c.addMonster(k, cx + (i % 4 - 1.5) * 13, cy + (i < 4 ? 8 : -9)));
      const biter = c.addMonster('zombie', a.tank.x + 2, a.tank.y);
      g.killTank(b.tank); a.tank.hp = 1; let n = 0;
      while (a.tank.alive && n++ < 600) { quiet(); a.tank.invuln = a.tank.shield = 0; biter.x = a.tank.x + 1.5; biter.y = a.tank.y; all.forEach(z => { z.stop = 0.1; }); st(1 / 60); }
      out.biter = [a.tank.alive, biter.taunt > 0, c.state]; st(0.2);
      const danced = new Set(); st(5, () => { for (const z of all) if (z.taunt > 0) danced.add(z.kind); });
      out.party = [danced.size, all.every(z => !z.dead)];
      return out; })()""")
    print(f"taunts: {r}")
    for kind, v in r['kinds'].items():
        assert v == [False, True, True, True, True, True, True], (kind, v)
    assert r['biter'] == [False, True, 'over'] and r['party'] == [8, True], r
    if args.shots:
        for k in range(3):
            await page.eval("window.__st(0.7)")
            await asyncio.sleep(0.7)
            await page.shot(os.path.join(args.shots, f'taunts{k}.png'))
    # a new game: nobody dances any more
    r = await page.eval("(() => { const g = window.game, c = g.coop; c.start(); window.__st(0.5); return [c.state, c.zombies.filter(z => z.taunt > 0).length]; })()")
    assert r == ['play', 0], r
    assert not page.errors, page.errors
    await page.ws.close()


async def townwall(args, base, cdp_port):
    """Piran's castle defence: the elevator, a wall that holds, a breach the monsters run through to the square, the
    town's lives, the walls built up again, and every monster finding its way"""
    page = await open_page(cdp_port, base + '?map=piran&castle=1&demo=2')
    r = await page.eval("""(() => { const g = window.game, c = g.castle, real = g.update.bind(g), D = c.deck, L = c.lift, out = {};
      g.update = () => {}; g.updateDemoPads = () => {};
      const st = window.__st = (s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(i); real(1 / 60); } };
      const pads = g.fakePads; pads.forEach(p => { p.move = [0, 0]; p.held = new Set(); p.aim = null; });
      const field = (x, y) => +g.map.tank.at(x, y).toFixed(1), mid = s => [c.gaps[s].x, c.gaps[s].y];
      const go = (p, x, y) => { const t = p.tank, a = Math.atan2(y - t.y, x - t.x); g.pad(p).move = [Math.cos(a), -Math.sin(a)]; };
      st(0.2); c.start(); const [a, b] = g.players;
      out.state = [c.state, c.lives, Math.round(D.length)];
      out.shut = c.gaps.map((_, s) => field(...mid(s)) < 0).every(v => v);
      out.lift = [field(L.x, L.y), field(L.x + L.out[0] * 4, L.y + L.out[1] * 4)];
      let n = 0;
      while (a.tank.z < 8 && n++ < 1500) { c.timer = 99; if (Math.hypot(a.tank.x - L.x, a.tank.y - L.y) > 0.8 && !a.tank.riding && !L.moving) go(a, L.x, L.y); else g.pad(a).move = [0, 0]; st(1 / 60); }
      while (D.at(a.tank.x, a.tank.y) < 2 && n++ < 2000) { c.timer = 99; go(a, ...D.pts[D.lift]); st(1 / 60); }
      out.up = [a.tank.z, n < 2000];
      // the whole wall-walk, one end to the other
      const ends = [];
      for (const to of [2, D.n - 3]) { n = 0; let i;
        while (Math.abs((i = D.nearest(a.tank.x, a.tank.y)) - to) > 2 && n++ < 1800) { c.timer = 99; go(a, ...D.pts[i + Math.sign(to - i) * Math.min(4, Math.abs(to - i))]); st(1 / 60); }
        ends.push(n < 1800 && a.tank.z > 8); }
      g.pad(a).move = [0, 0]; out.ends = ends;
      // everything comes from outside
      const outside = []; for (let k = 0; k < 60; k++) { const [x, y] = c.wayIn(k % 2 ? 2.4 : 1.2), i = D.nearest(x, y); outside.push((x - D.pts[i][0]) * D.out[i][0] + (y - D.pts[i][1]) * D.out[i][1]); }
      out.outside = Math.round(Math.min(...outside));
      // the wall holds: nobody gets through while it stands
      const keep = () => g.players.forEach(p => { p.tank.hp = 5; });
      const place = () => g.players.forEach((p, k) => { [p.tank.x, p.tank.y] = D.pts[2 + k * 3]; p.tank.z = 8.4; });
      // the camera: close to tanks that are together, all of it when they are at both ends, every tank on the screen
      const cam = () => { const [hw, hh] = g.halfView(g.cam.view); return [Math.round(g.cam.view), g.players.every(p => Math.abs(p.tank.x - g.cam.x) < hw - 5 && Math.abs(p.tank.y - g.cam.y) < hh - 5)]; };
      place(); st(4, () => { c.timer = 99; }); out.near = cam();
      [b.tank.x, b.tank.y] = D.pts[D.n - 3]; st(4, () => { c.timer = 99; }); out.apart = [...cam(), Math.round(c.view)];
      place(); c.startWave(); c.queue = []; c.spawnTimer = 1e9; for (let k = 0; k < 6; k++) c.arrive('zombie');
      st(25, () => { keep(); c.walls = c.walls.map(h => Math.max(h, 2)); }); out.holds = [c.through, c.lives, c.zombies.some(z => z.through), +c.strength.toFixed(2) < 1];
      for (const z of c.zombies) z.dead = true;
      // a breach in the middle: open to tanks, and one of each kind runs through it to the square
      const s = 6, t0 = performance.now(); c.hitWall(s, 99); out.fellMs = [Math.round(performance.now() - t0)]; const t1 = performance.now(); c.findWays(); out.fellMs.push(Math.round(performance.now() - t1)); out.open = [field(...mid(s)) > 1, field(...mid(s - 2)) < 0, c.state];
      out.runs = {};
      for (const kind of ['zombie', 'bunny', 'hermit', 'santa', 'dino', 'alien', 'sheep']) {
        c.lives = 10; const l0 = c.lives, q = c.gaps[s], z = c.addMonster(kind, q.x + q.ox * 14, q.y + q.oy * 14);
        if (kind === 'sheep') Object.assign(z, { speed: 4.5, walk: 0 });
        if (kind === 'alien') z.cool = Infinity;
        g.players.forEach((p, k) => { [p.tank.x, p.tank.y] = D.pts[1 + k * 3]; });
        let secs = 0; while (!z.dead && secs++ < 200) st(1, () => { keep(); c.queue.length || (c.queue = ['zombie']); });
        out.runs[kind] = [secs, l0 - c.lives, !!z.through, Math.round(z.x), Math.round(z.y)]; z.dead = true;
      }
      // each kind that strikes the wall brings down a stretch itself
      out.fells = {};
      for (const kind of ['zombie', 'santa', 'dino', 'alien']) {
        c.mend(1); const k = 9, q = c.gaps[k]; c.walls[k] = 1; c.lives = 10;
        const f = c.foot.filter(f => f.segment === k).sort((a, b) => Math.hypot(a.x - q.x, a.y - q.y) - Math.hypot(b.x - q.x, b.y - q.y))[0];
        const z = c.addMonster(kind, f.x + q.ox * 1.5, f.y + q.oy * 1.5); if (kind === 'alien') z.cool = Infinity;
        let secs = 0; while (c.walls[k] > 0 && !z.dead && secs++ < 40) st(1, () => { keep(); c.walls[k] = Math.min(c.walls[k], 1); c.queue.length || (c.queue = ['zombie']); });
        out.fells[kind] = c.walls[k] <= 0; z.dead = true; st(0.2, () => { c.queue.length || (c.queue = ['zombie']); });
      }
      c.walls[s] = 0;
      // the wave over: the breach is built up again, weaker
      c.lives = 10; c.queue = []; for (const z of c.zombies) z.dead = true; st(0.2);
      out.mended = [c.state, c.wave, c.walls[s], field(...mid(s)) < 0];
      // no lives left: over
      c.startWave(); c.queue = []; c.spawnTimer = 1e9; c.hitWall(s, 99); c.lives = 1;
      const z = c.addMonster('zombie', c.gaps[s].x - c.gaps[s].ox * 8, c.gaps[s].y - c.gaps[s].oy * 8); n = 0;
      while (c.state === 'wave' && n++ < 200) st(1, keep);
      out.over = [c.state, c.lives];
      return out; })()""")
    print(f"townwall: {r}")
    assert r['state'][:2] == ['prepare', 10] and r['shut'] and r['lift'][0] > 1 and r['lift'][1] > 1, r
    assert r['up'][0] > 8 and r['up'][1] and all(r['ends']) and r['outside'] > 5, r
    assert r['near'][0] < 150 and r['near'][1] and r['near'][0] < r['apart'][0] <= r['apart'][2] and r['apart'][1], r
    assert r['holds'] == [0, 10, False, True] and r['open'] == [True, True, 'wave'], r
    assert sum(r['fellMs']) < 400, f"a falling wall stops the game: {r['fellMs']} ms"
    for kind, v in r['runs'].items():
        assert v[0] < 200 and v[1] == 1 and v[2], (kind, v)
    assert all(r['fells'].values()), r['fells']
    assert r['mended'] == ['prepare', 2, 10, True] and r['over'] == ['over', 0], r
    if args.shots:
        await page.eval("(() => { const c = window.game.castle; c.start(); c.wave = 6; c.startWave(); c.hitWall(6, 99); window.__st(22); })()")
        await asyncio.sleep(2)
        await page.shot(os.path.join(args.shots, 'townwall.png'))
    # a real wave with nobody at the guns: the walls give way and the town falls; then all as it was in battle
    r = await page.eval("""(() => { const g = window.game, c = g.castle, st = window.__st, out = {};
      c.start(); c.wave = 7; c.startWave(); let n = 0;
      while (c.state === 'wave' && n++ < 420) st(1, () => g.players.forEach(p => { p.tank.hp = 5; }));
      out.end = [c.state, c.lives, n, c.walls.filter(h => h <= 0).length, c.through];
      g.setMode('battle'); st(0.2);
      out.battle = [g.mode, g.players.map(p => p.tank.z), g.map.tank.at(714, 460) > 1, g.map.tank.at(776, 547) < 0, g.map.shot.at(776, 547) < 0];
      return out; })()""")
    print(f"townwall: {r}")
    assert r['end'][:2] == ['over', 0] and r['end'][3] > 0 and r['battle'] == ['battle', [0, 0], True, True, True], r
    assert not page.errors, page.errors
    await page.ws.close()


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
      for (let k = 0; k < 180; k++) g.update(1 / 60);
      return { phase: d.state[i].phase, ranges: ranges.length, inside, tank: g.map.tank.at(h.cx, h.cy),
               shot: g.map.shot.at(h.cx, h.cy), top: pos.getZ(R.wallStart + 2), rubble: d.areas().length }; })()""")
    print(f"destruction: collapsed to {r3['phase']}, {r3['ranges']} upload range(s) inside its own, "
          f"field at the centre {r3['tank']:.1f} m (shells {r3['shot']:.1f} m), wall top {r3['top']:.2f} m")
    assert r3['phase'] == 'ruin' and r3['ranges'] > 0 and r3['inside'], r3
    assert r3['tank'] > 0 and r3['shot'] > 0 and r3['top'] == 0 and r3['rubble'] >= 1, r3
    # the heap: a tank drives right over it, riding up and tilting; no step of a fall, several at once, takes long
    r4 = await page.eval("""(() => { const g = window.game, d = g.destruction, h = window.__house, t = g.players[0].tank;
      const at = [t.x, t.y], r = d.rubble.get(h.i);
      let top = 0, tilt = 0, worst = 0;
      for (let k = -30; k <= 30; k++) {
        t.x = h.cx + k * 0.4; t.y = h.cy; t.angle = 0; t.sync();
        const p = t.model.root;
        top = Math.max(top, p.position.z);
        tilt = Math.max(tilt, 1 - (1 - 2 * (p.quaternion.x ** 2 + p.quaternion.y ** 2)));
      }
      [t.x, t.y] = at; t.sync();
      const flat = t.model.root.position.z;
      const all = g.map.buildings.map((b, i) => i).filter(i => d.state[i].phase === 'standing' && d.state[i].max < Infinity)
        .sort((a, b) => d.distance(a, h.cx, h.cy) - d.distance(b, h.cx, h.cy)).slice(0, 8), times = [];
      for (const i of all) d.collapse(i);
      // (its jobs get a share of real time, so on a busy machine it takes more steps)
      for (let k = 0; k < 300 || (k < 1500 && all.some(i => d.state[i].phase !== 'ruin')); k++) { const s = performance.now(); g.update(1 / 60); times.push(performance.now() - s); }
      times.sort((a, b) => b - a);
      const out = { top, tilt, flat, lumps: d.debris.lying.get(h.i).length, still: d.debris.flying.length, fell: all.map(i => d.state[i].phase),
                    heights: all.map(i => +d.rubble.get(i).heap.top.toFixed(2)), times: times.slice(0, 5).map(v => +v.toFixed(1)) };
      for (const i of all) d.restore(i);
      return out; })()""")
    print(f"destruction: over the heap up to {r4['top']:.2f} m; eight houses at once, longest steps {r4['times']} ms")
    assert r4['top'] > 0.6 and r4['tilt'] > 0.002 and r4['flat'] == 0 and r4['lumps'] > 20 and r4['still'] == 0, r4
    assert all(p == 'ruin' for p in r4['fell']) and r4['times'][2] < 60, r4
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
                 meshes: d.heaps.children.length + [...d.debris.lying.values()].flat().length }; };
      return 1; })()""")
    h = await page.eval('window.game.destruction.state[window.__house.i].h0')   # its height before the fall
    await page.wait_for('window.game.editor.available')
    await page.eval("window.game.setMode('race')")
    a = await page.eval('window.__whole()')
    await page.eval("window.game.setMode('battle')")
    b = await page.eval(f"""(() => {{ const g = window.game, h = window.__house, t = g.players[0].tank;
      window.__down(); window.__step(3);
      t.x = h.cx; t.y = h.cy; t.invuln = 999;
      window.__step(121);
      const parked = window.__whole().phase;
      t.x = {spot[0]}; t.y = {spot[1]};
      window.__step(1);
      return {{ parked, after: window.__whole().phase }}; }})()""")
    await page.eval('window.__down(); window.__step(3); window.game.editor.toggle()')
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
      window.__step(3);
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
      window.__down(); window.__step(3);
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
    # 5000 questions: whole answers within 0-30 that fit the two digit wheels (also within 20 and 99, "računi do")
    r = await page.eval("""import('./src/quiz.js').then(m => { let bad = [], longest = 0;
      for (const max of [30, 20, 99]) for (let i = 0; i < 5000; i++) { const q = m.makeQuestion(max);
        longest = Math.max(longest, q.text.length);
        if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > max || !q.text) bad.push([max, q]); }
      return { bad: bad.slice(0, 3), longest }; })""")
    print(f"quiz: 5000 questions, longest {r['longest']} characters, bad {r['bad']}")
    assert not r['bad'], r
    # each player's own questions (vprasanja/<name>.txt): every file read without errors; a player's deck deals every
    # question once a round, three different options, the right one among them; the format's rules
    r = await page.eval("""import('./src/questions.js').then(async m => {
      const names = ['Klara', 'Žiga', 'Tilen', 'Eva', 'Filip', 'Fando', 'Boss', 'Biba'], sets = names.map(n => m.questionsOf(n));
      const out = { files: names.map(m.fileOf), cards: sets.map(s => s && s.cards.length), errors: sets.flatMap(s => s ? s.errors : ['missing']) };
      for (const f of ['sklopi/anglescina-5.txt', 'sklopi/druzba-5.txt', 'sklopi/matematika-2.txt', 'sklopi/matematika-3.txt', 'sklopi/matematika-4.txt', 'sklopi/slovenscina-cs.txt', 'fando.txt']) {
        const p = m.parse(await (await fetch(m.DIR + f)).text(), f);
        out[f] = [p.cards.length, p.title, p.math, p.errors];
      }
      const set = m.parse(await (await fetch(m.DIR + 'sklopi/anglescina-5.txt')).text()); m.setQuestions('Deck', set); const seen = new Set(), bad = [], sum = () => ({ text: 'sum', answer: 1, unit: '' });
      for (let i = 0; i < set.cards.length; i++) { const q = m.nextQuestion('Deck', sum), c = set.cards.find(c => c.text === q.text); seen.add(q.text);
        if (!c || q.options.length !== 3 || new Set(q.options).size !== 3 || q.options[q.answer] !== c.right) bad.push(q); }
      out.deck = [set.cards.length, seen.size, bad.slice(0, 3)];
      const t = m.parse(['# opomba', 'naslov: Test', 'računi do 50', '', 'Dolgo', 'vprašanje?', '+ da', '- ne', '',
        'Koliko nog ima pajek?', '= 8', 'Brez praznega vmes?', '+ a', '- b', '- c', '- d', '', 'Dva pravilna', '+ a', '+ b', '- c',
        '', 'Brez napačnih', '+ a', '', 'Preveliko', '= 100'].join('\\n'), 't.txt');
      out.parsed = [t.title, t.math, t.cards.map(c => [c.text, c.right ?? c.answer, (c.wrong || []).length]), t.errors.length];
      // sums only: a player with "računi do" and nothing else
      m.setQuestions('Test', { title: '', cards: [], math: 40, errors: [] });
      out.sums = m.nextQuestion('Test', max => ({ text: 'do ' + max, answer: 0, unit: '' }));
      return out; })""")
    print(f"quiz: own questions {r['files']} {r['cards']}, errors {r['errors']}; deck {r['deck'][:2]}; parsed {r['parsed']}")
    assert r['cards'] == [141] * 8 and not r['errors'] and r['deck'][0] == r['deck'][1] == 354 and not r['deck'][2], r
    assert r['sklopi/anglescina-5.txt'][:3] == [354, 'Angleščina', 0] and r['sklopi/druzba-5.txt'][:2] == [137, 'Družba'], r
    assert r['sklopi/matematika-2.txt'][:3] == [141, 'Matematika', 30] and not any(r[f][3] for f in r if f.endswith('.txt')), r
    assert r['parsed'] == ['Test', 50, [['Dolgo vprašanje?', 'da', 1], ['Koliko nog ima pajek?', 8, 0], ['Brez praznega vmes?', 'a', 3]], 3], r
    assert r['sums']['text'] == 'do 40' and r['sums']['options'] is None, r
    is_choice = lambda: page.eval('!!window.game.quiz.slots[0].options')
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

    # a Shanwan in its Android mode counts C and Z too: every button still does what is printed on it
    r = await page.eval("""import('./src/input.js').then(({ Pad }) => {
      const names = ['A', 'B', 'C', 'X', 'Y', 'Z', 'LB', 'RB', 'LT', 'RT', 'SELECT', 'START', 'MODE', 'L3', 'R3'], out = {};
      for (const n of names) { const p = new Pad('x', 'pad', 0, 'SHANWAN Android Gamepad (Vendor: 2563 Product: 0526)');
        p.poll([{ connected: true, mapping: '', buttons: names.map(m => ({ value: +(m === n), pressed: m === n })), axes: [0, 0, 0, 0, -1, -1, 0, 0] }]);
        out[n] = [...p.held].sort().join(' '); }
      return out; })""")
    print(f"Shanwan buttons: {r}")
    assert r == {'A': 'a fire', 'B': 'b', 'C': '', 'X': 'special', 'Y': 'y', 'Z': '', 'LB': 'cycle lb', 'RB': 'fire rb shoot', 'LT': 'special',
                 'RT': 'fire shoot', 'SELECT': 'back', 'START': 'start', 'MODE': '', 'L3': 'map', 'R3': 'rename'}, r

    # names: the keyboard joins as Klara (pink); the controller as Žiga; X switches Žiga to the next name
    await page.eval('window.game.bank.data.pads = {}')   # who played here in the parts before this one
    await tap(page, 'Space', ' ', 32)
    await pad_press(page, [0])
    names = await page.eval('window.game.players.map(p => p.name).join(",")')
    await pad_press(page, [11])   # R3
    renamed = await page.eval('window.game.players[1].name + " " + window.game.players[1].color.join(",")')
    print(f"names: joined as {names}; R3 in the race lobby -> {renamed}")
    assert names == 'Klara,Žiga' and renamed.startswith('Tilen '), (names, renamed, await page.eval(
        'JSON.stringify([window.game.mode, window.game.race.state, [...window.game.input.pads.keys()], window.game.players.map(p => p.padId)])'))
    await pad_press(page, [2])   # X does the same
    again = await page.eval('window.game.players[1].name')
    assert again == 'Eva', again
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
        for ch in (str(n + 1) if await is_choice() else f'{n:02d}'):   # a choice: its key 1-3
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
    choice = await is_choice()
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
    choice = await is_choice()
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
    await step_until(page, '!g.quiz')
    c3 = await coins()
    print(f"quiz: {'picked option' if choice else 'wheels showed'} {shown} for {a}; after 3 right answers {c3} coins, the break is over")
    assert shown == a and c3 == 8, (shown, a, c3)
    # the shop is each player's own, during a battle (or castle defence) only
    assert await page.eval('window.game.race.state') == 'done'
    await tap(page, 'KeyM', 'm', 77)
    closed = await page.eval('[!!window.game.quiz, !!window.game.players[0].desk]')
    await page.eval("window.game.setMode('battle')")
    await tap(page, 'KeyM', 'm', 77)
    closed += await page.eval('[!!window.game.quiz, !!window.game.players[0].desk]')
    assert closed == [False] * 4, closed
    await tap(page, 'Enter', 'Enter', 13)
    await page.eval('window.game.armoury.ok = false; 1')   # as on a map without a weapon shop, where it is in the player's own panel
    await tap(page, 'KeyM', 'm', 77)
    await page.eval("window.game.players[0].desk.slots[0].mode = 'shop'; 1")
    if args.shots:
        await page.advance(0.4)
        await page.shot(os.path.join(args.shots, 'shop.png'))
    await tap(page, 'Digit1', '1', 49)   # the first tile: rockets
    r = await page.eval("""(() => { const g = window.game, p = g.players[0];
      return [g.battle, !!g.quiz, !!p.desk, g.bank.coins('Klara'), g.bank.count('Klara', 'raketa'), JSON.parse(localStorage['tromostovje.bank']).people.Klara.coins,
              p.desk.slots[0].shop.some(k => ['top', 'jama'].includes(k))]; })()""")
    print(f"shop: in battle, own panel [state, break, open, coins, rockets, saved, traps] {r}")
    assert r == ['play', False, True, 4, 3, 4, False], r
    await tap(page, 'KeyM', 'm', 77)
    assert not await page.eval('!!window.game.players[0].desk')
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
        Object.assign(p.tank, { x: x + k[0], y: y + k[1], angle: 0, turret: 0, invuln: 0, hp: 3, shield: 0, sinking: 0, housed: null, grace: 0 }); });   // (a bot may have been in one of the halls just now)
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
      // (the ground under it is worked out in a share of real time, and the test's seconds are short)
      st(4); out.fellFor = 4; while (g.destruction.state[c.main].phase !== 'ruin' && out.fellFor < 20) { st(0.25); out.fellFor += 0.25; } out.fallen = g.destruction.state[c.main].phase;
      // again, and everyone destroyed
      c.start(); out.again = [c.state, c.strength, g.destruction.state[c.main].phase, g.players.map(p => p.tank.alive)];
      c.startWave(); for (const p of g.players) g.killTank(p.tank); st(0.1); out.dead = [c.state, c.strength > 0.9];
      g.setMode('battle'); st(0.2);
      out.battle = [g.mode, g.players.map(p => [p.tank.maxHp, p.tank.z]), +g.map.shot.at(630, 270).toFixed(1) < 0];
      return out; })()""")
    print(f"castle: {r}")
    assert r['wave'][0] == 'wave' and r['shot'] and r['after'][:2] == ['prepare', 2] and r['after'][4] > 45, r
    assert r['end'][0] == 'over' and r['end'][1] == 0 and r['end'][3] == ['beetle', 'bunny', 'dino', 'hermit', 'mosquito', 'santa', 'snake', 'spider', 'yeti', 'zombie'], r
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
    # the right answer, whichever kind of question it is: a choice or a number on the wheels
    await page.eval("(() => { const q = window.game.players[1].desk.slots[0]; if (q.options) q.pick = q.answer; else q.digits = [...String(q.answer).padStart(q.digits.length, '0')].map(Number); })()")
    await page.press('Enter', 'Enter', 13)
    await step(page, 30)   # not the wall clock: a busy machine may draw no frame in a second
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
    assert 3 <= r['spawned'] <= 7 and r['onscreen'] == 0, r
    r = await page.eval('[0, 120, 600].map(t => [1, 2, 5].map(n => { const p = window.game.coop.pace(t, n); return [+p.every.toFixed(2), p.crowd]; }))')
    print(f"coop: seconds between monsters and the most at once, at 0, 120 and 600 s for 1, 2 and 5 players: {r}")
    for a, b in [(r[0], r[1]), (r[1], r[2]), ([x[0] for x in r], [x[1] for x in r]), ([x[1] for x in r], [x[2] for x in r])]:
        assert all(p[0] > q[0] and p[1] <= q[1] for p, q in zip(a, b)), r   # later, and with more players, more of them

    # ? boxes strewn along the route: where a tank gets to, on both sides of it; a taken one stays away a while
    r = await page.eval("""(() => { const g = window.game, c = g.coop, L = g.loot, r = c.route, t = g.players[0].tank;
      const off = L.boxes.map(b => { let best = 1e9, side = 0; r.pts.forEach(([x, y], i) => { const d = Math.hypot(b.x - x, b.y - y);
        if (d < best) { best = d; side = (b.y - y) * r.dir[i][0] - (b.x - x) * r.dir[i][1]; } }); return [best, side]; });
      const b = L.boxes[3], was = L.picked, keep = [t.x, t.y], cam = c.holdTanks; c.holdTanks = () => {};
      t.x = b.x; t.y = b.y; t.hp = 2; g.update(1 / 60); c.holdTanks = cam; [t.x, t.y] = keep;
      return { n: L.boxes.length, want: r.n * r.step / 32, ok: L.boxes.every(b => g.reachable(b.x, b.y)), far: Math.max(...off.map(o => o[0])),
               sides: [off.filter(o => o[1] > 0.5).length, off.filter(o => o[1] < -0.5).length], picked: L.picked - was, wait: Math.round(b.wait), label: t.player.label?.text }; })()""")
    print(f"coop: boxes along the route {r}")
    assert r['n'] > r['want'] * 0.7 and r['ok'] and r['far'] < 9 and min(r['sides']) > 3, r
    assert r['picked'] == 1 and r['wait'] == 60 and r['label'], r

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
      const D = c.d, st = n => { for (let i = 0; i < n; i++) { c.d = D; g.update(1 / 60); } };   // the camera waits: its edge would push the tanks along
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
      // (the other tank on the far side, so this one is the nearest to what comes)
      let aside = [t.x, t.y], most = 0; for (let a = 0; a < 6.3; a += 0.2) for (const d of [5, 7, 9]) { const x = t.x + Math.cos(a) * d, y = t.y + Math.sin(a) * d, far = Math.hypot(x - t.x - Math.cos(way) * 8, y - t.y - Math.sin(way) * 8);
        if (g.map.tank.at(x, y) > 2 && g.map.water.at(x, y) > 3 && far > most) { most = far; aside = [x, y]; } }
      for (const p of g.players) if (p.tank !== t) [p.tank.x, p.tank.y] = aside; t.past = [];   // and it has stood here all along, not been in the alien's arm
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
    # J puts a jump on the track, saved with it; without a line of its own the track stays automatic
    r = await page.eval("""(() => { const e = window.game.editor, g = window.game, t = e.trackObj, p = t.pts[Math.round(t.n * 0.3)];
      g.cam.x = p[0]; g.cam.y = p[1]; g.cam.view = 90; g.applyCamera(); g.camera.updateMatrixWorld(); e.mouse = e.screen(...p); return 1; })()""")
    await page.press('KeyJ', 'j')
    saved = saved_tracks(lambda t: t.get(name, {}).get('jumps')).get(name, {})
    info = await page.eval('window.game.editor.stuntInfo()')
    print(f"track editor: jump {saved.get('jumps')}{info}")
    assert len(saved.get('jumps', [])) == 1 and 'ctrl' not in saved and 'skozi' in info, (saved, info)
    if args.shots:
        await page.shot(os.path.join(args.shots, 'track-editor.png'))
    await page.press('F2', 'F2', 113)
    await page.wait_for('!window.game.editor.active')
    # a bot flies through that ring
    r = await page.eval("""(() => { const g = window.game; g.setMode('race'); g.selectTrack(g.race.tracks.findIndex(t => t.jumps.length));
      g.addDemoPlayer(); g.startRace(); let top = 0;
      for (let i = 0; i < 60 * 40 && !g.stunts.judged.length; i++) { g.update(1 / 60); top = Math.max(top, g.players[0].tank?.lift || 0); }
      return { top, judged: g.stunts.judged[0], rings: g.stunts.list.length, flared: g.stunts.flared }; })()""")
    print('jump in a race:', r)
    assert r['rings'] == 1 and r['flared'] >= 1 and r['top'] > 3 and r['judged'] and r['judged'][1][0][2] == 3, r
    if args.shots:
        await page.eval("""(() => { const g = window.game, r = g.stunts.list[0].ring; g.cam.x = r.x; g.cam.y = r.y; g.cam.view = 45; g.applyCamera(); return 1; })()""")
        await page.shot(os.path.join(args.shots, 'ring.png'))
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
        # nobody fires in the lobby; the start brings new tanks
        await pad_press(page, [7])
        idle = await page.eval('[window.game.battle, window.game.shots]')
        await pad_press(page, [9])
        assert idle == ['lobby', 0] and await page.eval('window.game.battle') == 'play', idle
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
        # during the battle nobody leaves, changes or switches the mode; Start stops it, then X changes the player and B leaves
        name = await page.eval('window.game.players[1].name')
        for button in (1, 11, 3):
            await pad_press(page, [button])
        assert await page.eval('[window.game.players.length, window.game.players[1].name, window.game.mode]') == [2, name, 'battle']
        await pad_press(page, [9])
        await pad_press(page, [2])
        assert await page.eval('window.game.battle') == 'lobby' and await page.eval('window.game.players[1].name') != name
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
        await page.eval(f"(() => {{ const t = window.game.players[0].tank; t.x = {x}; t.y = {y}; t.safe = [{x}, {y}]; window.game.cam.x = {x}; window.game.cam.y = {y}; window.game.cam.view = 120; }})()")
        await page.eval(f"window.__pad = {{ axes: [{-nx}, {ny}, 0, 0], buttons: {{}} }}")   # stick y is down
        await page.wait_for('window.game.splashes >= 1', timeout=30)
        await page.eval("window.__pad = { axes: [0, 0, 0, 0], buttons: {} }")
        # sinking and the respawn delay, stepped directly (a busy machine can drop to a frame a second)
        # meanwhile the picture stays where it is, and also after the only tank is blown up
        cam = await page.eval("""(() => { const g = window.game, p = g.players[0], real = g.update.bind(g), out = [];
          g.update = () => {};
          const wait = () => { const x = g.cam.x, y = g.cam.y, v = g.cam.view; let far = 0, zoom = 0, i = 0;
            for (; i < 600 && !(p.tank.alive && !p.tank.sinking && p.tank.invuln > 0); i++) { real(1 / 60); if (p.tank.alive && !p.tank.sinking) break; far = Math.max(far, Math.hypot(g.cam.x - x, g.cam.y - y)); zoom = Math.max(zoom, Math.abs(g.cam.view - v)); }
            out.push([i / 60, far, zoom]); };
          const t = p.tank; if (!t.sinking) t.invuln = 0; wait();
          const at = [p.tank.x, p.tank.y]; for (let i = 0; i < 300; i++) real(1 / 60);   // the camera settles
          p.tank.invuln = 0; p.tank.shield = 0; g.killTank(p.tank); wait();
          [p.tank.x, p.tank.y] = at; g.update = real; return out; })()""")
        print(f'river: until back, camera moved and zoomed at most: {cam}')
        assert cam[0][0] < 3 and cam[0][1] < 20 and cam[0][2] < 30, f'the camera flies off while a tank is under water: {cam}'
        assert 2 < cam[1][0] < 5 and cam[1][1] < 1 and cam[1][2] < 1, f'the camera flies off while a tank is blown up: {cam}'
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
                  document.querySelector('#modebanner').textContent, document.querySelectorAll('#modes [data-mode]').length]; })()"""
        seen = []
        await page.wait_for("!!document.querySelector('#modes .on')")
        seen.append(await page.eval(look))
        await page.wait_for("window.game.battle === 'play'")
        await page.eval("window.game.stopBattle()")   # bots start the battle at once, and the mode can't change during one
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
        assert r == [True, t0, 'coop', 10, True] and shut == [True, None], (r, t0, shut)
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
          // a gate missed: a warning 15 m past it, blown up 40 m past it, and back before that gate
          // (the others behind it, so it isn't brought up to them)
          put(b, cps[0] + 3, 1); put(c, cps[0] + 6, 1);
          const m0 = g.missed || 0, past = m => cps[3] + Math.round(m / t.step);
          put(a, past(15), 3); a.label = null; real(1 / 60); out.warn = [a.tank.alive, a.label && a.label.text];
          put(a, past(40), 3); real(1 / 60); out.blown = [a.tank.alive, (g.missed || 0) - m0];
          for (let k = 0; k < 40 && !a.tank.alive; k++) step(0.1);
          out.missed = [a.tank.alive, R.nearest(a.tank.x, a.tank.y) <= cps[3], a.race.next];
          return out; })()""")
        print('respawn:', r)
        assert r['warn'] == [True, 'NAZAJ NA VRATA!'] and r['blown'] == [False, 1] and r['missed'] == [True, True, 3], r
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
            r = await page.eval(BOT_LAP % k)
            lap, splashes, worst, name, length = r
            times.append(lap)
            print(f"race {k + 1:2d}: {length} m, bot lap {lap if lap is None else round(lap, 1)} s, "
                  f"{splashes} falls, clearance {worst:.2f} m · {name}")
            assert lap is not None and 30 <= lap <= 60, f'track {k + 1}: lap {lap}'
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

    if want('piran'):
        import subprocess as sp
        street = sp.run([sys.executable, os.path.join(ROOT, 'tools', 'street_test.py'), '--map', 'piran'], capture_output=True, text=True)
        print(street.stdout.strip())
        assert street.returncode == 0, 'Piran has streets too narrow for a tank'
        await piran(args, base, cdp_port)

    if want('facades'):
        await facades(args, base, cdp_port)

    if want('eight'):
        await eight(args, base, cdp_port)
    if want('beasts'):
        await beasts(args, base, cdp_port)
    if want('taunts'):
        await taunts(args, base, cdp_port)

    if want('mechanic'):
        await mechanic(args, base, cdp_port)
    if want('armoury'):
        await armoury(args, base, cdp_port)
    if want('fallen'):
        await fallen(args, base, cdp_port)
    if want('air'):
        await air(args, base, cdp_port)
    if want('achievements'):
        await achievements(args, base, cdp_port)
    if want('city'):
        await city(args, base, cdp_port)
    if want('zeliv'):
        await zeliv(args, base, cdp_port)
    if want('controls'):
        await controls(args, base, cdp_port)
    if want('snow'):
        await snow(args, base, cdp_port)

    if want('townwall'):
        await townwall(args, base, cdp_port)

    if want('coop'):
        await coop(args, base, cdp_port)

    if want('tracks'):
        await tracks(args, base, cdp_port)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--shots', help='directory for screenshots')
    ap.add_argument('--seconds', type=float, default=20)
    ap.add_argument('--only', choices=['eight', 'beasts', 'demo', 'keyboard', 'editor', 'river', 'help', 'respawn', 'races', 'destruction', 'shop', 'castle', 'coop',
                                       'tracks', 'piran', 'townwall', 'taunts', 'snow', 'facades', 'mechanic', 'armoury', 'fallen', 'air', 'achievements', 'controls', 'city', 'zeliv'],
                    help='run one section (keyboard includes the controller, races the ammo check, shop the weapons)')
    ap.add_argument('--gpu', action='store_true', help='draw on the real graphics card, where the software renderer is too slow')
    args = ap.parse_args()
    if args.shots:
        os.makedirs(args.shots, exist_ok=True)
    http_port, cdp_port = free_port(), free_port()
    srv = serve(http_port)
    profile = tempfile.mkdtemp(prefix='tank-test-')
    chrome = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox',
                               *(['--use-angle=gl-egl', '--ignore-gpu-blocklist'] if args.gpu else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
                               '--window-size=1280,720', '--mute-audio',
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
