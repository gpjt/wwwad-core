# Voice

**Status, 21 December 2026.** Both sides are here. The server hands out
voice connections and passes sound between the people near each other
(since 19 December). The page's side is two files in `client/`, since 21
December: `wwwad-voice.js`, which works the microphone and plays the
people nearby, and `wwwad-sound.js`, the buttons and menu a visitor
works them with. They were worked out in Amagasa Street and brought to
Nerathis as a second site before coming here; both sites are deployed
with them, behind nginx set up as `deploy/nginx.conf` here with nothing
added for voice, and people have spoken through both, on desktops, an
Android phone and an iPhone. Not tried: PythonAnywhere, any other web
server, Firefox, Safari on a Mac, more than two people at once.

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
| `radius` | 0: no voice | metres within which someone speaking is heard. Measured in a straight line, height included, in every place. The server knows no walls and no floors |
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
set up from it needs nothing new: three sites have run voice behind
nginx set up that way, since December 2026, with nothing added for it.
Any other web server in front has not been tried.

## The page's side

Turning voice on in the place file does nothing a visitor can see or
hear unless the page has code for it. Core's is two files, each with
its options written at its top, and a third that draws the buttons.
`test/page/plain.js` is the shortest page that uses them. A site that
does not list them in its build has none of this in its page.

1. **Put three files in your build**, after the other client files
   and in this order: `client/wwwad-icons.js` (the pictures on the
   buttons), `client/wwwad-voice.js` and `client/wwwad-sound.js`.
2. **Give the page two empty elements**: one in your row of buttons,
   for the loudspeaker, its arrow and the microphone, and one for the
   notice and the menu that open under them.

   ```
   <span id="sound"></span>
   <div id="soundBox"></div>
   ```

3. **Start them once the page has its connection** (after
   `net.bind()`, if you use `wwwadVisitors`):

   ```
   let sound = null;
   const voice = net.client ? wwwadVoice({
     client: net.client,
     me: () => [x, y, z],                     // where the visitor is
     where: (id) => { const v = net.visitors.get(id); return v ? [v.x, v.y, v.z] : null; },
     right: () => [rx, ry, rz],               // the way the view's right-hand side points
     changed: (what) => { if (sound) sound.voiceChanged(what); },
     notice: (text) => { if (sound) sound.note(text); },
   }) : null;
   sound = wwwadSound({ buttons: document.getElementById('sound'), box: document.getElementById('soundBox'),
     buttonClass: 'chip', voice, wake: () => { if (voice) voice.wake(); } });
   ```

What a visitor then has:

- **A loudspeaker**, a switch. On is the site's mix: its own sound, if
  it has one, and the voices nearby. Off for someone who has never
  been to the site, so that a link makes no noise. An arrow beside it
  opens a menu: a slider for each, a button to put them back, and
  under "Advanced" the numbers below.
- **A microphone**, a switch, for a denizen where the place has voice.
  It is off on every arrival and is never turned on from memory or by
  a link: nothing leaves a microphone before its owner presses that
  button in this visit, and the browser asks as well. It is let go the
  moment they stop being a denizen. Turning it on turns the sound on
  too, and says so.
- Their browser remembers what they changed, for that site, and
  nothing else.

**A site with a sound of its own** (rain, the sea) gives it to the
controls, and has no sound button of its own: one loudspeaker works
everything a visitor hears, and the menu has a slider for the site's
sound beside the one for voices.

```
sound = wwwadSound({ ...,
  background: (play, level) => { /* play it, or stop it */ },
  backgroundLabel: 'Rain',                 // what the slider is called
  wake: () => { /* resume it */ if (voice) voice.wake(); } });
```

- `background(play, level)` is called whenever either may have
  changed, so it must be cheap to call again with the same values.
  `play` says whether the sound should be heard at all. `level` is 1
  for your own mix, and from 0 to 2 once the visitor has moved the
  slider: multiply your own loudness by it.
- It is first called with `play` true at a press or a key, never
  before: a browser will not start sound until then. Make the
  `AudioContext` and whatever plays inside that first call, not as the
  page loads.
- `wake()` is called at later presses and keys while the sound is on.
  Use it to `resume()` a context the browser has suspended.
- Someone who has never been to the site finds the sound off. After
  that their browser remembers how they left it, so for someone who
  left it on, the sound starts at their first press or key anywhere
  on the page.
- The slider goes to double. A mix that already fills what can be
  played has no room above 1, and its loudest moments will distort
  there. That is expected, and the visitor's own doing: do not make
  your sound quieter to leave room for it.

**How loud to make it.** Voices and a site's own sound are two
separate paths: each voice is played as loud as it arrives, less what
distance takes off, and nothing of the site's (a limiter, a
compressor) ever sees it. So how the two sit together is set by ear,
by the site's owner, as the loudness of the site's own sound at
`level` 1, with someone talking to them from a few metres off. Amagasa
Street's rain was turned down to about half after its first use by
two people, who had found themselves raising their voices over it.
**Do not turn the site's sound down by itself when a voice is heard**
(`voice.hearing()` would allow it). A place keeps its own loudness: in
a noisy one people come close together to talk, as they would there,
and that is wanted. (Giles, 22 December 2026, having tried it in a
place with loud horns, turned down a little: "people need to huddle
together in order to talk, which is perfect in-world.")

A site with no sound of its own leaves `background` out: its
loudspeaker is voices alone, and is shown only to someone who can hear
them.

**How far and how loud.** A voice is at full volume within
`fullWithin` metres (1.5 unless you say) and falls evenly to nothing at
the place file's `radius`, where the server stops sending it. Both
measure a straight line, height included. With `right`, a voice comes
from the side its speaker is on.

**How the place sounds.** `tune` gives the site's own values for the
numbers the menu shows under "Advanced": how much the far ear hears of
someone to one side, and the reverb (how much, how long, how dull, how
soon, and how it carries with distance). Tune them by ear in the menu,
press "Copy settings as JSON", and write what it gives into `tune`.
Amagasa Street's and Nerathis's are in their own sources.

**Your own buttons beside them.** The three buttons are round
pictures. If the buttons already in that row say "Places" and "Full
screen" in words, they will look odd beside them. `wwwad-icons.js` has
a pin and a full-screen picture for them, and needs nothing else of
voice: a site with no voice can use it too.

```
wwwadIcon(document.getElementById('placesBtn'), 'places');
wwwadIcon(document.getElementById('fsBtn'), 'fullscreen');
```

Call it before the code that works the buttons. The button's words
become its name for a screen reader and on hover, and the picture
takes their place; what a press does is unchanged. If your own code
later changes what such a button says, have it set `aria-label`, not
the button's text. The top of the file has the rest.

**Looks.** The buttons take your own class (`buttonClass`) and are
round, with pictures drawn by the code. Colours come from the
variables the chat box uses (`--wwwad-panel`, `--wwwad-text`,
`--wwwad-dim`, `--wwwad-edge`, `--wwwad-accent`). Where the box sits is
yours to change: its defaults give way to any rule of your own.

**It needs** a browser with Web Audio and WebCodecs. Where sending or
playing cannot be done, the visitor is told in a notice.

**Testing it.** `test/voice.test.cjs` here checks how all of this
behaves, in two browsers on the Plain, one with a sound file for a
microphone. A site need only show that it has joined the pieces up,
and there is a tool for that, run from the site's folder:

```
node node_modules/wwwad-core/test/tools/voice.cjs
```

Two browsers join in, one speaks, the other must be sent the voice,
play it, and hear it from the correct side. The site says where the two
stand, as `voice` in its `test/site.cjs`, and its page gives the tool
`__dbg.voice` and `__dbg.sound`: the top of the tool and
`docs/TESTING.md` have the details. A site with a sound of its own
adds `ownSound` there, an expression that says how loud that sound
is playing, and the tool then also shows that the loudspeaker and the
slider work it: off for a new visitor, on at a press, half at 50%,
off again. No test can say how it sounds.
That takes two people, or one person with two devices in different
rooms, on a site with sign-in, served over https (a browser gives a
microphone to no other page, but for one on `localhost`).

## Not done

- A way to mute one person, or to see who is speaking.
- Voice for bots.
- A message that says who is speaking to people out of earshot.
- Anything that lets a site's owner listen in, record, or silence a
  visitor. Nothing is kept, so there is nothing to look at afterwards.
