"""The room's rules, tested without any network.

Connections here are just strings. FakeClock stands in for time, so the
tests can say "half a second later" without waiting.
"""

import dataclasses
import json

import pytest

import random

from wwwad_server import room as room_module
from wwwad_server.place import Arrival, Place
from wwwad_server.room import Room

PLACE = Place(
    name="Test Street",
    bounds_min=[-100.0, -5.0, -100.0],
    bounds_max=[100.0, 40.0, 100.0],
    max_speed=5.0,
    arrivals=[Arrival("Start", [0.0, 0.0, 0.0], 0.0), Arrival("Far end", [0.0, 0.0, 90.0], 180.0)],
)


# What auth.py hands the room for a connection whose browser has signed in.
SIGNED_IN = {"sub": "1", "email": "zed@example.com", "name": "Zed"}


class FakeClock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


class Harness:
    """A room, plus a record of everything it sent to each connection."""

    def __init__(self, place=PLACE):
        self.clock = FakeClock()
        self.sent = {}
        self.room = Room(place, self._send, clock=self.clock, wall_clock=lambda: 1_700_000_000.0,
                         dice=random.Random(1))

    def _send(self, connections, message):
        for connection in connections:
            self.sent.setdefault(connection, []).append(message)

    def connect(self, connection, account=SIGNED_IN):
        """Open a connection. It is signed in unless the test says ``account=None``."""
        self.room.connect(connection, account)

    def send(self, connection, message):
        """Deliver a message from a connection. Returns False if the room wants it closed."""
        return self.room.handle(connection, message if isinstance(message, (str, bytes)) else json.dumps(message))

    def hello(self, connection, name, p=None):
        """Connect and say hello. What the connection was sent as a watcher is thrown away."""
        self.connect(connection)
        self.sent.pop(connection, None)
        message = {"type": "hello", "v": 1, "appearance": {"name": name, "colour": "#2ee6ff"}}
        if p is not None:
            message["at"] = {"p": p, "yaw": 0}
        self.send(connection, message)

    def received(self, connection, type=None):
        """Messages sent to a connection since the last call, optionally of one type.

        The count of watchers changes whenever anyone connects, so it is left
        out unless asked for by name.
        """
        messages = self.sent.pop(connection, [])
        return [m for m in messages if m["type"] == type or (type is None and m["type"] != "watchers")]

    def last_error(self, connection):
        errors = self.received(connection, "error")
        return errors[-1]["code"] if errors else None


@pytest.fixture
def h():
    return Harness()


def test_first_visitor_is_welcomed_to_an_empty_room(h):
    h.hello("a", "Ada", [1, 0, 2])
    [welcome] = h.received("a")
    assert welcome == {"type": "welcome", "v": 1, "you": 1, "p": [1.0, 0.0, 2.0], "yaw": 0.0, "pitch": 0.0, "people": [],
                       "watchers": 0}


def test_second_visitor_sees_the_first_and_the_first_is_told(h):
    h.hello("a", "Ada", [1, 0, 2])
    h.received("a")
    h.hello("b", "Ben", [3, 0, 4])

    [welcome] = h.received("b")
    assert welcome["you"] == 2
    assert welcome["people"] == [{"id": 1, "appearance": {"name": "Ada", "colour": "#2ee6ff"}, "p": [1.0, 0.0, 2.0], "yaw": 0.0, "pitch": 0.0}]

    [join] = h.received("a")
    assert join == {"type": "join", "id": 2, "appearance": {"name": "Ben", "colour": "#2ee6ff"}, "p": [3.0, 0.0, 4.0], "yaw": 0.0, "pitch": 0.0}


def test_hello_without_a_position_arrives_at_the_default_point(h):
    h.hello("a", "Ada")
    assert h.received("a")[0]["p"] == [0.0, 0.0, 0.0]


def test_hello_outside_the_place_arrives_at_the_default_point(h):
    h.hello("a", "Ada", [5000, 0, 0])
    assert h.received("a")[0]["p"] == [0.0, 0.0, 0.0]


# --- watchers: connections that have not said hello -----------------------------------

def test_a_watcher_is_shown_who_is_here_without_names_or_their_own_colours(h):
    h.hello("a", "Ada", [1, 0, 2])
    h.connect("w")
    [watching] = h.received("w")
    assert watching["type"] == "watching" and watching["v"] == 1
    [person] = watching["people"]
    assert person["id"] == 1 and person["p"] == [1.0, 0.0, 2.0]
    number = person["appearance"]["number"]
    assert 1 <= number <= 999
    assert person["appearance"]["name"] == f"Denizen {number}"
    assert person["appearance"]["colour"] in room_module.protocol.WATCHER_COLOURS
    assert "Ada" not in json.dumps(watching)


def test_a_watcher_sees_people_arrive_move_and_leave(h):
    h.connect("w")
    h.received("w")
    h.hello("a", "Ada")
    [join] = h.received("w")
    assert join["type"] == "join" and join["appearance"]["name"].startswith("Denizen ")
    h.clock.advance(1)
    h.send("a", {"type": "move", "p": [0, 0, 1], "yaw": 90})
    assert h.received("w") == [{"type": "move", "id": 1, "p": [0.0, 0.0, 1.0], "yaw": 90.0, "pitch": 0.0}]
    h.room.disconnect("a")
    assert h.received("w") == [{"type": "leave", "id": 1}]


def test_a_watcher_learns_that_something_was_said_but_not_what(h):
    h.connect("w")
    h.hello("a", "Ada")
    h.received("w")
    h.send("a", {"type": "say", "text": "the code is 1234"})
    assert h.received("w") == [{"type": "say", "id": 1, "text": "…", "t": 1_700_000_000_000}]
    assert h.received("a", "say")[0]["text"] == "the code is 1234"


def test_a_watcher_is_invisible_and_nobody_is_told_it_came_or_went(h):
    h.connect("w")
    h.hello("a", "Ada")
    assert h.received("a", "welcome")[0]["people"] == []
    h.room.disconnect("w")
    assert h.received("a") == []


def test_denizens_are_told_how_many_are_watching(h):
    h.hello("a", "Ada")
    h.received("a", "watchers")
    h.connect("w1")
    h.connect("w2")
    assert [m["n"] for m in h.received("a", "watchers")] == [1, 2]
    h.room.disconnect("w1")
    assert [m["n"] for m in h.received("a", "watchers")] == [1]
    # A watcher who says hello is a watcher no longer, and is told the count on arriving.
    h.send("w2", {"type": "hello", "v": 1})
    assert [m["n"] for m in h.received("a", "watchers")] == [0]
    assert h.received("w2", "welcome")[0]["watchers"] == 0
    assert h.received("w2", "watchers") == []


def test_watchers_are_not_told_how_many_are_watching(h):
    h.connect("w1")
    h.connect("w2")
    assert h.received("w1", "watchers") == []


def test_saying_hello_reveals_everyone_as_they_are(h):
    h.hello("a", "Ada")
    h.connect("w")
    assert "Ada" not in json.dumps(h.received("w"))
    h.send("w", {"type": "hello", "v": 1, "appearance": {"name": "Wim"}})
    assert h.received("w", "welcome")[0]["people"][0]["appearance"] == {"name": "Ada", "colour": "#2ee6ff"}


def test_a_denizen_gets_a_new_number_at_each_hello_and_no_two_present_share_one(h, monkeypatch):
    monkeypatch.setattr(room_module.protocol, "MAX_DENIZEN_NUMBER", 3)
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.hello("c", "Cy")
    h.connect("w")
    numbers = [person["appearance"]["number"] for person in h.received("w")[0]["people"]]
    assert sorted(numbers) == [1, 2, 3]


def test_only_someone_signed_in_may_say_hello(h):
    h.connect("w", account=None)
    h.send("w", {"type": "hello", "v": 1, "appearance": {"name": "Mallory"}})
    assert h.last_error("w") == "not_signed_in"
    assert h.room.count_present() == 0
    assert h.room.count_watchers() == 1


def test_a_page_is_told_whether_it_is_signed_in_and_whether_it_could_be(h):
    h.connect("w", account=None)
    [watching] = h.received("w")
    assert (watching["sign_in"], watching["account"]) == (False, None)

    h.room.offers_sign_in = True
    h.connect("a")
    [watching] = h.received("a")
    # Only the first name is passed on: the page has no use for the address.
    assert (watching["sign_in"], watching["account"]) == (True, {"name": "Zed"})


def test_move_and_say_need_hello_first(h):
    h.connect("a")
    h.send("a", {"type": "move", "p": [0, 0, 0], "yaw": 0})
    assert h.last_error("a") == "not_here"
    h.send("a", {"type": "say", "text": "hi"})
    assert h.last_error("a") == "not_here"


def test_hello_twice_is_an_error(h):
    h.hello("a", "Ada")
    h.send("a", {"type": "hello", "v": 1})
    assert h.last_error("a") == "already_here"


def test_wrong_version_is_refused(h):
    h.connect("a")
    h.send("a", {"type": "hello", "v": 99})
    assert h.last_error("a") == "bad_version"
    assert h.room.count_present() == 0


def test_moves_are_relayed_to_others_but_not_echoed(h):
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("a"), h.received("b")
    h.clock.advance(0.1)
    h.send("a", {"type": "move", "p": [0.3, 0, 0.2], "yaw": 450})
    assert h.received("b") == [{"type": "move", "id": 1, "p": [0.3, 0.0, 0.2], "yaw": 90.0, "pitch": 0.0}]
    assert h.received("a") == []


def test_a_newcomer_is_told_where_people_are_now_not_where_they_started(h):
    h.hello("a", "Ada")
    h.clock.advance(1)
    h.send("a", {"type": "move", "p": [3, 0, 3], "yaw": 10})
    h.hello("b", "Ben")
    assert h.received("b", "welcome")[0]["people"][0]["p"] == [3.0, 0.0, 3.0]


def test_walking_and_running_are_allowed(h):
    h.hello("a", "Ada")
    z = 0.0
    for _ in range(100):  # ten seconds of running at full speed, ten moves a second
        h.clock.advance(0.1)
        z += 0.5
        h.send("a", {"type": "move", "p": [0, 0, z], "yaw": 0})
    assert h.last_error("a") is None


def test_moves_that_arrive_bunched_together_are_allowed(h):
    h.hello("a", "Ada")
    h.clock.advance(0.5)  # the network held five moves back and delivered them at once
    for step in range(1, 6):
        h.send("a", {"type": "move", "p": [0, 0, step * 0.5], "yaw": 0})
    assert h.last_error("a") is None


def test_a_jump_faster_than_running_is_refused_and_not_relayed(h):
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("b")
    h.clock.advance(0.1)
    h.send("a", {"type": "move", "p": [40, 0, 40], "yaw": 0})
    assert h.last_error("a") == "too_fast"
    assert h.received("b", "move") == []


def test_a_jump_to_an_arrival_point_is_allowed(h):
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("b")
    h.clock.advance(0.1)
    h.send("a", {"type": "move", "p": [0.2, 0, 89.5], "yaw": 180})  # the site's "go to a place" menu
    assert h.last_error("a") is None
    assert len(h.received("b", "move")) == 1


def test_after_a_refused_jump_the_visitor_is_believed_again_once_enough_time_has_passed(h):
    h.hello("a", "Ada")
    h.clock.advance(0.1)
    h.send("a", {"type": "move", "p": [30, 0, 0], "yaw": 0})
    assert h.last_error("a") == "too_fast"
    h.clock.advance(10)  # long enough to have walked there
    h.send("a", {"type": "move", "p": [30, 0, 0], "yaw": 0})
    assert h.last_error("a") is None


def test_on_foot_height_is_not_part_of_how_far_a_move_is(h):
    h.hello("a", "Ada")
    h.clock.advance(0.1)
    h.send("a", {"type": "move", "p": [0.3, 30, 0], "yaw": 0})  # a lift, a fall: the site's business
    assert h.last_error("a") is None


def test_where_height_counts_a_leap_upward_is_refused_like_any_other():
    h = Harness(dataclasses.replace(PLACE, max_speed_counts_height=True))
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("b")
    h.clock.advance(0.1)
    h.send("a", {"type": "move", "p": [0.3, 30, 0], "yaw": 0})
    assert h.last_error("a") == "too_fast"
    assert h.received("b", "move") == []
    # Rising at an ordinary speed is fine: 0.5 m in a tenth of a second, as along the ground.
    for step in range(1, 20):
        h.clock.advance(0.1)
        h.send("a", {"type": "move", "p": [0, step * 0.5, 0], "yaw": 0})
    assert h.last_error("a") is None
    # And a slanting move is measured along the slant: 6 m along and 8 m up is 10 m, too far for one second.
    h.clock.advance(1.0)
    h.send("a", {"type": "move", "p": [6, 17.5, 0], "yaw": 0})
    assert h.last_error("a") == "too_fast"
    # The menu's jump to an arrival point is still allowed.
    h.clock.advance(0.1)
    h.send("a", {"type": "move", "p": [0.2, 0, 89.5], "yaw": 180})
    assert h.last_error("a") is None


def test_positions_outside_the_place_are_refused(h):
    h.hello("a", "Ada")
    h.clock.advance(1)
    h.send("a", {"type": "move", "p": [0, 900, 0], "yaw": 0})
    assert h.last_error("a") == "out_of_bounds"


def test_a_flood_of_moves_is_thinned_quietly(h):
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("b")
    for _ in range(500):  # all in the same instant
        h.send("a", {"type": "move", "p": [0, 0, 0], "yaw": 0})
    assert len(h.received("b", "move")) == room_module.MOVE_BURST
    assert h.last_error("a") is None


def test_everyone_hears_chat_including_the_speaker(h):
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("a"), h.received("b")
    h.send("a", {"type": "say", "text": "  let's head over\nto the palazzo "})
    expected = {"type": "say", "id": 1, "text": "let's head over to the palazzo", "t": 1_700_000_000_000}
    assert h.received("a") == [expected]
    assert h.received("b") == [expected]


def test_chat_is_passed_on_as_text_without_being_interpreted(h):
    h.hello("a", "<img src=x onerror=alert(1)>")
    h.hello("b", "Ben")
    assert h.received("b", "welcome")[0]["people"][0]["appearance"]["name"] == "<img src=x onerror=alert"
    h.send("a", {"type": "say", "text": "<script>alert(1)</script>"})
    assert h.received("b", "say")[0]["text"] == "<script>alert(1)</script>"


def test_chat_is_rate_limited(h):
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("b")
    for n in range(room_module.SAY_BURST + 3):
        h.send("a", {"type": "say", "text": f"message {n}"})
    assert len(h.received("b", "say")) == room_module.SAY_BURST
    assert h.last_error("a") == "slow_down"
    h.clock.advance(2)
    h.send("a", {"type": "say", "text": "after a pause"})
    assert [m["text"] for m in h.received("b", "say")] == ["after a pause"]


def test_leaving_is_announced(h):
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.received("a")
    h.room.disconnect("b")
    assert h.received("a") == [{"type": "leave", "id": 2}]
    assert h.room.count_present() == 1


def test_ids_are_not_reused(h):
    h.hello("a", "Ada")
    h.room.disconnect("a")
    h.hello("b", "Ben")
    assert h.received("b", "welcome")[0]["you"] == 2


def test_unknown_message_types_and_fields_are_ignored(h):
    h.hello("a", "Ada")
    h.received("a")
    assert h.send("a", {"type": "dance", "style": "tango"}) is True
    h.clock.advance(1)
    h.send("a", {"type": "move", "p": [0, 0, 1], "yaw": 0, "mood": "cheerful"})
    assert h.received("a") == []


def test_rubbish_gets_an_error_and_eventually_the_door(h):
    h.connect("a")
    for _ in range(room_module.MAX_ERRORS - 1):
        assert h.send("a", "not json") is True
    assert h.last_error("a") == "bad_message"
    assert h.send("a", b"\x00\x01") is False


def test_the_room_fills_up(h, monkeypatch):
    monkeypatch.setattr(room_module, "MAX_PEOPLE", 2)
    h.hello("a", "Ada")
    h.hello("b", "Ben")
    h.hello("c", "Cy")
    assert h.last_error("c") == "full"
    assert h.room.count_present() == 2


def test_pitch_is_passed_on_and_held_within_straight_up_and_down(h):
    h.hello("a", "Ada", p=[0, 0, 0])
    h.hello("b", "Ben", p=[2, 0, 0])
    h.received("a"), h.received("b")
    h.clock.advance(1)
    h.send("a", {"type": "move", "p": [0.1, 0, 0.1], "yaw": 0, "pitch": 35.5})
    assert h.received("b") == [{"type": "move", "id": 1, "p": [0.1, 0.0, 0.1], "yaw": 0.0, "pitch": 35.5}]
    h.clock.advance(1)
    h.send("a", {"type": "move", "p": [0.2, 0, 0.1], "yaw": 0, "pitch": -400})
    assert h.received("b")[0]["pitch"] == -90.0
    h.clock.advance(1)
    h.send("a", {"type": "move", "p": [0.3, 0, 0.1], "yaw": 0, "pitch": "up"})
    assert h.received("a")[0]["code"] == "bad_message"
    assert h.received("b") == []


# --- bots -----------------------------------------------------------------------------

# What app.py hands the room for a connection that sent a key from the site's list of bots.
A_BOT = {"name": "Echo", "bot": True}


def test_an_arrival_is_logged_with_the_address_behind_the_name_and_a_bot_with_none(caplog):
    # So that a site's owner can tell whose account a name was, and keep them out (docs/SIGN-IN-SETUP.md).
    caplog.set_level("INFO", logger="wwwad_server.room")
    h = Harness()
    h.hello("ada", "Countess")
    h.connect("bot", account={**A_BOT, "key_hash": "0f" * 32})
    h.send("bot", {"type": "hello", "v": 1, "appearance": {"name": "x", "colour": "#3dff8e"}})
    arrivals = [record.getMessage() for record in caplog.records if "arrived" in record.getMessage()]
    assert len(arrivals) == 2
    assert "Countess, zed@example.com," in arrivals[0]
    assert "the bot Echo (id" in arrivals[1] and "0f0f" not in arrivals[1] and "@" not in arrivals[1]


def test_a_bot_goes_by_the_name_its_owner_gave_it_and_is_marked_as_a_bot_to_everyone():
    h = Harness()
    h.connect("watcher", account=None)
    h.hello("ada", "Ada")
    h.connect("bot", account=A_BOT)
    for connection in ("watcher", "ada", "bot"):
        h.sent.pop(connection, None)
    h.send("bot", {"type": "hello", "v": 1, "appearance": {"name": "Ada", "colour": "#3dff8e"}, "at": {"p": [1, 0, 2], "yaw": 90}})

    # The denizen is told its real name, which is the owner's and not the one it asked for; the watcher is not.
    [joined] = [m for m in h.sent["ada"] if m["type"] == "join"]
    assert (joined["appearance"], joined["bot"]) == ({"name": "Echo", "colour": "#3dff8e"}, True)
    [watched] = [m for m in h.sent["watcher"] if m["type"] == "join"]
    assert watched["bot"] is True and watched["appearance"]["name"].startswith("Denizen ")
    # The bot is welcomed like anyone, and the person already there is not marked.
    [welcome] = [m for m in h.sent["bot"] if m["type"] == "welcome"]
    assert [(p["appearance"]["name"], "bot" in p) for p in welcome["people"]] == [("Ada", False)]

    # Someone who arrives later is told too, in both of the lists a newcomer gets.
    h.connect("ben")
    [watching] = [m for m in h.sent["ben"] if m["type"] == "watching"]
    assert sorted("bot" in p for p in watching["people"]) == [False, True]
    h.send("ben", {"type": "hello", "v": 1, "appearance": {"name": "Ben", "colour": "#2ee6ff"}})
    [welcome] = [m for m in h.sent["ben"] if m["type"] == "welcome"]
    assert {p["appearance"]["name"]: p.get("bot", False) for p in welcome["people"]} == {"Ada": False, "Echo": True}


def test_a_bot_counts_as_one_of_the_people_and_what_it_says_is_heard_like_anything_else():
    h = Harness()
    h.hello("ada", "Ada")
    h.connect("bot", account=A_BOT)
    h.send("bot", {"type": "hello", "v": 1, "appearance": {"name": "x", "colour": "#3dff8e"}})
    assert h.room.count_present() == 2
    h.sent.clear()
    h.send("bot", {"type": "say", "text": "Ada: hello"})
    [said] = [m for m in h.sent["ada"] if m["type"] == "say"]
    assert said["text"] == "Ada: hello"
