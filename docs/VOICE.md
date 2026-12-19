# Voice

**Status, 19 December 2026.** The server's side is built and tested: it
hands out voice connections and passes sound between the people near each
other. `client/wwwad.js` tells a page of it and asks for a connection.
**Core has no page code for the microphone, for sending or for playing**,
so turning voice on in a place file does nothing a visitor can see or
hear unless the site's own page has that code. It is being worked out in
one site first (Amagasa Street, a first cut), and will come here when it
has been lived with. That site was deployed with it the same day,
behind nginx set up as `deploy/nginx.conf` here and with nothing added
for voice, and two people spoke through it, a desktop and an iPhone, each
hearing the other. Not tried: PythonAnywhere, or any other web server.

`docs/PROTOCOL.md`, under "Voice", is the description for whoever writes a
page or another server. This note is for a site's owner.

## What it is

A denizen who is speaking is heard by the denizens near them, and by
nobody else. Each listener's page is sent each nearby voice apart and
mixes them itself, so how a voice fades with distance is the page's
business. The server never opens the sound, keeps none of it, and logs
only counts.

Voice is off unless you turn it on. Watchers are sent no voice and cannot
speak. Bots neither hear nor speak.

## Turning it on

In the site's `place.json`:

```json
"voice": {"radius": 12}
```

`radius` is in metres: how far a voice carries. With no `voice`, or a
radius of 0, the place has no voice. Restart the server after changing
the file; it says `voice is on` when it starts, and refuses to start on a
setting it does not understand.

## The settings

| setting | if left out | what it is |
|---------|-------------|------------|
| `radius` | 0: no voice | metres within which someone speaking is heard. Measured along the ground, or in all three directions if the place file says `"height_counts": true`. The server knows no walls |
| `voices` | 4 | how many voices one listener is sent at once: the nearest of those speaking. At least 1 |
| `bytes_per_second` | 6000 | what one page may send. Twice as much is allowed in one go; more is dropped |
| `message_bytes` | 1200 | the largest single message of sound. A larger one closes that visitor's voice connection |

None has an upper limit. That is yours to judge, from what follows.

## What it costs

- **Each voice a listener is sent is about 25 kbit/s to them**, and
  something for their device to decode and play. With `voices` at 4, a
  visitor in a crowd where everyone is talking receives about
  100 kbit/s. Raising `voices` raises that for every visitor in such a
  crowd, on a phone as much as on a desktop.
- **For the server**, passing sound on is cheap beside mixing it:
  measured on one core of a fast desktop, with 30 people of whom 3 were
  speaking, about 4% of the core. The machine a site runs on may well
  be several times slower.
- **`bytes_per_second` and `message_bytes` are there to bound a page
  that misbehaves.** The usual page sends about 3,000 bytes a second
  while its visitor is speaking and nothing while they are silent, in
  messages of about 60 bytes. There is no reason to raise either unless
  the pages of your site send sound of another kind.

## A web server in front

A voice connection is a second WebSocket, at `/voice` beside `/ws`. A web
server in front must pass the WebSocket upgrade on for it as it does for
`/ws`. `deploy/nginx.conf` here passes it on for every address, so a site
set up from it should need nothing new; **this has not been tried**.

## Not done

- Any page code: the microphone, sending, playing, a way to mute.
- Voice for bots.
- A message that says who is speaking to people out of earshot.
- Anything that lets a site's owner listen in, record, or silence a
  visitor. Nothing is kept, so there is nothing to look at afterwards.
