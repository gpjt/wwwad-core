"""Voice: whose sound is sent to whom.

A place whose file gives a radius for voice (place.py) has voice. A denizen's
page asks for it on its ordinary connection, is given an address with a
ticket in it, and opens a second WebSocket there, which carries sound and
nothing else (protocol.py has the messages). Whatever a page sends on that
second connection is passed on to the denizens near enough to hear it.

The server never opens the sound. A message from a page is bytes: this file
puts the speaker's id in front, four bytes, and sends it on. What the bytes
are is the business of the pages (docs/PROTOCOL.md says what core's own page
sends). Nothing that is said is kept, here or anywhere, and nothing is
logged but counts.

Like a Room, a Voices does no network I/O. It is given ``send``, called as
``send(connections, data)`` with a list of voice connections and bytes, and
``close``, called as ``close(connection)`` to have a voice connection
closed. The tests pass functions that record; app.py passes ones that use
WebSockets. A connection can be any hashable object.

Who hears whom. A listener is sent the sound of those who are speaking
within the place's radius of them, measured in a straight line, with height
counted: someone on a walkway overhead is as far off as the walkway is high.
(Until 21 December 2026 a place on foot measured this along the ground, as
its speed check does, and such a voice was heard as if from beside.) If more are
speaking than the place's number of voices, the listener is sent the
nearest. Someone standing on the edge would come and go, so a voice already
being heard is counted as a little nearer than it is (EDGE): it is first
heard at the radius and lost at 1.15 times the radius, and it is not pushed
out by another voice that is only slightly nearer.
"""

import logging
import math
import secrets
import struct
import time

from .room import Allowance

log = logging.getLogger(__name__)

# How long a ticket is good for. A page opens its voice connection at once,
# so this is only long enough for a slow connection to do so.
TICKET_SECONDS = 30

# A voice already being heard is counted as this many times nearer than it is.
EDGE = 1.15

# Who hears whom is worked out afresh at most this often (four times a
# second), and at once when somebody starts to speak. Nobody walks far in a
# quarter of a second.
EARSHOT_SECONDS = 0.25

# Somebody who has sent no sound for this long is no longer speaking. A page
# sends a message every 20 ms while its visitor speaks.
SPEAKING_SECONDS = 0.5

# Every message counts as at least this many bytes against what a page may
# send, so that the limit on bytes is also a limit on how many messages:
# each one is work for the server, however small. A message of speech from
# core's page is about 60 bytes.
SMALLEST_CHARGE = 30


class Voice:
    """What is remembered about one voice connection."""

    def __init__(self, person, settings, now):
        self.person = person   # the room's Connection for this denizen: where they are, and their id
        self.sends = Allowance(settings.bytes_per_second, 2 * settings.bytes_per_second, now)
        self.spoke_at = None   # when they last sent sound, or None if they never have
        self.hears = set()     # the ids of the people whose sound they are being sent
        self.passed_on = 0     # messages of theirs sent on to others
        self.dropped = 0       # messages of theirs dropped, as over a limit


class Voices:
    def __init__(self, place, send, close, clock=time.monotonic, new_ticket=lambda: secrets.token_urlsafe(24)):
        self.place = place
        self.settings = place.voice
        self._send = send
        self._close = close
        self._clock = clock
        self._new_ticket = new_ticket  # a test passes something it can predict
        self._tickets = {}             # ticket -> (person, when it runs out)
        self._voices = {}              # voice connection -> Voice
        self._worked_out_at = None     # when who hears whom was last worked out

    # --- tickets ----------------------------------------------------------------------

    def ticket_for(self, person):
        """A new ticket for a denizen to open a voice connection with.

        It works once, and for TICKET_SECONDS. A denizen has one ticket at
        a time: asking again throws the last one away.
        """
        now = self._clock()
        self._tickets = {ticket: (whose, runs_out) for ticket, (whose, runs_out) in self._tickets.items()
                         if whose is not person and runs_out > now}
        ticket = self._new_ticket()
        self._tickets[ticket] = (person, now + TICKET_SECONDS)
        return ticket

    def redeem(self, ticket):
        """Whose ticket this is, or None if it is not one, has been used or has run out. It is used up."""
        person, runs_out = self._tickets.pop(ticket, (None, 0))
        if person is None or runs_out <= self._clock():
            return None
        return person

    # --- voice connections coming and going ---------------------------------------------

    def connect(self, connection, person):
        """A voice connection has opened for a denizen (app.py has checked the ticket)."""
        if person.left:
            # They left the place between being given the ticket and using it.
            self._close(connection)
            return
        # One voice connection each. A new one takes the place of the old,
        # which is how a page gets its voice back when the old one has
        # stopped working without closing.
        for old, voice in list(self._voices.items()):
            if voice.person is person:
                self._forget(old)
                self._close(old)
        self._voices[connection] = Voice(person, self.settings, self._clock())

    def disconnect(self, connection):
        """A voice connection has closed."""
        self._forget(connection)

    def left(self, person):
        """A denizen has left the place: their ticket is void and their voice connection is closed."""
        self._tickets = {ticket: (whose, runs_out) for ticket, (whose, runs_out) in self._tickets.items()
                         if whose is not person}
        for connection, voice in list(self._voices.items()):
            if voice.person is person:
                self._forget(connection)
                self._close(connection)

    def _forget(self, connection):
        voice = self._voices.pop(connection, None)
        if voice is None:
            return
        for other in self._voices.values():
            other.hears.discard(voice.person.id)
        # Counts, and nothing of what was said.
        log.info("%s: the voice connection of id %s closed: %d messages passed on, %d dropped",
                 self.place.name, voice.person.id, voice.passed_on, voice.dropped)

    # --- sound ------------------------------------------------------------------------

    def handle(self, connection, data):
        """Pass on one message of sound from a page to whoever is to hear it."""
        voice = self._voices.get(connection)
        if voice is None or not isinstance(data, bytes) or not data:
            return  # text has no meaning on a voice connection, and nor has nothing
        now = self._clock()
        charge = max(len(data), SMALLEST_CHARGE)
        if len(data) > self.settings.message_bytes or not voice.sends.take(now, charge):
            voice.dropped += 1
            return  # over a limit: dropped without a word, as too many moves are

        started = voice.spoke_at is None or now - voice.spoke_at > SPEAKING_SECONDS
        voice.spoke_at = now
        if started or self._worked_out_at is None or now - self._worked_out_at >= EARSHOT_SECONDS:
            self._work_out_who_hears_whom(now)

        speaker = voice.person.id
        listeners = [other for other, listener in self._voices.items() if speaker in listener.hears]
        if listeners:
            self._send(listeners, struct.pack(">I", speaker) + data)
            voice.passed_on += 1

    def _work_out_who_hears_whom(self, now):
        self._worked_out_at = now
        speaking = [voice for voice in self._voices.values()
                    if voice.spoke_at is not None and now - voice.spoke_at <= SPEAKING_SECONDS]
        for listener in self._voices.values():
            near = []
            for speaker in speaking:
                if speaker is listener:
                    continue  # nobody is sent their own voice
                distance = math.dist(listener.person.p, speaker.person.p)
                if speaker.person.id in listener.hears:
                    distance /= EDGE
                if distance <= self.settings.radius:
                    near.append((distance, speaker.person.id))
            near.sort()
            listener.hears = {speaker_id for _, speaker_id in near[:self.settings.voices]}

    def count(self):
        """How many voice connections are open."""
        return len(self._voices)
