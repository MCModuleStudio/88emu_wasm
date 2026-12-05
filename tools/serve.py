"""Serves the built page (build-web/site by default) on localhost, with the MIME types module scripts and WebAssembly
need whatever the system registry says, and without caching, so a rebuild shows on reload.

    python tools/serve.py [--root build-web/site] [--port 8670] [--host 127.0.0.1]

Web MIDI and AudioWorklet need a secure context: localhost is one, a LAN address is not.
"""
import argparse, functools, http.server, os

TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png",
         ".json": "application/json"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def guess_type(self, path):
        return TYPES.get(os.path.splitext(path)[1].lower(), "application/octet-stream")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.join(here, "..", "build-web", "site"))
    ap.add_argument("--port", type=int, default=8670)
    ap.add_argument("--host", default="127.0.0.1")
    a = ap.parse_args()
    server = http.server.ThreadingHTTPServer((a.host, a.port), functools.partial(Handler, directory=os.path.abspath(a.root)))
    print(f"http://{a.host}:{a.port}/  ({os.path.abspath(a.root)})")
    server.serve_forever()


main()
