"""Avatars: the figures this server holds, and who may send one.

A place whose file says "avatars": true (place.py) takes figures of a
visitor's own. The page of someone who has signed in sends a file, before
they join in or after (decision 34); avatar.py reads and checks it
and makes the plain form; this file keeps the plain forms and says who may
send another; app.py is the network: it takes the file in and serves the
plain form to whoever is to draw it. protocol.py has the messages.

A figure is known by its hash: the SHA-256 of the file as it was sent, in 64
hex characters. That is what a wearer's "appearance" carries, and the
address the plain form is served at ends in it.

What is held is held in memory, and at most MAX_HELD of them. When there is
no room for another, the one that has gone longest without being asked for
is dropped, and never one that someone present is wearing: there are more
places here than people in a room, so there is always one to drop. A
restart of the server empties the store, and each wearer's page sends its
file again when it finds that out. A page keeps the file itself, so nothing
is lost.

How often a file may be sent is counted by account and not by connection,
since a page reconnects to put a figure on.

Like a Room, an Avatars does no network I/O and reads no files.
"""

import time
from collections import OrderedDict
from dataclasses import dataclass

from .room import MAX_PEOPLE, Allowance
from .tickets import Tickets

# How many figures are held at once. A plain form is at most about a
# megabyte, and ordinary ones are a tenth of that.
MAX_HELD = 100
assert MAX_HELD > MAX_PEOPLE    # so that not every figure held can be one that is being worn

# Sending a file: five straight away, then one every thirty seconds. Each is
# up to a few seconds of the server's work.
SENDS_PER_SECOND = 1 / 30
SEND_BURST = 5

# The reader gives up on a file that takes longer than this to check.
CHECK_SECONDS = 6.0

# How long a page has, once its connection for sending is open, to send the file.
SEND_SECONDS = 60

# A file is checked on a thread (app.py), and Python runs one thread at a
# time: the thread that checks must give way to the one that serves
# everybody, each time that one has something to do. As Python comes, a
# thread may keep going for 5 thousandths of a second before it gives way,
# and the server waits that long several times over for every message it
# passes on. Measured on 28 December 2026 with four people speaking at once
# while files made to be slow were checked (test/voices.test.cjs): at 5
# thousandths, two fifths of everyone's sound came too late to play; at 2,
# a twelfth; at 1, at a half and at a tenth, none. So a tenth of a
# thousandth, which leaves room for more voices than four. It costs the
# check a little speed and nobody else anything: it matters only while two
# threads both have work.
GIVE_WAY_SECONDS = 0.0001


@dataclass(frozen=True)
class Held:
    plain: bytes    # the plain form: what a page is sent
    report: dict    # what the reader found: told again to anyone who sends the same file


class Avatars:
    def __init__(self, clock=time.monotonic, new_ticket=None):
        self._clock = clock
        self._tickets = Tickets(clock, new_ticket)   # whose connection for sending is whose (tickets.py)
        self._held = OrderedDict()   # hash -> Held; the one longest unasked for is first
        # account -> Allowance. One for each account that has ever sent a
        # file, so no more of them than the owner has let in.
        self._sends = {}

    # --- who may send a file -----------------------------------------------------------

    def ticket_for(self, person, account):
        """A ticket for someone signed in to send a file with, or None if their account has sent too many lately.

        ``account`` is whatever tells one account from another (room.py
        says what). A ticket works once and for half a minute, so a ticket
        is a file, near enough, and it is tickets that are counted.
        """
        now = self._clock()
        sends = self._sends.setdefault(account, Allowance(SENDS_PER_SECOND, SEND_BURST, now))
        if not sends.take(now):
            return None
        return self._tickets.give(person)

    def redeem(self, ticket):
        """Whose ticket this is, or None if it is not one, has been used or has run out. It is used up."""
        return self._tickets.redeem(ticket)

    def left(self, person):
        """Their connection has closed: a ticket they had not used is void."""
        self._tickets.forget(person)

    # --- the figures held ----------------------------------------------------------------

    def find(self, digest):
        """The figure with this hash, as a Held, or None. Finding it counts as its being asked for."""
        held = self._held.get(digest)
        if held is not None:
            self._held.move_to_end(digest)
        return held

    def keep(self, digest, plain, report, worn):
        """Hold a figure that the reader has taken. ``worn`` is the hashes of the figures people present are wearing."""
        self._held[digest] = Held(plain, report)
        self._held.move_to_end(digest)
        while len(self._held) > MAX_HELD:
            # The longest unasked for that nobody is wearing. The new one is
            # last, so it would go only if every other were being worn,
            # which cannot be (MAX_HELD is more than a room holds).
            self._held.pop(next(held for held in self._held if held not in worn))

    def count(self):
        """How many figures are held."""
        return len(self._held)
