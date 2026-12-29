# The protocol, and the conventions every site follows

This is the whole contract between World-wide WAD sites. A site that keeps
to it can be visited, and linked to and from, whatever it is built with.
Everything else in this repository is a convenience.

The message formats are also described at the top of
`server/wwwad_server/protocol.py`, which is the authority where the two
differ. A change to either is a design decision: keep this file, that one,
the server, the client and their tests in step.

This text was moved here on 10 December 2026 from the design note (now `DESIGN.md`) in the
`world-wide-wad` repository, where the reasons for these choices are
recorded as numbered decisions. "Decision 19" and the like below refer to
that note. The examples name the three sites built there: Amagasa Street
("the street"), the Palazzo Lariano ("the palace") and Hainmoor ("the
moor").

## Conventions

- Units are metres. +Y is up. Eye height is about 1.66 m.
- A position is `[x, y, z]`, plus `yaw` in degrees. For a visitor on foot
  it is where their feet are. A site whose visitors do not walk chooses
  its own point: Nerathis sends the middle of the swimmer's body. Yaw 0
  looks along −Z and positive yaw turns left, seen from above (the
  three.js camera convention).
- `pitch` is how far up (positive) or down a visitor looks, in degrees
  from level, held within −90 to 90. Added on 11 December 2026 for
  Nerathis, whose dolphins point where their visitors look. A client may
  leave it out, which means level; core's server always sends it; a site
  whose figures stand upright ignores it. A server from before that date
  sends none, and core's client reads that as level.
- A site publishes its **arrival points**: named spots where a visitor may
  appear. One is the default. They live in a small JSON file, the place
  file, which the server reads (`test/place.json` here is the street's,
  kept as the tests' example). The page must know the same spots, so
  that a link can name any of them. A site with a menu of places need
  not put every one in it, and **whether the spots by its portals are in
  the menu is a choice each site makes**: in the menu, every portal is
  one press away and easy to find again; out of it, portals are found by
  exploring, and a site with many portals keeps a short menu. Either
  way the spot exists and has a name, because the site at the other end
  of the portal asks for it. (Until 14 December 2026 this said that the
  menu must list the same spots as the place file. The four `gpjt.dev`
  sites now leave their portals out.) The place file also gives the box the place fits
  in, the fastest a visitor can go, and optionally `"max_speed_counts_height": true`
  (see "Positions" below). It may also list static files for this
  repository's server to serve (`docs/STATIC.md`). That is between a
  site and its own server, and no part of this contract.
- A portal link carries what it needs in the URL fragment, which never
  reaches a server:
  `https://palazzo.example/#arrive=quay&from=amagasa.example&name=Ada&colour=%23ff2e88`
  - `arrive` names an arrival point: a place's name in lower case with
    hyphens. Missing or unknown means the default. A link with only this
    makes any spot shareable.
  - `from` is the host the visitor walked from. Its presence means "came
    through a portal".
  - `name` and `colour` are who the visitor was at the last site. They are
    carried this way because browsers keep what a site remembers separate
    for each site. Sign-in did not replace this: it is per
    site too, and says who may join in, not what they are called.
  All of it is untrusted, since anyone can type a link; the arriving site
  cleans every field. After reading it the site removes everything but
  `arrive` from the address bar.
- A portal's target is written once in the scene's source, like a link in a
  page. It is an ordinary URL, or `:8766/` meaning "this host, that port"
  for sites served side by side from one machine while they are built.
  (The four `gpjt.dev` sites used that form by default until 14 December
  2026. They now write each other's real addresses and nothing else, so
  a page built on a developer's machine links to the deployed sites;
  the short form is still understood, and tests use it.)
- A site should show where a portal leads (its host name at least) before the
  visitor steps through, as a browser shows a link target.

## Protocol (version 1)

One WebSocket per visitor per site, at `/ws`, JSON text frames. The
authoritative description is the top of `server/wwwad_server/protocol.py`.

Client to server:

| type    | fields                                         | notes |
|---------|------------------------------------------------|-------|
| `hello` | `v`, `appearance {name, colour, avatar}`, `at {p, yaw, pitch}` | sent once, when the visitor walks in. `avatar` only from someone wearing a figure of their own (see "Avatars") |
| `move`  | `p [x,y,z]`, `yaw`, `pitch`                    | at most about 10 per second, only when changed |
| `say`   | `text`                                         | length-capped, rate-limited |
| `voice` | none                                           | asks for a voice connection; only where `welcome` had `voice` (see "Voice") |
| `avatar`| none                                           | asks for a connection to send a figure's file on; only where `welcome` had `avatars` (see "Avatars") |

Server to client:

| type      | fields                                    | notes |
|-----------|-------------------------------------------|-------|
| `watching`| `v`, `people [...]`, `sign_in`, `account`, and `avatars` where the site takes them | on connecting: who is here, as a watcher is shown them; whether the site has sign-in; `{name}` if this browser has signed in, else null; and that the site takes avatars ("Avatars", below) |
| `welcome` | `v`, `you` (id), `p`, `yaw`, `pitch`, `people [...]`, `watchers`, `voice {radius, voices, bytes_per_second, message_bytes}` where there is voice, and `avatars {max_bytes, held}` where the site takes avatars | the current room, and where the server put you |
| `voice`   | `url`                                     | the address of a WebSocket to open for sound, in answer to `voice` |
| `avatar`  | `url`                                     | the address of a WebSocket to send one file on, in answer to `avatar` |
| `watchers`| `n`                                       | how many are watching; only to denizens |
| `join`    | `id`, `appearance`, `p`, `yaw`, `pitch`, and `bot: true` for a bot | the same fields describe each of `people` in `watching` and `welcome` |
| `move`    | `id`, `p`, `yaw`, `pitch`                 | not sent back to the mover |
| `say`     | `id`, `text`, `t`                         | sent to everyone, the speaker included |
| `leave`   | `id`                                      | |
| `error`   | `code`, `message`                         | only to the sender |

How it behaves:

- Ids are assigned by the server per connection and never reused while it
  runs. A client never states its own id or anyone else's.
- **A connection that has not said hello is a watcher** (decision 19). It
  is invisible, and may send nothing but `hello` (and, if it has signed
  in, the asking to send a figure's file: "Avatars"). It is sent `watching`
  when it connects, and then every `join`, `move` and `leave`. Each person
  is described to it with the appearance `{name: "Denizen 21", number: 21,
  colour}`, the number and colour drawn by the server at that person's
  hello. Every `say` reaches it with the text `…`. The page opens its
  socket as soon as it is ready and says hello when the visitor joins in.
- Only a connection whose browser has signed in may say hello (decision
  21). The server knows from the cookie sent when the WebSocket opened;
  signing in itself is plain HTTP and not part of this protocol. From
  anyone else, hello is refused with `not_signed_in`.
- **Bots** (added 14 December 2026; decision 27 in `world-wide-wad`'s
  design note; `docs/BOTS.md`). A bot is a program that the site's owner
  has let in, by a name and a key in a file the server reads. It speaks
  this protocol as anyone does, and may say hello without a browser
  having signed in: it sends its key when it opens the WebSocket, in the
  header `Authorization: Bearer <key>`, which a page in a browser cannot
  set. A key the server does not know is refused with HTTP 401. Two
  things differ for a bot. Its name is the one its owner gave it,
  whatever its hello asks for (`account` in `watching` tells it the
  name). And wherever a person is described, a bot has `bot: true`
  beside its `id`, for watchers as well as denizens; a person has no
  such field, and a client must take anything but `true` as "not a
  bot". The field is outside `appearance` because appearance is the
  visitor's own choice and this is not. A server from before that date
  sends no such field and lets no bot in; a client from before it
  ignores the field. A bot counts as one of the people in the place.
- Saying hello makes a watcher a denizen. `welcome` lists everyone as they
  really are; the client forgets the figures it was shown as a watcher.
- Denizens get `watchers` whenever the count changes. A place holds 150
  watchers; past that, new connections are refused with HTTP 503.
- The server validates everything: frame size (4096 bytes), JSON shape,
  finite numbers, name length (24), chat length (280), appearance size
  (512 bytes). Control characters, line breaks and text-direction overrides
  are removed from names and chat. Markup is not touched: escaping is the
  job of whoever displays the text.
- `appearance` is passed through uninterpreted, except that `name` is
  cleaned, `colour` is kept only if it is a plain `#rrggbb`, and
  `avatar` is kept only if it names a figure the server holds (see
  "Avatars"). A site that does not understand a value draws its default
  figure.
- **Positions.** A move outside the place's bounding box is refused. So is a
  jump faster than one and a half times the place's running speed, with
  2 m of slack for messages that arrive bunched, *unless it lands within
  1.5 m of an arrival point*. That exception exists because a site's
  "go to a place" menu is a legitimate jump. Walls are not known to the
  server. How far a move is, is measured along the ground only, unless
  the place file says `"max_speed_counts_height": true`, and then in all three
  directions. (Called `"height_counts"` until 21 December 2026; a file
  that still uses that name is refused, with the new one in the message.) On foot, height is left out because stairs, lifts and drops
  are the site's business and a fall is faster than anyone runs. A place
  whose visitors go up and down as freely as along (Nerathis) turns it
  on; without it, a visitor there could go from the seabed to the surface
  in one message. Added on 12 December 2026. It changes what one server
  refuses and nothing on the wire.
- Rate limits per connection: moves above 20 a second are dropped silently;
  chat allows five messages at once and then one every two seconds. A
  connection that draws 30 errors is closed. A place holds 50 people.
  (One limit is by account and not by connection: how often a figure's
  file may be sent. See "Avatars".)
- Moves are relayed one by one, not batched per tick. At tens of people
  this is simpler and cheap enough.
- A browser's `Origin` header must match the host the page was served from,
  or be listed with `--allow-origin`. Clients that send no `Origin` (bots,
  tests) are accepted.
- Clients ease other people's positions toward the last one heard; a change
  of more than 6 m is treated as a jump and shown at once.
- Unknown message types and unknown fields are ignored by both sides, so
  old and new clients can coexist. A `hello` with a different `v` is
  refused with `bad_version`.
- Error codes: `bad_message`, `bad_version`, `not_here` (move, say or
  voice before hello), `already_here`, `not_signed_in`, `full`,
  `out_of_bounds`, `too_fast`, `slow_down`, `no_voice`, `no_avatars`.
- Proximity chat (only hearing people nearby) is a later refinement;
  everyone in the place hears everything.

## Voice

Added on 19 December 2026 (decision 32 in `world-wide-wad`'s design note,
and `VOICE.md` there for the measurements and trials behind it).
`docs/VOICE.md` here is the guide for a site's owner. **The server's side
is built and tested, and `client/wwwad.js` does the asking.** Core has no
page code for sound itself. The first page to speak it is Amagasa
Street's, a first cut, and what a page sends as sound, below, is what
that page sends.

A denizen near someone who is speaking is sent their voice. The server
passes sound on and does not mix or open it: each listener's page is sent
each voice apart, and plays them as it sees fit.

**Turning it on.** A place has voice if its place file gives a radius:
`"voice": {"radius": 12}`. Each denizen is told in `welcome`, as `voice`,
with the place's settings: `radius` (metres), `voices` (how many one
listener is sent at once), `bytes_per_second` and `message_bytes` (what a
page may send). Where there is no voice, `welcome` has no `voice`, and a
page offers none. A watcher is told nothing of voice, and neither is a
bot.

**Opening a voice connection.** A denizen's page sends `{"type":
"voice"}` on its ordinary connection, and is sent `{"type": "voice",
"url": ...}`. It opens a second WebSocket at that address.

- **The address is a reference, to be resolved against the address of the
  ordinary connection**, as a link in a page is resolved against the
  page's own address (in a browser: `new URL(url, addressOfTheOrdinaryConnection)`).
  Core's server always sends a relative one, `voice?ticket=...`, so a page
  whose ordinary connection is `wss://example.org/ws` opens
  `wss://example.org/voice?ticket=...`. It does so because it does not
  know its own public address, and the page does.
- **A whole address is as good.** Whoever writes another server may send
  one, on another host if they like: for a site that outgrows one
  process, sound is the part to hand to another machine, and this is the
  seam left for it. Core's server does not do so, for simplicity, and
  nothing here says how a second server would learn who is who and where
  they stand. A page must follow whichever it is given, and must open
  nothing but `ws:` and `wss:`.
- The address holds a ticket, which is the whole of what lets the
  connection open: no cookie is needed. It works once, and for thirty
  seconds. A page does not need to know that it is there.
- One voice connection a denizen. A page that asks again is given a new
  address (and the last unused ticket is void), and a new connection
  takes the place of the old: that is how a page gets its voice back
  when its connection has dropped. Asking is rate-limited as chat is.
- Refused: a watcher, with `not_here`. A bot, and anyone where there is
  no voice, with `no_voice`. At the address itself, with HTTP 403: no
  ticket, a ticket that was used or has run out, or an `Origin` that
  would be refused at `/ws`. Where there is no voice the address is 404.
- The connection is closed by the server when its denizen leaves the
  place.

**On a voice connection** every message is binary, and none is
compressed by the WebSocket (sound is compressed already).

- *From a page:* one message of sound. The server does not open it.
- *To a page:* four bytes, the speaker's id (as in `join`), most
  significant byte first; then exactly what the speaker's page sent.
- Listening needs no microphone and no message: a page with a voice
  connection open is sent whatever is in earshot. A page that sends on
  it is speaking. No message says who is speaking: a page marks whoever
  it is being sent sound from.

**What a message of sound is**, as core's page code is to send it.
Another client must send the same to be understood by core's pages; the
server does not care.

| bytes | what |
|-------|------|
| 1     | the format. `1`: Opus, 48 kHz, one channel, 20 ms a frame. A page ignores a format it does not know. |
| 2     | a count of 20 ms steps since this speaker's page began to send, most significant byte first, going round to 0 after 65,535. It says where a frame belongs after a pause, when nothing was sent. It begins again at 0 when the speaker turns the microphone off and on: a page that plays it must not take that for a pause. (Core's did until 23 December 2026, and played nothing more of that speaker for up to twenty-two minutes.) |
| the rest | one frame |

**Who hears whom.**

- A listener is sent the sound of those speaking within `radius` of them.
  The distance is a straight line between the two positions, height
  included, in every place: someone on a walkway overhead is as far off
  as the walkway is high. Walls and floors are not known to the server.
  (Until 21 December 2026 it was measured as a move's is, so along the
  ground in a place on foot. `"max_speed_counts_height"` has no part in
  it now.) A page that fades a voice with distance should measure the
  same way, or a voice will be cut off while still loud.
- If more are speaking in earshot than `voices`, the listener is sent the
  nearest.
- A voice already being heard counts as 1.15 times nearer than it is, so
  that someone on the edge does not come and go: it is first heard at
  the radius and lost at 1.15 times the radius, and is not pushed out by
  a voice only a little nearer. A page is expected to bring the volume
  to nothing at the radius, so that the edge is not heard.
- Someone is speaking while their page has sent sound in the last half
  second. Who hears whom is worked out afresh at most four times a
  second, and at once when someone starts to speak.
- Nobody is sent their own voice.

**Limits.** A page may send `bytes_per_second` (6,000 unless the place
file says otherwise, which is about twice what speech at 24 kbit/s comes
to), with twice that allowed in one go; more is dropped without a word,
as too many moves are. Every message counts as at least 30 bytes, so that
the limit on bytes also limits how many messages. A message larger than
`message_bytes` (1,200) closes the voice connection, as an oversized
message closes the ordinary one. The place's owner may set any of these
as high as they like.

**A listener who is not keeping up.** Sound that arrives late is no use.
A page must throw away what comes too late to play, and that is the
defence that counts. Core's server also leaves a listener out of a
message while more than 4,000 bytes are waiting in its own process to go
to them, which keeps a stalled listener from using up its memory. It is
no help with lateness: measured on one machine, about 9 MB went into the
operating system's buffers for a connection whose other end had stopped
reading before anything waited in the server at all, and that is many
minutes of sound. With a web server in front there are that one's
buffers as well.

**What is kept.** Nothing. Sound is passed on and forgotten, and the
server logs counts of messages and nothing of what they held.

## Avatars

Added on 28 December 2026 (decision 33 in `world-wide-wad`'s design
note, which has the reasons; `docs/AVATARS.md` has what a figure's file
must be and what a site does to draw one). The version is still 1. A
page from before does not look at any of this, and a server from before
passes `appearance.avatar` on unread, as it does any field it does not
know: a newer page then finds nothing at the figure's address and draws
the site's own figure.

Changed on 29 December 2026 (decision 34), when one site had avatars
and no care was needed for what came before: `watching` says that a
site takes avatars, and anyone signed in may send a file before
joining in. A page from before that, at a server from after, behaves
as it did. A page from after at a server from before is told nothing
of avatars until it is let in, and offers none until then.

A site takes figures of a visitor's own if its place file says so:

    "avatars": true

Left out, it takes none, and nothing below happens there. There is
nothing else to set: the limits on a figure are the same at every site.

**A figure is known by its hash**: the SHA-256 of the file as it was
sent, 64 hex characters in lower case. Anything else in its place, from
a client or from a server, is not used at all: not looked up, and not
put in an address.

**Who wears what.** A wearer's hello has the hash as `avatar` in its
`appearance`. The server passes that on to the other denizens, in
`welcome` and `join`, only if the site takes avatars, the hash is
written as one, and the server holds that figure. Otherwise it takes
the field out, and the wearer is drawn as anyone is. A watcher is told
of nobody's figure (decision 19: what someone looks like by their own
choice is not for watchers).

**What `watching` says** (decision 34, 29 December 2026). Where the
site takes avatars, the first message to everyone who connects, signed
in or not, has

    "avatars": {"max_bytes": 262144}

so that a page can offer a figure, and show it, to someone about to
join in. Where the site takes none it has no `avatars`, and a page
offers none and asks for none.

**What `welcome` says.** Where the site takes avatars, `welcome` has

    "avatars": {"max_bytes": 262144, "held": false}

`max_bytes` is the largest file the server takes. `held` is whether the
server holds the figure this hello named; it is false, too, for a hello
that named none. Where the site takes none, `welcome` has no `avatars`
and a page offers none.

**Fetching a figure.** The plain form of a figure the server holds
(`server/wwwad_server/avatar.py` sets the form out) is served by plain
HTTP at

    avatar/<hash>

beside the address of the ordinary connection: `/avatar/<hash>` on
core's server. Anyone may ask, signed in or not. It is sent as
`application/octet-stream`, to be kept by a browser for a year without
asking again, since what is at an address made from a hash never
changes. 404 if the figure is not held, or the address does not end in
a hash, or the site takes none. A page at another origin may read it
only if that origin was listed with `--allow-origin`.

**Sending a figure.** A page sends the file of a figure the server does
not hold: when `welcome` says `held` is false; or, before joining in,
when it asks for the figure at its address and gets 404. On a WebSocket
of its own:

1. On its ordinary connection the page sends `{"type": "avatar"}`.
2. The server answers `{"type": "avatar", "url": "avatar?ticket=..."}`.
   As for voice, the address may be relative, to be resolved against
   the ordinary connection's, and the ticket in it is good once and for
   thirty seconds. Only `ws:` and `wss:` addresses are to be opened.
3. The page opens that address and sends one binary message: the file.
   A message larger than `max_bytes` closes the connection without an
   answer.
4. The server sends one message of text and closes:

       {"type": "taken", "avatar": "<hash>", "report": {...}}
       {"type": "refused", "reason": "..."}

   `report` is what the reader found: `bytes`, `plain_bytes`,
   `triangles`, `points`, `bones`, `movements`, `size`, `scale`, `top`
   and `notes`. A `reason`, and a note, is for whoever chose the file,
   and may quote a name from the file: a page shows it as text.
5. A page that was in the place says hello again, as it does to change
   a name (core's client reconnects to do it). This time the figure is
   held, and the others are told. A page that had not yet said hello
   says it when its visitor joins in, naming the figure.

A file that the server already holds is not checked again: it is
answered `taken` at once, with the report from the first time.

Who may ask: anyone who has signed in, before saying hello as well as
after (decision 34), and a bot the same way. Who has signed in is who
the site's owner has let in, so nobody may send a file who could not
join in. Someone who has not signed in is refused with `not_signed_in`,
and anyone in a place that takes no avatars with `no_avatars`. **How often is counted by account**, a person's by the
address they signed in with and a bot's by its key, and not by
connection, since putting a figure on reconnects: five straight away,
then one every thirty seconds. Past that the asking is refused with
`slow_down`. A page that opens the connection and sends nothing is
closed after a minute.

**What the server does with a file.** It is read and checked on another
thread, one file at a time, and the reader gives up on one that takes
more than six seconds. The plain forms are held in memory, at most
100. When there is no room for another, the one that has gone longest
without being asked for is dropped, and never one that someone present
is wearing. Restarting the server empties the store: each wearer's page
finds `held` false when it reconnects, and sends its file again. So a
page that wears a figure must keep the file.

Core's own page code does all of the page's part
(`client/wwwad-visitors.js`), and `client/wwwad.js` has the asking and
the sending for a page or a bot that does its own.
