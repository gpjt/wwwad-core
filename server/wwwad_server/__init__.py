"""World-wide WAD presence and chat relay.

The server relays; it does not simulate. See docs/PROTOCOL.md, and DESIGN.md in the world-wide-wad repository for why.

    protocol.py  what a valid message looks like, and the limits
    place.py     what the server knows about one place (its size, arrival points)
    room.py      who is present in a place, and what happens to each message
    app.py       the network: WebSockets, and serving the place's web page
"""
