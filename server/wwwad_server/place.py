"""What the server knows about one place.

The server does not know the shape of a world: no walls, no floors. It knows
a box the world fits inside, how fast a visitor can move, and the place's
arrival points. That is enough to refuse positions that are impossible.

A place is described by a small JSON file, for example scenes/amagasa/place.json:

    {
      "name": "Amagasa Street",
      "bounds": {"min": [-80, -5, -120], "max": [80, 40, 130]},
      "max_speed": 5.4,
      "max_speed_counts_height": false,
      "arrivals": [
        {"name": "The street", "p": [0.6, 0, 58], "yaw": 0},
        ...
      ]
    }

The first arrival point is the default.

The same file may list the site's static files, under "static". This module
does not read that: static.py does.

"max_speed_counts_height" may be left out, and then it is false. It is about
the speed check and nothing else: how the distance of a move is measured
when the server asks whether anyone could have gone that far in the time.

    false   along the ground only. For places walked on foot, where stairs,
            lifts and drops are the site's business and a fall is faster
            than anyone runs.
    true    in all three directions. For places whose visitors go up and
            down as freely as along: swimming, flying.

Until 21 December 2026 this was called "height_counts", and it also decided
how the distance between a voice and its listener was measured. That is now
measured in all three directions in every place (voice.py). A file that
still says "height_counts" is refused, with the new name in the message,
so that a place does not lose its check without anyone noticing.

"voice" may be left out, and then the place has no voice. It turns voice on
and says how far it carries (voice.py has what the server does with it):

    "voice": {"radius": 12, "voices": 4}

    radius            metres. A denizen is sent the sound of those speaking
                      within this distance, measured in a straight line:
                      someone overhead is as far off as they are high.
                      0, or left out, is no voice.
    voices            how many voices one listener is sent at once: the
                      nearest of those speaking. 4 if left out; at least 1.
                      Each is about 25 kbit/s to every listener in earshot,
                      and something for their device to decode, so a large
                      number costs the visitors as well as the server.
    bytes_per_second  what one page may send. 6000 if left out, which is
                      twice what the usual page sends; twice the figure is
                      allowed in one go. More is dropped.
    message_bytes     the largest single message of sound. 1200 if left out.

None of the four has an upper limit: that is the owner's to judge.

"avatars" may be left out, and then it is false: the site takes no figures
of a visitor's own. With

    "avatars": true

a denizen may send a file with a figure in it and be drawn as that
(avatars.py has what the server does, and docs/AVATARS.md the whole of it).
There is nothing else to set: how big a figure may be is the same at every
site, so that one taken here is taken everywhere. Turn it on once the site's
page draws them.
"""

import json
import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Arrival:
    """A named spot where a visitor may appear."""

    name: str
    p: list
    yaw: float


@dataclass(frozen=True)
class Voice:
    """A place's settings for voice. A place with no voice has None in their stead."""

    radius: float               # metres
    voices: int = 4             # how many voices one listener is sent at once
    bytes_per_second: float = 6000.0
    message_bytes: int = 1200

    def as_told(self):
        """These settings as a page is told them, in "welcome"."""
        return {"radius": self.radius, "voices": self.voices,
                "bytes_per_second": self.bytes_per_second, "message_bytes": self.message_bytes}


@dataclass(frozen=True)
class Place:
    name: str
    bounds_min: list
    bounds_max: list
    max_speed: float  # metres per second, the fastest a visitor can run
    arrivals: list
    max_speed_counts_height: bool = False  # the speed check: is a move measured up and down as well as along?
    voice: Voice | None = None   # None: no voice here
    avatars: bool = False        # does the site take figures of a visitor's own?

    @property
    def default_arrival(self):
        return self.arrivals[0]

    def contains(self, p):
        """Is the position inside the box the world fits in?"""
        return all(low <= value <= high for value, low, high in zip(p, self.bounds_min, self.bounds_max))

    def move_distance(self, a, b):
        """How far a move from ``a`` to ``b`` is, for the speed check, as this place measures it."""
        if self.max_speed_counts_height:
            return math.dist(a, b)
        return math.hypot(b[0] - a[0], b[2] - a[2])

    def near_arrival(self, p, within=1.5):
        """Is the position at one of the arrival points, give or take ``within`` metres?"""
        return any(math.dist(p, arrival.p) <= within for arrival in self.arrivals)


def load_place(path):
    """Read a place description from a JSON file."""
    with open(path, encoding="utf-8") as file:
        data = json.load(file)
    arrivals = [Arrival(a["name"], [float(n) for n in a["p"]], float(a.get("yaw", 0))) for a in data["arrivals"]]
    if not arrivals:
        raise ValueError(f"{path}: a place needs at least one arrival point")
    if "height_counts" in data:
        raise ValueError(f'{path}: "height_counts" is now called "max_speed_counts_height": rename it in this file. '
                         "(It is about the speed check only. Voice is measured in three dimensions everywhere.)")
    max_speed_counts_height = data.get("max_speed_counts_height", False)
    if not isinstance(max_speed_counts_height, bool):
        raise ValueError(f"{path}: max_speed_counts_height must be true or false")
    avatars = data.get("avatars", False)
    if not isinstance(avatars, bool):
        raise ValueError(f"{path}: avatars must be true or false")
    place = Place(
        name=data["name"],
        bounds_min=[float(n) for n in data["bounds"]["min"]],
        bounds_max=[float(n) for n in data["bounds"]["max"]],
        max_speed=float(data["max_speed"]),
        arrivals=arrivals,
        max_speed_counts_height=max_speed_counts_height,
        voice=_read_voice(path, data.get("voice")),
        avatars=avatars,
    )
    for arrival in arrivals:
        if not place.contains(arrival.p):
            raise ValueError(f"{path}: arrival point {arrival.name!r} is outside the bounds")
    return place


def _read_voice(path, given):
    """The place file's "voice" as a Voice, or None if the place has no voice.

    Anything wrong is refused when the server starts, and not put right
    quietly: a misspelt setting would otherwise leave an owner wondering
    why nobody can be heard.
    """
    if given is None:
        return None
    if not isinstance(given, dict):
        raise ValueError(f'{path}: voice must be an object, such as {{"radius": 12}}')
    unknown = sorted(set(given) - {"radius", "voices", "bytes_per_second", "message_bytes"})
    if unknown:
        raise ValueError(f"{path}: voice has no setting called {', '.join(unknown)}")

    def number(name, default, whole=False):
        value = given.get(name, default)
        # bool is a kind of int in Python, and true is not a number of metres.
        kinds = int if whole else (int, float)
        if isinstance(value, bool) or not isinstance(value, kinds) or not math.isfinite(value):
            raise ValueError(f"{path}: voice.{name} must be a {'whole ' if whole else ''}number")
        return value

    radius = number("radius", 0)
    voices = number("voices", Voice.voices, whole=True)
    bytes_per_second = number("bytes_per_second", Voice.bytes_per_second)
    message_bytes = number("message_bytes", Voice.message_bytes, whole=True)
    if radius < 0:
        raise ValueError(f"{path}: voice.radius cannot be less than 0")
    if voices < 1:
        raise ValueError(f"{path}: voice.voices must be at least 1")
    if bytes_per_second <= 0 or message_bytes <= 0:
        raise ValueError(f"{path}: voice.bytes_per_second and voice.message_bytes must be more than 0")
    if radius == 0:
        return None  # voice is off, as if nothing had been said
    return Voice(float(radius), voices, float(bytes_per_second), message_bytes)
