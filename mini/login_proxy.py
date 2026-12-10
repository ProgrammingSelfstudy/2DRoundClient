"""Forward the development login API and payment pages without logging credentials or order numbers."""

import re
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener, urlopen

PREFIX = "/loginapi"
ACCOUNT_SUFFIXES = ("/userlogin/userLogins2", "/userlogin/userLogins", "/userlogin/userRegs")
MAX_ACCOUNT_FORM = 8 << 10
MAX_PAY_PROOF = 2 << 20
PAY_PATH = re.compile(r"/pay/(order|status|proof)/[A-Za-z0-9_-]{1,96}")
LOCAL_LOGIN_OPENER = build_opener(ProxyHandler({}))


def request_path(target):
    return target.partition("?")[0]


def is_account_post(target):
    path = request_path(target)
    return path.startswith(PREFIX + "/") and path.endswith(ACCOUNT_SUFFIXES)


def is_pay_request(target):
    path = request_path(target).removeprefix(PREFIX)
    return path == "/pay" or path.startswith("/pay/")


def logged_path(target):
    path = request_path(target)
    if is_pay_request(path):
        return "/pay/[redacted]"
    return path


def login_response(handler, base):
    auth = request_path(handler.path).endswith(ACCOUNT_SUFFIXES + ("/userlogin/yxmmdasba",))
    payment = is_pay_request(handler.path)
    target = request_path(handler.path).removeprefix(PREFIX) if payment else handler.path[len(PREFIX):]
    if payment:
        route = PAY_PATH.fullmatch(target)
        if not route:
            return handler.send_error(404)
        if handler.command != ("POST" if route.group(1) == "proof" else "GET"):
            return handler.send_error(405)

    def reply(status, body, headers):
        handler.send_response(status)
        handler.send_header("Content-Type", headers.get("Content-Type", "text/plain; charset=utf-8"))
        handler.send_header("Content-Length", str(len(body)))
        cache = "no-store" if auth or payment else headers.get("Cache-Control")
        if cache:
            handler.send_header("Cache-Control", cache)
        if payment:
            handler.send_header("Referrer-Policy", "no-referrer")
        if headers.get("Allow"):
            handler.send_header("Allow", headers["Allow"])
        handler.end_headers()
        handler.wfile.write(body)

    form = None
    headers = {}
    if handler.command == "POST":
        try:
            length = int(handler.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        limit = MAX_PAY_PROOF if payment else MAX_ACCOUNT_FORM
        if not 0 <= length <= limit:
            return reply(413 if length > limit else 400, b"invalid request body length", {})
        form = handler.rfile.read(length)
        if len(form) != length:
            return reply(400, b"incomplete request body", {})
        content_type = handler.headers.get("Content-Type")
        if content_type:
            headers["Content-Type"] = content_type

    req = Request(base + target, data=form, headers=headers, method=handler.command)
    if payment and route.group(1) == "proof" and handler.headers.get("Authorization"):
        req.add_unredirected_header("Authorization", handler.headers["Authorization"])
    hostname = urlsplit(base).hostname
    open_upstream = LOCAL_LOGIN_OPENER.open if hostname in ("127.0.0.1", "::1", "localhost") else urlopen
    try:
        try:
            response = open_upstream(req, timeout=8)
        except HTTPError as error:
            response = error
        with response as upstream:
            status, body, headers = upstream.code, upstream.read(), upstream.headers
    except (OSError, HTTPException, ValueError):
        return reply(502, b"login service unavailable", {})
    reply(status, body, headers)
