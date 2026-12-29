"""The presence and chat protocol: its limits, and checking of incoming messages.

Nothing in this file touches the network. Each check takes plain values that
came out of ``json.loads`` and either returns cleaned values or raises
``ProtocolError``. Everything a client sends is untrusted.

Client to server:
    {"type": "hello", "v": 1, "appearance": {"name": ..., "colour": ..., "avatar": a figure's hash, if they wear one},
                      "at": {"p": [x, y, z], "yaw": degrees, "pitch": degrees}}
    {"type": "move",  "p": [x, y, z], "yaw": degrees, "pitch": degrees}
    {"type": "say",   "text": "..."}
    {"type": "voice"}                        asks for a voice connection (below)
    {"type": "avatar"}                       asks for a connection to send a figure's file on (below)

Server to client:
    {"type": "watching", "v": 1, "people": [person, ...],
                         "sign_in": whether this site has a way to sign in,
                         "account": {"name": first name} if signed in, else null,
                         "avatars": {"max_bytes": the largest file taken}   only where the site takes avatars}
    {"type": "welcome", "v": 1, "you": id, "people": [person, ...], "watchers": count,
                        "voice": {"radius": metres, "voices": how many at once,
                                  "bytes_per_second": ..., "message_bytes": ...},  only where there is voice
                        "avatars": {"max_bytes": the largest file taken,
                                    "held": whether the server holds the figure the hello named}
                                                                                    only where the site takes avatars}
    {"type": "voice", "url": the address of a WebSocket to open for sound}
    {"type": "avatar", "url": the address of a WebSocket to send one file on}
    {"type": "watchers", "n": count}
    {"type": "join",  "id": ..., "appearance": ..., "p": ..., "yaw": ..., "pitch": ...}
    {"type": "move",  "id": ..., "p": ..., "yaw": ..., "pitch": ...}
    {"type": "say",   "id": ..., "text": ..., "t": milliseconds since 1970}
    {"type": "leave", "id": ...}
    {"type": "error", "code": ..., "message": ...}

Positions are in metres, +Y up: the feet of a visitor on foot, or whatever
point of them a site whose visitors do not walk has chosen. Yaw is in
degrees. Pitch is how far up (positive) or down they look, in degrees from
level, -90 to 90. A client may leave pitch out, which means level; the
server always sends it. A site whose figures only stand upright ignores it.

A move is refused ("too_fast") if it is further than anyone could have gone
in the time, unless it lands on an arrival point. The distance is measured
along the ground, or in all three directions if the place file says
"max_speed_counts_height": true (place.py). That setting is about this
check only: who hears whose voice always goes by distance in all three
directions (voice.py).

Watchers and denizens. A connection that has not said hello is a watcher.
It is sent "watching" as soon as it connects, and after that every join,
move, leave and say, so that its page can show the place with people in
it. But a watcher is told nobody's name, colour or words: each person is
described to it as "Denizen 21" (a number drawn when that person said
hello) in a colour the server picked, and whatever is said reaches it as
"…". Nobody is told that a particular watcher exists, or where it is; the
denizens are told only how many watchers there are ("watchers", and the
count in "welcome"). Saying hello makes a watcher a denizen: "welcome"
then gives it everyone as they really are.

Only a connection whose browser has signed in (auth.py) may say hello. From
any other it is refused with the error "not_signed_in". Signing in happens
over plain HTTP, not in this protocol: the server knows who a connection is
from the cookie its browser sent when it opened the WebSocket.

Bots. A bot is a program that the site's owner has let in (auth.BotList). It
speaks this protocol as anyone does, and may say hello without a browser
having signed in: it sends its key when it opens the WebSocket, in the
header "Authorization: Bearer <key>". Two things differ. Its name is the one
its owner gave it, whatever its hello asks for. And everywhere a person is
described (in "watching", "welcome" and "join") a bot has "bot": true beside
its id, for watchers as well as denizens; a person has no such field. A bot
counts as one of the people in the place.

Voice. A place whose file gives a radius for voice (place.py) has it, and
says so to each denizen in "welcome"; a place without says nothing. A
denizen's page that wants voice sends {"type": "voice"} and is sent back
the address of a second WebSocket, which carries sound and nothing else.
The address has a ticket in it, good once and for half a minute, and may be
relative: the page resolves it against the address of this connection, and
this server always sends "voice?ticket=...". (Another server may send a
whole address, on another host if it likes.) A watcher who asks is refused
as for anything else ("not_here"); a bot, or anyone in a place without
voice, with "no_voice".

On the voice connection every message is binary. From a page: sound, which
the server does not open. To a page: the speaker's id as four bytes, most
significant first, and then exactly what that speaker's page sent. A page
is sent the sound of the nearest people speaking within the radius, up to
the place's number of voices, and never its own. voice.py has the rules,
and docs/PROTOCOL.md says what the bytes of sound are.

Avatars. A place whose file says "avatars": true takes figures of a
visitor's own (avatars.py), and says so to everyone as they connect, in
"watching", and again to each denizen in "welcome"; a place that takes none
says nothing. (In "watching" since decision 34, 29 December 2026, so that
someone about to join in can choose a figure, and see it, before they do.) A figure is known by its hash: the
SHA-256 of the file as it was sent, 64 hex characters in lower case. A
wearer's hello names it, as "avatar" in their appearance, and the server
passes that on to the other denizens only if the site takes avatars, the
hash is of that form, and the server holds the figure; otherwise it is
taken out and they are drawn as anyone is. A watcher is told of nobody's.
(A server from before avatars passes the field on unread, as it does any it
does not know; a page then finds nothing at the address and draws the
site's figure.)

The plain form of a figure the server holds (avatar.py) is at
"avatar/<hash>" beside this connection's address, by plain HTTP, for anyone
who asks: 404 if it is not held. It never changes, so a browser may keep it.

"welcome" tells a page whether the server holds the figure its hello named.
If not, the page sends the file: it sends {"type": "avatar"} and is sent
back the address of a second WebSocket, with a ticket in it as for voice,
this server's being "avatar?ticket=...". On that connection the page sends
one binary message, the file, and is sent one message of text and then
closed:

    {"type": "taken", "avatar": the hash, "report": what the reader found}
    {"type": "refused", "reason": why, for whoever chose the file}

A reason, and a report's notes, may quote a name from the file: a page
shows them as text. Then the page says hello again, as it does to change a
name, and this time the figure is held.

Who may send a file: anyone who has signed in, whether or not they have
said hello yet (decision 34), so that a figure can be chosen, checked and
looked at before joining in. Someone who has not signed in is refused
("not_signed_in"); anyone in a place that takes none, with "no_avatars";
and an account that has sent too many lately, with "slow_down". A bot may
wear a figure and sends it the same way.
"""

import json
import math
import re
import unicodedata

VERSION = 1

# Room for the longest chat message even if a client escapes every character
# as \uXXXX pairs (12 bytes for one emoji).
MAX_MESSAGE_BYTES = 4096
VOICE_ADDRESS = "voice"  # where a voice connection is opened, beside the ordinary one at "ws"
# Where a figure's file is sent, beside the ordinary connection; and "avatar/<hash>" is where its plain form is fetched.
AVATAR_ADDRESS = "avatar"
MAX_NAME_LENGTH = 24
MAX_SAY_LENGTH = 280
MAX_APPEARANCE_BYTES = 512
DEFAULT_NAME = "Visitor"

# What a watcher is shown in place of a denizen's name, words and colour.
WATCHER_NAME = "Denizen {number}"
WATCHER_SAY = "…"
WATCHER_COLOURS = ("#2ee6ff", "#ff2e88", "#b06bff", "#3dff8e", "#ffb02e", "#f5f0e4")
MAX_DENIZEN_NUMBER = 999

COLOUR_PATTERN = re.compile(r"#[0-9a-fA-F]{6}")
AVATAR_HASH_PATTERN = re.compile(r"[0-9a-f]{64}")    # a SHA-256 as hashlib writes it

# Unicode categories removed from names and chat: control characters, format
# characters (which include the overrides that reverse text direction),
# surrogates, private-use characters, and line and paragraph separators.
_REMOVED_CATEGORIES = {"Cc", "Cf", "Cs", "Co", "Zl", "Zp"}
# The zero-width joiner is a format character, but emoji such as family groups
# are built with it, so it stays.
_KEPT_CHARACTERS = {"‍"}


class ProtocolError(Exception):
    """A message from a client that the server will not act on."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def clean_text(text, max_length):
    """Return ``text`` as one line of ordinary characters, at most ``max_length`` long."""
    kept = []
    for character in text:
        if character.isspace():
            kept.append(" ")
        elif character in _KEPT_CHARACTERS:
            kept.append(character)
        elif unicodedata.category(character) not in _REMOVED_CATEGORIES:
            kept.append(character)
    one_line = " ".join("".join(kept).split())
    return one_line[:max_length].strip()


def parse_message(raw):
    """Turn one WebSocket frame into a dict with a string ``type``."""
    if not isinstance(raw, str):
        raise ProtocolError("bad_message", "messages must be text, not binary")
    if len(raw.encode("utf-8")) > MAX_MESSAGE_BYTES:
        raise ProtocolError("bad_message", "message too large")
    try:
        message = json.loads(raw)
    except (ValueError, RecursionError):
        raise ProtocolError("bad_message", "message is not valid JSON") from None
    if not isinstance(message, dict) or not isinstance(message.get("type"), str):
        raise ProtocolError("bad_message", "message must be an object with a type")
    return message


def _is_number(value):
    # bool is a kind of int in Python, and JSON true is not a coordinate.
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def check_position(value):
    """Return ``[x, y, z]`` as three floats."""
    if not isinstance(value, list) or len(value) != 3 or not all(_is_number(n) for n in value):
        raise ProtocolError("bad_message", "p must be three numbers [x, y, z]")
    return [float(n) for n in value]


def check_yaw(value):
    """Return a heading in degrees, wrapped into the range -180 to 180."""
    if not _is_number(value):
        raise ProtocolError("bad_message", "yaw must be a number of degrees")
    return round((float(value) + 180.0) % 360.0 - 180.0, 2)


def check_pitch(value):
    """Return how far up or down someone looks, in degrees, held within -90 to 90."""
    if not _is_number(value):
        raise ProtocolError("bad_message", "pitch must be a number of degrees")
    return round(max(-90.0, min(90.0, float(value))), 2)


def check_appearance(value):
    """Return the appearance a visitor asked for, made safe to pass on.

    The server does not interpret appearance, so unknown keys are passed
    through as long as the whole thing is small. Two keys are cleaned here
    because every site shows them to other people: ``name`` and ``colour``.
    """
    if value is None:
        value = {}
    if not isinstance(value, dict):
        raise ProtocolError("bad_message", "appearance must be an object")
    if len(json.dumps(value).encode("utf-8")) > MAX_APPEARANCE_BYTES:
        raise ProtocolError("bad_message", "appearance too large")

    appearance = dict(value)
    name = appearance.get("name")
    name = clean_text(name, MAX_NAME_LENGTH) if isinstance(name, str) else ""
    appearance["name"] = name or DEFAULT_NAME

    colour = appearance.get("colour")
    if isinstance(colour, str) and COLOUR_PATTERN.fullmatch(colour):
        appearance["colour"] = colour.lower()
    else:
        appearance.pop("colour", None)
    return appearance


def is_avatar_hash(value):
    """Is this the hash of a figure, as it must be written? Anything else from a client is not used at all."""
    return isinstance(value, str) and AVATAR_HASH_PATTERN.fullmatch(value) is not None


def check_hello(message):
    """Return ``(appearance, position or None, yaw, pitch)`` from a hello message.

    The position is None if the client did not say where it is; the room
    then puts the visitor at the place's default arrival point.
    """
    if message.get("v") != VERSION:
        raise ProtocolError("bad_version", f"this server speaks protocol version {VERSION}")
    appearance = check_appearance(message.get("appearance"))
    at = message.get("at")
    if at is None:
        return appearance, None, 0.0, 0.0
    if not isinstance(at, dict):
        raise ProtocolError("bad_message", "at must be an object with p and yaw")
    return appearance, check_position(at.get("p")), check_yaw(at.get("yaw", 0)), check_pitch(at.get("pitch", 0))


def check_move(message):
    """Return ``(position, yaw, pitch)`` from a move message."""
    return check_position(message.get("p")), check_yaw(message.get("yaw", 0)), check_pitch(message.get("pitch", 0))


def check_say(message):
    """Return the cleaned text of a say message."""
    text = message.get("text")
    if not isinstance(text, str):
        raise ProtocolError("bad_message", "text must be a string")
    text = clean_text(text, MAX_SAY_LENGTH)
    if not text:
        raise ProtocolError("bad_message", "nothing to say")
    return text
