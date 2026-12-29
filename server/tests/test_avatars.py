"""Avatars: which figures are held, who is told of whose, and who may send one. Tested without any network.

The reader is tested in test_avatar.py and is not used here: a "figure" is
any bytes, held under a hash made up for the test. Connections are strings,
as in test_room.py, and FakeClock stands in for time.
"""

import dataclasses

import pytest

from test_room import PLACE, SIGNED_IN, Harness
from wwwad_server import avatar, avatars, tickets
from wwwad_server.avatars import Avatars
from wwwad_server.room import MAX_PEOPLE, Room

AVATAR_PLACE = dataclasses.replace(PLACE, avatars=True)


def a_hash(n):
    """A hash of the right form, different for each ``n``."""
    return f"{n:064x}"


class AvatarHarness(Harness):
    """A room that takes avatars, with tickets that can be predicted."""

    def __init__(self, place=AVATAR_PLACE):
        super().__init__(place)
        counter = iter(range(1, 10_000))
        self.avatars = Avatars(clock=self.clock, new_ticket=lambda: f"ticket-{next(counter)}")
        self.room = Room(place, self._send, clock=self.clock, wall_clock=lambda: 1_700_000_000.0, avatars=self.avatars)

    def hold(self, n):
        """Have the server hold a figure, as if someone had sent its file."""
        self.avatars.keep(a_hash(n), b"plain form %d" % n, {"triangles": n}, self.room.worn_avatars())
        return a_hash(n)

    def wear(self, connection, name, wears, account=SIGNED_IN):
        """Connect and say hello, naming a figure. Returns the welcome."""
        self.connect(connection, account)
        self.sent.pop(connection, None)
        self.send(connection, {"type": "hello", "v": 1, "appearance": {"name": name, "colour": "#2ee6ff", "avatar": wears}})
        [welcome] = self.received(connection, "welcome")
        return welcome

    def ask(self, connection):
        """Ask to send a file. Returns the ticket, or the code of the error."""
        self.sent.pop(connection, None)
        self.send(connection, {"type": "avatar"})
        [answer] = self.received(connection)
        if answer["type"] == "error":
            return answer["code"]
        assert answer["url"].startswith("avatar?ticket=")
        return answer["url"].removeprefix("avatar?ticket=")


@pytest.fixture
def h():
    return AvatarHarness()


# --- who is told of whose figure ------------------------------------------------------------------------------------

def test_a_figure_the_server_holds_is_passed_on_to_denizens_and_to_no_watcher(h):
    worn = h.hold(1)
    h.connect("watcher", account=None)
    h.hello("ben", "Ben")
    h.received("watcher"), h.received("ben")
    welcome = h.wear("ada", "Ada", worn)
    assert welcome["avatars"] == {"max_bytes": avatar.MAX_BYTES, "held": True}
    [join] = h.received("ben", "join")
    assert join["appearance"] == {"name": "Ada", "colour": "#2ee6ff", "avatar": worn}
    [watched] = h.received("watcher", "join")
    assert "avatar" not in watched["appearance"]
    # Whoever comes later is told of it too, and a watcher who comes later is not.
    h.hello("cy", "Cy")
    [welcome] = h.received("cy", "welcome")
    assert [p["appearance"].get("avatar") for p in welcome["people"]] == [None, worn]
    h.connect("late", account=None)
    [watching] = h.received("late", "watching")
    assert all("avatar" not in p["appearance"] for p in watching["people"])


def test_a_figure_the_server_does_not_hold_is_taken_out_and_the_page_is_told(h):
    h.hello("ben", "Ben")
    h.received("ben")
    welcome = h.wear("ada", "Ada", a_hash(7))
    assert welcome["avatars"]["held"] is False
    [join] = h.received("ben", "join")
    assert join["appearance"] == {"name": "Ada", "colour": "#2ee6ff"}


@pytest.mark.parametrize("wears", [
    "ABCDEF" + "0" * 58,            # capitals: one figure must not have two names
    "0" * 63, "0" * 65, "",         # the wrong length
    "g" * 64,                       # not hex
    "../" + "0" * 61,
    123, None, ["0" * 64], {"hash": "0" * 64},
])
def test_only_a_hash_written_as_one_is_used_at_all(h, wears):
    # Held under whatever was sent, where that can be: it is the form that must keep it out.
    if isinstance(wears, str):
        h.avatars.keep(wears, b"plain", {}, set())
    h.hello("ben", "Ben")
    h.received("ben")
    welcome = h.wear("ada", "Ada", wears)
    assert welcome["avatars"]["held"] is False
    [join] = h.received("ben", "join")
    assert "avatar" not in join["appearance"]


def test_a_place_that_takes_no_avatars_says_nothing_of_them_and_passes_none_on():
    h = Harness()
    h.hello("ben", "Ben")
    h.received("ben")
    h.connect("ada")
    [watching] = h.received("ada", "watching")
    assert "avatars" not in watching
    h.send("ada", {"type": "hello", "v": 1, "appearance": {"name": "Ada", "avatar": a_hash(1)}})
    [welcome] = h.received("ada", "welcome")
    assert "avatars" not in welcome
    [join] = h.received("ben", "join")
    assert join["appearance"] == {"name": "Ada"}
    h.send("ada", {"type": "avatar"})
    assert h.last_error("ada") == "no_avatars"


def test_someone_with_no_figure_is_told_that_the_site_takes_them(h):
    h.hello("ada", "Ada")
    [welcome] = h.received("ada", "welcome")
    assert welcome["avatars"] == {"max_bytes": avatar.MAX_BYTES, "held": False}


def test_everyone_who_connects_is_told_that_the_site_takes_them_signed_in_or_not(h):
    # Decision 34: someone about to join in is offered a figure before they
    # do, so their page must know. It is no secret that a site takes them.
    h.connect("stranger", account=None)
    h.connect("ada")
    for who in ("stranger", "ada"):
        [watching] = h.received(who, "watching")
        assert watching["avatars"] == {"max_bytes": avatar.MAX_BYTES}


# --- who may send a file --------------------------------------------------------------------------------------------

def test_someone_signed_in_may_send_a_file_before_joining_in_and_nobody_else(h):
    # Decision 34. Who has signed in is who the owner has let in: nobody
    # may send a file who could not say hello.
    h.connect("stranger", account=None)
    h.send("stranger", {"type": "avatar"})
    assert h.last_error("stranger") == "not_signed_in"
    h.connect("ada")
    ticket = h.ask("ada")
    assert h.avatars.redeem(ticket) is h.room._connections["ada"]
    assert not h.room._connections["ada"].present
    # What they send before and after joining in is counted together.
    for _ in range(avatars.SEND_BURST - 1):
        h.ask("ada")
    h.send("ada", {"type": "hello", "v": 1, "appearance": {"name": "Ada"}})
    assert h.ask("ada") == "slow_down"


def test_a_denizen_is_given_a_ticket_that_works_once(h):
    h.hello("ada", "Ada")
    ticket = h.ask("ada")
    assert h.avatars.redeem(ticket) is h.room._connections["ada"]
    assert h.avatars.redeem(ticket) is None
    assert h.avatars.redeem("") is None and h.avatars.redeem("ticket-99") is None


def test_a_ticket_runs_out_and_a_new_one_voids_the_last(h):
    h.hello("ada", "Ada")
    first, second = h.ask("ada"), h.ask("ada")
    assert h.avatars.redeem(first) is None
    h.clock.advance(tickets.TICKET_SECONDS + 1)
    assert h.avatars.redeem(second) is None


def test_leaving_voids_a_ticket(h):
    h.hello("ada", "Ada")
    ticket = h.ask("ada")
    h.room.disconnect("ada")
    assert h.avatars.redeem(ticket) is None


def test_sending_is_counted_by_account_and_not_by_connection(h):
    h.hello("ada", "Ada")
    for _ in range(avatars.SEND_BURST):
        assert h.ask("ada").startswith("ticket-")
    assert h.ask("ada") == "slow_down"
    # Coming back on a new connection, as a page does to put a figure on, does not start the count again.
    h.room.disconnect("ada")
    h.hello("ada again", "Ada")
    assert h.ask("ada again") == "slow_down"
    # Someone else's account has its own.
    h.connect("ben", account={"sub": "2", "email": "ben@example.com", "name": "Ben"})
    h.send("ben", {"type": "hello", "v": 1, "appearance": {"name": "Ben"}})
    assert h.ask("ben").startswith("ticket-")
    # One more every thirty seconds.
    h.clock.advance(29)
    assert h.ask("ada again") == "slow_down"
    h.clock.advance(1.5)
    assert h.ask("ada again").startswith("ticket-")
    assert h.ask("ada again") == "slow_down"


def test_a_bot_may_send_a_figure_and_is_counted_by_its_key(h):
    for connection, key_hash in (("echo", "a" * 64), ("echo too", "b" * 64)):       # two bots under one name
        h.connect(connection, account={"name": "Echo", "bot": True, "key_hash": key_hash})
        h.send(connection, {"type": "hello", "v": 1, "appearance": {"name": "x"}})
    for _ in range(avatars.SEND_BURST):
        assert h.ask("echo").startswith("ticket-")
    assert h.ask("echo") == "slow_down"
    assert h.ask("echo too").startswith("ticket-")
    # And a bot wears one as anyone does.
    worn = h.hold(3)
    h.hello("ada", "Ada")
    h.received("ada")
    h.wear("flavio", "x", worn, account={"name": "Flavio", "bot": True, "key_hash": "c" * 64})
    [join] = h.received("ada", "join")
    assert join["appearance"]["avatar"] == worn and join["bot"] is True


# --- the figures held -----------------------------------------------------------------------------------------------

def test_what_is_kept_is_found_again_and_what_is_not_is_not(h):
    h.hold(1)
    held = h.avatars.find(a_hash(1))
    assert (held.plain, held.report) == (b"plain form 1", {"triangles": 1})
    assert h.avatars.find(a_hash(2)) is None


def test_when_full_the_one_longest_unasked_for_goes(h):
    for n in range(avatars.MAX_HELD):
        h.hold(n)
    assert h.avatars.count() == avatars.MAX_HELD
    h.avatars.find(a_hash(0))       # asked for, so no longer the one to go
    h.hold(1000)
    assert h.avatars.count() == avatars.MAX_HELD
    assert h.avatars.find(a_hash(1)) is None
    assert h.avatars.find(a_hash(0)) is not None and h.avatars.find(a_hash(2)) is not None and h.avatars.find(a_hash(1000)) is not None


def test_saying_hello_in_a_figure_counts_as_asking_for_it(h):
    for n in range(avatars.MAX_HELD):
        h.hold(n)
    h.wear("ada", "Ada", a_hash(0))
    h.room.disconnect("ada")        # no longer worn, but lately asked for
    h.hold(1000)
    assert h.avatars.find(a_hash(0)) is not None and h.avatars.find(a_hash(1)) is None


def test_a_figure_someone_present_is_wearing_is_never_the_one_to_go(h):
    for n in range(avatars.MAX_HELD):
        h.hold(n)
    # A full room, each in one of the figures longest unasked for... which wearing asks for, so ask for all the rest after.
    for n in range(MAX_PEOPLE):
        h.wear(f"person {n}", f"P{n}", a_hash(n))
    for n in range(MAX_PEOPLE, avatars.MAX_HELD):
        h.avatars.find(a_hash(n))
    # Now the worn ones are the longest unasked for. Fill the store with new figures: none of the worn may go.
    for n in range(1000, 1000 + avatars.MAX_HELD):
        h.hold(n)
    assert h.avatars.count() == avatars.MAX_HELD
    assert all(h.avatars.find(a_hash(n)) is not None for n in range(MAX_PEOPLE))
    assert h.room.worn_avatars() == {a_hash(n) for n in range(MAX_PEOPLE)}
    # When one of them leaves, theirs can go like any other.
    h.room.disconnect("person 0")
    for n in range(2000, 2000 + avatars.MAX_HELD):
        h.hold(n)
    assert h.avatars.find(a_hash(0)) is None and h.avatars.find(a_hash(1)) is not None


def test_a_figure_held_again_is_held_once(h):
    h.hold(1), h.hold(1)
    assert h.avatars.count() == 1
