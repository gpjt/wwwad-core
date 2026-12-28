"""Tickets: how the server knows whose a second connection is.

Voice and the sending of an avatar each use a WebSocket of their own, beside
a denizen's ordinary one. A cookie could not say whose such a connection is:
it says who a browser is, and not which of that person's tabs is the
denizen. So the denizen's page asks on its ordinary connection, is given an
address with a ticket in it, and opens that.

A ticket works once, and for TICKET_SECONDS. A denizen has one at a time:
asking again throws the last one away.
"""

import secrets
import time

# How long a ticket is good for. A page uses its ticket at once, so this is
# only long enough for a slow connection to do so.
TICKET_SECONDS = 30


class Tickets:
    def __init__(self, clock=time.monotonic, new_ticket=None):
        self._clock = clock
        # Long and random, so that it cannot be guessed. A test passes something it can predict.
        self._new_ticket = new_ticket or (lambda: secrets.token_urlsafe(24))
        self._tickets = {}             # ticket -> (person, when it runs out)

    def give(self, person):
        """A new ticket for this denizen, in place of any they had."""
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

    def forget(self, person):
        """This denizen has left: any ticket of theirs is void."""
        self._tickets = {ticket: (whose, runs_out) for ticket, (whose, runs_out) in self._tickets.items()
                         if whose is not person}
