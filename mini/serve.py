#!/usr/bin/env python3
"""Serve the Creator web build, proxying /loginapi/* and the manual order pages to login HTTP.

Also serves /cdn/* from a release folder (2DRoundAssets/build/<version>), the stand-in for the real CDN: files named by content hash are
immutable, so they get a long cache lifetime; the manifest does not.

  python3 mini/serve.py <host> <port> [login-base] [cdn-root]     (login-base defaults to http://127.0.0.1:8081)
"""
import http.server
import ipaddress
import json
import mimetypes
import os
import sys
import shutil
import tempfile
from urllib.parse import urlsplit
from login_proxy import is_account_post, is_pay_request, logged_path, login_response

LOGIN = "http://127.0.0.1:8081"
CDN = None
TUNE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../pipeline/skill_tune.json")  # the hand corrections of skill playing, saved by ?skilltune=
TUNE_MAX = 1 << 20
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "build/web-mobile")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_request(self, code="-", size="-"):
        self.log_message("%s %s %s %s", self.command, logged_path(getattr(self, "path", "")), code, size)

    def cdn(self):
        rel = self.path[len("/cdn/"):].split("?")[0]
        root = os.path.realpath(CDN) if CDN else ""
        full = os.path.realpath(os.path.join(root, rel))
        if not root or not full.startswith(root + os.sep):
            return self.send_error(404)
        try:
            source = open(full, "rb")
        except OSError:
            return self.send_error(404)
        with source:
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(os.fstat(source.fileno()).st_size))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, max-age=31536000, immutable" if rel.startswith("f/") else "no-cache")
            self.end_headers()
            shutil.copyfileobj(source, self.wfile, 64 * 1024)

    def end_headers(self):
        # The build's own files (index.js, the game bundle) keep the same names between builds, so without this a browser decides by itself
        # how long its copy is good for and keeps running an old build. no-cache means: ask every time, 304 when nothing changed.
        # /cdn/f/ files have their own header (named by content hash, immutable) and are left alone.
        if not self.path.startswith("/cdn/") and not any(h.lower() == "cache-control" for h, _ in self._headers_buffer_pairs()):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _headers_buffer_pairs(self):
        out = []
        for line in getattr(self, "_headers_buffer", []):
            k, _, v = line.decode("latin-1").partition(":")
            out.append((k.strip(), v.strip()))
        return out

    def tune_get(self):
        try:
            body = open(TUNE, "rb").read()
        except FileNotFoundError:
            body = b'{"anim":{},"move":{},"fx":{}}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if is_account_post(self.path) or is_pay_request(self.path):
            return login_response(self, LOGIN)
        if self.path.split("?")[0] != "/tune/skill_tune.json":
            return self.send_error(404)
        try:
            host = self.headers.get("Host", "")
            hostname = urlsplit("//" + host).hostname
            local_host = hostname == "localhost" or ipaddress.ip_address(hostname).is_loopback
            origin = self.headers.get("Origin")
            allowed = local_host and ipaddress.ip_address(self.client_address[0]).is_loopback
            allowed = allowed and (not origin or origin == "http://" + host)
        except ValueError:
            allowed = False
        if not allowed or self.headers.get("Sec-Fetch-Site") == "cross-site":
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json":
            return self.send_error(415)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > TUNE_MAX:
                raise ValueError("size")
            data = json.loads(self.rfile.read(n))
            if not isinstance(data, dict) or set(data) - {"anim", "move", "fx"} or not all(isinstance(v, dict) for v in data.values()):
                raise ValueError("shape")
        except ValueError:
            return self.send_error(400)
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=os.path.dirname(TUNE), delete=False) as output:
            tmp = output.name
            try:
                json.dump({k: data.get(k, {}) for k in ("anim", "move", "fx")}, output, ensure_ascii=False, indent=1, sort_keys=True)
                output.write("\n")
                output.flush()
                os.replace(tmp, TUNE)
            finally:
                if os.path.exists(tmp):
                    os.unlink(tmp)
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path.split("?")[0] == "/tune/skill_tune.json":
            return self.tune_get()
        if self.path.split("?")[0] == "/heroes":  # the hero picker for the skill preview pages; lives beside serve.py so a Creator build does not wipe it
            body = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "heroes.html"), "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith("/cdn/"):
            return self.cdn()
        if self.path.startswith("/loginapi/") or is_pay_request(self.path):
            return login_response(self, LOGIN)
        super().do_GET()


if __name__ == "__main__":
    host, port = sys.argv[1], int(sys.argv[2])
    LOGIN = sys.argv[3].rstrip("/") if len(sys.argv) > 3 else LOGIN
    CDN = os.path.abspath(sys.argv[4]) if len(sys.argv) > 4 else CDN
    http.server.ThreadingHTTPServer((host, port), Handler).serve_forever()
