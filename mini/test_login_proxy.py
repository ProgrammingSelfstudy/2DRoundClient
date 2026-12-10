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
            with self.subTest(endpoint=endpoint), patch("login_proxy.LOCAL_LOGIN_OPENER.open") as upstream:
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
        with patch("login_proxy.LOCAL_LOGIN_OPENER.open") as upstream:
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
        with patch("login_proxy.LOCAL_LOGIN_OPENER.open") as upstream:
            handler = BufferedHandler(b"POST /loginapi/api/serverlist HTTP/1.1\r\n\r\n")
            upstream.assert_not_called()
            self.assertIn(b" 404 ", handler.wfile.getvalue().split(b"\r\n", 1)[0])

    def test_order_page_status_and_raw_proof_are_proxied_without_caching_or_logging_order_number(self):
        proof = b"\x89PNG\r\n\x1a\n" + b"x" * (9 << 10)
        for method, path in [("GET", "/loginapi/pay/order"), ("GET", "/pay/status"), ("POST", "/pay/proof")]:
            with self.subTest(path=path), patch("login_proxy.LOCAL_LOGIN_OPENER.open") as upstream:
                upstream.return_value.__enter__.return_value = SimpleNamespace(code=200, read=lambda: b"reply", headers={})
                body = proof if method == "POST" else b""
                request = f"{method} {path}/Order_1 HTTP/1.1\r\nAuthorization: PaymentProof sample\r\nContent-Type: image/png\r\nContent-Length: {len(body)}\r\n\r\n".encode()
                handler = BufferedHandler(request + body)
                outgoing = upstream.call_args.args[0]
                self.assertEqual(outgoing.full_url, f"http://127.0.0.1:8081{path.removeprefix('/loginapi')}/Order_1")
                self.assertEqual(outgoing.method, method)
                self.assertEqual(outgoing.data, body or None)
                self.assertIn(b"Cache-Control: no-store\r\n", handler.wfile.getvalue())
                self.assertIn(b"Referrer-Policy: no-referrer\r\n", handler.wfile.getvalue())
                self.assertEqual(outgoing.get_header("Authorization"), "PaymentProof sample" if method == "POST" else None)
                self.assertNotIn("Authorization", outgoing.headers)
                self.assertNotIn("sample", " ".join(handler.logs))
                self.assertNotIn("Order_1", " ".join(handler.logs))

    def test_reopening_and_private_checkout_forward_only_the_required_upstream_headers(self):
        routes = [("POST", "/loginapi/pay/reopen", "Authorization", "Bearer fixture", "order_no=P1"),
                  ("POST", "/pay/order/P1", "", "", "access=fixture"),
                  ("GET", "/pay/status/P1", "X-Order-Access", "fixture", "")]
        for method, path, name, value, body in routes:
            with self.subTest(path=path), patch("login_proxy.LOCAL_LOGIN_OPENER.open") as upstream:
                upstream.return_value.__enter__.return_value = SimpleNamespace(code=200, read=lambda: b"ok",
                    headers={"Content-Security-Policy": "frame-ancestors 'none'", "Referrer-Policy": "no-referrer"})
                field = f"{name}: {value}\r\n" if name else ""
                wire = f"{method} {path} HTTP/1.1\r\n{field}Content-Length: {len(body)}\r\n\r\n{body}"
                handler = BufferedHandler(wire.encode())
                request = upstream.call_args.args[0]
                self.assertEqual(request.data, body.encode() if method == "POST" else None)
                if name:
                    self.assertEqual(request.unredirected_hdrs[name.capitalize()], value)
                self.assertIn(b"Referrer-Policy: no-referrer", handler.wfile.getvalue())
                self.assertNotIn("fixture", " ".join(handler.logs))


    def test_payment_start_wrong_methods_and_oversize_proofs_are_not_forwarded(self):
        with patch("login_proxy.LOCAL_LOGIN_OPENER.open") as upstream:
            for line, status in [
                ("GET /loginapi/pay/start?account=a", 404), ("POST /pay/start", 404),
                ("GET /pay/proof/Order_1", 405), ("POST /pay/status/Order_1", 405),
                ("POST /pay/proof/Order_1", 413),
            ]:
                handler = BufferedHandler(f"{line} HTTP/1.1\r\nContent-Length: {(2 << 20) + 1}\r\n\r\n".encode())
                self.assertIn(f" {status} ".encode(), handler.wfile.getvalue().split(b"\r\n", 1)[0])
            upstream.assert_not_called()


if __name__ == "__main__":
    unittest.main()
