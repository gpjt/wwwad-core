"""Command line: ``wwwad-server --place place.json --page index.html``."""

import argparse
import asyncio
import logging

from .app import run
from .auth import bots_from_environment, config_from_environment
from .place import load_place


def main():
    parser = argparse.ArgumentParser(
        description="World-wide WAD presence and chat relay for one place.",
        epilog="Sign-in is set up with environment variables (WWWAD_GOOGLE_CLIENT_ID and others): "
               "see docs/SIGN-IN-SETUP.md. Without them every visitor is a watcher. "
               "WWWAD_ALLOWED_BOTS names the file of bots that may join in: see docs/BOTS.md.")
    parser.add_argument("--place", required=True, help="the place's JSON description, e.g. place.json")
    parser.add_argument("--page", help="the place's built web page, served at /, e.g. dist/index.html")
    parser.add_argument("--host", default="127.0.0.1",
                        help="address to listen on (default 127.0.0.1; use 0.0.0.0 to let other devices connect)")
    parser.add_argument("--port", type=int, default=8765, help="port to listen on (default 8765; 0 picks a free one)")
    parser.add_argument("--socket", metavar="PATH",
                        help="listen on a Unix domain socket at this path, in place of --host and --port "
                             "(for a host that gives the server a socket to bind to)")
    parser.add_argument("--allow-origin", action="append", default=[], metavar="ORIGIN",
                        help="also accept WebSockets from pages at this origin, e.g. https://example.org (repeatable)")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    # The websockets library logs every page request as "connection rejected
    # (200 OK)", which reads like a fault and is not one.
    logging.getLogger("websockets.server").setLevel(logging.WARNING)
    try:
        sign_in = config_from_environment()
    except ValueError as error:
        parser.error(str(error))
    try:
        asyncio.run(run(load_place(args.place), args.page, args.host, args.port, args.allow_origin, sign_in, bots_from_environment(),
                        socket_path=args.socket))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
