"""Avatars: a figure of a visitor's own, read from a file and made plain.

Someone may ask to be drawn as a figure they bring, in a file. This reads
such a file, checks it against the limits, and writes it out again in a plain
form of our own that a page can draw from with very little code. A file that
is not taken is refused with the reason, and where a limit was passed, with
the number that passed it, since whoever chose the file can often mend it.

    avatar = read_avatar(the_bytes)     # or raises Refused
    avatar = read_avatar(the_bytes, seconds=3)      # the same, giving up on a file that takes longer to check
    avatar.plain                        # bytes: what a page is sent
    avatar.report                       # what the file came to, for its maker

    python -m wwwad_server.avatar figure.glb        # the same check, for someone making one

Nothing here touches the network or a disk: this is the reader and nothing
else. avatars.py keeps what it makes and app.py takes files in and serves
the plain form (docs/AVATARS.md has the whole). It is written to be handed
any bytes at all by a stranger.

The file is a glTF binary (.glb), and only this much of it is read:

  - shapes made of triangles, each in one flat colour (its material's base
    colour). Pictures on surfaces, lights, cameras and shapes that change by
    blending are not read;
  - what moves: nodes one inside another, each with a place, a turn and a
    size, and skins, where a point is held by up to four of them;
  - movements with agreed names: stand, walk, run, swim, and always (one that
    never stops, and plays beside whichever of the others is current).
    Capitals do not matter. Movements under other names are left out;
    a movement begins at its earliest key, whatever time the file gives it;
  - for walk, run and swim, the speed in metres a second that the movement
    suits when played as made: a number called "speed" in the movement's
    "extras". A page plays the movement faster or slower by it, so that feet
    keep step with the ground;
  - where it sees from: a node called "eyes" (capitals do not matter) that
    carries no shape, which in Blender is an Empty put where the eyes are,
    or a bone. Only where it is counts, as the figure stands, and not which
    way it is turned. A site may put its wearer's view there. A file need
    not have one;
  - its head, which a page tips up and down as its wearer looks: the bone
    that the node called "eyes" hangs from (or is). So a maker who has made
    the eyes a child of the head bone has said which bone the head is, and
    there is nothing more to mark. Eyes that hang from no bone, or from the
    one at the root of the figure, give it no head to tip.

Everything the file holds must be inside it, and stored plainly: a file that
points to other files, or needs an extension to unpack it, is refused. That
is what lets the size of the file bound all it can cost. Two things could
still make a small file large, and each has a limit of its own: one shape
used by many nodes (the limit on triangles), and one row of keys used by many
movements (the limit on keys).

The figure is in metres, stands on y = 0 and faces +z, as glTF has it.

How big it may be: 1 m wide, 2 m tall and 2 m long. Width and length are
measured about the upright line through the file's own middle (x = 0, z = 0),
twice whichever side reaches further, since that is the line a site turns the
figure about. A figure that fits is drawn as it is, one that does not is made
smaller until it does, and one whose greatest measure is under 0.3 m is made
larger up to that. It is measured at sixteen moments of every movement (and
at eight of "always" for each), which finds the reach of an honest file. A
file made to cheat could be bigger between those moments.

The plain form (version 1) is, in order:

    "WWAV"                      four bytes
    version                     a whole number in four bytes: 1
    length of the header        a whole number in four bytes
    the header                  JSON, with spaces after it up to a multiple of four bytes
    the numbers                 rows of numbers, each row starting at a multiple of four bytes

Every number is stored low byte first. The header says how long each row is:

    {"nodes": N, "bones": B, "points": P, "triangles": T,
     "parts": [{"colour": "#rrggbb", "triangles": how many}, ...],
     "movements": {"walk": {"seconds": 1.05, "speed": 1.5,      (speed is null if the file does not say)
                            "tracks": [[node, "t" or "r" or "s", keys, 1 if it steps or 0], ...]}, ...},
     "size": {"wide": .., "tall": .., "long": ..},     metres, over every movement, before scaling
     "scale": 1.0,                                     what to multiply the figure by to draw it
     "top": 1.8,                                       how high it stands (not moving about), after scaling
     "reach": {"ahead": 0.2, "behind": 0.25},          how far it reaches ahead of its middle and behind it as it
                                                       stands (not moving about), after scaling
     "eyes": [0, 1.62, 0.08],                          where it sees from as it stands, after scaling: metres to its
                                                       left, up, and ahead of its middle. null if the file does not say
     "head": 4}                                        the node that a page tips as the wearer looks up or down: the
                                                       one the eyes hang from. null if there is none

and the rows are:

    1. for each node, its parent              N whole numbers of two bytes; -1 is the figure itself
    2. for each node, how it rests            N times ten: a place (3), a turn (4, a quaternion x y z w), a size (3)
    3. for each bone, its node                B whole numbers of two bytes; -1 is the figure itself
    4. for each bone, a matrix                B times twelve: three rows of four, which takes a point from where
                                              the row of points has it to that node's own space
    5. the points at rest                     P times three
    6. for each point, the bones holding it   P times four, a byte each
    7. for each point, how much each holds    P times four; they add up to 1
    8. the triangles                          T times three whole numbers of two bytes: points. They are in the
                                              order of "parts": the first part's triangles, then the next's
    9. for each movement in the header's order, for each of its tracks in order:
       the times of its keys (as many as it has keys), then their values (three numbers a key, four for a turn)

Rows 2, 4, 5, 7 and 9 are four-byte floating point numbers. Nodes come
parents first. To draw the figure at some moment: give each node its rest, or
what a movement's track says for it at that moment; work out where each node
is from its parent's; a bone's matrix is then its node's times row 4; and a
point is the sum, over the bones holding it, of that bone's matrix applied to
the point, times how much the bone holds it.

Giles reads this file. It is long because a file from a stranger has many
ways to be wrong, and each is met with a plain refusal.
"""

import bisect
import json
import math
import struct
import time
from dataclasses import dataclass

# The limits. All provisional (27 December 2026): they are to be settled by
# making avatars and by trying them on an old phone.
MAX_BYTES = 256 * 1024
MAX_TRIANGLES = 5000
MAX_BONES = 128             # nodes that move or hold points, and bones, each
MAX_MOVEMENTS = 8
MAX_SECONDS = 10.0          # the length of one movement
MAX_KEYS = 20000            # over all movements; a file within MAX_BYTES and stored honestly cannot reach it
BOX_WIDE, BOX_TALL, BOX_LONG = 1.0, 2.0, 2.0    # metres
SMALLEST = 0.3              # a figure whose greatest measure is under this is made larger

MOVEMENTS = ("stand", "walk", "run", "swim", "always")
PACED = ("walk", "run", "swim")     # the ones that cover ground, and so may say what speed they suit

# How many moments of each movement the figure is measured at.
MOMENTS = 16
ALWAYS_MOMENTS = 8

PLAIN_VERSION = 1


class Refused(Exception):
    """The file is not taken. The message is for whoever chose the file."""


@dataclass(frozen=True)
class Avatar:
    plain: bytes    # the plain form: what a page is sent
    report: dict    # what the file came to: counts, size, movements, and notes for its maker


def read_avatar(data, seconds=None):
    """Read a glTF binary and return it as an Avatar, or raise Refused.

    With ``seconds``, a file that takes longer than that to check is
    refused. The limits above bound the work a file can ask for, and this
    is for a server that must not be kept busy by one all the same. It is
    looked at where the time goes, in the measuring, so a file can run a
    little over.
    """
    if len(data) > MAX_BYTES:
        raise Refused(f"file: {len(data)} bytes, limit {MAX_BYTES}")
    try:
        return _read(bytes(data), None if seconds is None else time.monotonic() + seconds)
    except Refused:
        raise
    # The file's own description of itself is JSON from a stranger: any part
    # of it may be missing or be the wrong kind of thing. What is foreseen is
    # refused by name below; whatever is not ends here, and is refused too.
    except (KeyError, IndexError, TypeError, ValueError, AttributeError, ArithmeticError, RecursionError,
            struct.error) as error:
        raise Refused(f"not a file this can read ({type(error).__name__}: {str(error)[:80]})") from None


def _read(data, give_up_at):
    doc, binary = _open(data)
    needs = doc.get("extensionsRequired") or []
    if needs:
        raise Refused(f"it needs {_tidy(needs[0])} to be read, and nothing of that kind is")
    notes = []
    numbers = _Numbers(doc, binary)
    nodes, parent, order = _tree(doc)
    wanted = _wanted_movements(doc, notes)
    figure = _shapes(doc, numbers, nodes, parent, order, _moved_by(wanted, nodes), notes)
    _movements(figure, wanted, numbers, nodes, notes)
    size, top, reach = _measure(figure, give_up_at)
    scale = _scale(size)
    eyes, head = _eyes(nodes, parent, order, figure, size, top, reach, scale, notes)
    reach = {"ahead": round(reach[0] * scale, 4), "behind": round(reach[1] * scale, 4)}
    plain = _plain(figure, size, scale, top * scale, reach, eyes, head)
    report = {
        "bytes": len(data), "plain_bytes": len(plain),
        "triangles": len(figure.triangles), "points": len(figure.points), "bones": max(len(figure.nodes), len(figure.bones)),
        "movements": {name: {"seconds": round(m.seconds, 3), "speed": m.speed} for name, m in figure.movements.items()},
        "size": size, "scale": round(scale, 4), "top": round(top * scale, 3), "reach": reach, "eyes": eyes, "head": head, "notes": notes,
    }
    return Avatar(plain, report)


# --- small checks on what the file says ----------------------------------------------------------------------------

def _index(value, count, what):
    """``value`` as a position in a list ``count`` long, or Refused.

    Python would take -1 as "the last one" and True as 1; the file means
    neither.
    """
    if type(value) is not int or not 0 <= value < count:
        raise Refused(f"{what}: {_tidy(value)} is not one of the {count} there are")
    return value


def _whole(value, what):
    if type(value) is not int or value < 0:
        raise Refused(f"{what}: {_tidy(value)} is not a whole number")
    return value


def _floats(value, count, what):
    """A list of exactly ``count`` ordinary numbers, as floats."""
    if not isinstance(value, (list, tuple)) or len(value) != count:
        raise Refused(f"{what}: not {count} numbers")
    for number in value:
        if type(number) not in (int, float) or not math.isfinite(number):
            raise Refused(f"{what}: {_tidy(number)} is not a number")
    return tuple(float(number) for number in value)


def _listed(value, what):
    if value is None:
        return []
    if not isinstance(value, list):
        raise Refused(f"{what}: not a list")
    return value


def _tidy(value):
    """Something from the file, made safe to put in a message: plain characters, and not many."""
    text = value if isinstance(value, str) else repr(value)
    return "".join(c if c.isascii() and (c.isalnum() or c in " _-.") else "?" for c in text[:40])


# --- the file and the numbers in it --------------------------------------------------------------------------------

def _open(data):
    """The two parts of a glTF binary: its description of itself (JSON), and its numbers."""
    if len(data) < 20 or data[:4] != b"glTF":
        raise Refused("not a glTF binary file (.glb)")
    version, length = struct.unpack_from("<II", data, 4)
    if version != 2:
        raise Refused(f"glTF version {version}; only version 2 is read")
    if length > len(data):
        raise Refused("the file is cut short")
    doc = binary = None
    at = 12
    while at + 8 <= length:
        size, kind = struct.unpack_from("<II", data, at)
        at += 8
        if at + size > length:
            raise Refused("the file is cut short")
        if kind == 0x4E4F534A and doc is None:          # "JSON"
            doc = _json(data[at:at + size])
        elif kind == 0x004E4942 and binary is None:     # "BIN"
            binary = data[at:at + size]
        at += size
    if doc is None or binary is None:
        raise Refused("a file with no description of itself, or with no numbers")
    buffers = _listed(doc.get("buffers"), "buffers")
    if len(buffers) != 1 or "uri" in buffers[0]:
        raise Refused("a file that points to other files; everything must be inside the one file")
    return doc, binary


def _json(raw):
    def not_a_number(name):
        raise Refused(f"{name} where a number should be")
    try:
        doc = json.loads(raw.decode("utf-8"), parse_constant=not_a_number)
    except (ValueError, RecursionError):
        raise Refused("the file's description of itself is not JSON") from None
    if not isinstance(doc, dict):
        raise Refused("the file's description of itself is not JSON of the right kind")
    return doc


class _Numbers:
    """The rows of numbers in the file, found through the file's own index of them (its "accessors")."""

    CODE = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}   # as the struct module calls them
    ACROSS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}

    def __init__(self, doc, binary):
        self.accessors = _listed(doc.get("accessors"), "accessors")
        self.views = _listed(doc.get("bufferViews"), "bufferViews")
        self.binary = binary
        self.read_already = {}

    def count(self, index, what):
        """How many entries a row has, without reading it."""
        return _whole(self.accessors[_index(index, len(self.accessors), what)].get("count"), what)

    def read(self, index, shape, codes, what):
        """A row as one flat tuple. ``shape`` is what each entry must be ("VEC3"), ``codes`` how it may be stored."""
        accessor = self.accessors[_index(index, len(self.accessors), what)]
        key = (index, shape, codes)
        if key in self.read_already:
            return self.read_already[key]
        if "sparse" in accessor:
            raise Refused(f"{what}: stored sparsely, which is not read")
        if accessor.get("type") != shape:
            raise Refused(f"{what}: {_tidy(accessor.get('type'))} where {shape} is needed")
        code = self.CODE.get(accessor.get("componentType"))
        if code is None or code not in codes:
            raise Refused(f"{what}: numbers stored in a way that is not read here")
        count = _whole(accessor.get("count"), what)
        # A row with no place in the file would be a row of zeros: a few bytes
        # of description for as many numbers as it cared to claim.
        view = self.views[_index(accessor.get("bufferView"), len(self.views), what)]
        if view.get("buffer", 0) != 0:
            raise Refused(f"{what}: numbers that are not in this file")
        across = self.ACROSS[shape]
        size = struct.calcsize(code) * across
        stride = view.get("byteStride", size)
        if type(stride) is not int or not size <= stride <= 252:
            raise Refused(f"{what}: numbers spaced in a way that is not read")
        view_start = _whole(view.get("byteOffset", 0), what)
        start = view_start + _whole(accessor.get("byteOffset", 0), what)
        end = min(view_start + _whole(view.get("byteLength"), what), len(self.binary))
        if count and start + (count - 1) * stride + size > end:
            raise Refused(f"{what}: numbers past the end of the file")
        if stride == size:
            values = struct.unpack_from(f"<{count * across}{code}", self.binary, start)
        else:
            values = tuple(v for k in range(count) for v in struct.unpack_from(f"<{across}{code}", self.binary, start + k * stride))
        if code == "f":
            if not all(map(math.isfinite, values)):
                raise Refused(f"{what}: something that is not a number")
        elif accessor.get("normalized"):
            # Whole numbers standing for fractions: the greatest stands for 1.
            most = {"b": 127, "B": 255, "h": 32767, "H": 65535, "I": 4294967295}[code]
            values = tuple(max(v / most, -1.0) for v in values)
        self.read_already[key] = values
        return values


# --- matrices -------------------------------------------------------------------------------------------------------
# A matrix here is twelve numbers, three rows of four: what it does to a point
# (x, y, z) is, for each row (a, b, c, d), a*x + b*y + c*z + d.

IDENTITY = (1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0)


def _compose(place, turn, size):
    """The matrix that sizes a thing, then turns it (a quaternion x, y, z, w), then puts it at ``place``."""
    x, y, z, w = turn
    xx, yy, zz, xy, xz, yz, wx, wy, wz = x * x, y * y, z * z, x * y, x * z, y * z, w * x, w * y, w * z
    sx, sy, sz = size
    return ((1 - 2 * (yy + zz)) * sx, 2 * (xy - wz) * sy, 2 * (xz + wy) * sz, place[0],
            2 * (xy + wz) * sx, (1 - 2 * (xx + zz)) * sy, 2 * (yz - wx) * sz, place[1],
            2 * (xz - wy) * sx, 2 * (yz + wx) * sy, (1 - 2 * (xx + yy)) * sz, place[2])


def _then(a, b):
    """The matrix that does ``b`` to a point and then ``a``."""
    return (a[0] * b[0] + a[1] * b[4] + a[2] * b[8], a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
            a[0] * b[2] + a[1] * b[6] + a[2] * b[10], a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
            a[4] * b[0] + a[5] * b[4] + a[6] * b[8], a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
            a[4] * b[2] + a[5] * b[6] + a[6] * b[10], a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
            a[8] * b[0] + a[9] * b[4] + a[10] * b[8], a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
            a[8] * b[2] + a[9] * b[6] + a[10] * b[10], a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11])


def _apply(m, x, y, z):
    return (m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11])


def _from_file(m, what):
    """A matrix as glTF stores one: sixteen numbers, a column at a time, the last row being 0 0 0 1."""
    if abs(m[3]) > 1e-4 or abs(m[7]) > 1e-4 or abs(m[11]) > 1e-4 or abs(m[15] - 1) > 1e-4:
        raise Refused(f"{what}: a matrix that does more than move, turn, size and slant")
    return (m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14])


def _unit(turn, what):
    """A turn (a quaternion) brought to length one, as it must be to be a turn."""
    length = math.sqrt(sum(v * v for v in turn))
    if length < 1e-6:
        raise Refused(f"{what}: a turn of no length")
    return tuple(v / length for v in turn)


# --- the nodes ------------------------------------------------------------------------------------------------------

def _tree(doc):
    """The nodes of the file's scene: the list, each one's parent (-1 for none), and an order with parents first."""
    nodes = _listed(doc.get("nodes"), "nodes")
    scenes = _listed(doc.get("scenes"), "scenes")
    scene = scenes[_index(doc.get("scene", 0), len(scenes), "the scene")]
    parent, order = {}, []
    waiting = [(root, -1) for root in reversed(_listed(scene.get("nodes"), "the scene's nodes"))]
    while waiting:
        node, above = waiting.pop()
        _index(node, len(nodes), "a node")
        if node in parent:
            raise Refused("a node that hangs from two places, or from itself")
        parent[node] = above
        order.append(node)
        for child in reversed(_listed(nodes[node].get("children"), "a node's children")):
            waiting.append((child, node))
    return nodes, parent, order


def _rest(node, what):
    """How a node rests: its place, its turn and its size."""
    return (_floats(node.get("translation", (0, 0, 0)), 3, what),
            _unit(_floats(node.get("rotation", (0, 0, 0, 1)), 4, what), what),
            _floats(node.get("scale", (1, 1, 1)), 3, what))


def _local(node, what):
    """A node's matrix within its parent."""
    if "matrix" in node:
        return _from_file(_floats(node["matrix"], 16, what), what)
    return _compose(*_rest(node, what))


# --- the figure -----------------------------------------------------------------------------------------------------

class _Figure:
    """What is gathered from the file, in the shape the plain form has."""

    def __init__(self):
        self.nodes = []         # (parent, place, turn, size), parents first; these are what move
        self.place = {-1: -1}   # a node's number in the file -> its number in self.nodes
        self.bones = []         # (node in the file, matrix)
        self.points = []        # ((x, y, z), ((bone, how much), ...))
        self.parts = {}         # "#rrggbb" -> the triangles of that colour, each three points
        self.movements = {}     # name -> _Movement

    @property
    def triangles(self):
        return [triangle for triangles in self.parts.values() for triangle in triangles]


@dataclass
class _Movement:
    seconds: float
    speed: float | None
    tracks: list    # (node in self.nodes, "t" "r" or "s", times, values, steps)


def _wanted_movements(doc, notes):
    """The file's movements that have one of the agreed names: [(name, the file's own entry for it)]."""
    wanted, others = {}, []
    for entry in _listed(doc.get("animations"), "animations"):
        called = entry.get("name") if isinstance(entry.get("name"), str) else ""
        name = called.strip().lower()
        if name not in MOVEMENTS:
            others.append(_tidy(called) or "(no name)")
        elif name in wanted:
            raise Refused(f"two movements called {name}")
        else:
            wanted[name] = entry
    if others:
        notes.append(f"movements left out, not being called one of {', '.join(MOVEMENTS)}: {', '.join(others[:8])}")
    if len(wanted) > MAX_MOVEMENTS:
        raise Refused(f"movements: {len(wanted)}, limit {MAX_MOVEMENTS}")
    return list(wanted.items())


_PATHS = {"translation": "t", "rotation": "r", "scale": "s"}


def _moved_by(wanted, nodes):
    """The nodes that some wanted movement moves."""
    moved = set()
    for _name, entry in wanted:
        for channel in _listed(entry.get("channels"), "a movement's channels"):
            target = channel.get("target", {})
            if target.get("path") in _PATHS and target.get("node") is not None:
                moved.add(_index(target["node"], len(nodes), "what a movement moves"))
    return moved


def _shapes(doc, numbers, nodes, parent, order, moved, notes):
    """Every shape in the scene, gathered into one list of points and one of triangles."""
    meshes = _listed(doc.get("meshes"), "meshes")
    skins = _listed(doc.get("skins"), "skins")
    materials = _listed(doc.get("materials"), "materials")
    carrying = [node for node in order if nodes[node].get("mesh") is not None]

    # Count before reading. One shape may be used by any number of nodes, so
    # a small file can ask for a great many triangles; the count costs
    # nothing, and stops that before anything is built.
    counted = {}
    for node in carrying:
        mesh = _index(nodes[node]["mesh"], len(meshes), "a node's shape")
        if mesh not in counted:
            counted[mesh] = sum(_triangle_count(p, numbers) for p in _listed(meshes[mesh].get("primitives"), "a shape's parts"))
    triangles = sum(counted[nodes[node]["mesh"]] for node in carrying)
    if triangles > MAX_TRIANGLES:
        raise Refused(f"triangles: {triangles}, limit {MAX_TRIANGLES}")
    if triangles == 0:
        raise Refused("a file with no shape in it")

    jointed = set()
    for node in carrying:
        if nodes[node].get("skin") is not None:
            skin = skins[_index(nodes[node]["skin"], len(skins), "a node's skin")]
            jointed.update(_index(j, len(nodes), "a skin's joint") for j in _listed(skin.get("joints"), "a skin's joints"))
    if not jointed <= parent.keys():
        raise Refused("a skin held by nodes that are not in the scene")

    figure = _Figure()
    bone_of = {}        # what a bone is (a skin's joint, or a node carrying a shape) -> its number
    point_of = {}       # a point and what holds it -> its number, so that the same point twice is one point

    def bone(key, node, matrix):
        if key not in bone_of:
            bone_of[key] = len(figure.bones)
            figure.bones.append((node, matrix))
        return bone_of[key]

    textured = False
    for node in carrying:
        entry = nodes[node]
        if entry.get("skin") is not None:
            # A skin: each point is held by some of the skin's joints. Where
            # the node itself is makes no difference to a skinned shape.
            skin = skins[entry["skin"]]
            joints = skin["joints"]
            if skin.get("inverseBindMatrices") is not None:
                rows = numbers.read(skin["inverseBindMatrices"], "MAT4", "f", "a skin's matrices")
                if len(rows) != 16 * len(joints):
                    raise Refused("a skin without a matrix for each of its joints")
                matrices = [_from_file(rows[k * 16:k * 16 + 16], "a skin's matrix") for k in range(len(joints))]
            else:
                matrices = [IDENTITY] * len(joints)
            mine = [bone(("skin", entry["skin"], k), joints[k], matrices[k]) for k in range(len(joints))]
            fold = None
        else:
            # No skin: the shape is carried whole by the nearest node, at or
            # above its own, that moves. Nodes between that never move are
            # worked into the points here, and are then not needed again.
            carrier, fold = node, None
            while carrier >= 0 and carrier not in moved and carrier not in jointed:
                local = _local(nodes[carrier], "a node")
                fold = local if fold is None else _then(local, fold)
                carrier = parent[carrier]
            mine = [bone(("node", carrier), carrier, IDENTITY)]

        for primitive in meshes[entry["mesh"]]["primitives"]:
            if primitive.get("mode", 4) != 4:
                if "lines and loose points are not drawn" not in notes:
                    notes.append("lines and loose points are not drawn")
                continue
            attributes = primitive.get("attributes", {})
            positions = numbers.read(attributes.get("POSITION"), "VEC3", "f", "a shape's points")
            count = len(positions) // 3
            if primitive.get("indices") is not None:
                corners = numbers.read(primitive["indices"], "SCALAR", "BHI", "a shape's triangles")
                if corners and max(corners) >= count:
                    raise Refused("a triangle with a corner that is not one of the shape's points")
            else:
                corners = range(count)
            if entry.get("skin") is not None:
                holders = numbers.read(attributes.get("JOINTS_0"), "VEC4", "BH", "which joints hold a point")
                shares = _shares(numbers, attributes.get("WEIGHTS_0"))
                if len(holders) != count * 4 or len(shares) != count * 4:
                    raise Refused("a skinned shape without joints and weights for each of its points")
                if "JOINTS_1" in attributes and "a point is held by four joints at most; more were left out" not in notes:
                    notes.append("a point is held by four joints at most; more were left out")
            material = materials[_index(primitive["material"], len(materials), "a shape's material")] if primitive.get("material") is not None else {}
            colour = _colour(material)
            textured = textured or "baseColorTexture" in material.get("pbrMetallicRoughness", {})
            into = figure.parts.setdefault(colour, [])

            def point(k):
                x, y, z = positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]
                if entry.get("skin") is not None:
                    held = _held(holders[k * 4:k * 4 + 4], shares[k * 4:k * 4 + 4], mine)
                else:
                    held = ((mine[0], 1.0),)
                    if fold is not None:
                        x, y, z = _apply(fold, x, y, z)
                key = (x, y, z, held)
                if key not in point_of:
                    point_of[key] = len(figure.points)
                    figure.points.append(((x, y, z), held))
                return point_of[key]

            for k in range(0, len(corners) - 2, 3):
                into.append((point(corners[k]), point(corners[k + 1]), point(corners[k + 2])))
    if textured:
        notes.append("pictures on surfaces are not read: each part is drawn in its material's one colour")

    # The nodes to keep are those that hold a bone, and whatever is above
    # them. ``order`` has parents first, and so does what is kept.
    keep = set()
    for node, _matrix in figure.bones:
        while node >= 0 and node not in keep:
            keep.add(node)
            node = parent[node]
    for node in order:
        if node in keep:
            if "matrix" in nodes[node]:
                raise Refused("a node that moves, or has moving parts below it, given as a matrix")
            figure.place[node] = len(figure.nodes)
            figure.nodes.append((figure.place[parent[node]], *_rest(nodes[node], "a node")))
    if len(figure.nodes) > MAX_BONES or len(figure.bones) > MAX_BONES:
        raise Refused(f"bones: {max(len(figure.nodes), len(figure.bones))}, limit {MAX_BONES}")
    return figure


def _triangle_count(primitive, numbers):
    if primitive.get("mode", 4) != 4:
        return 0
    if primitive.get("indices") is not None:
        return numbers.count(primitive["indices"], "a shape's triangles") // 3
    return numbers.count(primitive.get("attributes", {}).get("POSITION"), "a shape's points") // 3


def _shares(numbers, index):
    """How much each joint holds each point: stored as fractions, or as whole numbers standing for fractions."""
    accessor = numbers.accessors[_index(index, len(numbers.accessors), "how much each joint holds a point")]
    if accessor.get("componentType") != 5126 and not accessor.get("normalized"):
        raise Refused("how much each joint holds a point: whole numbers that do not stand for fractions")
    return numbers.read(index, "VEC4", "fBH", "how much each joint holds a point")


def _held(holders, shares, mine):
    """What holds one point: ((bone, how much), ...), adding up to 1."""
    total = sum(shares)
    if min(shares) < 0 or total <= 0:
        raise Refused("a point that no joint holds")
    held = {}
    for joint, share in zip(holders, shares):
        if share > 0:
            if joint >= len(mine):
                raise Refused("a point held by a joint the skin has not got")
            held[mine[joint]] = held.get(mine[joint], 0.0) + share / total
    return tuple(sorted(held.items()))


def _colour(material):
    """A material's base colour as "#rrggbb". glTF keeps colours as amounts of light; a screen's are not that."""
    factor = _floats(material.get("pbrMetallicRoughness", {}).get("baseColorFactor", (1, 1, 1, 1)), 4, "a colour")
    out = "#"
    for light in factor[:3]:
        light = min(1.0, max(0.0, light))
        shown = light * 12.92 if light <= 0.0031308 else 1.055 * light ** (1 / 2.4) - 0.055
        out += f"{round(shown * 255):02x}"
    return out


# --- the movements --------------------------------------------------------------------------------------------------

def _movements(figure, wanted, numbers, nodes, notes):
    """Read the wanted movements into ``figure``: for each, the tracks that move a node the figure kept."""
    keys = 0
    for name, entry in wanted:
        samplers = _listed(entry.get("samplers"), "a movement's samplers")
        tracks, seen, seconds = [], set(), 0.0
        for channel in _listed(entry.get("channels"), "a movement's channels"):
            target = channel.get("target", {})
            path = _PATHS.get(target.get("path"))
            if path is None or target.get("node") is None:
                continue        # it changes a shape's blend, which is not read
            if _index(target["node"], len(nodes), "what a movement moves") not in figure.place:
                continue        # it moves something that nothing hangs from
            node = figure.place[target["node"]]
            if (node, path) in seen:
                raise Refused(f"{name}: it moves one thing two ways at once")
            seen.add((node, path))
            sampler = samplers[_index(channel.get("sampler"), len(samplers), "a movement's sampler")]
            joined = sampler.get("interpolation", "LINEAR")
            if joined not in ("LINEAR", "STEP"):
                raise Refused(f"{name}: keys joined by curves, which are not read. Save it with a key for every frame (sampled)")
            # Counted before they are read: one row of keys may be named by
            # any number of tracks, and each would be written out in full.
            keys += numbers.count(sampler.get("input"), "a movement's times")
            if keys > MAX_KEYS:
                raise Refused(f"keys: more than {MAX_KEYS} over all movements, which is the limit")
            times = numbers.read(sampler.get("input"), "SCALAR", "f", "a movement's times")
            across = 4 if path == "r" else 3
            values = numbers.read(sampler.get("output"), "VEC4" if path == "r" else "VEC3", "f", "a movement's keys")
            if not times or len(values) != len(times) * across:
                raise Refused(f"{name}: a track without a value for each of its times")
            if times[0] < 0 or any(later <= earlier for earlier, later in zip(times, times[1:])):
                raise Refused(f"{name}: times that do not run forward")
            if path == "r":
                values = tuple(v for k in range(len(times)) for v in _unit(values[k * 4:k * 4 + 4], name))
            seconds = max(seconds, times[-1])
            tracks.append((node, path, times, values, joined == "STEP"))
        # A movement begins at its first key. A modelling program that
        # numbers its frames from one (Blender does) writes the first key
        # a frame late, and played round and round as written the figure
        # would stand still for that frame at every turn.
        late = min((times[0] for _node, _path, times, _values, _steps in tracks), default=0.0)
        if late > 0:
            slid, seconds = [], 0.0
            for node, path, times, values, steps in tracks:
                # Taking one number from another leaves one that four bytes
                # may not hold exactly, and two times a hair apart can come
                # out of that the same. So they are made what a page will
                # be sent, and looked at again.
                times = _single([t - late for t in times])
                if any(later <= earlier for earlier, later in zip(times, times[1:])):
                    raise Refused(f"{name}: keys too close together in time to tell apart")
                seconds = max(seconds, times[-1])
                slid.append((node, path, times, values, steps))
            tracks = slid
        if seconds > MAX_SECONDS:
            raise Refused(f"{name}: {seconds:.2f} seconds long, limit {MAX_SECONDS:g}")
        speed = None
        if name in PACED:
            said = entry.get("extras", {}).get("speed") if isinstance(entry.get("extras"), dict) else None
            if type(said) in (int, float) and math.isfinite(said) and 0 < said <= 100:
                speed = float(said)
            else:
                notes.append(f"{name} does not say what speed it suits (a number, \"speed\", in its extras): it will be played as made")
        figure.movements[name] = _Movement(seconds, speed, tracks)


def _single(values):
    """Numbers as they are once written in four bytes each, which is how a page is sent them."""
    return struct.unpack(f"<{len(values)}f", struct.pack(f"<{len(values)}f", *values))


def _at(track, when):
    """What a track says at a time: between two keys, the value part of the way from one to the other."""
    _node, path, times, values, steps = track
    across = 4 if path == "r" else 3
    last = len(times) - 1
    if when <= times[0]:
        return values[:across]
    if when >= times[last]:
        return values[last * across:]
    k = bisect.bisect_right(times, when) - 1
    a = values[k * across:(k + 1) * across]
    if steps:
        return a
    b = values[(k + 1) * across:(k + 2) * across]
    f = (when - times[k]) / (times[k + 1] - times[k])
    if path != "r":
        return tuple(a[c] + (b[c] - a[c]) * f for c in range(3))
    # A turn: go the short way round from one key to the next, at an even
    # rate. A page must do exactly this too, or it draws what was not checked.
    dot = sum(a[c] * b[c] for c in range(4))
    sign = -1.0 if dot < 0 else 1.0
    dot = abs(dot)
    wa, wb = 1 - f, f
    if dot < 0.9995:
        angle = math.acos(dot)
        wa, wb = math.sin((1 - f) * angle) / math.sin(angle), math.sin(f * angle) / math.sin(angle)
    return _unit(tuple(a[c] * wa + b[c] * wb * sign for c in range(4)), "a turn")


# --- how big it is --------------------------------------------------------------------------------------------------

def _node_matrices(figure, movement, when, always, when_always):
    """A matrix for each of the figure's nodes at one moment: where it is, and how turned and sized."""
    rest = [[place, turn, size] for _parent, place, turn, size in figure.nodes]
    for moving, at in ((movement, when), (always, when_always)):
        if moving is not None:
            at = at % moving.seconds if moving.seconds > 0 else 0.0
            for track in moving.tracks:
                rest[track[0]]["trs".index(track[1])] = _at(track, at)
    world = []
    for (above, *_), (place, turn, size) in zip(figure.nodes, rest):
        local = _compose(place, turn, size)
        world.append(local if above < 0 else _then(world[above], local))
    return world


def _bone_matrices(figure, movement, when, always, when_always):
    """A matrix for each bone at one moment: where it takes the points it holds."""
    world = _node_matrices(figure, movement, when, always, when_always)
    return [matrix if figure.place[node] < 0 else _then(world[figure.place[node]], matrix) for node, matrix in figure.bones]


def _measure(figure, give_up_at=None):
    """How big the figure is over every movement, and how high it stands when it is not moving about.

    Returns ({"wide", "tall", "long"}, top, (how far it reaches ahead of its
    middle as it stands, how far behind)), in metres, before any scaling.
    This is nearly all of the time a file takes, so it is here that one
    which has taken too long is given up on: ``give_up_at`` is when, by
    time.monotonic(), or None for never.
    """
    # Points held by one bone alone, gathered by bone, go quickest; the rest
    # are worked out one at a time.
    alone, shared = {}, []
    for (x, y, z), held in figure.points:
        if len(held) == 1:
            alone.setdefault(held[0][0], []).append((x, y, z))
        else:
            shared.append(((x, y, z), held))

    low, high = [math.inf] * 3, [-math.inf] * 3

    def take(matrices):
        """Widen low and high by where the points are under these matrices, and return how high they reach, how far behind and how far ahead."""
        reach = ([], [], [])        # how far along x, y and z the points are found
        for bone, points in alone.items():
            m = matrices[bone]
            for axis in range(3):
                a, b, c, d = m[axis * 4:axis * 4 + 4]
                along = [a * x + b * y + c * z + d for x, y, z in points]
                reach[axis].append(min(along))
                reach[axis].append(max(along))
        for (x, y, z), held in shared:
            px = py = pz = 0.0
            for bone, share in held:
                m = matrices[bone]
                px += share * (m[0] * x + m[1] * y + m[2] * z + m[3])
                py += share * (m[4] * x + m[5] * y + m[6] * z + m[7])
                pz += share * (m[8] * x + m[9] * y + m[10] * z + m[11])
            reach[0].append(px)
            reach[1].append(py)
            reach[2].append(pz)
        for axis in range(3):
            low[axis], high[axis] = min(low[axis], min(reach[axis])), max(high[axis], max(reach[axis]))
        return max(reach[1]), min(reach[2]), max(reach[2])

    always = figure.movements.get("always")
    turns = ALWAYS_MOMENTS if always is not None and always.seconds > 0 else 1
    doing = [name for name in MOVEMENTS if name != "always" and name in figure.movements]
    if "stand" not in doing:
        doing.append(None)      # with no "stand", a figure stands as the file has it at rest
    top, back, front = -math.inf, math.inf, -math.inf      # as it stands: how high, and how far along z each way
    for name in doing:
        movement = figure.movements.get(name)
        steps = MOMENTS if movement is not None and movement.seconds > 0 else 1
        for i in range(steps):
            for j in range(turns):
                if give_up_at is not None and time.monotonic() >= give_up_at:
                    raise Refused("it took too long to check: an avatar with fewer points or bones will be quicker")
                up, behind, ahead = take(_bone_matrices(figure, movement, movement.seconds * i / steps if movement else 0.0,
                                                        always, always.seconds * (j + i / steps) / turns if always else 0.0))
                if name in ("stand", None):
                    top, back, front = max(top, up), min(back, behind), max(front, ahead)
    if not all(map(math.isfinite, low + high)):
        raise Refused("an avatar too big to measure")
    size = {"wide": round(2 * max(abs(low[0]), abs(high[0])), 4),
            "tall": round(high[1] - min(0.0, low[1]), 4),
            "long": round(2 * max(abs(low[2]), abs(high[2])), 4)}
    return size, top, (max(0.0, front), max(0.0, -back))


EYES = "eyes"       # what the node that marks where a figure sees from is called


def _eyes(nodes, parent, order, figure, size, top, reach, scale, notes):
    """Where the figure sees from as it stands, and which of its nodes is its head. Each is None if the file does not say.

    The first is [left, up, ahead] in metres after scaling. The mark is a
    node called "eyes" that carries no shape. A shape of that name (a pair of
    eyeballs, say) is not it: where such a shape's own middle is says nothing
    of where its points are.

    The second is the number, among the nodes the figure keeps, of the one
    the mark hangs from: a page tips that one up and down as the wearer
    looks. The node at the root of the figure is not taken: tipping it would
    tip the whole figure over about wherever its root happens to be.
    """
    called = [node for node in order if isinstance(nodes[node].get("name"), str) and nodes[node]["name"].strip().lower() == EYES]
    marks = [node for node in called if nodes[node].get("mesh") is None]
    if len(marks) > 1:
        raise Refused('two nodes called "eyes"')
    if not marks:
        if called:
            notes.append('a shape called "eyes" does not say where the figure sees from: a node of that name with no shape does')
        return None, None

    # Where it is within the nearest node above it that the figure keeps
    # (those are the nodes that move), and then where that node is as the
    # figure stands: at the start of "stand", or at rest if it has none.
    node, at = marks[0], (0.0, 0.0, 0.0)
    while node >= 0 and node not in figure.place:
        at = _apply(_local(nodes[node], 'the node called "eyes", or one above it'), *at)
        node = parent[node]
    head = None
    if node >= 0:
        world = _node_matrices(figure, figure.movements.get("stand"), 0.0, figure.movements.get("always"), 0.0)
        at = _apply(world[figure.place[node]], *at)
        if figure.nodes[figure.place[node]][0] >= 0:        # it has a node above it, so it is not the root
            head = figure.place[node]
    if not all(map(math.isfinite, at)):
        raise Refused('the node called "eyes" is too far away to place')
    if head is None and len(figure.nodes) > 1:
        # A figure with bones, whose maker might take it that the head will
        # tip. One with none, or with one alone, has no head to speak of.
        notes.append('the node called "eyes" hangs from no bone but the root: the head will not tip as its wearer looks up and down. '
                     'Make it a child of the head bone')

    # Eyes are in the figure. A mark outside it is brought to the nearest
    # place inside: a page may put its wearer's view there, and a view from
    # outside the figure could be from the far side of a wall.
    half = size["wide"] / 2
    inside = (min(max(at[0], -half), half), min(max(at[1], 0.0), max(top, 0.0)), min(max(at[2], -reach[1]), reach[0]))
    if max(abs(a - b) for a, b in zip(at, inside)) > 1e-6:
        notes.append('the node called "eyes" is outside the figure: it is taken to see from the nearest place inside it')
    return [round(v * scale, 4) + 0.0 for v in inside], head      # + 0.0, so that nothing is written as -0.0


def _scale(size):
    """What to multiply the figure by so that it fits the box, or so that something very small can be seen."""
    wide, tall, long = max(size["wide"], 1e-9), max(size["tall"], 1e-9), max(size["long"], 1e-9)
    fit = min(1.0, BOX_WIDE / wide, BOX_TALL / tall, BOX_LONG / long)
    greatest = max(wide, tall, long)
    return SMALLEST / greatest if greatest * fit < SMALLEST else fit


# --- the plain form -------------------------------------------------------------------------------------------------

def _plain(figure, size, scale, top, reach, eyes, head):
    """The figure in the plain form described at the top of this file."""
    triangles = figure.triangles
    header = {
        "nodes": len(figure.nodes), "bones": len(figure.bones), "points": len(figure.points), "triangles": len(triangles),
        "parts": [{"colour": colour, "triangles": len(of)} for colour, of in figure.parts.items()],
        "movements": {name: {"seconds": m.seconds, "speed": m.speed,
                             "tracks": [[node, path, len(times), 1 if steps else 0] for node, path, times, _values, steps in m.tracks]}
                      for name, m in figure.movements.items()},
        "size": size, "scale": scale, "top": top, "reach": reach, "eyes": eyes, "head": head,
    }
    text = json.dumps(header, separators=(",", ":")).encode("ascii")
    text += b" " * (-len(text) % 4)
    out = [b"WWAV", struct.pack("<II", PLAIN_VERSION, len(text)), text]

    def row(code, values):
        packed = struct.pack(f"<{len(values)}{code}", *values)
        out.append(packed + b"\0" * (-len(packed) % 4))

    row("h", [above for above, *_ in figure.nodes])
    row("f", [v for _above, place, turn, size_ in figure.nodes for v in (*place, *turn, *size_)])
    row("h", [figure.place[node] for node, _matrix in figure.bones])
    row("f", [v for _node, matrix in figure.bones for v in matrix])
    row("f", [v for at, _held in figure.points for v in at])
    row("B", [bone for _at_, held in figure.points for bone in _four(held, 0)])
    row("f", [share for _at_, held in figure.points for share in _four(held, 1)])
    row("H", [corner for triangle in triangles for corner in triangle])
    for movement in figure.movements.values():
        for _node, _path, times, values, _steps in movement.tracks:
            row("f", times)
            row("f", values)
    return b"".join(out)


def _four(held, which):
    """The bones holding a point (which = 0) or how much each holds (which = 1), filled out to four."""
    return [pair[which] for pair in held] + [0] * (4 - len(held))


# --- for someone making one -----------------------------------------------------------------------------------------

def main(argv=None):
    """python -m wwwad_server.avatar FILE [--plain OUT]: say what a file comes to, or why it is not taken."""
    import argparse

    parser = argparse.ArgumentParser(prog="python -m wwwad_server.avatar", description="Check an avatar file as a site's server will.")
    parser.add_argument("file", help="a glTF binary (.glb)")
    parser.add_argument("--plain", metavar="OUT", help="write the plain form, as a page would be sent it, to OUT")
    args = parser.parse_args(argv)
    with open(args.file, "rb") as file:
        data = file.read(MAX_BYTES + 1)
    try:
        avatar = read_avatar(data)
    except Refused as refused:
        print(f"Not taken: {refused}")
        return 1
    r = avatar.report
    print(f"Taken. {r['bytes']} bytes of {MAX_BYTES}; {r['triangles']} triangles of {MAX_TRIANGLES}; "
          f"{r['points']} points; {r['bones']} bones of {MAX_BONES}.")
    print(f"{r['size']['wide']:.2f} m wide, {r['size']['tall']:.2f} tall, {r['size']['long']:.2f} long over every movement "
          f"(the box is {BOX_WIDE:g} by {BOX_TALL:g} by {BOX_LONG:g}): drawn at {r['scale']:.2f} of its size, standing {r['top']:.2f} m high.")
    print(f"Standing, as drawn, it reaches {r['reach']['ahead']:.2f} m ahead of its middle and {r['reach']['behind']:.2f} m behind it.")
    if r["eyes"]:
        left, up, ahead = r["eyes"]
        aside = f", {abs(left):.2f} m to its {'left' if left > 0 else 'right'}" if abs(left) >= 0.005 else ""
        print(f'It sees from {up:.2f} m up, {abs(ahead):.2f} m {"behind" if ahead < 0 else "ahead of"} its middle{aside} (the node called "eyes").')
    else:
        print('No node called "eyes": a page takes it to see from nine tenths of its height, over its middle.')
    if r["head"] is not None:
        print("Its head tips as its wearer looks up and down: the bone the eyes hang from.")
    elif r["eyes"]:
        print("Its head will not tip as its wearer looks up and down: the eyes hang from no bone but the root.")
    for name, movement in r["movements"].items():
        suits = f", suits {movement['speed']:g} m a second" if movement["speed"] else ""
        print(f"  {name}: {movement['seconds']:.2f} seconds{suits}")
    if not r["movements"]:
        print("  no movements: it will be drawn as a still figure")
    for note in r["notes"]:
        print(f"Note: {note}")
    print(f"As a page is sent it: {r['plain_bytes']} bytes.")
    if args.plain:
        with open(args.plain, "wb") as file:
            file.write(avatar.plain)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
