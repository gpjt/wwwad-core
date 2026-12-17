"""Static files: the pictures, models, sounds and other files a site has beside its page.

A site lists them in its place file (place.json), beside the description of
the place:

    "static": [
      {"name": "pictures", "url": "/static/pictures/", "dir": "static/pictures"}
    ]

    name   what the page's code calls this set of files (client/wwwad-static.js)
    url    the address they are served under; it starts and ends with "/"
    dir    the folder they are in: a path from the place file's own folder,
           or a full path

The server serves them unless it is told not to, with the setting
WWWAD_SERVE_STATIC=no. Told not to, it answers 404 for them, as it does for
anything else it does not know, and a web server in front of it is expected
to serve them. docs/STATIC.md has the rest.

This is not a convenience for development only. A site with no web server of
its own in front (one on PythonAnywhere, say) serves its files this way to the
whole internet, so everything here is written to be safe there:

  - Nothing is read from outside a listed folder, whatever the request says
    and wherever a link inside the folder points.
  - Nothing whose name starts with a dot is served, nor anything in a folder
    whose name does: .env, .git, .htpasswd.
  - Only ordinary files: not folders (there are no listings), and not
    devices, pipes or sockets.
  - The type sent is chosen here, from the file's ending, and the browser is
    told not to guess another.

What it does not do, all of it because the websockets library that this
server is built on sends a reply as one block of bytes, as part of its opening
of a connection:

  - A file is in memory whole while it is sent, once for each visitor who is
    being sent it at that moment.
  - A reply has ten seconds to leave this server (the library's time limit for
    opening a connection, which app.py leaves as it is). What has not been
    taken by then is not sent. Tried on 17 December 2026: 30 MB asked for at
    2 MB a second stopped short after ten seconds; with that limit lengthened
    it arrived whole. A web server in front that takes a reply off this
    server's hands at once makes the visitor's speed its business and not
    ours; with none, or with one that passes a reply on only as fast as the
    visitor takes it, a big file does not reach a visitor on a slow
    connection.
  - There are no partial requests, and only GET is answered.

So this suits pictures and small models. A site with big files, or with sound
or video to seek in, has a web server serve them (docs/STATIC.md).

Nothing in this file touches the network: app.py does that.
"""

import json
import os
import re
import stat
import urllib.parse
from dataclasses import dataclass
from datetime import timezone
from email.utils import formatdate, parsedate_to_datetime

SETTING = "WWWAD_SERVE_STATIC"

# Addresses whose first part is one of these are the server's own (app.py),
# and a site may not list static files under them.
RESERVED = ("ws", "auth", "index.html")

# A file bigger than this is worth a line in the log the first time it is
# sent (app.py). At eight megabits a second, which is a megabyte a second,
# this much takes eight of the ten seconds a reply has.
BIG = 8 * 1024 * 1024

# What a name, and each part of an address, may be made of. Plain enough to
# go into a page's code, an address and a web server's configuration with
# nothing escaped. A part may not start with a dot.
_NAME = re.compile(r"[A-Za-z0-9_-]+")
_URL_PART = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9._~-]*")
# A "%" that is not the start of a proper %xx escape.
_BAD_ESCAPE = re.compile(r"%(?![0-9A-Fa-f]{2})")


@dataclass(frozen=True)
class Mapping:
    """One entry of the list: files under the address ``url`` come from the folder ``directory``."""

    name: str
    url: str        # "/static/pictures/"
    directory: str  # a full path


def load_static(place_path):
    """The static files a place file lists, as Mappings: an empty list if it lists none.

    A list that makes no sense is an error, with the reason, so that the
    server does not start half-configured.
    """
    with open(place_path, encoding="utf-8") as file:
        described = json.load(file)
    where = f'{place_path}: "static"'
    listed = described.get("static", []) if isinstance(described, dict) else None
    if not isinstance(listed, list):
        raise ValueError(f"{where} must be a list")
    folder = os.path.dirname(os.path.abspath(place_path))
    mappings = []
    for entry in listed:
        if not isinstance(entry, dict) or not all(isinstance(entry.get(key), str) for key in ("name", "url", "dir")):
            raise ValueError(f'{where}: each entry needs "name", "url" and "dir", all of them text: {entry!r}')
        name, url, directory = entry["name"], entry["url"], entry["dir"]
        if not _NAME.fullmatch(name):
            raise ValueError(f"{where}: the name {name!r} must be letters, digits, - and _ only")
        # "/static/pictures/" splits into "", "static", "pictures", "".
        parts = url.split("/")
        if len(parts) < 3 or parts[0] != "" or parts[-1] != "" or not all(_URL_PART.fullmatch(part) for part in parts[1:-1]):
            raise ValueError(f'{where}: the address {url!r} must start and end with "/", like "/static/pictures/", '
                             "and each part of it be letters, digits and . _ ~ - only, not starting with a dot")
        if parts[1] in RESERVED:
            raise ValueError(f"{where}: the address {url!r} is under /{parts[1]}, which is the server's own")
        if not directory:
            raise ValueError(f"{where}: {name!r} has no folder")
        # os.path.join keeps ``directory`` as it is when it is already a full path.
        full = os.path.normpath(os.path.join(folder, directory))
        # The site's own folder, or one above it, would put the place file,
        # the site's code and whatever settings are kept beside them on the
        # internet. Nobody means that, and it is an easy slip: "dir": ".".
        if _inside(os.path.realpath(folder), os.path.realpath(full)):
            raise ValueError(f"{where}: the folder {directory!r} is the site's own folder, or one above it, and all "
                             "of that would be served to anyone. List a folder that holds only what is to be published")
        mappings.append(Mapping(name, url, full))
    for index, mapping in enumerate(mappings):
        for other in mappings[:index]:
            if other.name == mapping.name:
                raise ValueError(f"{where}: the name {mapping.name!r} is used twice")
            # One address inside another would leave two folders answering
            # for the same file. Refused, to keep "which folder?" a question
            # with one obvious answer.
            if other.url.startswith(mapping.url) or mapping.url.startswith(other.url):
                raise ValueError(f"{where}: the addresses {other.url!r} and {mapping.url!r} overlap")
    return mappings


def _inside(path, folder):
    """Is ``path`` the folder ``folder``, or somewhere under it? Both are real paths: full, with every link followed.

    Not done by looking at how the text starts: /srv/pictures-private starts
    with /srv/pictures and is not inside it.
    """
    try:
        return os.path.commonpath([folder, path]) == folder
    except ValueError:  # nothing in common at all: on Windows, two different drives
        return False


def serving_from_environment(environ):
    """Is this server to serve the static files itself? It is, unless WWWAD_SERVE_STATIC says no."""
    value = environ.get(SETTING, "").strip().lower()
    if value in ("", "yes"):
        return True
    if value == "no":
        return False
    raise ValueError(f"{SETTING} must be yes or no, not {value!r}")


def find_file(mappings, raw_path):
    """The full path of the file a request asks for, or None if there is nothing to serve.

    ``raw_path`` is the path exactly as it came in the request, before any
    decoding, and without the query. None covers every reason for saying
    "not found", including all the things this server refuses to serve: see
    the list at the top of this file. The order of the steps matters.
    """
    # 1. Decode the %xx escapes, once. A request cannot smuggle "../" past the
    #    checks below as "%2e%2e%2f", because they look at the decoded text;
    #    and "%252e" decodes to the three characters "%2e", which is just an
    #    odd file name. A "%" that starts no proper escape is refused, and so
    #    are bytes that are not UTF-8 (among them the over-long ways of
    #    writing a dot or a slash).
    if _BAD_ESCAPE.search(raw_path):
        return None
    try:
        path = urllib.parse.unquote(raw_path, encoding="utf-8", errors="strict")
    except UnicodeDecodeError:
        return None
    # 2. Nothing that a file name has no business containing: control
    #    characters (a zero byte ends a path early in C), and the backslash,
    #    which is a path separator on some systems.
    if "\\" in path or any(ord(character) < 32 or ord(character) == 127 for character in path):
        return None
    # 3. Which listed address is it under, if any?
    for mapping in mappings:
        if path.startswith(mapping.url):
            break
    else:
        return None
    # 4. Each part of what follows must be an ordinary name: not empty (which
    #    also rules out a path ending in "/", and "//"), not "." or "..", and
    #    not starting with a dot at all.
    parts = path[len(mapping.url):].split("/")
    if any(part == "" or part.startswith(".") for part in parts):
        return None
    # 5. Where that is on the disk, with every link followed. If a link led
    #    out of the folder, the place it led to is not inside the folder, and
    #    is refused: only what is truly under the folder is served.
    try:
        folder = os.path.realpath(mapping.directory)
        found = os.path.realpath(os.path.join(folder, *parts))
        if not _inside(found, folder):
            return None
        # 6. The dot rule again, for where it really is: a link with an
        #    innocent name must not reach .env beside it. (``found`` starts
        #    with ``folder``, as step 5 has just made sure, so what follows
        #    that is its path within the folder.)
        if any(part.startswith(".") for part in found[len(folder):].split(os.sep)):
            return None
        # 7. An ordinary file, and nothing else. (Not opened yet: opening a
        #    pipe, for one, would wait until something wrote to it.)
        if not stat.S_ISREG(os.stat(found).st_mode):
            return None
    except (OSError, ValueError):
        return None
    return found


def read_file(path, asked, follow_links=False):
    """Read the file at ``path``, unless the browser already holds it as it is now.

    ``asked`` is what the browser said about the copy it holds: its
    If-None-Match header and its If-Modified-Since header, each None if it
    sent none. Returns (os.stat result, the bytes), or (os.stat result, None)
    when the browser's copy is still good, or None if there is no ordinary
    file there to be read.

    This runs on a worker thread (app.py), since a big file takes a while.

    Between find_file's checks and the opening here there is a moment in which
    the folder could be changed under us. Someone able to put links in a
    listed folder, and to time a swap to that moment, could have a file from
    outside it sent. They would need to be able to write to the folder
    already, which a visitor cannot. Not defended against further.
    """
    # O_NOFOLLOW: find_file gave the file's real path, whose last part is not
    # a link unless something has changed in the moment since. O_NONBLOCK:
    # opening a pipe would otherwise wait for ever; for an ordinary file it
    # changes nothing. The page itself is named by the site's owner, not by
    # a request, and may be a link (follow_links).
    # (Asked for with getattr because Windows has neither of those two, and
    # has O_BINARY, without which it would alter the bytes as it read them.
    # The server is run and tested on Linux; this keeps it starting elsewhere.)
    flags = os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    if not follow_links:
        flags |= getattr(os, "O_NOFOLLOW", 0)
    try:
        with os.fdopen(os.open(path, flags), "rb") as file:
            info = os.fstat(file.fileno())
            if not stat.S_ISREG(info.st_mode):
                return None
            if unchanged(info, *asked):
                return info, None
            return info, file.read()
    except OSError:
        return None


# --- what a browser may keep --------------------------------------------------------
#
# Every reply says "no-cache", which means: keep a copy, and ask whether it
# is still good before using it. The two functions below make the labels
# the browser quotes when it asks, and ``unchanged`` answers it. So nobody
# is ever shown an old file, and a file that has not changed is not sent
# twice: the answer is a 304 with nothing in it.

def etag(info):
    """A label that changes when the file does: its size and when it was last written.

    Marked weak ("W/"), which claims "as good as the same" and not "the same
    bytes". A web server in front that compresses a reply would weaken a
    strong label anyway.
    """
    return f'W/"{info.st_size:x}-{info.st_mtime_ns:x}"'


def last_modified(info):
    """When the file was last written, as HTTP writes times (to the second)."""
    return formatdate(int(info.st_mtime), usegmt=True)


def unchanged(info, if_none_match, if_modified_since):
    """Does the browser already hold this file as it is now?"""
    if if_none_match is not None:
        # A list of labels, or "*" for "any". Compared without the weak mark.
        held = [label.strip().removeprefix("W/") for label in if_none_match.split(",")]
        return "*" in held or etag(info).removeprefix("W/") in held
    if if_modified_since is not None:
        try:
            when = parsedate_to_datetime(if_modified_since)
        except (TypeError, ValueError):
            return False
        if when.tzinfo is None:  # HTTP times are always GMT, whether or not they say so
            when = when.replace(tzinfo=timezone.utc)
        return int(info.st_mtime) <= when.timestamp()
    return False


# --- what kind of file ----------------------------------------------------------------
#
# By the file's ending, from this list and not from the machine's own (which
# differs from one machine to the next). Anything else is sent as plain bytes,
# "application/octet-stream", which a browser will hand to a script that
# asks for it and will not try to show. test/tools in this repository keep a
# copy of the list (scripts/static.cjs), and a test holds the two to each other.

TYPES = {
    # pictures
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
    ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".ktx2": "image/ktx2",
    # models
    ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".obj": "model/obj", ".mtl": "model/mtl", ".stl": "model/stl",
    # sound and video
    ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav",
    ".m4a": "audio/mp4", ".aac": "audio/aac", ".flac": "audio/flac", ".mp4": "video/mp4", ".webm": "video/webm",
    # fonts
    ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
    # text, data and code
    ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8",
    ".xml": "application/xml", ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
    ".wasm": "application/wasm", ".pdf": "application/pdf",
}
OTHER_TYPE = "application/octet-stream"


def content_type(path):
    """The type to send for a file, from its ending. Capitals make no difference: PHOTO.JPG is a JPEG."""
    return TYPES.get(os.path.splitext(path)[1].lower(), OTHER_TYPE)
