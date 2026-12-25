#!/usr/bin/env python3
"""Local web server for the game, with saving for the in-game editor.

Serves the project folder and adds:
    GET  /api/ping          -> {"ok": true}; the game shows the editor only when this answers
    POST /api/corrections   -> writes the JSON body to data/corrections.json (atomically)
    GET, POST /api/bank     -> data/bank.json: the players' coins, items and tank parts (src/bank.js)
    POST /api/tracks        -> writes the JSON body to data/custom_tracks.json (the track editor's changes)

Both take ?map=NAME (default ljubljana): another map's files are in its folder, data/piran/.

It listens on 127.0.0.1 only, since it writes files.

    python3 tools/server.py [--port 8000] [--corrections PATH] [--tracks PATH]
"""
import argparse
import functools
import http.server
import json
import os
import urllib.parse

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MAX_BODY = 5 * 2 ** 20
MAPS = {'ljubljana': '', 'piran': 'piran'}   # ?map=: the folder under data/ (src/maps.js)


class Handler(http.server.SimpleHTTPRequestHandler):
    corrections = os.path.join(ROOT, 'data', 'corrections.json')
    tracks = os.path.join(ROOT, 'data', 'custom_tracks.json')
    bank = os.path.join(ROOT, 'data', 'bank.json')
    quiet = False

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')   # edits to the code show up on reload
        super().end_headers()

    def log_message(self, *a):
        if not self.quiet:
            super().log_message(*a)

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/api/ping':
            return self.reply(200, {'ok': True})
        if self.path == '/api/bank':
            try:
                with open(self.bank) as f:
                    return self.reply(200, json.load(f))
            except (OSError, ValueError):
                return self.reply(200, {})
        return super().do_GET()

    def do_POST(self):
        path, _, query = self.path.partition('?')
        folder = MAPS.get(urllib.parse.parse_qs(query).get('map', ['ljubljana'])[0])
        if path not in ('/api/corrections', '/api/tracks', '/api/bank') or folder is None:
            return self.reply(404, {'error': 'not found'})
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > MAX_BODY:
            return self.reply(400, {'error': 'bad length'})
        try:
            data = json.loads(self.rfile.read(length))
            assert isinstance(data, dict)
            if path == '/api/tracks':
                assert isinstance(data.get('tracks', {}), dict)
            elif path == '/api/bank':
                assert isinstance(data.get('people'), dict)
            else:
                assert isinstance(data.get('areas', []), list) and isinstance(data.get('heights', {}), dict)
        except (ValueError, AssertionError):
            return self.reply(400, {'error': 'bad json'})
        target = self.tracks if path == '/api/tracks' else self.corrections
        if path == '/api/bank':   # the same on every map
            target, folder = self.bank, ''
        if folder:   # another map's file of the same name, in its own folder next to Ljubljana's
            target = os.path.join(os.path.dirname(target), folder, os.path.basename(target))
            os.makedirs(os.path.dirname(target), exist_ok=True)
        tmp = target + '.tmp'
        with open(tmp, 'w') as f:
            json.dump(data, f, indent=1, ensure_ascii=False)
        os.replace(tmp, target)
        return self.reply(200, {'ok': True})


def make_server(port, corrections=None, quiet=False, tracks=None, bank=None):
    extra = {**({'corrections': corrections} if corrections else {}), **({'tracks': tracks} if tracks else {}),
             **({'bank': bank} if bank else {})}
    cls = type('H', (Handler,), {'quiet': quiet, **extra})
    handler = functools.partial(cls, directory=ROOT)
    return http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--corrections', help='where to save editor corrections (default data/corrections.json)')
    ap.add_argument('--tracks', help="where to save the track editor's changes (default data/custom_tracks.json)")
    args = ap.parse_args()
    srv = make_server(args.port, args.corrections, tracks=args.tracks)
    print(f'Igra: http://localhost:{args.port}  (urejevalnik: F2)')
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
