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
5. If the site's list lets their email address in, the server sets a cookie
   that says so (``Sessions.make``). The cookie is signed with the site's
   own secret, so nobody can write one for themselves. A site has one list,
   of one of two kinds: those who may join in and nobody else
   (``AllowList``), or those who may not, and everybody else may
   (``BlockList``). ``who_may_join`` makes the one its settings name.

After that the browser sends the cookie with every request, including the one
that opens the WebSocket, and ``Sessions.read`` turns it back into an account.

Only ``fetch_identity`` talks to the network. Everything else here works on
plain values, so the tests can call it directly.

A bot is let in another way, since it has no browser to sign in with: the
site's owner lists it, with a key, in a file (``BotList``, further down).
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
    # The site's list of email addresses: a file of those who may join in, or
    # a file of those who may not. One of these two is a path and the other
    # is empty (config_from_environment sees to it).
    allowed_emails_path: str = ""
    blocked_emails_path: str = ""
    # Where this site is reached, e.g. https://amagasa.example. If empty, the
    # address is taken from each request's Host header, as plain http.
    public_url: str = ""
    # Google's two addresses. A test points these at a stand-in for Google.
    auth_url: str = GOOGLE_AUTH_URL
    token_url: str = GOOGLE_TOKEN_URL


def settings_from_file(path, environ=os.environ):
    """The settings the server reads, with those in the file at ``path`` added: a dict.

    The file holds ``NAME=value`` lines, as a systemd EnvironmentFile does.
    Blank lines and lines starting with ``#`` are ignored, and so are spaces
    round a name and round a value. Nothing is unquoted or expanded: what
    follows the ``=`` is the value. A setting already in the environment wins
    over the file, so that one can be changed for a single run.

    It exists for hosts that start the server with a fixed command and give
    no way to set its environment. A file that cannot be read stops the
    server from starting.
    """
    settings = {}
    with open(path, encoding="utf-8") as file:
        for number, line in enumerate(file, 1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            name, equals, value = line.partition("=")
            if not equals or not name.strip():
                raise ValueError(f"{path}, line {number}: expected NAME=value")
            settings[name.strip()] = value.strip()
    return {**settings, **environ}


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
        "blocked_emails_path": "WWWAD_BLOCKED_EMAILS",
    }
    values = {key: environ.get(name, "").strip() for key, name in names.items()}
    if not any(values.values()):
        return None
    # The site's list is one of two kinds, and its owner must say which. With
    # neither, the server does not start: a site is never open to everyone
    # because a line was forgotten. With both, it does not start either,
    # since nobody could say what was meant.
    lists = ("allowed_emails_path", "blocked_emails_path")
    missing = [names[key] for key, value in values.items() if not value and key not in lists]
    if not any(values[key] for key in lists):
        missing.append("WWWAD_ALLOWED_EMAILS or WWWAD_BLOCKED_EMAILS")
    if missing:
        raise ValueError("sign-in is only partly set up: missing " + ", ".join(missing))
    if all(values[key] for key in lists):
        raise ValueError("WWWAD_ALLOWED_EMAILS and WWWAD_BLOCKED_EMAILS are both set: a site has a list of who "
                         "may join in or a list of who may not, and not both (see docs/SIGN-IN-SETUP.md)")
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
    someone needs no restart. If it cannot be read, nobody may join in.
    """

    kind = "allowed"                              # in what the log says
    refusal = "is not on this site's list"        # why a sign-in was refused, for the log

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
                log.warning("the list of %s emails, %s, cannot be read: nobody can join in", self.kind, self.path)
            self._emails, self._read_at = set(), "missing"
            return
        if changed_at == self._read_at:
            return
        with open(self.path, encoding="utf-8") as file:
            lines = [line.strip() for line in file]
        self._emails = {line.lower() for line in lines if line and not line.startswith("#")}
        self._read_at = changed_at
        log.info("read %d %s email(s) from %s", len(self._emails), self.kind, self.path)


class BlockList(AllowList):
    """The email addresses that may not become denizens: anyone else with a Google account may.

    The same kind of file, read in the same way, and it may be empty. If it
    cannot be read, nobody may join in, as with the other list: a site whose
    list of people kept out has gone missing does not quietly let them back.

    Someone added to it while they are here stays until their connection
    ends; restarting the server ends it. And it is a low fence: a person
    kept out can make another Google account.
    """

    kind = "blocked"
    refusal = "is on this site's list of those kept out, or that list cannot be read"

    def allows(self, email):
        self._refresh()
        return self._read_at != "missing" and email.strip().lower() not in self._emails


def who_may_join(config):
    """The site's list, of whichever kind its settings name."""
    if config.blocked_emails_path:
        return BlockList(config.blocked_emails_path)
    return AllowList(config.allowed_emails_path)


# --- the site's bots ------------------------------------------------------------------

BOT_KEY_MIN_LENGTH = 32  # as long as a session secret must be; see docs/BOTS.md for how to make one


class BotList:
    """The bots that may join in at this site, from a plain text file.

    A bot is a program, not a person in a browser, so it cannot sign in with
    Google. The site's owner lets one in by giving it a name and a key here,
    one bot to a line:

        Echo: 3q2-7wEx...a-long-random-key

    The name is the one everybody sees; the bot cannot choose another. The
    key is a secret that the bot sends when it connects (app.py). Blank
    lines and lines starting with # are ignored. The file is read again
    whenever it has changed, so adding a bot, or shutting one out, needs no
    restart.
    """

    def __init__(self, path):
        self.path = path
        self._names = {}      # key -> name
        self._read_at = None  # the file's modification time when it was last read

    def name_for(self, key):
        """The name of the bot that has this key, or None."""
        self._refresh()
        found = None
        # Compare with every key, in a way that takes the same time whether
        # or not it matches, so that timing says nothing about the keys.
        for known, name in self._names.items():
            if hmac.compare_digest(known.encode(), key.encode()):
                found = name
        return found

    def _refresh(self):
        try:
            changed_at = os.stat(self.path).st_mtime_ns
        except OSError:
            if self._read_at != "missing":
                log.warning("the list of bots, %s, cannot be read: no bot can join in", self.path)
            self._names, self._read_at = {}, "missing"
            return
        if changed_at == self._read_at:
            return
        names = {}
        with open(self.path, encoding="utf-8") as file:
            for number, line in enumerate(file, start=1):
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                # The key has no colon in it and the name might, so split at the last one.
                name, colon, key = line.rpartition(":")
                name, key = protocol.clean_text(name, protocol.MAX_NAME_LENGTH), key.strip()
                # A line that is wrong is left out and said so, without printing the key.
                if not colon or not name:
                    log.warning("%s line %d: expected 'Name: key'; ignored", self.path, number)
                elif len(key) < BOT_KEY_MIN_LENGTH or any(c.isspace() for c in key):
                    log.warning("%s line %d: the key for %r is shorter than %d characters or has a space in it; ignored",
                                self.path, number, name, BOT_KEY_MIN_LENGTH)
                elif key in names:
                    log.warning("%s line %d: %r has the same key as %r; ignored", self.path, number, name, names[key])
                else:
                    names[key] = name
        self._names, self._read_at = names, changed_at
        log.info("read %d bot(s) from %s", len(names), self.path)


def bots_from_environment(environ=os.environ):
    """The site's list of bots, if WWWAD_ALLOWED_BOTS names a file; otherwise None, and no bot can join in.

    This is separate from the sign-in settings: a site may have bots, people
    who sign in, both or neither.
    """
    path = environ.get("WWWAD_ALLOWED_BOTS", "").strip()
    return BotList(path) if path else None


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
    with the reason "refused" if the site's list (``allow_list``, of either
    kind) does not let them in.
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
        raise SignInError("refused", f"{email!r} {allow_list.refusal}")
    # The first name is only a suggestion for what to be called here: the
    # visitor chooses a display name on the page. Clean it as any name.
    given = claims.get("given_name")
    name = protocol.clean_text(given, protocol.MAX_NAME_LENGTH) if isinstance(given, str) else ""
    return {"sub": sub, "email": email.strip().lower(), "name": name}
