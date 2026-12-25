#!/usr/bin/env python3
"""V4's music under Safari's rule (sound may start only from a key press or touch) and a slow server. Needs playwright.

    python3 tools/music_test.py [--webkit] [--old]      prints OK; --old only reports, for comparing
"""
import functools
import http.server
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
site = tempfile.mkdtemp()
os.makedirs(site + '/tromostovje')
os.makedirs(site + '/tank-arena/music')
os.symlink(ROOT, site + '/tromostovje/v4')
for k, name in enumerate(('Prva', 'Druga', 'Tretja')):       # songs of 12 s
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', f'sine=frequency={300 + 90 * k}:duration=12', '-b:a', '64k', f'{site}/tank-arena/music/{name}.mp3'], check=True)
SLOW = {'list': 0.0}


class Server(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path == '/tank-arena/music/':
            time.sleep(SLOW['list'])
        super().do_GET()


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Server, directory=site))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/tromostovje/v4/?map=3'
RULE = """(() => { let until = 0; const blessed = new WeakSet(), play = HTMLMediaElement.prototype.play;
  for (const n of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(n, () => { until = performance.now() + 1000; }, true);
  HTMLMediaElement.prototype.play = function () { if (performance.now() < until) blessed.add(this);
    window.player = this; return blessed.has(this) ? play.call(this) : Promise.reject(new DOMException('no gesture', 'NotAllowedError')); }; })()"""
STATE = "() => ({ info: tankMusicInfo(), at: window.player ? player.currentTime : -1, paused: window.player ? player.paused : true })"
bad = []


def check(what, ok, more=''):
    print('ok ' if ok else 'BAD', what, more)
    if not ok:
        bad.append(what)


with sync_playwright() as p:
    b = p.webkit.launch() if '--webkit' in sys.argv else p.chromium.launch(
        executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])

    def start(slow):
        SLOW['list'] = slow
        page = b.new_page(viewport={'width': 900, 'height': 560})
        page.add_init_script(RULE)
        page.goto(URL)
        page.wait_for_function('window.game && window.game.last', timeout=90000)
        return page

    def plays(page):
        one = page.evaluate(STATE)
        page.wait_for_timeout(1500)
        two = page.evaluate(STATE)
        return not two['paused'] and two['at'] != one['at'], two['info']

    # one press while the songs are still being looked for, then only a controller
    page = start(3)
    page.keyboard.press('Space')
    page.wait_for_timeout(7000)
    check('one early press is enough', *plays(page))
    page.close()
    # a press only long after everything was ready
    page = start(0)
    page.wait_for_timeout(16000)
    page.keyboard.press('Space')
    page.wait_for_timeout(1500)
    check('a late press starts it', *plays(page))
    # destroyed and back, thirty times: the same song goes on from where it was; the engine may change too
    page.evaluate("['kb1', 'kb2'].forEach(k => { if (!game.players.some(p => p.padId === k)) game.join(k); })")
    r = page.evaluate("""async () => { const out = []; let song = tankMusicInfo(), last = player.currentTime, breaks = 0, songs = 1;
      for (let k = 0; k < 30; k++) { const p = game.players[k % 2]; if (p.tank?.alive) game.killTank(p.tank, game.players[(k + 1) % 2].tank); p.respawn = 0.05;
        await new Promise(r => setTimeout(r, 400));
        const now = tankMusicInfo(); if (now !== song) { songs++; song = now; } else if (player.currentTime < last) breaks++; if (player.paused) breaks++; last = player.currentTime; }
      return { breaks, songs, song }; }""")
    check('thirty respawns', r['breaks'] == 0 and r['songs'] <= 3, r)
    check('still playing', *plays(page))
    # from song to song
    seen = set()
    for _ in range(17):
        seen.add(page.evaluate('tankMusicInfo()').split(' ')[0])
        page.wait_for_timeout(2000)
    check('the next songs follow', len(seen - {'...'}) >= 3, seen)
    # something pauses it (a call, Siri, headphones): it comes back without a touch
    page.evaluate('player.pause()')
    page.wait_for_timeout(5000)
    check('comes back after a pause', *plays(page))
    # another game's tab took the music; back here with a controller only
    page.evaluate("new BroadcastChannel('tank-arena-music').postMessage('mine')")
    page.wait_for_timeout(500)
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_timeout(4000)
    check('comes back from another tab', *plays(page))
    b.close()
shutil.rmtree(site, ignore_errors=True)
print('OK' if not bad else 'FAILED: ' + ', '.join(bad))
sys.exit(1 if bad and '--old' not in sys.argv else 0)
