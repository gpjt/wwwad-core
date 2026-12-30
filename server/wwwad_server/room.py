"""Who is present in a place, and what happens to each message they send.

A Room does no network I/O itself. It is given a ``send`` function, which it
calls as ``send(connections, message)`` with a list of connections and a dict.
The tests pass a function that records what was sent; app.py passes one that
writes to WebSockets. A connection can be any hashable object.
"""

import itertools
import logging
import random
import time

from . import avatar, protocol
from .protocol import ProtocolError

log = logging.getLogger(__name__)

MAX_PEOPLE = 50

# Watchers (connections that have not said hello) are counted apart from the
# people present. Both numbers are guesses until the server has been measured
# under load.
MAX_WATCHERS = 150

# A client sends at most about 10 moves a second. Allow double that, and
# quietly drop anything more.
MOVES_PER_SECOND = 20
MOVE_BURST = 30

# Chat: five messages straight away, then one every two seconds.
SAYS_PER_SECOND = 0.5
SAY_BURST = 5

# Asking for a voice connection (voice.py): as chat is. A page asks once, and
# again only when its voice connection has dropped.
VOICE_ASKS_PER_SECOND = 0.5
VOICE_ASK_BURST = 5

# (How often a figure's file may be sent is in avatars.py: it is counted by
# account, and the limits here are each connection's own.)

# A connection that keeps sending things the server refuses is closed.
MAX_ERRORS = 30

# How much faster than the place's running speed a visitor may appear to move,
# and how far they may always move, to allow for messages arriving unevenly.
SPEED_SLACK = 1.5
DISTANCE_SLACK = 2.0


class Allowance:
    """A rate limit: ``burst`` actions at once, refilled at ``per_second``.

    What is counted is up to whoever uses it: messages for moves and chat,
    bytes for sound (voice.py).
    """

    def __init__(self, per_second, burst, now):
        self.per_second = per_second
        self.burst = burst
        self.left = float(burst)
        self.updated = now

    def take(self, now, amount=1):
        """Use ``amount`` (one action, unless told otherwise) if that much is left. Returns whether it was."""
        self.left = min(self.burst, self.left + (now - self.updated) * self.per_second)
        self.updated = now
        if self.left < amount:
            return False
        self.left -= amount
        return True


class Connection:
    """What the room remembers about one WebSocket connection.

    A connection that has not yet said hello is a watcher: it has no id and
    nobody can see it. Saying hello makes it a denizen.
    """

    def __init__(self, now, account=None):
        self.account = account  # who signed in, from auth.py, or None: only someone signed in may say hello
        self.bot = bool(account and account.get("bot"))  # a program the site's owner has let in, not a person
        self.id = None
        self.appearance = None
        self.disguise = None  # the appearance watchers are shown in place of the real one
        self.p = None
        self.yaw = 0.0
        self.pitch = 0.0
        self.moved_at = now
        self.left = False  # set when the connection closes, for voice.py, which may still hold this
        self.errors = 0
        self.moves = Allowance(MOVES_PER_SECOND, MOVE_BURST, now)
        self.says = Allowance(SAYS_PER_SECOND, SAY_BURST, now)
        self.voice_asks = Allowance(VOICE_ASKS_PER_SECOND, VOICE_ASK_BURST, now)

    @property
    def present(self):
        return self.id is not None

    def as_person(self):
        return {"id": self.id, "appearance": self.appearance, "p": self.p, "yaw": self.yaw, "pitch": self.pitch, **self._bot_mark()}

    def as_watched(self):
        """This person as a watcher is told of them: no name, and not their own colour.

        A watcher is still told which figures are bots: that is not private,
        and nobody should take a program for a person.
        """
        return {"id": self.id, "appearance": self.disguise, "p": self.p, "yaw": self.yaw, "pitch": self.pitch, **self._bot_mark()}

    def _bot_mark(self):
        # Only bots carry the mark, so what is sent about a person is as it always was.
        return {"bot": True} if self.bot else {}


class Room:
    def __init__(self, place, send, clock=time.monotonic, wall_clock=time.time, dice=random,
                 offers_sign_in=False, voices=None, avatars=None):
        self.place = place
        self.offers_sign_in = offers_sign_in  # told to each page, so it knows whether to show a way to sign in
        self.voices = voices           # a voice.Voices if this place has voice, or None
        self.avatars = avatars         # an avatars.Avatars if this place takes figures of a visitor's own, or None
        self._send = send
        self._clock = clock            # seconds, for measuring intervals
        self._wall_clock = wall_clock  # seconds since 1970, for timestamps on chat
        self._connections = {}         # connection object -> Connection
        self._next_id = itertools.count(1)
        self._dice = dice              # picks what watchers are shown; a test passes random.Random(seed)

    # --- connections coming and going ---------------------------------------------

    def connect(self, connection, account=None):
        """A new connection starts as a watcher, and is shown who is here.

        ``account`` is who its browser signed in as (a dict with ``name``),
        or None. The page is told, so that it can offer to join in or to
        sign in.
        """
        self._connections[connection] = Connection(self._clock(), account)
        people = [state.as_watched() for state in self._connections.values() if state.present]
        self._send([connection], {"type": "watching", "v": protocol.VERSION, "people": people,
                                  "sign_in": self.offers_sign_in,
                                  "account": None if account is None else {"name": account["name"]},
                                  **self._avatars_offered()})
        self._tell_watcher_count(self._present())

    def disconnect(self, connection):
        state = self._connections.pop(connection, None)
        if state is None:
            return
        state.left = True
        if self.voices is not None:
            self.voices.left(state)  # their voice connection goes with them
        if self.avatars is not None:
            self.avatars.left(state)
        if state.present:
            log.info("%s: %s (id %s) left", self.place.name, state.appearance["name"], state.id)
            self._send(self._everyone(), {"type": "leave", "id": state.id})
        else:
            self._tell_watcher_count(self._present())

    def handle(self, connection, raw):
        """Act on one frame from a connection.

        Returns False if the connection has misbehaved enough to be closed.
        """
        state = self._connections[connection]
        try:
            message = protocol.parse_message(raw)
            handler = self._handlers.get(message["type"])
            if handler is not None:  # unknown types are ignored, so old servers accept new clients
                handler(self, connection, state, message)
        except ProtocolError as error:
            state.errors += 1
            self._send([connection], {"type": "error", "code": error.code, "message": error.message})
        return state.errors < MAX_ERRORS

    # --- the messages a client can send ---------------------------------------------

    def _on_hello(self, connection, state, message):
        if state.present:
            raise ProtocolError("already_here", "hello was already sent on this connection")
        if state.account is None:
            raise ProtocolError("not_signed_in", "sign in first")
        appearance, p, yaw, pitch = protocol.check_hello(message)
        if state.bot:
            # A bot goes by the name its owner gave it in the list of bots,
            # whatever it asks for. The colour is still its own choice.
            appearance = {**appearance, "name": state.account["name"]}
        if len(self._present()) >= MAX_PEOPLE:
            raise ProtocolError("full", "this place is full")
        # A figure of their own: others are told of it only if it is one
        # this server holds. Anything else is taken out, and they are drawn
        # as anyone is. (Their page is told which, in "welcome", and sends
        # the file if it has one to send.)
        wears = appearance.pop("avatar", None)
        if self.avatars is not None and protocol.is_avatar_hash(wears) and self.avatars.find(wears) is not None:
            appearance["avatar"] = wears
        if p is None or not self.place.contains(p):
            arrival = self.place.default_arrival
            p, yaw, pitch = list(arrival.p), arrival.yaw, 0.0

        others = [other.as_person() for other in self._connections.values() if other.present]
        state.disguise = self._new_disguise()
        state.id = next(self._next_id)
        state.appearance = appearance
        state.p = p
        state.yaw = yaw
        state.pitch = pitch
        state.moved_at = self._clock()
        # A person's address is logged beside the name they chose, so that the
        # site's owner can tell whose account a name was, to keep them out if
        # need be. A bot has no address, and its key is never logged.
        who = "the bot %s" % appearance["name"] if state.bot else "%s, %s," % (appearance["name"], state.account["email"])
        log.info("%s: %s (id %s) arrived", self.place.name, who, state.id)

        self._send([connection], {"type": "welcome", "v": protocol.VERSION, "you": state.id,
                                  "p": p, "yaw": yaw, "pitch": pitch, "people": others,
                                  "watchers": self.count_watchers(), **self._voice_told(state),
                                  **self._avatars_told(appearance)})
        self._send(self._present(except_for=connection), {"type": "join", **state.as_person()})
        self._send(self._watchers(), {"type": "join", **state.as_watched()})
        # One watcher fewer, now that this one has said hello.
        self._tell_watcher_count(self._present(except_for=connection))

    def _on_move(self, connection, state, message):
        self._must_be_present(state)
        now = self._clock()
        if not state.moves.take(now):
            return  # too many moves: drop this one; the next one carries a newer position anyway
        p, yaw, pitch = protocol.check_move(message)
        if not self.place.contains(p):
            raise ProtocolError("out_of_bounds", "that position is outside this place")

        # Refuse a jump that is faster than anyone can go, unless it lands on
        # an arrival point, which is what a site's "go to a place" menu does.
        # Whether height is part of the distance is the place's choice: on
        # foot it is left out, since stairs and drops are the site's business.
        distance = self.place.move_distance(state.p, p)
        allowed = self.place.max_speed * SPEED_SLACK * (now - state.moved_at) + DISTANCE_SLACK
        if distance > allowed and not self.place.near_arrival(p):
            raise ProtocolError("too_fast", "that is further than you could have gone")

        state.p = p
        state.yaw = yaw
        state.pitch = pitch
        state.moved_at = now
        self._send(self._everyone(except_for=connection), {"type": "move", "id": state.id, "p": p, "yaw": yaw, "pitch": pitch})

    def _on_say(self, connection, state, message):
        self._must_be_present(state)
        text = protocol.check_say(message)
        if not state.says.take(self._clock()):
            raise ProtocolError("slow_down", "you are talking too fast; wait a moment")
        # Everyone hears everything, the speaker included: seeing your own
        # line come back is how you know it was sent.
        t = int(self._wall_clock() * 1000)
        self._send(self._present(), {"type": "say", "id": state.id, "text": text, "t": t})
        # Watchers learn that something was said, and by which figure, but not what.
        self._send(self._watchers(), {"type": "say", "id": state.id, "text": protocol.WATCHER_SAY, "t": t})

    def _on_voice(self, connection, state, message):
        """A denizen's page asks for voice: it is given the address of a WebSocket to open for it.

        The address has a ticket in it, good once and for half a minute
        (voice.py), which is how the server knows whose voice connection it
        is when it opens. It is relative: the page opens it beside the
        address of this connection, which the page knows and this server
        may not (behind a web server it cannot tell ws from wss).
        """
        self._must_be_present(state)
        if self.voices is None:
            raise ProtocolError("no_voice", "this place has no voice")
        if state.bot:
            raise ProtocolError("no_voice", "bots have no voice here")
        if not state.voice_asks.take(self._clock()):
            raise ProtocolError("slow_down", "you are asking for voice too often; wait a moment")
        self._send([connection], {"type": "voice", "url": protocol.VOICE_ADDRESS + "?ticket=" + self.voices.ticket_for(state)})

    def _on_avatar(self, connection, state, message):
        """A page asks to send a figure's file: it is given the address of a WebSocket to send it on.

        Anyone who has signed in may ask, before saying hello as well as
        after (decision 34): someone about to join in chooses a figure and
        is shown it first. Who has signed in is who the site's owner has
        let in, so nobody may send a file who could not join in.

        As for voice, the address has a ticket in it and is relative. How
        often is counted by account, and not by connection as chat is: a
        page reconnects to put a figure on, and would start afresh each
        time. A person's account is their email address. A bot's is what
        app.py made of its key, so that two bots under one name are two.
        """
        if state.account is None:
            raise ProtocolError("not_signed_in", "sign in first")
        if self.avatars is None:
            raise ProtocolError("no_avatars", "this place takes no avatars")
        account = ("bot", state.account["key_hash"]) if state.bot else ("person", state.account["email"])
        ticket = self.avatars.ticket_for(state, account)
        if ticket is None:
            raise ProtocolError("slow_down", "you are sending avatars too often; wait a moment")
        self._send([connection], {"type": "avatar", "url": protocol.AVATAR_ADDRESS + "?ticket=" + ticket})

    _handlers = {"hello": _on_hello, "move": _on_move, "say": _on_say, "voice": _on_voice, "avatar": _on_avatar}

    # --- helpers --------------------------------------------------------------------

    def _voice_told(self, state):
        """What "welcome" says of voice: the place's settings, or nothing where this denizen has none."""
        if self.voices is None or state.bot:
            return {}
        return {"voice": self.place.voice.as_told()}

    def _avatars_offered(self):
        """What "watching" says of avatars, to everyone who connects: nothing where the site takes none."""
        if self.avatars is None:
            return {}
        return {"avatars": {"max_bytes": avatar.MAX_BYTES}}

    def _avatars_told(self, appearance):
        """What "welcome" says of avatars: nothing where the site takes none.

        ``appearance`` is the denizen's as it will be passed on: it has
        "avatar" only if the figure their hello named is held.
        """
        if self.avatars is None:
            return {}
        return {"avatars": {"max_bytes": avatar.MAX_BYTES, "held": "avatar" in appearance}}

    def worn_avatars(self):
        """The hashes of the figures that people present are wearing."""
        return {state.appearance["avatar"] for state in self._connections.values()
                if state.present and "avatar" in state.appearance}

    def _must_be_present(self, state):
        if not state.present:
            raise ProtocolError("not_here", "say hello first")

    def _present(self, except_for=None):
        """The connections of everyone who has said hello."""
        return [connection for connection, state in self._connections.items()
                if state.present and connection is not except_for]

    def _watchers(self):
        """The connections that have not said hello."""
        return [connection for connection, state in self._connections.items() if not state.present]

    def _everyone(self, except_for=None):
        return [connection for connection in self._connections if connection is not except_for]

    def _tell_watcher_count(self, connections):
        self._send(connections, {"type": "watchers", "n": self.count_watchers()})

    def _new_disguise(self):
        """A number no one present has, and a colour, both drawn afresh at each hello.

        They are random so that a watcher cannot follow one person from visit
        to visit, or tell from the number who arrived first.
        """
        taken = {state.disguise["number"] for state in self._connections.values() if state.present}
        number = self._dice.randint(1, protocol.MAX_DENIZEN_NUMBER)
        while number in taken:
            number = self._dice.randint(1, protocol.MAX_DENIZEN_NUMBER)
        return {"name": protocol.WATCHER_NAME.format(number=number), "number": number,
                "colour": self._dice.choice(protocol.WATCHER_COLOURS)}

    def count_present(self):
        return len(self._present())

    def count_watchers(self):
        return len(self._watchers())
