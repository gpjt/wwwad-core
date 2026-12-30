"""The network side: WebSockets for presence and chat, and the place's web page.

One process serves one place:

    GET /      the place's page (a single HTML file), if given
    GET /ws    upgraded to a WebSocket that speaks the protocol in protocol.py

and, if the place file lists static files and the server has not been told to
leave them to a web server in front (static.py):

    GET <the address of a listed file>      a picture, a model, a sound

A bot that the site's owner has listed (auth.BotList) says which it is when it
asks for /ws, with the header "Authorization: Bearer <its key>".

and, if the place file turns voice on (voice.py):

    GET /voice?ticket=...   upgraded to a second WebSocket, for sound only,
                            for a denizen whose page was given that ticket

and, if the site has sign-in set up (auth.py):

    GET /auth/google/login      sends the browser to Google to sign in
    GET /auth/google/callback   where Google sends it back
    GET /auth/signout           forgets that this browser signed in

and, if the place file says the site takes avatars (avatars.py):

    GET /avatar?ticket=...  upgraded to a WebSocket on which a denizen's
                            page sends one file, a figure, and is told
                            whether it was taken
    GET /avatar/<hash>      the plain form of a figure this server holds,
                            for anyone who asks

Everything else is 404.
"""

import asyncio
import hashlib
import http
import json
import logging
import os
import sys
import time
from email.utils import formatdate
from urllib.parse import parse_qs, urlencode, urlsplit

from websockets.asyncio.server import broadcast, serve, unix_serve
from websockets.datastructures import Headers
from websockets.exceptions import ConnectionClosed
from websockets.http11 import Response

from . import auth, avatar, avatars, protocol, static
from .room import MAX_PEOPLE, MAX_WATCHERS, Room
from .voice import Voices

log = logging.getLogger(__name__)

# Every connection starts as a watcher and may become a denizen, so the most
# there can be is a full room and a full set of watchers.
MAX_CONNECTIONS = MAX_PEOPLE + MAX_WATCHERS

# A listener is left out of a message of sound while more than this many
# bytes are still waiting here to go to them: sound that arrives late is no
# use, and it must not pile up. A GUESS, NOT YET MEASURED: these are only the
# bytes this process holds, after the kernel's own buffer for the connection
# has filled, and with a web server in front there is that one's as well. So
# anything waiting here at all means a listener is well behind. The page
# throws away what comes too late to play, whatever this does.
VOICE_BACKLOG_BYTES = 4000


class Server:
    def __init__(self, place, page_path=None, allowed_origins=(), sign_in=None, bots=None, static_files=()):
        """``sign_in`` is an auth.Config, or None for a site where no person can join in.

        ``bots`` is an auth.BotList, or None for a site with no bots.

        ``static_files`` is the static.Mappings this server is to serve: none
        for a site that lists none, and none for one whose owner has a web
        server in front serve them.
        """
        self.place = place
        self.page_path = page_path
        self.allowed_origins = set(allowed_origins)
        self.sign_in = sign_in
        self.bots = bots
        self.static_files = list(static_files)
        self._big_files_noted = set()
        if sign_in is not None:
            self.sessions = auth.Sessions(sign_in.session_secret, place.name)
            self.allow_list = auth.who_may_join(sign_in)   # those let in, or those kept out: the site's one list
        # Voice, for a place whose file gives it a radius; None for one that has none.
        self.voices = Voices(place, self._send_sound, self._close_soon) if place.voice is not None else None
        self.voice_skipped = 0     # messages of sound not sent to a listener who was behind
        self._closing = set()      # connections being closed by _close_soon, kept so the tasks are not lost
        # Figures of a visitor's own, for a place whose file says it takes them; None for one that takes none.
        self.avatars = avatars.Avatars() if place.avatars else None
        self._checking = asyncio.Lock()   # held while a figure's file is checked, so that it is one at a time
        self.room = Room(place, self._send, offers_sign_in=sign_in is not None, voices=self.voices, avatars=self.avatars)
        self._open_connections = 0

    def _send(self, connections, message):
        # broadcast() never waits: a visitor on a slow link cannot hold up
        # everyone else. It skips connections that are closing.
        broadcast(connections, json.dumps(message, separators=(",", ":")))

    def _send_sound(self, connections, data):
        """Send one message of sound to voice connections, leaving out any that are behind."""
        ready = []
        for connection in connections:
            if connection.transport.get_write_buffer_size() > VOICE_BACKLOG_BYTES:
                self.voice_skipped += 1
            else:
                ready.append(connection)
        broadcast(ready, data)

    def _close_soon(self, connection):
        """Close a voice connection, from code that cannot wait for it (voice.py does no I/O)."""
        task = asyncio.ensure_future(connection.close(1000, "voice closed"))
        self._closing.add(task)
        task.add_done_callback(self._closing.discard)

    # --- plain HTTP requests, and the check before a WebSocket is accepted ----------

    async def _process_request(self, connection, request):
        """Called by the websockets library for every HTTP request.

        Returning a response answers the request as plain HTTP. Returning
        None lets the WebSocket handshake go ahead.
        """
        url = urlsplit(request.path)
        path = url.path
        if self.sign_in is not None and path.startswith("/auth/"):
            return await self._sign_in_request(path, parse_qs(url.query), request.headers)
        if path == "/ws":
            # A new connection is a watcher. (While watchers are at their
            # limit nobody new can say hello either: a limit to revisit.)
            if self._open_connections >= MAX_CONNECTIONS or self.room.count_watchers() >= MAX_WATCHERS:
                return connection.respond(http.HTTPStatus.SERVICE_UNAVAILABLE, "Too many connections\n")
            if not self._origin_allowed(request.headers):
                return connection.respond(http.HTTPStatus.FORBIDDEN, "Origin not allowed\n")
            # Who this is: a bot with a key, or someone whose browser has
            # signed in, or nobody in particular. The room is told when the
            # connection opens (_handle_connection).
            key = _bot_key(request.headers)
            if key is None:
                connection.account = self._account(request.headers)
                return None
            # A bot. A key that is not on the list is refused outright and
            # not let in as a watcher, so that whoever runs the bot finds out.
            name = self.bots.name_for(key) if self.bots is not None else None
            if name is None:
                log.warning("%s: a bot's key was not recognised", self.place.name)
                return connection.respond(http.HTTPStatus.UNAUTHORIZED, "Bot key not recognised\n")
            # The hash of its key is what tells this bot from another of the
            # same name, for a limit that is counted by account (room.py). It
            # is never sent anywhere or logged.
            connection.account = {"name": name, "bot": True, "key_hash": hashlib.sha256(key.encode()).hexdigest()}
            return None
        if path == "/" + protocol.VOICE_ADDRESS and self.voices is not None:
            return self._voice_request(connection, request, parse_qs(url.query))
        if self.avatars is not None and path == "/" + protocol.AVATAR_ADDRESS:
            return self._avatar_request(connection, request, parse_qs(url.query))
        if self.avatars is not None and path.startswith("/" + protocol.AVATAR_ADDRESS + "/"):
            return self._avatar_response(path, request.headers)
        if path in ("/", "/index.html") and self.page_path is not None:
            return await self._page_response(request.headers)
        if self.static_files:
            # Looked up by the path exactly as it was asked for, less the
            # query: static.find_file does its own decoding, once, and is
            # strict about what comes out.
            response = await self._file_response(request.path.partition("?")[0], request.headers)
            if response is not None:
                return response
        return connection.respond(http.HTTPStatus.NOT_FOUND, "Not found\n")

    def _voice_request(self, connection, request, query):
        """The check before a voice connection is accepted. None lets it open; anything else refuses it.

        The ticket says whose it is. A cookie could not: it says who a
        browser is, and not which of that person's tabs is the denizen.
        """
        if not self._origin_allowed(request.headers):
            return connection.respond(http.HTTPStatus.FORBIDDEN, "Origin not allowed\n")
        person = self.voices.redeem(query.get("ticket", [""])[0])
        if person is None:
            return connection.respond(http.HTTPStatus.FORBIDDEN, "No ticket, or one that was used or has run out\n")
        connection.voice_of = person
        # Two things differ from the ordinary connection, and both are set
        # here, before the WebSocket is agreed (tests/test_server.py checks
        # each, since they lean on how the websockets library works).
        #
        # No compression. Sound is compressed already, and compressing it
        # again cost two and a half times the processor for nothing. The
        # library compresses every message on a connection that has agreed
        # to it, and a browser always offers, so the offer is taken out of
        # the request and the library, seeing none, agrees to none.
        if "Sec-WebSocket-Extensions" in request.headers:
            del request.headers["Sec-WebSocket-Extensions"]
        # The largest message is the place's, not the ordinary connection's.
        # A larger one closes the connection, as it does there.
        connection.protocol.max_message_size = self.voices.settings.message_bytes
        return None

    def _avatar_request(self, connection, request, query):
        """The check before a connection for sending a figure is accepted. None lets it open; anything else refuses it.

        As for voice, the ticket says whose it is.
        """
        if not self._origin_allowed(request.headers):
            return connection.respond(http.HTTPStatus.FORBIDDEN, "Origin not allowed\n")
        person = self.avatars.redeem(query.get("ticket", [""])[0])
        if person is None:
            return connection.respond(http.HTTPStatus.FORBIDDEN, "No ticket, or one that was used or has run out\n")
        connection.avatar_of = person
        # The largest message is the largest file, not the ordinary
        # connection's. A larger one closes the connection.
        connection.protocol.max_message_size = avatar.MAX_BYTES
        return None

    def _avatar_response(self, path, headers):
        """The reply to a request for the plain form of a figure: the address ends in the figure's hash."""
        digest = path.rpartition("/")[2]
        held = self.avatars.find(digest) if protocol.is_avatar_hash(digest) else None
        if held is None:
            # Not to be remembered: the figure may be sent a moment from now.
            return Response(404, "Not Found", Headers({"Cache-Control": "no-store", "Connection": "close"}), b"Not found\n")
        reply = Headers({
            "Date": formatdate(usegmt=True),
            # The address is the hash of the file this was made from, so what
            # is here never changes: a browser may keep it for a year and
            # need not ask again.
            "Cache-Control": "public, max-age=31536000, immutable",
            "Content-Type": "application/octet-stream",
            "Content-Length": str(len(held.plain)),
            "X-Content-Type-Options": "nosniff",
            "Accept-Ranges": "none",
            "Connection": "close",
        })
        # A page reads this with fetch, and a page at another origin may
        # only if this says so. Those listed with --allow-origin may, as
        # they may open a WebSocket here; a page this server serves needs
        # no saying.
        origin = headers.get("Origin")
        if origin is not None and origin in self.allowed_origins:
            reply["Access-Control-Allow-Origin"] = origin
            reply["Vary"] = "Origin"
        return Response(200, "OK", reply, held.plain)

    def _origin_allowed(self, headers):
        """Refuse WebSockets opened by pages on other sites.

        A browser always says which page opened a WebSocket, in the Origin
        header. Accept the page this server serves (same host) and any origin
        listed with --allow-origin. A client that sends no Origin is not a
        browser (a bot, a test) and is accepted.
        """
        origin = headers.get("Origin")
        if origin is None:
            return True
        return origin in self.allowed_origins or urlsplit(origin).netloc == headers.get("Host")

    async def _page_response(self, headers):
        # Read the file each time, so a rebuilt page shows up on reload.
        read = await asyncio.to_thread(static.read_file, self.page_path, _held(headers), follow_links=True)
        if read is None:
            log.error("%s: could not read the page, %s", self.place.name, self.page_path)
            return Response(500, "Internal Server Error", Headers(), b"The page could not be read\n")
        return _file_reply(*read, "text/html; charset=utf-8")

    async def _file_response(self, raw_path, headers):
        """The reply for one static file, or None if the request is not for one that is served.

        ``raw_path`` is the request's path as it came, without the query.
        """
        # Looking on the disk and reading a big file both take a moment, more
        # so on a disk that is elsewhere on a network. Done on another thread,
        # so that the server carries on with everyone else meanwhile.
        found = await asyncio.to_thread(_find_and_read, self.static_files, raw_path, _held(headers))
        if found is None:
            return None
        path, info, body = found
        if body is not None and len(body) > static.BIG and path not in self._big_files_noted:
            self._big_files_noted.add(path)
            log.warning("%s: %s is %d MB. This server sends a file whole, from memory, and a reply has ten seconds "
                        "to leave it: a visitor on a slow connection may not get this file unless a web server "
                        "in front takes it off this server's hands, or serves it itself (see docs/STATIC.md)",
                        self.place.name, path, len(body) // (1024 * 1024))
        return _file_reply(info, body, static.content_type(path))

    # --- signing in ---------------------------------------------------------------------

    def _account(self, headers):
        """The account of whoever sent these headers, or None if they are not signed in.

        The site's list is checked every time, not only at sign-in, so
        taking someone off a list of those allowed, or putting them on a list
        of those kept out, keeps them out from their next connection on.
        """
        if self.sign_in is None:
            return None
        account = self.sessions.read(_cookies(headers).get(self.sessions.cookie_name))
        if account is None or not self.allow_list.allows(account["email"]):
            return None
        return account

    def _site_address(self, headers):
        """Where this site is reached, for telling Google where to send people back."""
        return self.sign_in.public_url or "http://" + headers.get("Host", "")

    def _cookie(self, name, value, max_age):
        """A Set-Cookie header value. HttpOnly keeps the cookie from the page's scripts."""
        secure = "; Secure" if self.sign_in.public_url.startswith("https://") else ""
        return f"{name}={value}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Lax{secure}"

    async def _sign_in_request(self, path, query, headers):
        sessions = self.sessions
        redirect_uri = self._site_address(headers) + auth.CALLBACK_PATH

        if path == auth.LOGIN_PATH:
            arrive = auth.clean_arrive(query.get("arrive", [""])[0])
            state, state_cookie = sessions.make_state(arrive)
            return _redirect(auth.login_url(self.sign_in, redirect_uri, state),
                             [self._cookie(sessions.state_cookie_name, state_cookie, auth.STATE_SECONDS)])

        if path == auth.SIGN_OUT_PATH:
            return _redirect("/", [self._cookie(sessions.cookie_name, "", 0)])

        if path == auth.CALLBACK_PATH:
            # Whatever happens, the browser goes back to the page, which
            # reads how it went from the address (see client/wwwad-links.js).
            forget_state = self._cookie(sessions.state_cookie_name, "", 0)
            arrive = ""
            try:
                arrive = sessions.check_state(_cookies(headers).get(sessions.state_cookie_name),
                                              query.get("state", [None])[0])
                if "code" not in query:  # the visitor said no at Google, or Google reported an error
                    raise auth.SignInError("failed", "Google sent no code: " + query.get("error", ["no reason given"])[0])
                # Asking Google takes a moment, so it is done on another
                # thread and the server carries on with everyone else.
                claims = await asyncio.to_thread(auth.fetch_identity, self.sign_in, query["code"][0], redirect_uri)
                account = auth.account_from_claims(self.sign_in, claims, self.allow_list, time.time())
            except auth.SignInError as error:
                log.info("%s: sign-in %s: %s", self.place.name, error.reason, error.detail)
                return _redirect(_page_address(arrive, error.reason), [forget_state])
            log.info("%s: %s signed in", self.place.name, account["email"])
            return _redirect(_page_address(arrive, "ok"),
                             [forget_state, self._cookie(sessions.cookie_name, sessions.make(account), auth.SESSION_SECONDS)])

        return Response(404, "Not Found", Headers(), b"Not found\n")

    # --- one WebSocket connection -----------------------------------------------------

    async def _handle_connection(self, connection):
        person = getattr(connection, "voice_of", None)
        if person is not None:
            await self._handle_voice(connection, person)
            return
        person = getattr(connection, "avatar_of", None)
        if person is not None:
            await self._handle_avatar(connection, person)
            return
        self._open_connections += 1
        self.room.connect(connection, getattr(connection, "account", None))
        try:
            async for raw in connection:
                if not self.room.handle(connection, raw):
                    await connection.close(1008, "too many errors")
                    break
        finally:
            self.room.disconnect(connection)
            self._open_connections -= 1

    async def _handle_voice(self, connection, person):
        """One voice connection: every message is sound from ``person``'s page, to be passed on."""
        self.voices.connect(connection, person)
        try:
            async for data in connection:
                self.voices.handle(connection, data)
        finally:
            self.voices.disconnect(connection)

    async def _handle_avatar(self, connection, person):
        """One connection for sending a figure: one message in, the file; one out, how it went; and it is closed."""
        try:
            data = await asyncio.wait_for(connection.recv(), avatars.SEND_SECONDS)
            answer = await self._take_avatar(person, data)
            await connection.send(json.dumps(answer, separators=(",", ":")))
        except (TimeoutError, ConnectionClosed):
            pass  # nothing came in time, or the page went away, or the message was larger than a file may be
        # Leaving this function closes the connection.

    async def _take_avatar(self, person, data):
        """Check a figure's file and hold what is made of it. Returns the message that tells the page how it went."""
        if not isinstance(data, bytes):
            return {"type": "refused", "reason": "the file must be sent as one binary message"}
        digest = hashlib.sha256(data).hexdigest()
        held = self.avatars.find(digest)
        if held is not None:
            # The same file as one already held: there is nothing to check again.
            return {"type": "taken", "avatar": digest, "report": held.report}
        # Reading a file can take seconds, so it is done on another thread,
        # and the server carries on with everyone else meanwhile: run(),
        # below, sets how readily that thread gives way. One at a time,
        # and the reader gives up on a file that takes too long.
        async with self._checking:
            try:
                found = await asyncio.to_thread(avatar.read_avatar, data, avatars.CHECK_SECONDS)
            except avatar.Refused as refused:
                log.info("%s: a figure from %s was refused: %s", self.place.name, _sender(person), refused)
                return {"type": "refused", "reason": str(refused)}
        self.avatars.keep(digest, found.plain, found.report, self.room.worn_avatars())
        log.info("%s: a figure from %s was taken: %d triangles, %d bytes as a page is sent it; %d held",
                 self.place.name, _sender(person), found.report["triangles"], len(found.plain), self.avatars.count())
        return {"type": "taken", "avatar": digest, "report": found.report}

    def listen(self, host, port):
        """Start listening. Use as ``async with server.listen(host, port) as listener:``."""
        return serve(
            self._handle_connection,
            host,
            port,
            process_request=self._process_request,
            max_size=protocol.MAX_MESSAGE_BYTES,
        )

    def listen_unix(self, path):
        """Start listening on a Unix domain socket at ``path``, in place of a host and port.

        For a host that hands the server a socket to bind to and puts its own
        web server in front. Everything else is the same: the page, sign-in
        and the WebSocket all come through the one socket.
        """
        return unix_serve(
            self._handle_connection,
            path,
            process_request=self._process_request,
            max_size=protocol.MAX_MESSAGE_BYTES,
        )


def _sender(person):
    """Whose file it was, for the log: their id in the place, which someone who has not yet said hello has not got."""
    return "id %s" % person.id if person.id is not None else "someone signed in and not yet in"


def _bot_key(headers):
    """The key a bot sent, from "Authorization: Bearer <key>", or None if there is no such header.

    A page in a browser cannot set this header on a WebSocket, so nothing a
    visitor's browser is talked into doing can pass for a bot.
    """
    scheme, _, key = (headers.get("Authorization") or "").partition(" ")
    if scheme.lower() != "bearer" or not key.strip():
        return None
    return key.strip()


def _cookies(headers):
    """The cookies a browser sent, as a dict."""
    cookies = {}
    for header in headers.get_all("Cookie"):
        for part in header.split(";"):
            name, _, value = part.strip().partition("=")
            cookies[name] = value
    return cookies


def _find_and_read(mappings, raw_path, asked):
    """(where the file is, its os.stat result, its bytes or None), or None: static.find_file and then static.read_file."""
    path = static.find_file(mappings, raw_path)
    read = None if path is None else static.read_file(path, asked)
    # None from read_file: it was there a moment ago, and has gone or is no longer an ordinary file.
    return None if read is None else (path, *read)


def _held(headers):
    """What a browser said about the copy of a file it already holds: see static.unchanged."""
    # get_all, because asking for a header that was sent twice is an error.
    return (", ".join(headers.get_all("If-None-Match")) or None,
            next(iter(headers.get_all("If-Modified-Since")), None))


def _file_reply(info, body, content_type):
    """The reply that sends a file (the page, or a static file), or says the browser's copy is still good.

    ``info`` is the file's os.stat result. ``body`` is its bytes, or None when
    the browser already holds it as it is now (static.read_file).
    """
    headers = Headers({
        "Date": formatdate(usegmt=True),
        # Keep a copy, and ask whether it is still good before using it:
        # nobody sees an old file, and an unchanged one is not sent twice.
        "Cache-Control": "no-cache",
        "ETag": static.etag(info),
        "Last-Modified": static.last_modified(info),
        "Connection": "close",
    })
    if body is None:
        return Response(304, "Not Modified", headers, b"")
    headers["Content-Type"] = content_type
    headers["Content-Length"] = str(len(body))
    # The type above is the type: a browser is not to guess another from the contents.
    headers["X-Content-Type-Options"] = "nosniff"
    # No sending part of a file (static.py says why).
    headers["Accept-Ranges"] = "none"
    return Response(200, "OK", headers, body)


def _redirect(location, set_cookies=()):
    headers = Headers([("Location", location), ("Cache-Control", "no-store"), ("Content-Length", "0")])
    for cookie in set_cookies:
        headers["Set-Cookie"] = cookie  # setting a header again adds a second one
    return Response(302, "Found", headers, b"")


def _page_address(arrive, how_it_went):
    """The page's address after a sign-in, saying where to appear and how it went."""
    values = {"signin": how_it_went}
    if arrive:
        values = {"arrive": arrive, **values}
    return "/#" + urlencode(values)


async def run(place, page_path, host, port, allowed_origins=(), sign_in=None, bots=None, socket_path=None,
              static_files=(), serve_static=True):
    """Serve one place until the process is stopped.

    On ``host`` and ``port``, or, if ``socket_path`` is given, on a Unix
    domain socket at that path and not on the network at all.

    ``static_files`` is what the place file lists (static.load_static), and
    ``serve_static`` whether this server is to serve them itself.
    """
    server = Server(place, page_path, allowed_origins, sign_in, bots, static_files if serve_static else ())
    # Said at the start, so that whoever wonders where a picture went can
    # see which of the two ways this site is set up.
    for mapping in static_files:
        if not serve_static:
            log.info("%s: %s is not served from here (%s is no): requests for it get 404 unless a web server "
                     "in front serves %s", place.name, mapping.url, static.SETTING, mapping.directory)
        elif os.path.isdir(mapping.directory):
            log.info("%s: serving %s from %s", place.name, mapping.url, mapping.directory)
        else:
            log.warning("%s: %s is listed in the place file, and its folder %s is not there: "
                        "nothing will be served from it", place.name, mapping.url, mapping.directory)
    if sign_in is None:
        # Said here because the page says nothing: with no sign-in, a page has
        # no sign-in button to show, and its owner may wonder where it went.
        log.warning("%s: no sign-in is set up, so every visitor is a watcher and the page offers no way "
                    "to sign in (see docs/SIGN-IN-SETUP.md)", place.name)
    elif sign_in.blocked_emails_path:
        # Said loudly, since it is the setting that lets strangers in.
        log.warning("%s: anyone with a Google account may join in, but for those listed in %s "
                    "(see docs/SIGN-IN-SETUP.md)", place.name, sign_in.blocked_emails_path)
    else:
        log.info("%s: only those listed in %s may join in", place.name, sign_in.allowed_emails_path)
    if bots is not None:
        log.info("%s: bots are let in by the keys in %s (see docs/BOTS.md)", place.name, bots.path)
    if place.voice is not None:
        log.info("%s: voice is on: heard within %g m, at most %d voices to a listener (see docs/VOICE.md)",
                 place.name, place.voice.radius, place.voice.voices)
    if place.avatars:
        log.info("%s: figures of a visitor's own are taken: at most %d held at once, in memory (see docs/AVATARS.md)",
                 place.name, avatars.MAX_HELD)
        # A figure's file is checked on a thread, and Python runs one thread
        # at a time. This is how long one may run while another waits
        # (avatars.py has why it is not left as Python has it).
        sys.setswitchinterval(avatars.GIVE_WAY_SECONDS)
    if socket_path is not None:
        async with server.listen_unix(socket_path):
            print(f"{place.name}: listening on the socket {socket_path}", flush=True)
            await asyncio.get_running_loop().create_future()  # wait for ever
    async with server.listen(host, port) as listener:
        actual_host, actual_port = listener.sockets[0].getsockname()[:2]
        # The tests wait for this line, so keep its shape.
        print(f"{place.name}: listening on http://{actual_host}:{actual_port}/", flush=True)
        await asyncio.get_running_loop().create_future()  # wait for ever
