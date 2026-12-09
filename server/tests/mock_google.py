"""A stand-in for Google's sign-in, for the tests. Never part of a deployed site.

The server under test is given this program's two addresses in place of
Google's (WWWAD_GOOGLE_AUTH_URL and WWWAD_GOOGLE_TOKEN_URL), and then runs
its ordinary sign-in code against it:

    GET  /authorize   where the visitor's browser is sent to sign in. Google
                      would show a page; this sends the browser straight
                      back with a code, as Google does after the visitor
                      agrees.
    POST /token       where the server swaps the code for who signed in.

Who "signs in" is decided by a cookie the test puts in its browser,
``mock_user``, holding an email address. Without it, it is ada@example.com.
Two special values: an address starting "unverified" is reported as not
verified, and the value "cancel" plays a visitor who says no.

This is our reading of how Google behaves. It cannot show that the reading
is right; only signing in with the real Google does that.

Run alone (the browser tests do):  python mock_google.py [port]
"""

import base64
import json
import socketserver
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

CLIENT_ID = "mock-client-id.apps.googleusercontent.com"
CLIENT_SECRET = "mock-client-secret"
DEFAULT_USER = "ada@example.com"


def _b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # keep the tests' output quiet
        pass

    def _send(self, status, headers, body=b""):
        self.send_response(status)
        for name, value in headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlsplit(self.path)
        query = {name: values[0] for name, values in parse_qs(url.query).items()}
        if url.path != "/authorize":
            return self._send(404, {})
        if query.get("client_id") != CLIENT_ID or query.get("response_type") != "code" or "openid" not in query.get("scope", ""):
            return self._send(400, {}, b"not a sign-in request this stand-in understands\n")
        user = DEFAULT_USER
        for part in self.headers.get("Cookie", "").split(";"):
            name, _, value = part.strip().partition("=")
            if name == "mock_user":
                user = value
        if user == "cancel":
            back = {"error": "access_denied", "state": query.get("state", "")}
        else:
            # The code is the address itself, wrapped up: /token unwraps it.
            back = {"code": _b64(json.dumps({"email": user, "redirect_uri": query.get("redirect_uri")}).encode()),
                    "state": query.get("state", "")}
        self._send(302, {"Location": query.get("redirect_uri", "") + "?" + urlencode(back)})

    def do_POST(self):
        if urlsplit(self.path).path != "/token":
            return self._send(404, {})
        form = {name: values[0] for name, values in
                parse_qs(self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()).items()}
        try:
            asked = json.loads(base64.urlsafe_b64decode(form["code"] + "=" * (-len(form["code"]) % 4)))
        except (KeyError, ValueError):
            asked = None
        # Google refuses a wrong secret, and a redirect address that is not the one the sign-in began with.
        if (asked is None or form.get("client_id") != CLIENT_ID or form.get("client_secret") != CLIENT_SECRET
                or form.get("grant_type") != "authorization_code" or form.get("redirect_uri") != asked["redirect_uri"]):
            return self._send(400, {"Content-Type": "application/json"}, b'{"error":"invalid_grant"}')
        email = asked["email"]
        claims = {
            "iss": "https://accounts.google.com", "aud": CLIENT_ID, "exp": int(time.time()) + 3600,
            "sub": "mock-" + email, "email": email, "email_verified": not email.startswith("unverified"),
            "given_name": email.split("@")[0].split(".")[0].capitalize(),
        }
        token = ".".join([_b64(b'{"alg":"none"}'), _b64(json.dumps(claims).encode()), "unsigned"])
        self._send(200, {"Content-Type": "application/json"}, json.dumps({"id_token": token}).encode())


class _Server(ThreadingHTTPServer):
    def server_bind(self):
        # The standard class looks up this machine's full name here, which
        # can take seconds and is of no use to a test.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


def start(port=0):
    """Start the stand-in on a thread. Returns the server; ``.url`` is its address, ``.shutdown()`` stops it."""
    server = _Server(("127.0.0.1", port), Handler)
    server.url = f"http://127.0.0.1:{server.server_address[1]}"
    threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()  # a short interval, so that shutdown() is quick
    return server


if __name__ == "__main__":
    running = start(int(sys.argv[1]) if len(sys.argv) > 1 else 0)
    print(f"mock google: listening on {running.url}/", flush=True)  # the browser tests wait for this line
    threading.Event().wait()
