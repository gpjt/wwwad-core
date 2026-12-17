"""Command line: ``wwwad-server --place place.json --page index.html``."""

import argparse
import asyncio
import logging
import os

from .app import run
from .auth import bots_from_environment, config_from_environment, settings_from_file
from .place import load_place
from .static import load_static, serving_from_environment


def main():
    parser = argparse.ArgumentParser(
        description="World-wide WAD presence and chat relay for one place.",
        epilog="Sign-in is set up with environment variables (WWWAD_GOOGLE_CLIENT_ID and others): "
               "see docs/SIGN-IN-SETUP.md. Without them every visitor is a watcher. "
               "WWWAD_ALLOWED_BOTS names the file of bots that may join in: see docs/BOTS.md. "
               "WWWAD_SERVE_STATIC=no leaves the static files that the place lists to a web server "
               "in front: see docs/STATIC.md.")
    parser.add_argument("--place", required=True,
                        help="the place's JSON description, e.g. place.json. It may list static files to serve: "
                             "pictures, models, sounds")
    parser.add_argument("--page", help="the place's built web page, served at /, e.g. dist/index.html")
    parser.add_argument("--host", default="127.0.0.1",
                        help="address to listen on (default 127.0.0.1; use 0.0.0.0 to let other devices connect)")
    parser.add_argument("--port", type=int, default=8765, help="port to listen on (default 8765; 0 picks a free one)")
    parser.add_argument("--socket", metavar="PATH",
                        help="listen on a Unix domain socket at this path, in place of --host and --port "
                             "(for a host that gives the server a socket to bind to)")
    parser.add_argument("--env-file", metavar="PATH",
                        help="read settings from this file of NAME=value lines as well as from the environment, "
                             "which wins (for a host that gives no way to set the server's environment)")
    parser.add_argument("--allow-origin", action="append", default=[], metavar="ORIGIN",
                        help="also accept WebSockets from pages at this origin, e.g. https://example.org (repeatable)")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    # The websockets library logs every page request as "connection rejected
    # (200 OK)", which reads like a fault and is not one.
    logging.getLogger("websockets.server").setLevel(logging.WARNING)
    try:
        settings = settings_from_file(args.env_file) if args.env_file else os.environ
        sign_in = config_from_environment(settings)
        bots = bots_from_environment(settings)
        serve_static = serving_from_environment(settings)
        static_files = load_static(args.place)
    except (ValueError, OSError) as error:
        parser.error(str(error))
    try:
        asyncio.run(run(load_place(args.place), args.page, args.host, args.port, args.allow_origin, sign_in, bots,
                        socket_path=args.socket, static_files=static_files, serve_static=serve_static))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
