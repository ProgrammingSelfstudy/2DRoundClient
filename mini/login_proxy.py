"""Forward the development login API without logging query strings."""

from http.client import HTTPException
from urllib.error import HTTPError
from urllib.request import Request, urlopen

PREFIX = "/loginapi"
ACCOUNT_SUFFIXES = ("/userlogin/userLogins2", "/userlogin/userLogins", "/userlogin/userRegs")
MAX_ACCOUNT_FORM = 8 << 10


def request_path(target):
    return target.partition("?")[0]


def is_account_post(target):
    path = request_path(target)
    return path.startswith(PREFIX + "/") and path.endswith(ACCOUNT_SUFFIXES)


def login_response(handler, base):
    auth = request_path(handler.path).endswith(ACCOUNT_SUFFIXES + ("/userlogin/yxmmdasba",))

    def reply(status, body, headers):
        handler.send_response(status)
        handler.send_header("Content-Type", headers.get("Content-Type", "text/plain; charset=utf-8"))
        handler.send_header("Content-Length", str(len(body)))
        cache = "no-store" if auth else headers.get("Cache-Control")
        if cache:
            handler.send_header("Cache-Control", cache)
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
        if not 0 <= length <= MAX_ACCOUNT_FORM:
            return reply(413 if length > MAX_ACCOUNT_FORM else 400, b"invalid account form length", {})
        form = handler.rfile.read(length)
        if len(form) != length:
            return reply(400, b"incomplete account form", {})
        content_type = handler.headers.get("Content-Type")
        if content_type:
            headers["Content-Type"] = content_type

    req = Request(base + handler.path[len(PREFIX):], data=form, headers=headers, method=handler.command)
    try:
        try:
            response = urlopen(req, timeout=8)
        except HTTPError as error:
            response = error
        with response as upstream:
            status, body, headers = upstream.code, upstream.read(), upstream.headers
    except (OSError, HTTPException, ValueError):
        return reply(502, b"login service unavailable", {})
    reply(status, body, headers)
