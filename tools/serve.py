# Local dev server that never lets the browser cache files, so edits to the
# ES modules in src/ show up on a plain reload.
#   python3 tools/serve.py          -> http://localhost:8090
#
# It also takes POST /save-poses from tools/grab-studio.html ("Save to
# game"): a JSON object {poseName: {key: value, ...}, ...} whose values get
# written into the POSES table in src/rider.js. Only pages served from this
# server may save (Origin check + JSON body, so other sites can't).
import http.server
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
RIDER = os.path.join(ROOT, 'src', 'rider.js')
NAME = re.compile(r'^[A-Za-z]\w{0,40}$')


def fmt(v):
    """A number or list of numbers, written the way rider.js writes them."""
    num = lambda x: '%g' % round(float(x), 3)
    if isinstance(v, list):
        return '[' + ', '.join(num(x) for x in v) + ']'
    return num(v)


def valid_value(v):
    ok = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool) and abs(x) < 100
    return ok(v) or (isinstance(v, list) and 0 < len(v) <= 4 and all(ok(x) for x in v))


def save_poses(changes):
    """Write changes into the POSES table. Returns {pose: [keys written]}."""
    src = open(RIDER, encoding='utf-8').read()
    table = src.index('export const POSES = {')
    written = {}
    for pose, keys in changes.items():
        if not NAME.match(pose) or not isinstance(keys, dict):
            raise ValueError(f'bad pose {pose!r}')
        head = f'\n    {pose}: {{'
        start = src.find(head, table)
        if start < 0:
            raise ValueError(f'no pose {pose!r} in rider.js')
        end = src.index('\n    },', start)
        block = src[start:end]
        done = []
        for key, value in keys.items():
            if not NAME.match(key) or not valid_value(value):
                raise ValueError(f'bad value for {pose}.{key}')
            pat = re.compile(r'(?<![\w.])' + key + r': (\[[^\]]*\]|-?[\d.]+(?:e-?\d+)?)')
            if pat.search(block):
                block = pat.sub(lambda m: f'{key}: {fmt(value)}', block, count=1)
            else:
                # Not written out in this pose yet (a default, or from a
                # spread like ...INDY_GRIP): add it last so it wins.
                block = block.rstrip(',') + f',\n        {key}: {fmt(value)},'
            done.append(key)
        src = src[:start] + block + src[end:]
        written[pose] = done
    open(RIDER, 'w', encoding='utf-8').write(src)
    return written


class NoCache(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != '/save-poses':
            return self.reply(404, {'error': 'not found'})
        origin = self.headers.get('Origin', '')
        if origin not in (f'http://127.0.0.1:{PORT}', f'http://localhost:{PORT}'):
            return self.reply(403, {'error': 'saving only from this server'})
        if not self.headers.get('Content-Type', '').startswith('application/json'):
            return self.reply(415, {'error': 'send JSON'})
        try:
            n = int(self.headers.get('Content-Length', 0))
            changes = json.loads(self.rfile.read(min(n, 200_000)))
            if not isinstance(changes, dict) or not changes:
                raise ValueError('nothing to save')
            self.reply(200, {'saved': save_poses(changes)})
        except (ValueError, KeyError) as e:
            self.reply(400, {'error': str(e)})

    def log_message(self, *args):
        pass


print(f'Serving {ROOT} at http://localhost:{PORT}')
http.server.ThreadingHTTPServer(('127.0.0.1', PORT), NoCache).serve_forever()
