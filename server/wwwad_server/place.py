"""What the server knows about one place.

The server does not know the shape of a world: no walls, no floors. It knows
a box the world fits inside, how fast a visitor can move, and the place's
arrival points. That is enough to refuse positions that are impossible.

A place is described by a small JSON file, for example scenes/amagasa/place.json:

    {
      "name": "Amagasa Street",
      "bounds": {"min": [-80, -5, -120], "max": [80, 40, 130]},
      "max_speed": 5.4,
      "height_counts": false,
      "arrivals": [
        {"name": "The street", "p": [0.6, 0, 58], "yaw": 0},
        ...
      ]
    }

The first arrival point is the default.

The same file may list the site's static files, under "static". This module
does not read that: static.py does.

"height_counts" may be left out, and then it is false. It says how the
distance of a move is measured when the server asks whether anyone could
have gone that far in the time:

    false   along the ground only. For places walked on foot, where stairs,
            lifts and drops are the site's business and a fall is faster
            than anyone runs.
    true    in all three directions. For places whose visitors go up and
            down as freely as along: swimming, flying.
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
class Place:
    name: str
    bounds_min: list
    bounds_max: list
    max_speed: float  # metres per second, the fastest a visitor can run
    arrivals: list
    height_counts: bool = False  # is a move's distance measured up and down as well as along?

    @property
    def default_arrival(self):
        return self.arrivals[0]

    def contains(self, p):
        """Is the position inside the box the world fits in?"""
        return all(low <= value <= high for value, low, high in zip(p, self.bounds_min, self.bounds_max))

    def distance(self, a, b):
        """How far a move from ``a`` to ``b`` is, as this place measures it."""
        if self.height_counts:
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
    height_counts = data.get("height_counts", False)
    if not isinstance(height_counts, bool):
        raise ValueError(f"{path}: height_counts must be true or false")
    place = Place(
        name=data["name"],
        bounds_min=[float(n) for n in data["bounds"]["min"]],
        bounds_max=[float(n) for n in data["bounds"]["max"]],
        max_speed=float(data["max_speed"]),
        arrivals=arrivals,
        height_counts=height_counts,
    )
    for arrival in arrivals:
        if not place.contains(arrival.p):
            raise ValueError(f"{path}: arrival point {arrival.name!r} is outside the bounds")
    return place
