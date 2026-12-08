"""The network side: WebSockets for presence and chat, and the place's web page.

One process serves one place:

    GET /      the place's page (a single self-contained HTML file), if given
    GET /ws    upgraded to a WebSocket that speaks the protocol in protocol.py

Everything else is 404.
"""

import asyncio
import http
import json
import logging
from urllib.parse import urlsplit

from websockets.asyncio.server import broadcast, serve
from websockets.datastructures import Headers
from websockets.http11 import Response

from . import protocol
from .room import MAX_PEOPLE, MAX_WATCHERS, Room

log = logging.getLogger(__name__)

# Every connection starts as a watcher and may become a denizen, so the most
# there can be is a full room and a full set of watchers.
MAX_CONNECTIONS = MAX_PEOPLE + MAX_WATCHERS


class Server:
    def __init__(self, place, page_path=None, allowed_origins=()):
        self.place = place
        self.page_path = page_path
        self.allowed_origins = set(allowed_origins)
        self.room = Room(place, self._send)
        self._open_connections = 0

    def _send(self, connections, message):
        # broadcast() never waits: a visitor on a slow link cannot hold up
        # everyone else. It skips connections that are closing.
        broadcast(connections, json.dumps(message, separators=(",", ":")))

    # --- plain HTTP requests, and the check before a WebSocket is accepted ----------

    def _process_request(self, connection, request):
        """Called by the websockets library for every HTTP request.

        Returning a response answers the request as plain HTTP. Returning
        None lets the WebSocket handshake go ahead.
        """
        path = urlsplit(request.path).path
        if path == "/ws":
            # A new connection is a watcher. (While watchers are at their
            # limit nobody new can say hello either: a limit to revisit.)
            if self._open_connections >= MAX_CONNECTIONS or self.room.count_watchers() >= MAX_WATCHERS:
                return connection.respond(http.HTTPStatus.SERVICE_UNAVAILABLE, "Too many connections\n")
            if not self._origin_allowed(request.headers):
                return connection.respond(http.HTTPStatus.FORBIDDEN, "Origin not allowed\n")
            return None
        if path in ("/", "/index.html") and self.page_path is not None:
            return self._page_response()
        return connection.respond(http.HTTPStatus.NOT_FOUND, "Not found\n")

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

    def _page_response(self):
        # Read the file each time, so a rebuilt page shows up on reload.
        try:
            with open(self.page_path, "rb") as file:
                body = file.read()
        except OSError:
            log.exception("could not read %s", self.page_path)
            return Response(500, "Internal Server Error", Headers(), b"The page could not be read\n")
        headers = Headers({
            "Content-Type": "text/html; charset=utf-8",
            "Content-Length": str(len(body)),
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff",
        })
        return Response(200, "OK", headers, body)

    # --- one WebSocket connection -----------------------------------------------------

    async def _handle_connection(self, connection):
        self._open_connections += 1
        self.room.connect(connection)
        try:
            async for raw in connection:
                if not self.room.handle(connection, raw):
                    await connection.close(1008, "too many errors")
                    break
        finally:
            self.room.disconnect(connection)
            self._open_connections -= 1

    def listen(self, host, port):
        """Start listening. Use as ``async with server.listen(host, port) as listener:``."""
        return serve(
            self._handle_connection,
            host,
            port,
            process_request=self._process_request,
            max_size=protocol.MAX_MESSAGE_BYTES,
        )


async def run(place, page_path, host, port, allowed_origins=()):
    """Serve one place until the process is stopped."""
    server = Server(place, page_path, allowed_origins)
    async with server.listen(host, port) as listener:
        actual_host, actual_port = listener.sockets[0].getsockname()[:2]
        # The tests wait for this line, so keep its shape.
        print(f"{place.name}: listening on http://{actual_host}:{actual_port}/", flush=True)
        await asyncio.get_running_loop().create_future()  # wait for ever
