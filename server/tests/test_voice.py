"""Voice: who is sent whose sound, tested without any network and without any sound.

The server never opens what a page sends on a voice connection, so the
"sound" here is any bytes at all. Connections are strings, as in
test_room.py: "ada" is Ada's ordinary connection and "ada-voice" her voice
connection. FakeClock stands in for time.
"""

import dataclasses
import struct

import pytest

from test_room import PLACE, Harness
from wwwad_server import tickets
from wwwad_server import voice as voice_module
from wwwad_server.place import Voice
from wwwad_server.voice import Voices

# Heard within 10 m, two voices to a listener, so that "the nearest" can be tested with three speakers.
VOICE_PLACE = dataclasses.replace(PLACE, voice=Voice(radius=10.0, voices=2))


class VoiceHarness(Harness):
    """A room with voice, plus a record of the sound sent to each voice connection and of which were closed."""

    def __init__(self, place=VOICE_PLACE):
        super().__init__(place)
        self.heard = {}
        self.closed = []
        self.tickets = iter(f"ticket-{n}" for n in range(1, 1000))
        self.voices = Voices(place, self._send_sound, self.closed.append, clock=self.clock,
                             new_ticket=lambda: next(self.tickets))
        self.room.voices = self.voices

    def _send_sound(self, connections, data):
        for connection in connections:
            self.heard.setdefault(connection, []).append(data)

    def ask(self, connection):
        """Ask for voice on an ordinary connection. Returns the address given, or None if it was refused."""
        self.send(connection, {"type": "voice"})
        messages = self.sent.pop(connection, [])
        refusals = [m["code"] for m in messages if m["type"] == "error"]
        self.refused = refusals[-1] if refusals else None  # why the last asking was refused, if it was
        replies = [m["url"] for m in messages if m["type"] == "voice"]
        return replies[-1] if replies else None

    def arrive(self, name, p):
        """Someone says hello at ``p`` and opens a voice connection, as a page would. Returns their id."""
        connection = name.lower()
        self.hello(connection, name, p)
        [welcome] = self.received(connection, "welcome")
        ticket = self.ask(connection).partition("?ticket=")[2]
        self.voices.connect(connection + "-voice", self.voices.redeem(ticket))
        return welcome["you"]

    def speak(self, name, sound=b"\x01\x00\x00sound"):
        self.voices.handle(name.lower() + "-voice", sound)

    def hears(self, name):
        """The sound sent to someone's voice connection since the last call, as (speaker's id, bytes)."""
        return [(struct.unpack(">I", data[:4])[0], data[4:]) for data in self.heard.pop(name.lower() + "-voice", [])]

    def walk(self, name, p):
        """Move someone to ``p`` a step at a time, since the room refuses a jump."""
        connection = name.lower()
        state = self.room._connections[connection]
        while state.p != [float(n) for n in p]:
            self.clock.advance(1)
            step = [here + max(-4.0, min(4.0, there - here)) for here, there in zip(state.p, p)]
            self.send(connection, {"type": "move", "p": step, "yaw": 0})
        assert self.last_error(connection) is None


@pytest.fixture
def h():
    return VoiceHarness()


# --- asking for voice -----------------------------------------------------------------


def test_a_denizen_is_told_of_voice_in_welcome_and_given_an_address_when_they_ask(h):
    h.hello("ada", "Ada", [0, 0, 0])
    [welcome] = h.received("ada", "welcome")
    assert welcome["voice"] == {"radius": 10.0, "voices": 2, "bytes_per_second": 6000.0, "message_bytes": 1200}
    # Relative: the page opens it beside the address of its ordinary connection.
    assert h.ask("ada") == "voice?ticket=ticket-1"


def test_a_place_without_voice_says_nothing_of_it_and_refuses_whoever_asks():
    h = Harness()  # test_room's place, which has no voice
    h.hello("ada", "Ada", [0, 0, 0])
    [welcome] = h.received("ada", "welcome")
    assert "voice" not in welcome
    h.send("ada", {"type": "voice"})
    assert h.last_error("ada") == "no_voice"


def test_a_watcher_cannot_ask_for_voice(h):
    h.connect("watcher")
    [watching] = h.received("watcher", "watching")
    assert "voice" not in watching
    assert h.ask("watcher") is None
    assert h.refused == "not_here"


def test_a_bot_is_told_nothing_of_voice_and_is_refused_if_it_asks(h):
    h.connect("bot", account={"name": "Echo", "bot": True})
    h.send("bot", {"type": "hello", "v": 1, "appearance": {"name": "Echo", "colour": "#2ee6ff"}})
    [welcome] = h.received("bot", "welcome")
    assert "voice" not in welcome
    assert h.ask("bot") is None
    assert h.refused == "no_voice"


def test_asking_over_and_over_is_slowed_down(h):
    h.hello("ada", "Ada", [0, 0, 0])
    assert [h.ask("ada") is not None for _ in range(6)] == [True] * 5 + [False]
    assert h.refused == "slow_down"
    h.clock.advance(2)
    assert h.ask("ada") is not None


# --- tickets ----------------------------------------------------------------------------


def test_a_ticket_works_once(h):
    h.hello("ada", "Ada", [0, 0, 0])
    ticket = h.ask("ada").partition("?ticket=")[2]
    assert h.voices.redeem(ticket) is h.room._connections["ada"]
    assert h.voices.redeem(ticket) is None


def test_a_ticket_runs_out(h):
    h.hello("ada", "Ada", [0, 0, 0])
    ticket = h.ask("ada").partition("?ticket=")[2]
    h.clock.advance(tickets.TICKET_SECONDS + 1)
    assert h.voices.redeem(ticket) is None


def test_asking_again_makes_the_earlier_ticket_void(h):
    h.hello("ada", "Ada", [0, 0, 0])
    first = h.ask("ada").partition("?ticket=")[2]
    second = h.ask("ada").partition("?ticket=")[2]
    assert h.voices.redeem(first) is None
    assert h.voices.redeem(second) is not None


def test_nothing_made_up_is_a_ticket(h):
    h.hello("ada", "Ada", [0, 0, 0])
    h.ask("ada")
    assert h.voices.redeem("") is None
    assert h.voices.redeem("ticket-2") is None


def test_the_real_tickets_are_long_and_never_the_same(h):
    voices = Voices(VOICE_PLACE, h._send_sound, h.closed.append, clock=h.clock)
    h.hello("ada", "Ada", [0, 0, 0])
    tickets = {voices.ticket_for(h.room._connections["ada"]) for _ in range(50)}
    assert len(tickets) == 50 and all(len(ticket) >= 32 for ticket in tickets)


# --- who hears whom -----------------------------------------------------------------------


def test_sound_is_passed_on_unopened_with_the_speakers_id_in_front(h):
    ada = h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [3, 0, 0])
    h.speak("Ada", b"any bytes \x00\xff at all")
    assert h.hears("Ben") == [(ada, b"any bytes \x00\xff at all")]
    assert h.hears("Ada") == []  # nobody is sent their own voice


def test_someone_out_of_earshot_is_sent_nothing(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [9, 0, 0])
    h.arrive("Cy", [11, 0, 0])
    h.speak("Ada")
    assert len(h.hears("Ben")) == 1
    assert h.hears("Cy") == []


def test_someone_with_no_voice_connection_is_sent_nothing_and_can_still_be_near(h):
    h.arrive("Ada", [0, 0, 0])
    h.hello("ben", "Ben", [1, 0, 0])  # here, and has not asked for voice
    h.speak("Ada")
    assert h.heard == {}


def test_listening_needs_no_message_and_no_microphone(h):
    # Ben never sends anything on his voice connection. Having it open is listening.
    ada = h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    h.speak("Ada")
    assert [speaker for speaker, _ in h.hears("Ben")] == [ada]


def test_a_voice_is_first_heard_at_the_radius_and_lost_a_little_beyond_it(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [10.5, 0, 0])
    h.speak("Ada")
    assert h.hears("Ben") == []          # 10.5 m: not yet in earshot

    h.walk("Ben", [9.5, 0, 0])
    h.speak("Ada")
    assert len(h.hears("Ben")) == 1      # 9.5 m: heard

    h.walk("Ben", [11, 0, 0])
    h.speak("Ada")
    assert len(h.hears("Ben")) == 1      # 11 m: still heard, being within 1.15 times the radius

    h.walk("Ben", [12, 0, 0])
    h.speak("Ada")
    assert h.hears("Ben") == []          # 12 m: lost

    h.walk("Ben", [11, 0, 0])
    h.speak("Ada")
    assert h.hears("Ben") == []          # and not heard again at 11 m, only at the radius


def test_height_is_part_of_the_distance_in_every_place():
    # Whatever the place says of its speed check (max_speed_counts_height), earshot is a straight line.
    for place in (VOICE_PLACE, dataclasses.replace(VOICE_PLACE, max_speed_counts_height=True)):
        h = VoiceHarness(place)
        h.arrive("Ada", [0, 0, 0])
        h.arrive("Ben", [0, 30, 0])     # straight above, on a catwalk far overhead
        h.arrive("Cy", [6, 7, 0])       # six along and seven up: a little over nine metres off, inside the radius of ten
        h.speak("Ada")
        assert h.hears("Ben") == []
        assert len(h.hears("Cy")) == 1


def test_a_listener_is_sent_only_the_nearest_voices(h):
    h.arrive("Lis", [0, 0, 0])
    near = h.arrive("Near", [2, 0, 0])
    middle = h.arrive("Middle", [4, 0, 0])
    h.arrive("Far", [6, 0, 0])
    for _ in range(3):  # all three speak, turn about, as people talking at once do
        for name in ("Far", "Middle", "Near"):
            h.speak(name)
        h.clock.advance(0.02)
    h.hears("Lis")      # whatever was sent while they were starting up

    h.clock.advance(0.3)
    for name in ("Far", "Middle", "Near"):
        h.speak(name)
    assert sorted(speaker for speaker, _ in h.hears("Lis")) == [near, middle]  # two voices to a listener, here


def test_when_one_of_the_nearest_stops_speaking_the_next_is_heard(h):
    h.arrive("Lis", [0, 0, 0])
    h.arrive("Near", [2, 0, 0])
    middle = h.arrive("Middle", [4, 0, 0])
    far = h.arrive("Far", [6, 0, 0])
    for name in ("Near", "Middle", "Far"):
        h.speak(name)
    h.hears("Lis")

    h.clock.advance(1)  # Near has gone quiet
    h.speak("Middle")
    h.speak("Far")
    h.clock.advance(0.3)
    h.speak("Middle")
    h.speak("Far")
    assert {speaker for speaker, _ in h.hears("Lis")} == {middle, far}


def test_a_voice_being_heard_is_not_pushed_out_by_one_only_slightly_nearer(h):
    h.arrive("Lis", [0, 0, 0])
    one = h.arrive("One", [3, 0, 0])
    two = h.arrive("Two", [5, 0, 0])
    h.speak("One")
    h.speak("Two")
    h.hears("Lis")

    # A third starts speaking, a little nearer than Two: within the edge, so Two stays.
    h.arrive("Three", [4.6, 0, 0])
    h.clock.advance(0.3)
    for name in ("One", "Two", "Three"):
        h.speak(name)
    assert sorted(speaker for speaker, _ in h.hears("Lis")) == [one, two]


def test_who_hears_whom_follows_people_as_they_walk(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [30, 0, 0])
    h.speak("Ada")
    assert h.hears("Ben") == []
    h.walk("Ben", [5, 0, 0])
    h.speak("Ada")
    assert len(h.hears("Ben")) == 1


# --- limits -------------------------------------------------------------------------------


def test_a_page_that_sends_too_much_has_the_rest_dropped(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    # 12,000 bytes are allowed in one go (twice a second's worth): 20 messages of 600.
    for _ in range(30):
        h.speak("Ada", b"x" * 600)
    assert len(h.hears("Ben")) == 20
    h.clock.advance(1)  # a second later, a second's worth more: 6,000 bytes
    for _ in range(30):
        h.speak("Ada", b"x" * 600)
    assert len(h.hears("Ben")) == 10


def test_ordinary_speech_is_well_within_the_limit(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    for _ in range(50 * 60):  # a minute of talking without a pause: a message of 63 bytes every 20 ms
        h.speak("Ada", b"x" * 63)
        h.clock.advance(0.02)
    assert len(h.hears("Ben")) == 50 * 60


def test_tiny_messages_cannot_be_sent_by_the_thousand(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    for _ in range(5000):
        h.speak("Ada", b"x")
    assert len(h.hears("Ben")) == 12000 // voice_module.SMALLEST_CHARGE


def test_a_message_larger_than_the_place_allows_is_dropped(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    h.speak("Ada", b"x" * 1201)
    assert h.hears("Ben") == []
    h.speak("Ada", b"x" * 1200)
    assert len(h.hears("Ben")) == 1


def test_the_limits_are_the_places_own():
    h = VoiceHarness(dataclasses.replace(PLACE, voice=Voice(radius=10.0, bytes_per_second=100.0, message_bytes=50)))
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    h.speak("Ada", b"x" * 51)
    assert h.hears("Ben") == []
    for _ in range(10):
        h.speak("Ada", b"x" * 50)
    assert len(h.hears("Ben")) == 4  # 200 bytes in one go


def test_text_and_empty_messages_mean_nothing_on_a_voice_connection(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    h.speak("Ada", "words")
    h.speak("Ada", b"")
    assert h.hears("Ben") == []


# --- coming and going ---------------------------------------------------------------------


def test_someone_who_leaves_the_place_loses_their_voice_connection_and_their_ticket(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    spare = h.ask("ben").partition("?ticket=")[2]
    h.room.disconnect("ben")
    assert h.closed == ["ben-voice"]
    assert h.voices.redeem(spare) is None
    h.speak("Ada")
    assert h.heard == {}
    assert h.voices.count() == 1


def test_a_ticket_used_after_its_owner_left_opens_nothing(h):
    h.hello("ada", "Ada", [0, 0, 0])
    person = h.voices.redeem(h.ask("ada").partition("?ticket=")[2])
    h.room.disconnect("ada")  # between the ticket being checked and the connection opening
    h.voices.connect("ada-voice", person)
    assert h.closed == ["ada-voice"]
    assert h.voices.count() == 0


def test_a_second_voice_connection_takes_the_place_of_the_first(h):
    ada = h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    ticket = h.ask("ben").partition("?ticket=")[2]
    h.voices.connect("ben-voice-2", h.voices.redeem(ticket))
    assert h.closed == ["ben-voice"]
    h.speak("Ada")
    assert h.heard.keys() == {"ben-voice-2"}
    assert struct.unpack(">I", h.heard["ben-voice-2"][0][:4])[0] == ada


def test_a_voice_connection_that_closes_is_forgotten_and_its_owner_stays(h):
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    h.voices.disconnect("ben-voice")
    h.speak("Ada")
    assert h.heard == {}
    assert h.room.count_present() == 2
    assert h.ask("ben") is not None  # and they can have it back by asking


def test_nothing_that_was_said_is_logged(h, caplog):
    caplog.set_level("DEBUG")
    h.arrive("Ada", [0, 0, 0])
    h.arrive("Ben", [1, 0, 0])
    h.speak("Ada", b"a secret said aloud")
    h.room.disconnect("ada")
    assert "secret" not in caplog.text
    assert "1 messages passed on" in caplog.text
