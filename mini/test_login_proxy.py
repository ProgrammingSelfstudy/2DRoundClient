import io
import unittest
from email.message import Message
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError

from serve import Handler


class BufferedHandler(Handler):
    def __init__(self, request):
        self.rfile = io.BytesIO(request)
        self.wfile = io.BytesIO()
        self.logs = []
        self.handle_one_request()

    def log_message(self, fmt, *args):
        self.logs.append(fmt % args)


class LoginProxyTest(unittest.TestCase):
    def test_h5_forms_and_upstream_errors(self):
        form = b"client=h5&username=player&password=p%2B%26"
        headers = Message()
        headers["Content-Type"] = "text/plain; charset=utf-8"
        for endpoint in ("userLogins2", "userRegs"):
            with self.subTest(endpoint=endpoint), patch("login_proxy.urlopen") as upstream:
                upstream.side_effect = HTTPError("unused", 400, "Bad Request", headers, io.BytesIO(b"invalid form"))
                handler = BufferedHandler(
                    f"POST /loginapi/index.php/userlogin/{endpoint} HTTP/1.1\r\n"
                    f"Content-Type: application/x-www-form-urlencoded\r\nContent-Length: {len(form)}\r\n\r\n".encode() + form
                )
                outgoing = upstream.call_args.args[0]
                self.assertEqual(outgoing.full_url, f"http://127.0.0.1:8081/index.php/userlogin/{endpoint}")
                self.assertEqual(outgoing.method, "POST")
                self.assertEqual(outgoing.data, form)
                self.assertEqual(outgoing.get_header("Content-type"), "application/x-www-form-urlencoded")
                raw = handler.wfile.getvalue()
                self.assertIn(b" 400 ", raw.split(b"\r\n", 1)[0])
                self.assertIn(b"Cache-Control: no-store\r\n", raw)
                self.assertTrue(raw.endswith(b"invalid form"))

    def test_legacy_query_is_forwarded_without_logging_it(self):
        query = "?username=player&password=nativepass"
        with patch("login_proxy.urlopen") as upstream:
            upstream.return_value.__enter__.return_value = SimpleNamespace(
                code=200, read=lambda: b'{"ok":true}', headers={"Content-Type": "application/json"},
            )
            handler = BufferedHandler(f"GET /loginapi/index.php/userlogin/userLogins2{query} HTTP/1.1\r\n\r\n".encode())
            request = upstream.call_args.args[0]
            self.assertEqual(request.method, "GET")
            self.assertTrue(request.full_url.endswith(query))
            self.assertIn(b"Cache-Control: no-store\r\n", handler.wfile.getvalue())
            self.assertIn("GET /loginapi/index.php/userlogin/userLogins2 200 -", handler.logs)
            self.assertNotIn("nativepass", " ".join(handler.logs))

    def test_unrelated_post_is_not_forwarded(self):
        with patch("login_proxy.urlopen") as upstream:
            handler = BufferedHandler(b"POST /loginapi/api/serverlist HTTP/1.1\r\n\r\n")
            upstream.assert_not_called()
            self.assertIn(b" 404 ", handler.wfile.getvalue().split(b"\r\n", 1)[0])


if __name__ == "__main__":
    unittest.main()
