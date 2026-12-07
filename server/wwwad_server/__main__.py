"""Command line: ``wwwad-server --place place.json --page index.html``."""

import argparse
import asyncio
import logging

from .app import run
from .place import load_place


def main():
    parser = argparse.ArgumentParser(description="World-wide WAD presence and chat relay for one place.")
    parser.add_argument("--place", required=True, help="the place's JSON description, e.g. scenes/amagasa/place.json")
    parser.add_argument("--page", help="the place's built web page, served at /, e.g. scenes/amagasa/dist/index.html")
    parser.add_argument("--host", default="127.0.0.1",
                        help="address to listen on (default 127.0.0.1; use 0.0.0.0 to let other devices connect)")
    parser.add_argument("--port", type=int, default=8765, help="port to listen on (default 8765; 0 picks a free one)")
    parser.add_argument("--allow-origin", action="append", default=[], metavar="ORIGIN",
                        help="also accept WebSockets from pages at this origin, e.g. https://example.org (repeatable)")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    # The websockets library logs every page request as "connection rejected
    # (200 OK)", which reads like a fault and is not one.
    logging.getLogger("websockets.server").setLevel(logging.WARNING)
    try:
        asyncio.run(run(load_place(args.place), args.page, args.host, args.port, args.allow_origin))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
