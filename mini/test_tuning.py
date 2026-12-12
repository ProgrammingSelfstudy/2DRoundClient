import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import serve
from test_login_proxy import BufferedHandler


class PreviewHandler(BufferedHandler):
    server = SimpleNamespace(server_port=8767)
    client_address = ("127.0.0.1", 12345)


class TuningAccess(unittest.TestCase):
    def test_only_an_enabled_local_editor_can_save(self):
        origin = "http://127.0.0.1:8767"
        body = b'{"fx":{"100":"normal"}}'

        def save(headers):
            request = ("POST /tune/skill_tune.json HTTP/1.1\r\nHost: 127.0.0.1:8767\r\n"
                       f"Content-Type: application/json\r\nContent-Length: {len(body)}\r\n{headers}\r\n\r\n")
            return PreviewHandler(request.encode() + body).wfile.getvalue()
        with tempfile.TemporaryDirectory() as directory, patch.object(serve, "TUNE", str(Path(directory) / "tune.json")):
            auth = "Authorization: Bearer testing\r\n"
            with patch.object(serve, "TUNE_TOKEN", None):
                self.assertIn(b"403", save(auth + "Origin: " + origin))
            with patch.object(serve, "TUNE_TOKEN", "testing"):
                self.assertIn(b"403", save("Origin: " + origin))
                self.assertIn(b"403", save(auth + "Origin: https://other.test"))
                self.assertIn(b"403", save(auth + "Sec-Fetch-Site: cross-site\r\nOrigin: " + origin))
                with patch.object(PreviewHandler, "client_address", ("192.168.1.40", 12345)):
                    self.assertIn(b"403", save(auth + "Origin: " + origin))
                self.assertFalse(Path(serve.TUNE).exists())
                self.assertIn(b"204", save(auth + "Origin: " + origin))
                self.assertEqual(json.loads(Path(serve.TUNE).read_bytes())["fx"], {"100": "normal"})


class PreviewCDN(unittest.TestCase):
    def test_revalidates_manifests_and_keeps_the_content_cache(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(serve, "CDN", directory):
            root = Path(directory)
            (root / "manifest.web.json").write_bytes(b'{"files":{}}')
            (root / "f").mkdir()
            (root / "f/resource.js").write_bytes(b"ok")
            asset = PreviewHandler(b"GET /cdn/manifest.web.json HTTP/1.1\r\nHost: localhost\r\n\r\n").wfile.getvalue()
            self.assertIn(b"Cache-Control: no-cache", asset)
            tag = next(line.removeprefix(b"ETag: ") for line in asset.split(b"\r\n") if line.startswith(b"ETag: "))
            conditional = PreviewHandler(b"GET /cdn/manifest.web.json HTTP/1.1\r\nHost: localhost\r\nIf-None-Match: W/" + tag + b"\r\n\r\n").wfile.getvalue()
            self.assertIn(b"304 Not Modified", conditional)
            self.assertEqual(conditional.partition(b"\r\n\r\n")[2], b"")
            immutable = PreviewHandler(b"GET /cdn/f/resource.js HTTP/1.1\r\nHost: localhost\r\n\r\n").wfile.getvalue()
            self.assertIn(b"Cache-Control: public, max-age=31536000, immutable", immutable)


if __name__ == "__main__":
    unittest.main()
