import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import serve
from test_login_proxy import BufferedHandler


class StaticHandler(BufferedHandler):
    def __init__(self, request):
        self.directory = serve.ROOT
        super().__init__(request)


class StaticPreviewTest(unittest.TestCase):
    def response(self, path, method="GET", **headers):
        fields = "".join(f"{key.replace('_', '-')}: {value}\r\n" for key, value in headers.items())
        handler = StaticHandler(f"{method} {path} HTTP/1.1\r\n{fields}\r\n".encode())
        head, body = handler.wfile.getvalue().split(b"\r\n\r\n", 1)
        status, *lines = head.decode().split("\r\n")
        return int(status.split()[1]), dict(line.split(": ", 1) for line in lines), body

    def test_script_variants_and_head(self):
        with TemporaryDirectory() as tmp, patch("serve.ROOT", tmp):
            path = Path(tmp) / "index.js"
            original = b"const value = 1234;\n" * 1200
            path.write_bytes(original)
            code, headers, body = self.response("/index.js", Accept_Encoding="br, gzip")
            self.assertEqual((code, headers["Content-Encoding"], headers["Vary"]), (200, "gzip", "Accept-Encoding"))
            self.assertEqual(gzip.decompress(body), original)
            self.assertEqual(len(body), int(headers["Content-Length"]))
            code, plain, body = self.response("/index.js", Accept_Encoding="gzip;q=0, *;q=1")
            self.assertEqual((code, body), (200, original))
            self.assertEqual(plain["Vary"], "Accept-Encoding")
            self.assertNotIn("Content-Encoding", plain)
            self.assertNotEqual(plain["ETag"], headers["ETag"])
            code, head, body = self.response("/index.js", "HEAD", Accept_Encoding="gzip")
            self.assertEqual((code, head["Content-Length"], body), (200, headers["Content-Length"], b""))

    def test_manifest_revalidates_and_hash_objects_remain_immutable(self):
        with TemporaryDirectory() as tmp, patch("serve.CDN", tmp):
            root = Path(tmp)
            path = root / "manifest.web.json"
            path.write_bytes(b'{"key":"' + b"x" * 3000 + b'"}')
            code, headers, _ = self.response("/cdn/manifest.web.json", Accept_Encoding="gzip")
            self.assertEqual((code, headers["Cache-Control"]), (200, "no-cache"))
            code, cached, body = self.response("/cdn/manifest.web.json", Accept_Encoding="gzip", If_None_Match=headers["ETag"])
            self.assertEqual((code, body, cached["Access-Control-Allow-Origin"], cached["Vary"]), (304, b"", "*", "Accept-Encoding"))
            path.write_bytes(b'{"key":"' + b"y" * 3100 + b'"}')
            code, refreshed, body = self.response("/cdn/manifest.web.json", Accept_Encoding="gzip", If_None_Match=headers["ETag"])
            self.assertEqual((code, gzip.decompress(body)), (200, path.read_bytes()))
            self.assertNotEqual(refreshed["ETag"], headers["ETag"])
            asset = root / "f/a/example.webp"
            asset.parent.mkdir(parents=True)
            asset.write_bytes(b"RIFF" + b"x" * 1400)
            code, immutable, body = self.response("/cdn/f/a/example.webp", Accept_Encoding="gzip")
            self.assertEqual((code, body), (200, asset.read_bytes()))
            self.assertIn("immutable", immutable["Cache-Control"])
            self.assertNotIn("Content-Encoding", immutable)
