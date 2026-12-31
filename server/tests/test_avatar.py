"""The reader of avatars: what it takes, what it makes of it, and above all what it refuses.

The files here are of three kinds. Small ones built for the purpose
(tests/glb.py), whose sizes can be worked out by hand. The same ones broken in
every way thought of, each of which must be refused by name. And the four
made by test/avatars/make.mjs, a figure with a skin, one of a hundred boxes,
one with two parts and a cat, with a few thousand copies of them damaged at
random: whatever is done to a file, the reader must take it or refuse it, and
never fail in some other way.
"""

import json
import math
import random
import time
from pathlib import Path

import pytest

from glb import Glb, made_to_be_slow, turn, unpack
from wwwad_server import avatar
from wwwad_server.avatar import Refused, read_avatar

FILES = Path(__file__).resolve().parents[2] / "test" / "avatars"
PERSON = ((-0.2, 0, -0.15), (0.2, 1.8, 0.15))      # a box the size of someone standing


def person():
    g = Glb()
    g.node(mesh=g.box(*PERSON))
    return g


def refusal(data):
    with pytest.raises(Refused) as caught:
        read_avatar(data)
    return str(caught.value)


# --- what is made of a file ----------------------------------------------------------------------------------------

def test_a_box_is_read():
    found = read_avatar(person().bytes())
    r = found.report
    assert (r["triangles"], r["points"], r["bones"]) == (12, 8, 1)
    assert r["size"] == {"wide": 0.4, "tall": 1.8, "long": 0.3}
    assert r["scale"] == 1 and r["top"] == 1.8 and r["movements"] == {} and r["notes"] == []
    header, rows = unpack(found.plain)
    # Nothing in it moves, so there are no nodes, and its one bone is the figure itself.
    assert (header["nodes"], header["bones"], header["points"], header["triangles"]) == (0, 1, 8, 12)
    assert rows["bone_nodes"] == (-1,) and rows["bone_matrices"] == avatar.IDENTITY
    assert header["parts"] == [{"colour": "#ffffff", "triangles": 12}]
    assert sorted(set(rows["triangles"])) == list(range(8))
    assert set(zip(*[iter(rows["shares"])] * 4)) == {(1, 0, 0, 0)}


def test_a_colour_is_as_a_screen_shows_it():
    g = Glb()
    g.node(mesh=g.box(*PERSON, light=(0.2158605, 1, 0)))      # glTF keeps light; this much is half way to white on a screen
    g.node(mesh=g.box((0.3, 0, 0), (0.4, 1, 0.1), light=(0, 0, 1)))
    header, rows = unpack(read_avatar(g.bytes()).plain)
    assert header["parts"] == [{"colour": "#80ff00", "triangles": 12}, {"colour": "#0000ff", "triangles": 12}]
    # The triangles come in the order of the parts: the first twelve are the first box's.
    assert max(rows["triangles"][:36]) == 7 and min(rows["triangles"][36:]) == 8


def test_nodes_that_never_move_are_worked_into_the_points():
    g = Glb()
    up = g.node(translation=[0, 1, 0])
    g.node(parent=up, scale=[2, 2, 2], mesh=g.box((-0.1, -0.1, -0.1), (0.1, 0.1, 0.1)))
    g.node(matrix=[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0.5, 1], mesh=g.box((-0.1, 0, -0.1), (0.1, 0.1, 0.1)))   # moved 0.5 along z
    found = read_avatar(g.bytes())
    assert found.report["size"] == {"wide": 0.4, "tall": 1.2, "long": 1.2}
    header, _rows = unpack(found.plain)
    assert header["nodes"] == 0 and header["bones"] == 1


def test_a_node_that_moves_is_kept_and_measured_as_it_turns():
    g = Glb()
    body = g.node(mesh=g.box((-0.2, 0, -0.1), (0.2, 1, 0.1)))
    g.movement("walk", [(body, "rotation", [0, 1], [turn("y", 0), turn("y", math.pi / 2)])], speed=1.5)
    found = read_avatar(g.bytes())
    # A corner is 0.2 one way and 0.1 the other from the middle, and reaches furthest when the turn points it
    # straight along an axis. The nearest of the sixteen moments looked at is within two degrees of that.
    reach = 2 * math.hypot(0.2, 0.1)
    assert found.report["size"] == pytest.approx({"wide": reach, "tall": 1.0, "long": reach}, abs=1e-3)
    assert found.report["movements"] == {"walk": {"seconds": 1.0, "speed": 1.5}}
    header, rows = unpack(found.plain)
    assert (header["nodes"], header["bones"]) == (1, 1) and rows["parents"] == (-1,) and rows["bone_nodes"] == (0,)
    assert header["movements"]["walk"]["tracks"] == [[0, "r", 2, 0]]
    times, values = rows["tracks"]["walk"][0]
    assert times == (0, 1) and values[:4] == (0, 0, 0, 1) and values[4:] == pytest.approx(turn("y", math.pi / 2))


@pytest.mark.parametrize("low, high, scale", [
    ((-0.2, 0, -0.15), (0.2, 4, 0.15), 0.5),            # twice too tall
    ((-1, 0, -0.15), (1, 1.8, 0.15), 0.5),              # twice too wide
    ((-0.2, 0, -1.5), (0.2, 1, 1.5), 2 / 3),            # 3 m long where 2 is allowed
    ((-0.2, 0, 0), (0.2, 1, 1.2), 2 / 2.4),             # 1.2 m long, all of it ahead of the middle: it counts as 2.4
    ((-0.05, 0, -0.05), (0.05, 0.1, 0.05), 3),          # a tenth of a metre: made larger, to 0.3
    ((-0.3, 0, -0.9), (0.3, 1.9, 0.9), 1),              # a tall person in full stride: as it is
])
def test_a_figure_is_scaled_to_the_box(low, high, scale):
    g = Glb()
    g.node(mesh=g.box(low, high))
    assert read_avatar(g.bytes()).report["scale"] == pytest.approx(scale, abs=1e-4)


def test_with_no_stand_it_stands_as_the_file_has_it():
    g = Glb()
    body = g.node(mesh=g.box((-0.2, 0, -0.1), (0.2, 1, 0.1)))
    g.movement("run", [(body, "translation", [0, 1], [(0, 0, 0), (0, 0.5, 0)])])
    r = read_avatar(g.bytes()).report
    assert r["top"] == 1.0 and r["size"]["tall"] == pytest.approx(1.5 - 0.5 / 16, abs=1e-3)     # the last of sixteen moments is just short of the end


# --- where it sees from --------------------------------------------------------------------------------------------

def header_of(g):
    return unpack(read_avatar(g.bytes()).plain)[0]


def test_a_node_called_eyes_says_where_the_figure_sees_from():
    g = person()
    g.node(name="eyes", translation=(0.02, 1.6, 0.1))
    avatar = read_avatar(g.bytes())
    assert unpack(avatar.plain)[0]["eyes"] == [0.02, 1.6, 0.1] and avatar.report["eyes"] == [0.02, 1.6, 0.1]
    assert avatar.report["notes"] == []


def test_how_far_it_reaches_ahead_and_behind_is_said_apart_as_it_stands_and_as_drawn():
    g = Glb()
    body = g.node(mesh=g.box((-0.2, 0, -0.9), (0.2, 0.5, 0.3)))
    assert header_of(g)["reach"] == {"ahead": 0.3, "behind": 0.9}
    # A run that carries it forward does not count: a stride is not how long a figure is. But the figure is drawn smaller for it.
    g.movement("run", [(body, "translation", [0, 1], [(0, 0, 0), (0, 0, 1.6)])])        # 1.5 m forward at the last of sixteen moments
    header = header_of(g)
    assert header["size"]["long"] == pytest.approx(3.6) and header["scale"] == pytest.approx(2 / 3.6, abs=1e-4)
    assert header["reach"] == {"ahead": pytest.approx(0.3 * 2 / 3.6, abs=1e-3), "behind": pytest.approx(0.9 * 2 / 3.6, abs=1e-3)}
    # A "stand" that stretches it out does count.
    g.movement("stand", [(body, "translation", [0, 1], [(0, 0, 0), (0, 0, -0.32)])])     # 0.3 m back at the last moment
    assert header_of(g)["reach"]["behind"] == pytest.approx(1.2 * 2 / 3.6, abs=1e-3)
    # A figure that is all ahead of its middle reaches nowhere behind it, and not less than nowhere.
    g = Glb()
    g.node(mesh=g.box((-0.2, 0, 0.1), (0.2, 0.5, 0.6)))
    assert header_of(g)["reach"] == {"ahead": 0.6, "behind": 0.0}


def test_eyes_are_kept_within_how_far_the_figure_reaches_each_way():
    g = Glb()
    g.node(mesh=g.box((-0.2, 0, -0.9), (0.2, 0.5, 0.3)))
    g.node(name="eyes", translation=(0, 0.4, 0.8))          # ahead of a nose that is at 0.3, though the tail reaches 0.9 behind
    assert header_of(g)["eyes"] == [0, 0.4, 0.3]


def test_a_file_that_marks_no_eyes_says_nothing_of_them():
    avatar = read_avatar(person().bytes())
    assert unpack(avatar.plain)[0]["eyes"] is None and avatar.report["eyes"] is None


@pytest.mark.parametrize("name", ["Eyes", " EYES ", "eyes"])
def test_capitals_and_spaces_round_the_name_do_not_matter(name):
    g = person()
    g.node(name=name, translation=(0, 1.5, 0))
    assert header_of(g)["eyes"] == [0, 1.5, 0]


@pytest.mark.parametrize("name", ["eye", "eyes.001", "the eyes", 7, None, ["eyes"], {"eyes": 1}])
def test_a_node_called_anything_else_is_not_the_mark(name):
    g = person()
    g.node(name=name, translation=(0, 1.5, 0))
    assert header_of(g)["eyes"] is None


def test_the_eyes_are_placed_through_the_nodes_above_them_that_never_move():
    g = person()
    above = g.node(translation=(0, 1, 0), rotation=turn("y", math.pi / 2), scale=(2, 2, 2))
    g.node(above, name="eyes", translation=(0.05, 0.25, 0))
    # sized by two, then turned a quarter round about the upright (x goes to -z), then lifted a metre
    assert header_of(g)["eyes"] == pytest.approx([0, 1.5, -0.1], abs=1e-6)


def test_the_eyes_go_with_a_bone_as_the_figure_stands_and_not_as_the_file_rests():
    """bent_bar's joint is a metre up, and "stand" lays the upper half flat to one side."""
    g = bent_bar()
    g.node(1, name="eyes", translation=(0, 0.5, 0))           # node 1 is the upper joint
    # Half a metre along the joint, which lies along -x: at (-0.5, 1, 0), and the bar is drawn at half its size.
    # At rest it would be at (0, 1.5, 0).
    assert header_of(g)["eyes"] == pytest.approx([-0.25, 0.5, 0], abs=1e-4)


def test_a_node_that_holds_points_may_be_the_mark():
    g = Glb()
    body = g.node(name="eyes", translation=(0, 0.5, 0.25))
    g.node(body, mesh=g.box((-0.2, -0.5, -0.5), (0.2, 0.5, 0.5)))
    g.movement("walk", [(body, "translation", [0, 1], [(0, 0.5, 0.25), (0, 0.5, 0.3)])])
    assert header_of(g)["eyes"] == pytest.approx([0, 0.5, 0.25])


def test_the_bone_the_eyes_hang_from_is_the_head():
    """A page tips it as the wearer looks up and down. bent_bar keeps two nodes: the lower joint, 0, and the upper, 1."""
    g = bent_bar()
    g.node(1, name="eyes", translation=(0, 0.5, 0))
    avatar = read_avatar(g.bytes())
    assert unpack(avatar.plain)[0]["head"] == 1 and avatar.report["head"] == 1 and avatar.report["notes"] == []


def test_the_head_is_found_through_nodes_above_the_eyes_that_never_move():
    g = bent_bar()
    above = g.node(1, translation=(0, 0.25, 0))
    g.node(above, name="eyes", translation=(0, 0.25, 0))
    assert header_of(g)["head"] == 1


@pytest.mark.parametrize("hangs_from", [0, None])
def test_eyes_on_the_root_or_on_no_bone_give_no_head_and_the_maker_is_told(hangs_from):
    """Tipping the root would tip the whole figure over."""
    g = bent_bar()
    g.node(hangs_from, name="eyes", translation=(0, 0.4, 0))
    avatar = read_avatar(g.bytes())
    assert unpack(avatar.plain)[0]["head"] is None and avatar.report["head"] is None
    assert avatar.report["eyes"] is not None and any("the head will not tip" in note for note in avatar.report["notes"])


def test_a_figure_with_no_bones_has_no_head_and_nothing_is_said_of_it():
    g = person()
    g.node(name="eyes", translation=(0.02, 1.6, 0.1))
    avatar = read_avatar(g.bytes())
    assert unpack(avatar.plain)[0]["head"] is None and avatar.report["notes"] == []


def test_a_file_that_marks_no_eyes_has_no_head():
    avatar = read_avatar(bent_bar().bytes())
    assert unpack(avatar.plain)[0]["head"] is None and avatar.report["head"] is None
    assert not any("tip" in note for note in avatar.report["notes"])


def test_the_eyes_are_scaled_with_the_figure():
    g = Glb()
    g.node(mesh=g.box((-0.4, 0, -0.3), (0.4, 4, 0.3)))
    g.node(name="eyes", translation=(0, 3.6, 0.2))
    header = header_of(g)
    assert header["scale"] == 0.5 and header["eyes"] == [0, 1.8, 0.1]


@pytest.mark.parametrize("where, taken", [((0, 5, 0), [0, 1.8, 0]), ((0, -1, 0), [0, 0, 0]), ((3, 1, 0), [0.2, 1, 0]),
                                          ((0, 1, -9), [0, 1, -0.15]), ((1e30, 1e30, 1e30), [0.2, 1.8, 0.15])])
def test_eyes_outside_the_figure_are_brought_inside_it_and_the_maker_is_told(where, taken):
    g = person()
    g.node(name="eyes", translation=where)
    avatar = read_avatar(g.bytes())
    assert avatar.report["eyes"] == taken
    assert any("outside the figure" in note for note in avatar.report["notes"])


def test_a_shape_called_eyes_is_not_the_mark_and_the_maker_is_told():
    g = person()
    g.node(name="eyes", mesh=g.box((-0.05, 1.6, 0.1), (0.05, 1.65, 0.15)))
    avatar = read_avatar(g.bytes())
    assert avatar.report["eyes"] is None and any('a shape called "eyes"' in note for note in avatar.report["notes"])
    g.node(name="Eyes", translation=(0, 1.62, 0.12))        # with a mark beside it, the mark is used and nothing need be said
    avatar = read_avatar(g.bytes())
    assert avatar.report["eyes"] == [0, 1.62, 0.12] and avatar.report["notes"] == []


def test_two_marks_are_refused():
    g = person()
    g.node(name="eyes", translation=(0, 1.6, 0))
    g.node(name="Eyes", translation=(0, 1.2, 0))
    assert refusal(g.bytes()) == 'two nodes called "eyes"'


@pytest.mark.parametrize("fields, why", [
    ({"translation": (0, "high", 0)}, "eyes"), ({"translation": (0, 1)}, "eyes"), ({"translation": (0, float("nan"), 0)}, None),
    ({"rotation": (0, 0, 0, 0)}, "a turn of no length"), ({"matrix": [1] * 16}, "a matrix that does more"), ({"scale": "big"}, "eyes"),
])
def test_a_mark_that_is_not_placed_as_a_node_should_be_is_refused(fields, why):
    g = person()
    g.node(name="eyes", **fields)
    said = refusal(g.bytes())
    assert why is None or why in said


def test_a_mark_outside_the_scene_is_not_read():
    g = person()
    g.doc["nodes"].append({"name": "eyes", "translation": [0, 1.6, 0]})     # a node the scene does not hold
    assert header_of(g)["eyes"] is None


def bent_bar(weights=None):
    """A bar 2 m tall with a joint half way up, which "stand" bends flat to one side."""
    g = Glb()
    ring = [(-0.1, -0.1), (0.1, -0.1), (0.1, 0.1), (-0.1, 0.1)]
    points = [(x, y, z) for y in (0, 1, 2) for x, z in ring]
    corners = [c for level in (0, 4) for k in range(4) for c in (level + k, level + 4 + k, level + (k + 1) % 4,
                                                                level + (k + 1) % 4, level + 4 + k, level + 4 + (k + 1) % 4)]
    joints = [(0, 1, 0, 0)] * 12
    weights = weights or [(1, 0, 0, 0)] * 4 + [(0.5, 0.5, 0, 0)] * 4 + [(0, 1, 0, 0)] * 4
    lower = g.node()
    upper = g.node(parent=lower, translation=[0, 1, 0])
    back_down = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1]       # from the bar's own space to the upper joint's
    skin = g.skin([lower, upper], [[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], back_down])
    g.node(mesh=g.mesh(points, corners, joints=joints, weights=weights), skin=skin, translation=[5, 5, 5])   # where a skinned node is does not count
    g.movement("stand", [(upper, "rotation", [0], [turn("z", math.pi / 2)])])
    return g


def test_a_skin_is_measured_as_it_bends():
    found = read_avatar(bent_bar().bytes())
    r = found.report
    # The top half lies along -x from the joint: 1 m out, where the bar at rest reaches 0.1.
    assert r["size"] == {"wide": 2.0, "tall": 1.1, "long": 0.2} and r["scale"] == 0.5 and r["top"] == 0.55
    assert (r["points"], r["bones"]) == (12, 2)
    header, rows = unpack(found.plain)
    assert rows["parents"] == (-1, 0) and rows["bone_nodes"] == (0, 1)
    assert rows["bone_matrices"][12:] == (1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 1, 0)
    assert holding(rows) == {0: ((0, 0, 0, 0), (1, 0, 0, 0)), 1: ((0, 1, 0, 0), (0.5, 0.5, 0, 0)), 2: ((1, 0, 0, 0), (1, 0, 0, 0))}


def holding(rows):
    """For the bar: at each height, the bones that hold its points and how much each does. Points are numbered as
    triangles first use them, so they are found here by where they are."""
    found = {}
    for k in range(len(rows["points"]) // 3):
        found.setdefault(rows["points"][k * 3 + 1], set()).add((rows["held"][k * 4:k * 4 + 4], rows["shares"][k * 4:k * 4 + 4]))
    assert all(len(ways) == 1 for ways in found.values())
    return {height: ways.pop() for height, ways in found.items()}


def test_shares_that_do_not_add_up_are_made_to():
    g = bent_bar([(2, 0, 0, 0)] * 4 + [(1, 3, 0, 0)] * 4 + [(0, 7, 0, 0)] * 4)
    _header, rows = unpack(read_avatar(g.bytes()).plain)
    assert holding(rows) == {0: ((0, 0, 0, 0), (1, 0, 0, 0)), 1: ((0, 1, 0, 0), (0.25, 0.75, 0, 0)), 2: ((1, 0, 0, 0), (1, 0, 0, 0))}


def test_the_same_point_twice_is_one_point_and_points_unused_are_dropped():
    g = Glb()
    square = [(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 0, 0), (1, 1, 0), (0, 1, 0)]      # two triangles, each with its own three points
    g.node(mesh=g.mesh(square + [(9, 9, 9)], corners=[0, 1, 2, 3, 4, 5]))           # and a point no triangle uses
    r = read_avatar(g.bytes()).report
    assert (r["triangles"], r["points"]) == (2, 4) and r["size"]["tall"] == 1


def test_movements_are_known_by_name():
    g = person()
    body = 0
    g.movement(" Walk ", [(body, "translation", [0, 1], [(0, 0, 0), (0, 0, 0.1)])], speed=1.4)
    g.movement("Wave <script>", [(body, "translation", [0, 1], [(0, 0, 0), (0, 9, 0)])])
    g.movement("swim", [(body, "translation", [0, 2], [(0, 0, 0), (0, 0, 0.1)])], speed="fast")
    g.movement("stand", [(body, "scale", [0, 3], [(1, 1, 1), (1, 1.01, 1)])])
    r = read_avatar(g.bytes()).report
    assert r["movements"] == {"walk": {"seconds": 1.0, "speed": 1.4}, "swim": {"seconds": 2.0, "speed": None},
                              "stand": {"seconds": 3.0, "speed": None}}
    assert r["size"]["tall"] < 2            # the wave, 9 m up, was left out
    assert len(r["notes"]) == 2 and "Wave ?script?" in r["notes"][0] and r["notes"][1].startswith("swim does not say")


def test_a_movement_begins_at_its_first_key():
    # Blender numbers its frames from one, so at 24 frames a second every key it writes is a 24th of a second late.
    # Played as written, a walk of one second would take a 24th longer and stand still for that long at every turn.
    g = person()
    late = 1 / 24
    g.movement("walk", [(0, "translation", [late, late + 0.5, late + 1], [(0, 0, 0), (0, 0, 0.1), (0, 0, 0)]),
                        (0, "scale", [late + 0.25, late + 0.75], [(1, 1, 1), (1, 1.01, 1)])])
    g.movement("run", [(0, "translation", [0, 0.5], [(0, 0, 0), (0, 0, 0.1)])])      # one that begins at nought is left as it is
    found = read_avatar(g.bytes())
    assert found.report["movements"]["walk"]["seconds"] == 1.0 and found.report["movements"]["run"]["seconds"] == 0.5
    header, rows = unpack(found.plain)
    assert header["movements"]["walk"]["seconds"] == pytest.approx(1.0, abs=1e-6)
    (moved, _), (grown, _) = rows["tracks"]["walk"]
    assert moved[0] == 0 and moved == pytest.approx((0, 0.5, 1), abs=1e-6)
    assert grown == pytest.approx((0.25, 0.75), abs=1e-6)       # the tracks keep step with each other
    assert rows["tracks"]["run"][0][0] == (0, 0.5)
    # And the limit on a movement's length is on what is left: ten seconds of keys that begin five seconds in.
    g = person()
    g.movement("walk", [(0, "translation", [5, 14.5], [(0, 0, 0), (0, 0, 1)])])
    assert read_avatar(g.bytes()).report["movements"]["walk"]["seconds"] == 9.5
    # Two times as near each other as four bytes can tell apart, and a first key chosen so that once it is taken from
    # them they cannot be told apart: a page must not be sent two keys at one time.
    g = person()
    hair = 2.0 ** -23
    g.movement("walk", [(0, "translation", [hair / 2, 1], [(0, 0, 0), (0, 0, 0.1)]),
                        (0, "scale", [1.5, 1.5 + hair], [(1, 1, 1), (1, 1.01, 1)])])
    assert refusal(g.bytes()) == "walk: keys too close together in time to tell apart"
    g = person()        # and the same two times are taken where nothing is taken from them
    g.movement("walk", [(0, "translation", [0, 1], [(0, 0, 0), (0, 0, 0.1)]), (0, "scale", [1.5, 1.5 + hair], [(1, 1, 1), (1, 1.01, 1)])])
    assert unpack(read_avatar(g.bytes()).plain)[1]["tracks"]["walk"][1][0] == (1.5, 1.5 + hair)


def test_a_track_that_steps_is_kept_as_one():
    g = person()
    g.movement("always", [(0, "translation", [0, 1, 2], [(0, 0, 0), (0, 0.1, 0), (0, 0, 0)])], joined="STEP")
    header, _rows = unpack(read_avatar(g.bytes()).plain)
    assert header["movements"]["always"]["tracks"] == [[0, "t", 3, 1]]


# --- the limits -----------------------------------------------------------------------------------------------------

def test_too_many_triangles_by_one_shape_used_many_times():
    g = Glb()
    box = g.box((0, 0, 0), (0.1, 0.1, 0.1))
    for _ in range(500):
        g.node(mesh=box)
    data = g.bytes()
    assert len(data) < 20000                # a small file
    assert refusal(data) == "triangles: 6000, limit 5000"


def test_too_big_a_file():
    g = person()
    g.numbers += bytes(avatar.MAX_BYTES)
    assert refusal(g.bytes()).startswith("file: ") and "limit 262144" in refusal(g.bytes())


def test_too_long_a_movement():
    g = person()
    g.movement("walk", [(0, "translation", [0, 10.5], [(0, 0, 0), (0, 0, 1)])])
    assert refusal(g.bytes()) == "walk: 10.50 seconds long, limit 10"


def test_too_many_bones():
    g = Glb()
    box = g.box((0, 0, 0), (0.1, 0.1, 0.1))
    moved = [g.node(mesh=box) for _ in range(130)]
    g.movement("always", [(node, "translation", [0, 1], [(0, 0, 0), (0, 0.1, 0)]) for node in moved])
    assert refusal(g.bytes()) == "bones: 130, limit 128"


def test_too_many_keys_by_one_row_used_many_times():
    g = Glb()
    box = g.box((0, 0, 0), (0.1, 0.1, 0.1))
    moved = [g.node(mesh=box) for _ in range(30)]
    entry = g.movement("always", [(moved[0], "translation", [k / 100 for k in range(900)], [(0, 0, 0)] * 900)])
    entry["channels"] = [{"sampler": 0, "target": {"node": node, "path": "translation"}} for node in moved]   # 27,000 keys from 900
    data = g.bytes()
    assert len(data) < 40000
    assert refusal(data) == "keys: more than 20000 over all movements, which is the limit"


# --- files that are wrong -------------------------------------------------------------------------------------------

def test_not_a_gltf_binary():
    assert refusal(b"") == "not a glTF binary file (.glb)"
    assert refusal(b"<html>" + bytes(40)) == "not a glTF binary file (.glb)"
    whole = person().bytes()
    assert refusal(whole[:-10]) == "the file is cut short"
    assert refusal(whole[:30]) == "the file is cut short"
    assert refusal(whole[:4] + b"\1\0\0\0" + whole[8:]) == "glTF version 1; only version 2 is read"
    assert refusal(person().bytes("this is not JSON")) == "the file's description of itself is not JSON"
    assert refusal(person().bytes("[1, 2]")) == "the file's description of itself is not JSON of the right kind"
    assert refusal(person().bytes("[" * 60000 + "]" * 60000)) == "the file's description of itself is not JSON"


def broken(change, g=None):
    """The refusal of a person, or of ``g``, after ``change`` has been done to the file's description of itself."""
    g = g or person()
    data = g.bytes()        # once, so that the description is complete
    change(g.doc)
    return refusal(g.bytes())


def moving_person():
    g = person()
    g.movement("walk", [(0, "translation", [0, 1], [(0, 0, 0), (0, 0, 0.1)])])
    return g


def test_everything_must_be_inside_the_one_file_and_stored_plainly():
    assert "points to other files" in broken(lambda d: d["buffers"][0].update(uri="https://example.org/big.bin"))
    assert "points to other files" in broken(lambda d: d["buffers"].append({"byteLength": 4}))
    assert broken(lambda d: d.update(extensionsRequired=["KHR_draco_mesh_compression"])) == \
        "it needs KHR_draco_mesh_compression to be read, and nothing of that kind is"
    assert "stored sparsely" in broken(lambda d: d["accessors"][0].update(sparse={"count": 1}))
    # A row with no place in the file is a row of zeros, as long as it likes.
    assert "is not one of the" in broken(lambda d: (d["accessors"][0].pop("bufferView"), d["accessors"][0].update(count=10 ** 9)))
    assert "past the end of the file" in broken(lambda d: d["accessors"][0].update(count=10 ** 9))
    assert "past the end of the file" in broken(lambda d: d["accessors"][0].update(byteOffset=10 ** 6))
    assert "past the end of the file" in broken(lambda d: d["bufferViews"][0].update(byteLength=95))
    assert "spaced in a way" in broken(lambda d: d["bufferViews"][0].update(byteStride=2))
    assert "not in this file" in broken(lambda d: d["bufferViews"][0].update(buffer=1))


def test_numbers_of_the_wrong_kind():
    assert "stored in a way that is not read" in broken(lambda d: d["accessors"][0].update(componentType=5123))
    assert "VEC4 where VEC3 is needed" in broken(lambda d: d["accessors"][0].update(type="VEC4"))
    assert "is not a whole number" in broken(lambda d: d["accessors"][0].update(count=-3))
    assert "is not a whole number" in broken(lambda d: d["accessors"][0].update(count=2.5))
    assert "NaN where a number should be" in refusal(person().bytes(json.dumps(person().doc).replace('"scene": 0', '"scene": NaN')))
    g = person()
    g.numbers[0:4] = b"\0\0\xc0\x7f"       # the first number of the first point: not a number
    assert "something that is not a number" in refusal(g.bytes())
    assert "is not a number" in broken(lambda d: d["nodes"][0].update(translation=[0, "up", 0]))
    assert "not 3 numbers" in broken(lambda d: d["nodes"][0].update(scale=[1, 1]))
    assert "a turn of no length" in broken(lambda d: d["nodes"][0].update(rotation=[0, 0, 0, 0]))


def test_what_is_pointed_to_must_be_there():
    # -1 is "the last one" to Python and True is 1; a file means neither.
    for wrong in (-1, 7, True, 0.0, "0", None, [0]):
        assert "is not one of the" in broken(lambda d: d["nodes"][0].update(mesh=wrong) if wrong is not None else d["scenes"][0].update(nodes=[None]))
        assert "is not one of the" in broken(lambda d: d["scenes"][0].update(nodes=[wrong]))
        assert "is not one of the" in broken(lambda d: d["meshes"][0]["primitives"][0].update(indices=wrong) if wrong is not None else d.update(scene=None))
        assert "is not one of the" in broken(lambda d: d["meshes"][0]["primitives"][0]["attributes"].update(POSITION=wrong))
        assert "is not one of the" in broken(lambda d: d["animations"][0]["channels"][0]["target"].update(node=wrong) if wrong is not None
                                             else d["animations"][0]["channels"][0].update(sampler=None), moving_person())
        assert "is not one of the" in broken(lambda d: d["animations"][0]["samplers"][0].update(input=wrong), moving_person())
    assert "is not one of the" in broken(lambda d: d.update(scene=3))
    assert "is not one of the" in broken(lambda d: d["meshes"][0]["primitives"][0].update(material=0))


def test_nodes_must_hang_as_a_tree():
    assert "hangs from two places" in broken(lambda d: d["nodes"][0].update(children=[0]))
    assert "hangs from two places" in broken(lambda d: d["scenes"][0].update(nodes=[0, 0]))

    def ring(d):
        d["nodes"] += [{"children": [2]}, {"children": [1]}]
        d["scenes"][0]["nodes"].append(1)
    assert "hangs from two places" in broken(ring)


def test_shapes_that_are_wrong():
    assert "a file with no shape in it" == broken(lambda d: d["nodes"][0].pop("mesh"))
    assert "a file with no shape in it" == broken(lambda d: d["meshes"][0]["primitives"][0].update(mode=1))
    assert "a corner that is not one of the shape's points" in broken(lambda d: d["accessors"][0].update(count=7))
    assert "not a list" in broken(lambda d: d["meshes"][0].update(primitives={"0": {}}))
    assert "a node that moves, or has moving parts below it, given as a matrix" == broken(
        lambda d: d["nodes"][0].update(matrix=[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), moving_person())
    assert "does more than move, turn, size and slant" in broken(lambda d: d["nodes"][0].update(matrix=[1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]))


def test_lines_are_left_out_with_a_note():
    g = person()
    g.doc["meshes"][0]["primitives"].append(dict(g.doc["meshes"][0]["primitives"][0], mode=1))
    r = read_avatar(g.bytes()).report
    assert r["triangles"] == 12 and r["notes"] == ["lines and loose points are not drawn"]


def test_a_picture_on_a_surface_is_noted_and_not_read():
    g = Glb()
    g.node(mesh=g.box(*PERSON, light=(1, 1, 1)))
    g.doc["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}
    g.doc["images"] = [{"uri": "https://example.org/skin.png"}]
    assert "pictures on surfaces are not read" in read_avatar(g.bytes()).report["notes"][0]


def test_skins_that_are_wrong():
    assert "a point that no joint holds" == refusal(bent_bar([(0, 0, 0, 0)] * 12).bytes())
    assert "a point that no joint holds" == refusal(bent_bar([(1, -0.5, 0, 0)] * 12).bytes())
    assert "held by a joint the skin has not got" in broken(lambda d: (d["skins"][0].pop("inverseBindMatrices"), d["skins"][0].update(joints=[0])), bent_bar())
    assert "held by nodes that are not in the scene" in broken(lambda d: d["nodes"].append({}) or d["skins"][0].update(joints=[0, 3]), bent_bar())
    assert "without a matrix for each of its joints" in broken(lambda d: d["skins"][0].update(joints=[0, 1, 0]), bent_bar())
    assert "without joints and weights for each" in broken(lambda d: d["accessors"][2].update(count=11), bent_bar())
    assert "whole numbers that do not stand for fractions" in broken(lambda d: d["accessors"][3].update(componentType=5121), bent_bar())


def test_movements_that_are_wrong():
    assert "keys joined by curves" in refusal(moving_and("walk", [0, 1], [(0, 0, 0), (0, 0, 1)], joined="CUBICSPLINE"))
    assert "times that do not run forward" in refusal(moving_and("walk", [0, 1, 1], [(0, 0, 0)] * 3))
    assert "times that do not run forward" in refusal(moving_and("walk", [-1, 1], [(0, 0, 0)] * 2))
    assert "without a value for each of its times" in refusal(moving_and("walk", [0, 1], [(0, 0, 0)] * 3))
    assert "without a value for each of its times" in refusal(moving_and("walk", [], []))
    g = moving_person()
    g.movement("WALK", [(0, "scale", [0, 1], [(1, 1, 1)] * 2)])
    assert refusal(g.bytes()) == "two movements called walk"
    twice = lambda d: d["animations"][0]["channels"].append(dict(d["animations"][0]["channels"][0]))
    assert "moves one thing two ways at once" in broken(twice, moving_person())
    assert "a turn of no length" in refusal(moving_and("walk", [0, 1], [(0, 0, 0, 0), (0, 0, 0, 1)], path="rotation"))


def moving_and(name, times, values, path="translation", joined="LINEAR"):
    g = person()
    g.movement(name, [(0, path, times, values)], joined=joined)
    return g.bytes()


def test_a_movement_of_something_nothing_hangs_from_is_left_out():
    g = person()
    lonely = g.node()
    g.movement("walk", [(lonely, "translation", [0, 1], [(0, 0, 0), (0, 0, 50)])])
    found = read_avatar(g.bytes())
    assert found.report["size"]["long"] == 0.3
    assert unpack(found.plain)[0]["movements"]["walk"]["tracks"] == []


# --- the four made by test/avatars/make.mjs -------------------------------------------------------------------------

MADE = {       # triangles, bones, and the size the trial page measured for each on 27 December 2026 (wide, tall, long)
    "walker": (702, 12, (0.640, 1.819, 1.607), {"stand": None, "walk": 1.5, "run": 3.8}),
    "boxes": (1200, 94, (0.732, 1.854, 1.560), {"stand": None, "walk": 1.5, "run": 3.8, "always": None}),
    "cartographer": (336, 2, (0.825, 2.136, 1.482), {"stand": None, "walk": None, "run": None}),
    "cat": (722, 17, (0.219, 0.658, 1.338), {"stand": None, "walk": 0.57, "run": 2.4}),
}


@pytest.mark.parametrize("name", MADE)
def test_the_four_made_by_script(name):
    triangles, bones, size, speeds = MADE[name]
    data = (FILES / f"{name}.glb").read_bytes()
    began = time.perf_counter()
    found = read_avatar(data)
    took = time.perf_counter() - began
    r = found.report
    print(f"{name}: read in {took * 1000:.0f} ms; {r['bytes']} bytes in, {r['plain_bytes']} out; {r['points']} points")
    assert (r["triangles"], r["bones"]) == (triangles, bones)
    # The trial page looked at other moments than this does, so the two agree nearly and not exactly.
    assert (r["size"]["wide"], r["size"]["tall"], r["size"]["long"]) == pytest.approx(size, rel=0.02)
    assert {n: m["speed"] for n, m in r["movements"].items()} == speeds
    assert r["scale"] == (pytest.approx(2 / r["size"]["tall"], abs=1e-3) if name == "cartographer" else 1)
    assert took < 5
    header, rows = unpack(found.plain)
    assert sum(part["triangles"] for part in header["parts"]) == header["triangles"] == triangles
    assert max(rows["triangles"]) == header["points"] - 1 and max(rows["held"]) < header["bones"]
    assert max(rows["parents"]) < header["nodes"] and all(above < node for node, above in enumerate(rows["parents"]))
    for share in zip(*[iter(rows["shares"])] * 4):
        assert sum(share) == pytest.approx(1, abs=1e-5)
    for movement in header["movements"].values():
        assert all(0 <= node < header["nodes"] for node, _path, _keys, _steps in movement["tracks"])


def test_one_made_in_blender():
    """A file this repository's code did not write: test/avatars/blender.py, run in Blender 5.3.1, wrote it."""
    found = read_avatar((FILES / "blender.glb").read_bytes())
    r = found.report
    assert (r["triangles"], r["points"], r["bones"]) == (672, 364, 12)
    # As made in Blender it stands 1.75 m and faces -y there, which glTF has as +z: its feet and nose are in front.
    assert r["top"] == pytest.approx(1.75, abs=1e-3) and r["scale"] == 1 and r["notes"] == []
    assert (r["size"]["wide"], r["size"]["tall"], r["size"]["long"]) == pytest.approx((0.58, 1.77, 1.63), abs=0.01)
    # Keyed on frames 1 to 25, 1 to 17 and 1 to 73 at 24 a second, and the speeds are custom properties of the actions.
    assert r["movements"] == {"walk": {"seconds": 1.0, "speed": 1.4}, "run": {"seconds": 0.667, "speed": 3.5},
                              "stand": {"seconds": 3.0, "speed": None}}
    header, rows = unpack(found.plain)
    assert [part["colour"] for part in header["parts"]] == ["#5995cb", "#e7c4aa", "#6c6c76"]     # shirt, skin, trousers
    front = max(rows["points"][2::3])
    assert front == pytest.approx(0.19, abs=0.005) and -min(rows["points"][2::3]) < 0.12
    # An Empty called "eyes", made a child of the head bone in Blender, at 1.64 m up and 0.11 m in front: the exporter
    # writes it as a node under the bone's, and it is found where Blender had it. (The file kept until 30 December 2026
    # had none.) How far the figure reaches as it stands is its feet in front and its heels behind.
    assert header["eyes"] == pytest.approx([0, 1.64, 0.11], abs=2e-3) and r["eyes"] == header["eyes"]
    assert header["reach"] == {"ahead": pytest.approx(0.19, abs=0.005), "behind": pytest.approx(0.11, abs=0.01)}
    # Blender writes a key for every frame of what turns, and two keys that step for what does not (in the walk, the
    # hips and the head do not turn, and nothing is moved or made larger).
    walk = header["movements"]["walk"]["tracks"]
    assert sorted({(path, keys, steps) for _node, path, keys, steps in walk}) == [("r", 2, 1), ("r", 25, 0), ("s", 2, 1), ("t", 2, 1)]
    assert all(times[0] == 0 for times, _values in rows["tracks"]["walk"])


def test_whatever_is_done_to_a_file_it_is_taken_or_refused():
    """Damage the files at random, several thousand times: nothing but Refused may come out, and never slowly."""
    chance = random.Random(20261227)
    taken = refused = 0
    began = time.perf_counter()
    for name in ("cat", "cartographer", "walker", "blender"):
        whole = (FILES / f"{name}.glb").read_bytes()
        described = 20 + int.from_bytes(whole[12:16], "little")      # where the file's description of itself ends
        for _ in range(700):
            data = bytearray(whole)
            kind = chance.randrange(4)
            if kind == 0:       # a few bytes of the description become other characters from it
                for _ in range(chance.randint(1, 4)):
                    data[chance.randrange(20, described)] = whole[chance.randrange(20, described)]
            elif kind == 1:     # a digit of the description becomes another digit
                digits = [k for k in range(20, described) if 48 <= whole[k] <= 57]
                for _ in range(chance.randint(1, 3)):
                    data[chance.choice(digits)] = chance.randrange(48, 58)
            elif kind == 2:     # a few bytes of the numbers become anything
                for _ in range(chance.randint(1, 16)):
                    data[chance.randrange(described + 8, len(whole))] = chance.randrange(256)
            else:               # the file is cut off somewhere
                del data[chance.randrange(len(whole)):]
            try:
                read_avatar(bytes(data))
                taken += 1
            except Refused:
                refused += 1
    took = time.perf_counter() - began
    print(f"{taken} taken, {refused} refused, in {took:.1f} s")
    assert taken > 100 and refused > 100        # the damage is neither always harmless nor always fatal
    assert took < 120


def test_the_most_a_file_may_ask_of_the_reader():
    """A file made to be slow: as many points as its size allows when no two triangles share one and each is held by four of
    128 bones (twenty bytes a point, stored as tightly as glTF lets them be), with every movement there is and "always"
    beside each. How long it takes is printed, and must not be long."""
    count = 9900
    data = made_to_be_slow(count)
    assert avatar.MAX_BYTES - 20000 < len(data) < avatar.MAX_BYTES
    began = time.perf_counter()
    r = read_avatar(data).report
    took = time.perf_counter() - began
    print(f"made to be slow: {r['bytes']} bytes, {r['triangles']} triangles, {r['points']} points, {r['bones']} bones, read in {took:.1f} s")
    assert (r["triangles"], r["points"], r["bones"]) == (count // 3, count, 128)
    assert took < 60
    # Told to give up after a second, it does, and not long after: this is what bounds a server's work on one file.
    began = time.perf_counter()
    with pytest.raises(Refused, match="took too long"):
        read_avatar(data, seconds=1)
    gave_up_after = time.perf_counter() - began
    print(f"and given up on after {gave_up_after:.2f} s when told to at 1")
    assert took < 1.5 or 1 <= gave_up_after < 1.5


def test_a_file_that_takes_too_long_to_check_is_given_up_on(monkeypatch):
    data = (FILES / "walker.glb").read_bytes()
    assert read_avatar(data, seconds=60).plain == read_avatar(data).plain
    assert "took too long" in refusal_with(data, seconds=0)
    # It is given up on part of the way through, and not only before the start: a clock that moves on a second each
    # time it is looked at gets some way in before the three seconds are gone.
    looks = []
    monkeypatch.setattr(avatar.time, "monotonic", lambda: looks.append(1) or float(len(looks)))
    assert "took too long" in refusal_with(data, seconds=3)
    assert len(looks) == 4      # once to say when to give up, and three times from the measuring


def refusal_with(data, **options):
    with pytest.raises(Refused) as caught:
        read_avatar(data, **options)
    return str(caught.value)


# --- for someone making one -----------------------------------------------------------------------------------------

def test_the_check_from_a_command_line(tmp_path, capsys):
    out = tmp_path / "cat.wwav"
    assert avatar.main([str(FILES / "cat.glb"), "--plain", str(out)]) == 0
    said = capsys.readouterr().out
    assert said.startswith("Taken. ") and "walk: 0.70 seconds, suits 0.57 m a second" in said
    assert out.read_bytes() == read_avatar((FILES / "cat.glb").read_bytes()).plain
    bad = tmp_path / "bad.glb"
    bad.write_bytes(b"glTF" + bytes(30))
    assert avatar.main([str(bad)]) == 1
    assert capsys.readouterr().out == "Not taken: glTF version 0; only version 2 is read\n"
