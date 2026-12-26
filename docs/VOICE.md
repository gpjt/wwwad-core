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
  for your sound as your code makes it, and is otherwise the owner's
  mix (`mix`, below) times the visitor's slider, each from 0 to 2:
  multiply your own loudness by it.
- It is first called with `play` true at a press or a key, never
  before: a browser will not start sound until then. Make the
  `AudioContext` and whatever plays inside that first call, at the
  `level` it carries, which may not be 1 (the owner's mix, or a
  slider the visitor left moved): a sound made at full and turned
  to `level` afterwards is heard too loud for a moment. Not as the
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

**How loud to make it: the mix.** Voices and a site's own sound are
two separate paths: each voice is played as loud as it arrives, less
what distance takes off, and nothing of the site's (a limiter, a
compressor) ever sees it. So how the two sit together is set by ear,
by the site's owner, with someone talking to them from a few metres
off:

1. The owner moves the two sliders in the sound menu until the place
   and the voice sit together as they want. In a loud place that is
   mostly the site's sound coming down; in a quiet one it is voices
   coming down, so that the place can stay quiet.
2. They open "Advanced", press "Copy settings as JSON", and give the
   builder what it copied. It looks like this:

   ```
   {"backgroundPercent":100,"voicesPercent":65,"farEar":0.3,"farDelay":true,"farDelayMs":1,"reverb":0.15,"reverbSeconds":3,"reverbBright":12000,"reverbDelayMs":25,"reverbFar":0.2}
   ```

3. The builder puts it into the site whole, and gives it to both
   pieces of code. Each takes what is its own and does not look at
   the rest:

   ```
   const SOUND_SETTINGS = { ...what was copied... };
   voice = wwwadVoice({ ..., tune: SOUND_SETTINGS });
   sound = wwwadSound({ ..., mix: SOUND_SETTINGS });
   ```

   `mix` takes the two percentages: how loud the site's own sound and
   people's voices are, of full, for a visitor who has touched
   nothing. `tune` takes the others ("How the place sounds", below).
4. The owner then presses "Reset the mix" in their own browser,
   which still remembers the two sliders as they left them.
   Otherwise they hear the mix twice over: the site's new one, and
   their own sliders on top of it. So does anyone else who moved
   those sliders while it was tuned, the person who talked to them
   for one: the owner tells whom they can. And they press "Reset
   advanced", for another reason: the numbers a browser remembers
   there take the place of the site's, so they sound right now, and
   would go on being used when the site's change again.

After that both sliders read 100% at the owner's mix for everyone, a
visitor's own setting is a percentage of it, and what "Copy settings
as JSON" gives is always what is being heard, of full, so that the
same four steps work again later. A figure in `mix` that is not a
number from 0 to 200 stops the page with a message.

Two things that look like other ways, and their standing:

- A site with a sound of its own may instead make that sound quieter
  or louder in its own code, and leave `backgroundPercent` at 100.
  Amagasa Street's rain was turned down so, to about half, after its
  first use by two people, who had found themselves raising their
  voices over it.
- `volume` in `tune` is the same thing as `voicesPercent` in `mix`,
  as a share of 1, and is used if `mix` gives no figure for voices.
  (Until 22 December 2026 the slider replaced it, so that a site had
  no way at all to say how loud voices were, and one that wrote it
  saw nothing happen.)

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

**Walls, floors, doors, a radio.** The voice code knows none of
them: a voice is the same through a wall as through an open door.
A site that wants otherwise gives it a function, `between`: "What
lies between two people", below.

**How the place sounds.** `tune` gives the site's own values for the
numbers the menu shows under "Advanced": how much the far ear hears of
someone to one side, and the reverb (how much, how long, how dull, how
soon, and how it carries with distance). They are set by ear in the
menu and copied with the mix, in the same four steps as above: what
"Copy settings as JSON" gives is given to `tune` whole. A number in
`tune` that does not fit its range is not used, and the page says
which in a console warning, which the voice test counts as a
failure.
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
`--wwwad-dim`, `--wwwad-edge`, `--wwwad-accent`). To colour these
controls differently from the chat box, set the variables on the two
elements you gave (`buttons` and `box`), not on `body`. Where the box
sits is yours to change: its defaults give way to any rule of your
own. On a narrow screen it opens just under the row of buttons, which
may be where you moved a title to.

**It needs** a browser with Web Audio and WebCodecs. Where sending or
playing cannot be done, the visitor is told in a notice.

**Testing it.** `test/voice.test.cjs` here checks how all of this
behaves, in two browsers on the Plain, one with a sound file for a
microphone. `test/voices.test.cjs` has four browsers there, all
speaking at once: each plays the other three together, and the rest
carry on when one of them turns a microphone off and on, walks out of
earshot, leaves, or loads the page again. `test/between.test.cjs`
has four there too, for a site's `between`: what each of its numbers
does to the sound that comes out, and what happens to words waiting
to be played when a door shuts or opens. A site need only show that it has joined the pieces up,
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

## What lies between two people

Left to itself, the voice code knows how far off someone is and which
side they are on, and nothing more: a voice is the same through a wall
as through an open door. A site knows its own walls. It may give
`wwwadVoice` a function, `between`, which is asked about each voice
being played and answers with up to six numbers; the voice code makes
that one voice quieter, duller, centred or dry accordingly. It is
optional. A site that gives none has none of it in its page's sound,
and sounds exactly as it did.

```
voice = wwwadVoice({
  ...,
  between: ({ id, me, them, distance, distanceLevel }) => {
    if (clearPath(me, them)) return null;      // nothing in the way: as it always was
    return { gain: 0.3, lowpassHz: 1200 };     // a wall
  },
});
```

It came from two sites that wanted it (26 December 2026): Tallowwick,
for walls and floors, and Vaporum Base, for a voice that must not pass
between air and vacuum, a helmet radio, and an airlock. The Plain has
the shortest example (`test/page/plain.js`: a wall with a door in it,
and a patch with no air; `npm run plain`, then add `?between` to the
address).

**It changes what a page plays, and nothing else.** Nothing changes
on the server or in the place file. Read these three before you build
on it:

- **It keeps nothing private.** The server still sends the voice, and
  a page that is not ours could play it. A wall here is no more
  private than speaking quietly eleven metres off. Never say or
  suggest otherwise to a visitor.
- **A voice you silence still takes a place.** The server sends each
  listener the nearest `voices` people speaking (4 unless the place
  file says more), whatever your page then does with them. Four
  people talking behind a wall can keep a fifth, in plain view, from
  being heard. Raising `voices` costs about 25 kbit/s for each
  further voice a listener is sent.
- **The radius is still the edge of everything.** Past it a voice is
  played at nothing, whatever you return, and you are not asked.

### What it is given

| | |
|---|---|
| `me` | where the listener is: exactly what your own `me()` returned a moment before |
| `them` | where the speaker is: exactly what your own `where(id)` returned |
| `distance` | metres between those two points in a straight line |
| `distanceLevel` | how loud distance alone would make this voice, 0 to 1: what is played if you return nothing |
| `id` | the speaker's number for this visit, so that you can keep what you worked out for them between calls. Not for treating one person differently from another |

The positions are your own, in your own coordinates: usually feet,
since that is what the server is told. For a line from mouth to ear,
add the height yourself. It is not asked about someone whose place is
not known, nor about someone past the radius: both are played at
nothing.

### What it may return

Nothing (`null` or `undefined`) for a clear path, or an object with
any of these. A key left out, or given as `null`, is as the last
column says.

| key | range | what it does | left out |
|---|---|---|---|
| `gain` | 0 to 1 | Multiplies the voice **and** what it sends to the echo. A wall, a floor. 0 is silence: a shut door, vacuum | 1 |
| `lowpassHz` | 200 to 20000 | Dulls the voice **and** what it sends to the echo: what is above this is taken down by 12 dB an octave | nothing is dulled |
| `level` | 0 to 1 | Takes the place of `distanceLevel` for this voice: 1 is as loud as someone beside you. `gain` still multiplies it | distance decides |
| `highpassHz` | 20 to 5000 | Thins the voice and what it sends to the echo: what is below this is taken down likewise. With `lowpassHz`, the narrow band of a radio | nothing is thinned |
| `stereo` | 0 to 1 | Multiplies how far to one side the voice is put. 0 is the middle of the head, with no far-ear delay, however the listener turns | 1 |
| `reverb` | 0 to 1 | Multiplies what this voice sends to the echo, after `gain`. 0 is a dry voice | 1 |

Nothing here can make a voice louder than someone standing beside
you, and the visitor's loudspeaker and Voices slider work every voice
as before.

**`level` takes the place of the distance curve. `gain` multiplies
the result.** They are easy to confuse. For a wall, leave `level` out,
so that walking away still makes a voice fade. Suppose a speaker 6.75
metres off where the radius is 12: halfway from full at 1.5 metres to
nothing, so `distanceLevel` is 0.5. This is what the voice itself is
played at, before which ear and the visitor's own volume:

| `between` returns | sum | played at |
|---|---|---|
| nothing | the distance curve | 0.5 |
| `{ gain: 0.3 }` | 0.5 × 0.3 | 0.15 |
| `{ level: 0.3 }` | 0.3 in place of the curve | 0.3 |
| `{ level: 0.6, gain: 0.3 }` | 0.6 × 0.3 | 0.18 |

The trap shows further off. At 9.9 metres `distanceLevel` is 0.2.
Returning `{ level: 0.3 }` for a wall there would make the speaker
louder through the wall than through the open door; `{ gain: 0.3 }`
gives 0.06 and keeps the fade. (The example and the warning are
Tallowwick's.)

Some answers, with numbers that are only places to start: set your
own by ear.

| | returned |
|---|---|
| through a wall | `{ gain: 0.3, lowpassHz: 1200 }` |
| through an open door | nothing |
| one in air, one in vacuum | `{ gain: 0 }` |
| both outside, by helmet radio | `{ level: 0.6, stereo: 0, reverb: 0, highpassHz: 300, lowpassHz: 3400 }` |
| both in an airlock, with `p` of its air, from 0 to 1 | `{ level: 0.6 + (distanceLevel - 0.6) * p, stereo: p, reverb: p }` |

### When it is asked, and how soon a change is heard

- **For every 20 ms of each voice, as that sound is queued to be
  played, and again every 20 ms for as long as any of it is still
  waiting.** About fifty times a second for each person being heard,
  never more than twice that, and the server sends four people at
  most. So it is asked again and again while someone speaks, whether
  or not anybody moves: it may look at a clock or a door. It is not
  asked about someone who is silent. Keep it cheap, or keep your
  answer for a pair and work it out again every tenth of a second.
- **For `gain` and `lowpassHz`, a piece of sound is heard only as
  far as the path allowed both when it arrived and while it is
  played: the lower of the two answers.** Sound waits 0.12 to 0.4
  seconds between arriving and being played. So a door that shuts
  cuts off the words already waiting, and does so even if the speaker
  has just stopped and no more of their voice arrives. And a door
  that opens lets through nothing that arrived while it was shut: the
  voice comes up only when what is playing arrived after. The other
  four numbers follow the answer of the moment, as distance does.
- **A change glides over about a tenth of a second**, as a change of
  distance does, so that nothing clicks. The echo of words already
  heard dies away by itself.
- **Except when nothing of that voice is sounding**, which is the
  start of every stretch of speech. Then every number is set
  outright, there being nothing to click. Someone who was moved by a
  Places menu while they were silent, or who turned a microphone off
  and on behind a wall, is right from their first word.
- A browser slows a page's timers when the page is not being looked
  at, to about one a second. There, a door that shuts on someone's
  last words may shut them out late.

### When your function is wrong

If it throws, or returns something that is not an object, a key that
is not one of the six, or a number outside its range, the page says
so in a console warning, once for each kind of fault, and that voice
is played as if nothing had been returned. Voice goes on working. The
shared tests count a warning as a failure, so you will see it.

### Finding out what it is doing

- `voice.hearing()` gives, for each voice being heard, `distance`,
  `distanceLevel`, `level` (before your gain), `between` (what you
  last answered, with what you left out filled in, or `null`),
  `gain`, `lowpassHz` and `highpassHz` as they are in use at that
  moment (a filter that lets everything through is `null`), `direct`
  (`level` times `gain`: what the table above calls "played at") and
  `side`. `voice.stats().speakers` has the same, by `id`, with `set`
  (every value set on that voice's sound) and `queued` (seconds of it
  waiting to be played). Enough for a view of your own while you
  tune.
- Under "Advanced" in the sound menu, the line about the nearest
  voice tells your part from distance's: "played at 50% for distance
  × 30% from the site = 15% direct, dulled above 1200 Hz".
- "Copy settings as JSON" is unchanged. Your wall and radio numbers
  live in your own code.

### Testing it in your site

`test/tools/voice.cjs` checks pairs of spots, if you list them as
`between` under `voice` in your `test/site.cjs`:

```
voice: { speaker: ..., listener: ..., onRight: ..., onLeft: ...,
  between: [
    { name: 'through the open arch', speaker: { walk: [3.73, -12.1] }, listener: { walk: [3.73, -9.1] }, metres: 3, hears: 'as usual' },
    { name: 'through the side wall', listener: { walk: [0.73, -12.1] }, metres: 3, hears: 'less' },
    { name: 'under the deck', speaker: { walk: [-8, -14], under: 5 }, listener: { walk: [-8, -14], under: 1 }, metres: 4, hears: 'nothing' },
    { name: 'on the radio', speaker: { walk: [33, -10] }, listener: { walk: [33, 0] }, metres: 10, hears: { level: 0.6, side: 0, reverb: 0 } },
  ] },
```

`hears` is `'as usual'` (you say nothing of that voice), `'less'`
(quieter than distance alone, or duller, or thinner, and still
heard), `'nothing'` (silent, though still sent), or some of the
numbers the page should report. The top of the tool has the rest,
with how far apart the spots of one case may be from those of the
last. Give a case on each side of whatever you model: the same
distance through a wall and through its door, two floors one above
the other. What each number does to the sound, and the timing above,
are tested here, in `test/between.test.cjs`, not by the tool. No test
can say how it sounds: that takes two people, and the numbers want
setting by ear.

### Three more things to know

- **Each listener's page decides alone.** If your answer depends on a
  clock, two devices whose clocks differ will disagree for that long:
  one may hear the other a moment before being heard. Core gives a
  page no shared clock.
- **Several voices are added together, with nothing holding the
  total down** ("Not done", below). A voice given a `level` does not
  fade with distance, so four people on a radio at a constant full
  level would be louder than a device can play. Set a radio's `level`
  well under 1.
- **Do not make it the only sign of a wall.** A visitor who is
  watching, or whose sound is off, hears none of it.

## Not done

- A way to mute one person, or to see who is speaking.
- More of what lies between two people than the six numbers above: a
  voice that seems to come through a doorway and not through the wall
  beside it, a different echo for each room, and for a radio more
  than a narrow band (a compressor, say). Asked for by the two sites
  it was built for, and left until the six have been heard.
- Anything that holds down how loud several voices are together.
  Each is played as loud as it arrives, turned down for distance,
  and they are added: several people close by who all speak at once
  may be louder than a device can play, which is heard as
  distortion. Nobody has heard it: as of 23 December 2026 no more
  than two people have used voice together.
- Voice for bots.
- A message that says who is speaking to people out of earshot.
- Anything that lets a site's owner listen in, record, or silence a
  visitor. Nothing is kept, so there is nothing to look at afterwards.
