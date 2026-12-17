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
  in, the fastest a visitor can go, and optionally `"height_counts": true`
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
| `hello` | `v`, `appearance {name, colour}`, `at {p, yaw, pitch}` | sent once, when the visitor walks in |
| `move`  | `p [x,y,z]`, `yaw`, `pitch`                    | at most about 10 per second, only when changed |
| `say`   | `text`                                         | length-capped, rate-limited |

Server to client:

| type      | fields                                    | notes |
|-----------|-------------------------------------------|-------|
| `watching`| `v`, `people [...]`, `sign_in`, `account` | on connecting: who is here, as a watcher is shown them; whether the site has sign-in; and `{name}` if this browser has signed in, else null |
| `welcome` | `v`, `you` (id), `p`, `yaw`, `pitch`, `people [...]`, `watchers` | the current room, and where the server put you |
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
  is invisible, and may send nothing but `hello`. It is sent `watching`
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
  cleaned and `colour` is kept only if it is a plain `#rrggbb`. A site that
  does not understand a value draws its default figure.
- **Positions.** A move outside the place's bounding box is refused. So is a
  jump faster than one and a half times the place's running speed, with
  2 m of slack for messages that arrive bunched, *unless it lands within
  1.5 m of an arrival point*. That exception exists because a site's
  "go to a place" menu is a legitimate jump. Walls are not known to the
  server. How far a move is, is measured along the ground only, unless
  the place file says `"height_counts": true`, and then in all three
  directions. On foot, height is left out because stairs, lifts and drops
  are the site's business and a fall is faster than anyone runs. A place
  whose visitors go up and down as freely as along (Nerathis) turns it
  on; without it, a visitor there could go from the seabed to the surface
  in one message. Added on 12 December 2026. It changes what one server
  refuses and nothing on the wire.
- Rate limits per connection: moves above 20 a second are dropped silently;
  chat allows five messages at once and then one every two seconds. A
  connection that draws 30 errors is closed. A place holds 50 people.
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
- Error codes: `bad_message`, `bad_version`, `not_here` (move or say before
  hello), `already_here`, `not_signed_in`, `full`, `out_of_bounds`, `too_fast`, `slow_down`.
- Proximity chat (only hearing people nearby) is a later refinement;
  everyone in the place hears everything.

