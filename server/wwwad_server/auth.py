"""Signing in with Google, and remembering who has.

How it goes, for a visitor who presses "Sign in" on the page:

1. The page sends the browser to /auth/google/login on this server.
   ``start_login`` answers with a redirect to Google, and a short-lived
   cookie holding a random value (the "state").
2. The visitor signs in at Google, which sends the browser back to
   /auth/google/callback with a one-time code and the same state.
3. ``check_state`` makes sure the state matches the cookie, so that the
   request really is the end of a sign-in this browser began.
4. ``fetch_identity`` sends the code to Google, from this server, with the
   client secret. Google answers with who signed in.
5. If their email address is on the site's list (``AllowList``), the server
   sets a cookie that says so (``Sessions.make``). The cookie is signed with
   the site's own secret, so nobody can write one for themselves.

After that the browser sends the cookie with every request, including the one
that opens the WebSocket, and ``Sessions.read`` turns it back into an account.

Only ``fetch_identity`` talks to the network. Everything else here works on
plain values, so the tests can call it directly.
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from . import protocol

log = logging.getLogger(__name__)

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")

LOGIN_PATH = "/auth/google/login"
CALLBACK_PATH = "/auth/google/callback"
SIGN_OUT_PATH = "/auth/signout"

SESSION_SECONDS = 30 * 24 * 60 * 60   # how long a visitor stays signed in
STATE_SECONDS = 10 * 60               # how long they have to finish signing in at Google

# The names of the arrival points a link may carry, as the page writes them.
_SLUG = re.compile(r"[a-z0-9-]{1,64}")


class SignInError(Exception):
    """Signing in did not work. ``reason`` is a short word the page can show a line for."""

    def __init__(self, reason, detail):
        super().__init__(detail)
        self.reason = reason
        self.detail = detail


@dataclass
class Config:
    """What a site needs to offer Google sign-in. See docs/SIGN-IN-SETUP.md."""

    client_id: str
    client_secret: str
    session_secret: str
    allowed_emails_path: str
    # Where this site is reached, e.g. https://amagasa.example. If empty, the
    # address is taken from each request's Host header, as plain http.
    public_url: str = ""
    # Google's two addresses. A test points these at a stand-in for Google.
    auth_url: str = GOOGLE_AUTH_URL
    token_url: str = GOOGLE_TOKEN_URL


def config_from_environment(environ=os.environ):
    """Read the sign-in settings. Returns None if the site has no sign-in.

    A site with no sign-in still works: everyone who visits is a watcher.
    Having some of the settings and not others is a mistake, and stops the
    server from starting, so that it is noticed.
    """
    names = {
        "client_id": "WWWAD_GOOGLE_CLIENT_ID",
        "client_secret": "WWWAD_GOOGLE_CLIENT_SECRET",
        "session_secret": "WWWAD_SESSION_SECRET",
        "allowed_emails_path": "WWWAD_ALLOWED_EMAILS",
    }
    values = {key: environ.get(name, "").strip() for key, name in names.items()}
    if not any(values.values()):
        return None
    missing = [names[key] for key, value in values.items() if not value]
    if missing:
        raise ValueError("sign-in is only partly set up: missing " + ", ".join(missing))
    if len(values["session_secret"]) < 32:
        raise ValueError("WWWAD_SESSION_SECRET is too short: see docs/SIGN-IN-SETUP.md for how to make one")
    return Config(
        **values,
        public_url=environ.get("WWWAD_PUBLIC_URL", "").strip().rstrip("/"),
        auth_url=environ.get("WWWAD_GOOGLE_AUTH_URL", "").strip() or GOOGLE_AUTH_URL,
        token_url=environ.get("WWWAD_GOOGLE_TOKEN_URL", "").strip() or GOOGLE_TOKEN_URL,
    )


# --- the list of who may join in ----------------------------------------------------

class AllowList:
    """The email addresses that may become denizens, from a plain text file.

    One address to a line. Blank lines and lines starting with # are ignored.
    The file is read again whenever it has changed, so adding or removing
    someone needs no restart.
    """

    def __init__(self, path):
        self.path = path
        self._emails = set()
        self._read_at = None  # the file's modification time when it was last read

    def allows(self, email):
        self._refresh()
        return email.strip().lower() in self._emails

    def _refresh(self):
        try:
            changed_at = os.stat(self.path).st_mtime_ns
        except OSError:
            if self._read_at != "missing":
                log.warning("the list of allowed emails, %s, cannot be read: nobody can join in", self.path)
            self._emails, self._read_at = set(), "missing"
            return
        if changed_at == self._read_at:
            return
        with open(self.path, encoding="utf-8") as file:
            lines = [line.strip() for line in file]
        self._emails = {line.lower() for line in lines if line and not line.startswith("#")}
        self._read_at = changed_at
        log.info("read %d allowed email(s) from %s", len(self._emails), self.path)


# --- signed values: the session cookie and the state cookie ---------------------------

def _encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _decode(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class Sessions:
    """Makes and reads the cookie that says "this browser signed in".

    The cookie's value is a small JSON object and a signature of it, made
    with the site's secret. Anyone can read what it says; only this server
    can write one that passes the check. It names the place it was made for,
    so a cookie from one site is no use at another even if they were given
    the same secret.
    """

    def __init__(self, secret, place_name, clock=time.time):
        self._key = secret.encode("utf-8")
        self._place = place_name
        self._clock = clock
        # Browsers keep cookies by host name and not by port, and on a
        # developer's machine every site is "localhost". The place's name in
        # the cookie's name keeps the sites' cookies apart there too.
        slug = re.sub(r"[^a-z0-9]+", "-", place_name.lower()).strip("-")
        self.cookie_name = "wwwad_session_" + slug
        self.state_cookie_name = "wwwad_state_" + slug

    def _sign(self, body):
        return _encode(hmac.new(self._key, body.encode("ascii"), hashlib.sha256).digest())

    def _seal(self, values):
        body = _encode(json.dumps(values, separators=(",", ":")).encode("utf-8"))
        return body + "." + self._sign(body)

    def _open(self, sealed):
        """Return the values in a sealed string, or None if it is not one of ours or is out of date."""
        if not isinstance(sealed, str) or sealed.count(".") != 1:
            return None
        body, signature = sealed.split(".")
        if not hmac.compare_digest(signature, self._sign(body) if body.isascii() else ""):
            return None
        try:
            values = json.loads(_decode(body))
        except ValueError:
            return None
        if not isinstance(values, dict) or values.get("place") != self._place:
            return None
        if not isinstance(values.get("until"), (int, float)) or values["until"] < self._clock():
            return None
        return values

    def make(self, account):
        """The cookie value for an account: a dict with ``sub``, ``email`` and ``name``."""
        return self._seal({"place": self._place, "until": int(self._clock()) + SESSION_SECONDS,
                           "sub": account["sub"], "email": account["email"], "name": account["name"]})

    def read(self, cookie_value):
        """The account a session cookie stands for, or None."""
        values = self._open(cookie_value)
        if values is None or not all(isinstance(values.get(key), str) for key in ("sub", "email", "name")):
            return None
        return {"sub": values["sub"], "email": values["email"], "name": values["name"]}

    def make_state(self, arrive):
        """Returns ``(state, cookie_value)`` for the start of a sign-in.

        ``state`` is a random value that goes to Google and comes back. The
        cookie holds it, with the arrival point the visitor should return to.
        """
        state = secrets.token_urlsafe(24)
        return state, self._seal({"place": self._place, "until": int(self._clock()) + STATE_SECONDS,
                                  "state": state, "arrive": arrive})

    def check_state(self, cookie_value, state):
        """Return the arrival point kept at the start of this sign-in ("" if none).

        Raises SignInError if the state Google sent back is not the one this
        browser was given: someone may have made the visitor follow a link
        that finishes a sign-in they did not start.
        """
        values = self._open(cookie_value)
        if values is None or not isinstance(state, str) or not hmac.compare_digest(str(values.get("state")), state):
            raise SignInError("failed", "the sign-in did not start in this browser, or took too long")
        arrive = values.get("arrive")
        return arrive if isinstance(arrive, str) and _SLUG.fullmatch(arrive) else ""


def clean_arrive(value):
    """An arrival point's name from a link, or "" if it is not shaped like one."""
    return value if isinstance(value, str) and _SLUG.fullmatch(value) else ""


# --- talking to Google ----------------------------------------------------------------

def login_url(config, redirect_uri, state):
    """The address at Google to send the visitor's browser to."""
    return config.auth_url + "?" + urllib.parse.urlencode({
        "client_id": config.client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        # Always let the visitor choose which Google account, so that picking
        # one that is not on the list is easy to put right.
        "prompt": "select_account",
    })


def fetch_identity(config, code, redirect_uri):
    """Swap the one-time code for who signed in. Blocks while it asks Google.

    Returns the claims of Google's ID token: a dict with ``sub``, ``email``,
    ``email_verified`` and so on. The token comes straight from Google over
    HTTPS, in answer to a request that carried our client secret. That is
    what vouches for it, so its signature is not checked here; Google's
    documentation says this is sound for a token fetched this way.
    """
    form = urllib.parse.urlencode({
        "code": code,
        "client_id": config.client_id,
        "client_secret": config.client_secret,
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
    }).encode("ascii")
    request = urllib.request.Request(config.token_url, data=form,
                                     headers={"Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            answer = json.loads(response.read())
    except urllib.error.HTTPError as error:
        # Never log the request: it holds the client secret.
        raise SignInError("failed", f"Google refused the code (HTTP {error.code})") from None
    except (OSError, ValueError) as error:
        raise SignInError("failed", f"could not ask Google who signed in: {error}") from None
    try:
        claims = json.loads(_decode(answer["id_token"].split(".")[1]))
    except (KeyError, IndexError, AttributeError, TypeError, ValueError):
        raise SignInError("failed", "Google's answer held no ID token") from None
    if not isinstance(claims, dict):
        raise SignInError("failed", "Google's ID token was not an object")
    return claims


def account_from_claims(config, claims, allow_list, now):
    """Decide whether what Google said makes someone a denizen here.

    Returns the account: ``{"sub", "email", "name"}``. Raises SignInError
    with the reason "refused" if they are not on the list.
    """
    if claims.get("aud") != config.client_id or claims.get("iss") not in GOOGLE_ISSUERS:
        raise SignInError("failed", "the ID token was not issued by Google for this site")
    if not isinstance(claims.get("exp"), (int, float)) or claims["exp"] < now:
        raise SignInError("failed", "the ID token is out of date")
    sub, email = claims.get("sub"), claims.get("email")
    if not isinstance(sub, str) or not sub or not isinstance(email, str) or not email:
        raise SignInError("failed", "the ID token names nobody")
    if claims.get("email_verified") is not True:
        raise SignInError("refused", f"Google has not verified the address {email!r}")
    if not allow_list.allows(email):
        raise SignInError("refused", f"{email!r} is not on this site's list")
    # The first name is only a suggestion for what to be called here: the
    # visitor chooses a display name on the page. Clean it as any name.
    given = claims.get("given_name")
    name = protocol.clean_text(given, protocol.MAX_NAME_LENGTH) if isinstance(given, str) else ""
    return {"sub": sub, "email": email.strip().lower(), "name": name}
