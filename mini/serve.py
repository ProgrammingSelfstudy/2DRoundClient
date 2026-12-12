#!/usr/bin/env python3
"""Serve the Creator web build, proxying /loginapi/* and the manual order pages to login HTTP.

Also serves /cdn/* from a release folder (2DRoundAssets/build/<version>), the stand-in for the real CDN: files named by content hash are
immutable, so they get a long cache lifetime; the manifest does not.

  python3 mini/serve.py <host> <port> [login-base] [cdn-root]     (login-base defaults to http://127.0.0.1:8081)
"""
import argparse
import hmac
import http.server
import ipaddress
import json
import mimetypes
import os
import secrets
import shutil
import tempfile
from urllib.parse import urlsplit
from login_proxy import is_account_post, is_pay_request, logged_path, login_response

LOGIN = "http://127.0.0.1:8081"
CDN = None
TUNE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../pipeline/skill_tune.json")  # the hand corrections of skill playing, saved by ?skilltune=
TUNE_TOKEN = None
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
            asset = open(full, "rb")
        except OSError:
            return self.send_error(404)
        with asset:
            stat = os.fstat(asset.fileno())
            etag = f'"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
            tags = self.headers.get("If-None-Match", "").split(",")
            cached = any(tag.strip().removeprefix("W/") in {etag, "*"} for tag in tags)
            self.send_response(304 if cached else 200)
            self.send_header("ETag", etag)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, max-age=31536000, immutable" if rel.startswith("f/") else "no-cache")
            if not cached:
                self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
                self.send_header("Content-Length", str(stat.st_size))
            self.end_headers()
            if not cached:
                shutil.copyfileobj(asset, self.wfile, 64 * 1024)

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
        if not TUNE_TOKEN:
            return self.send_error(403, "Start the local server with --enable-tuning to save edits")
        try:
            origin = urlsplit(self.headers.get("Origin", ""))
            local_origin = (origin.scheme == "http" and origin.netloc == self.headers.get("Host", "") and
                            origin.hostname in {"localhost", "127.0.0.1", "::1"} and
                            (origin.port or 80) == self.server.server_port and
                            ipaddress.ip_address(self.client_address[0]).is_loopback)
        except ValueError:
            local_origin = False
        allowed = local_origin and self.headers.get("Sec-Fetch-Site") != "cross-site"
        if not allowed or not hmac.compare_digest(self.headers.get("Authorization", "").encode(), ("Bearer " + TUNE_TOKEN).encode()):
            return self.send_error(403, "Local tuning authorization required")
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
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=os.path.dirname(TUNE), delete=False) as tmp:
            try:
                json.dump({k: data.get(k, {}) for k in ("anim", "move", "fx")}, tmp, ensure_ascii=False, indent=1, sort_keys=True)
                tmp.write("\n")
                tmp.close()
                os.replace(tmp.name, TUNE)
            finally:
                if os.path.exists(tmp.name):
                    os.unlink(tmp.name)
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("port", type=int)
    parser.add_argument("login", nargs="?", default=LOGIN)
    parser.add_argument("cdn", nargs="?")
    parser.add_argument("--enable-tuning", action="store_true", help="enable authorized tuning writes on loopback")
    args = parser.parse_args()
    if args.enable_tuning:
        if args.host not in {"localhost", "127.0.0.1"}:
            parser.error("--enable-tuning requires a loopback listener")
        TUNE_TOKEN = secrets.token_urlsafe(32)
        print("Local skill tuning token:", TUNE_TOKEN, flush=True)
    LOGIN = args.login.rstrip("/")
    CDN = os.path.abspath(args.cdn) if args.cdn else None
    http.server.ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()
