#!/usr/bin/env python3
"""Dev server: serves this folder at /lofi/ (the same path as on nikhilbhima.com), with caching off.
Usage: python3 scripts/serve.py [port] [host]"""
import http.server, os, sys, functools

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4321
HOST = sys.argv[2] if len(sys.argv) > 2 else '127.0.0.1'

class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        p = path.split('?', 1)[0].split('#', 1)[0]
        if p == '/lofi':
            p = '/lofi/'
        if p.startswith('/lofi/'):
            p = p[len('/lofi'):]
        else:
            return os.path.join(ROOT, '__nothing_here__')
        return super().translate_path(p)
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *a):
        pass

http.server.ThreadingHTTPServer.allow_reuse_address = True
http.server.ThreadingHTTPServer.request_queue_size = 256   # the default backlog of 5 resets parallel module loads
http.server.ThreadingHTTPServer.daemon_threads = True
srv = http.server.ThreadingHTTPServer((HOST, PORT), functools.partial(Handler, directory=ROOT))
print(f'serving {ROOT} at http://{HOST}:{PORT}/lofi/', flush=True)
srv.serve_forever()
