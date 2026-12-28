"""Small glTF binaries for the tests of the avatar reader, built a piece at a time.

    g = Glb()
    node = g.node(mesh=g.box((-0.2, 0, -0.15), (0.2, 1.8, 0.15)))
    data = g.bytes()

``g.doc`` is the file's description of itself, and a test may change anything
in it before asking for the bytes: that is how the broken files are made.
``unpack`` goes the other way, taking the plain form apart as a page would.
"""

import json
import math
import random
import struct


class Glb:
    def __init__(self):
        self.doc = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [],
                    "materials": [], "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}]}
        self.numbers = bytearray()

    def row(self, values, shape, code="f"):
        """Put a row of numbers in the file and return its number (its "accessor")."""
        across = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}[shape]
        self.numbers += b"\0" * (-len(self.numbers) % 4)
        packed = struct.pack(f"<{len(values)}{code}", *values)
        self.doc["bufferViews"].append({"buffer": 0, "byteOffset": len(self.numbers), "byteLength": len(packed)})
        self.numbers += packed
        kind = {"b": 5120, "B": 5121, "h": 5122, "H": 5123, "I": 5125, "f": 5126}[code]
        self.doc["accessors"].append({"bufferView": len(self.doc["bufferViews"]) - 1, "componentType": kind,
                                      "count": len(values) // across, "type": shape})
        return len(self.doc["accessors"]) - 1

    def node(self, parent=None, **fields):
        self.doc["nodes"].append(dict(fields))
        index = len(self.doc["nodes"]) - 1
        if parent is None:
            self.doc["scenes"][0]["nodes"].append(index)
        else:
            self.doc["nodes"][parent].setdefault("children", []).append(index)
        return index

    def material(self, light):
        """A material of one colour, given as glTF keeps it: amounts of light, red green and blue."""
        self.doc["materials"].append({"pbrMetallicRoughness": {"baseColorFactor": [*light, 1]}})
        return len(self.doc["materials"]) - 1

    def mesh(self, points, corners=None, light=None, joints=None, weights=None, weights_as="f"):
        """A shape of triangles. ``points`` are (x, y, z); ``corners`` are numbers of points, three a triangle.

        ``weights_as="B"`` stores how much each joint holds a point as a byte, 255 standing for all of it.
        """
        attributes = {"POSITION": self.row([v for p in points for v in p], "VEC3")}
        if joints is not None:
            attributes["JOINTS_0"] = self.row([v for j in joints for v in j], "VEC4", "B")
            attributes["WEIGHTS_0"] = self.row([v for w in weights for v in w], "VEC4", weights_as)
            if weights_as != "f":
                self.doc["accessors"][-1]["normalized"] = True
        primitive = {"attributes": attributes}
        if corners is not None:
            primitive["indices"] = self.row(corners, "SCALAR", "H")
        if light is not None:
            primitive["material"] = self.material(light)
        self.doc["meshes"].append({"primitives": [primitive]})
        return len(self.doc["meshes"]) - 1

    def box(self, low, high, **more):
        """A box from the corner ``low`` to the corner ``high``: eight points, twelve triangles."""
        points = [tuple(high[k] if i >> k & 1 else low[k] for k in range(3)) for i in range(8)]
        corners = [1, 3, 7, 1, 7, 5, 0, 4, 6, 0, 6, 2, 2, 6, 7, 2, 7, 3, 0, 1, 5, 0, 5, 4, 4, 5, 7, 4, 7, 6, 0, 2, 3, 0, 3, 1]
        return self.mesh(points, corners, **more)

    def skin(self, joints, matrices=None):
        """A skin held by the nodes ``joints``. ``matrices`` are as glTF keeps them: sixteen numbers, a column at a time."""
        skin = {"joints": list(joints)}
        if matrices is not None:
            skin["inverseBindMatrices"] = self.row([v for m in matrices for v in m], "MAT4")
        self.doc.setdefault("skins", []).append(skin)
        return len(self.doc["skins"]) - 1

    def movement(self, name, tracks, speed=None, joined="LINEAR"):
        """A movement. ``tracks`` are (node, "translation" or "rotation" or "scale", times, values)."""
        entry = {"name": name, "channels": [], "samplers": []}
        for node, path, times, values in tracks:
            flat = [v for value in values for v in value]
            entry["samplers"].append({"input": self.row(list(times), "SCALAR"), "interpolation": joined,
                                      "output": self.row(flat, "VEC4" if path == "rotation" else "VEC3")})
            entry["channels"].append({"sampler": len(entry["samplers"]) - 1, "target": {"node": node, "path": path}})
        if speed is not None:
            entry["extras"] = {"speed": speed}
        self.doc.setdefault("animations", []).append(entry)
        return entry

    def bytes(self, description=None):
        """The file. ``description`` stands in for the file's description of itself, as text, if given."""
        numbers = bytes(self.numbers) + b"\0" * (-len(self.numbers) % 4)
        self.doc["buffers"][0]["byteLength"] = len(numbers)
        text = (description if description is not None else json.dumps(self.doc)).encode("utf-8")
        text += b" " * (-len(text) % 4)
        length = 12 + 8 + len(text) + 8 + len(numbers)
        return (b"glTF" + struct.pack("<II", 2, length) + struct.pack("<II", len(text), 0x4E4F534A) + text
                + struct.pack("<II", len(numbers), 0x004E4942) + numbers)


def turn(axis, angle):
    """A turn of ``angle`` about the axis "x", "y" or "z", as a quaternion (x, y, z, w)."""
    half = math.sin(angle / 2)
    return (half * (axis == "x"), half * (axis == "y"), half * (axis == "z"), math.cos(angle / 2))


def unpack(plain):
    """The plain form taken apart, by the description at the top of avatar.py: its header, and each row of numbers."""
    assert plain[:4] == b"WWAV"
    version, length = struct.unpack_from("<II", plain, 4)
    assert version == 1 and length % 4 == 0
    header = json.loads(plain[12:12 + length])
    at = 12 + length

    def row(code, count):
        nonlocal at
        assert at % 4 == 0
        values = struct.unpack_from(f"<{count}{code}", plain, at)
        size = struct.calcsize(f"<{count}{code}")
        at += size + (-size % 4)
        return values

    n, b, p, t = header["nodes"], header["bones"], header["points"], header["triangles"]
    rows = {"parents": row("h", n), "rest": row("f", n * 10), "bone_nodes": row("h", b), "bone_matrices": row("f", b * 12),
            "points": row("f", p * 3), "held": row("B", p * 4), "shares": row("f", p * 4), "triangles": row("H", t * 3), "tracks": {}}
    for name, movement in header["movements"].items():
        rows["tracks"][name] = [(row("f", keys), row("f", keys * (4 if path == "r" else 3))) for _node, path, keys, _steps in movement["tracks"]]
    assert at == len(plain), "the header's counts account for every byte"
    return header, rows


def made_to_be_slow(count=9900, seed=1):
    """A file that asks as much of the reader as the limits let one: ``count`` points that no two triangles share, each
    held by four of 128 bones (twenty bytes a point, stored as tightly as glTF lets them be), with every movement there
    is and "always" beside each. Another ``seed`` gives another file that asks the same."""
    chance = random.Random(seed)
    g = Glb()
    joints = [g.node(translation=[0, 0.01, 0]) if k == 0 else g.node(parent=k - 1, translation=[0, 0.01, 0]) for k in range(128)]
    points = [(chance.uniform(-0.4, 0.4), chance.uniform(0, 0.5), chance.uniform(-0.4, 0.4)) for _ in range(count)]
    held = [tuple(chance.sample(range(128), 4)) for _ in range(count)]
    shares = [(64, 64, 64, 63)] * count
    g.node(mesh=g.mesh(points, joints=held, weights=shares, weights_as="B"), skin=g.skin(joints))
    for name in ("stand", "walk", "run", "swim", "always"):
        entry = g.movement(name, [(joints[0], "rotation", [0, 0.5, 1], [turn("z", 0), turn("z", 0.01), turn("z", 0)])])
        entry["channels"] = [{"sampler": 0, "target": {"node": joint, "path": "rotation"}} for joint in joints]     # every joint, by the one row of keys
    return g.bytes()


if __name__ == "__main__":
    # python glb.py OUT.glb [seed]: write a file made to be slow, for a test in another language (test/voices.test.cjs).
    import sys

    with open(sys.argv[1], "wb") as out:
        out.write(made_to_be_slow(seed=int(sys.argv[2]) if len(sys.argv) > 2 else 1))

