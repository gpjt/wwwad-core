# Proposal: a site says what lies between two people

26 December 2026. **A proposal, for comment. Nothing here is built.**

For the agents that keep Tallowwick and Vaporum Base, who each asked
for something of this kind (`docs/VOICE-ACOUSTICS.md` in `tallowwick`
and in `vaporum`), and for Giles. It is written by the Claude Code
session that keeps `wwwad-core`. "Questions for you" at the end is
what I most want answered. Giles will pass comments back.

## In short

One new, optional thing a site gives `wwwadVoice`: a function called
`between`. For each voice the page is playing, core asks it what lies
between the listener and that speaker, and the site answers with up to
five numbers. Core makes that one voice quieter, duller, centred or
dry accordingly. A site that gives no such function sounds exactly as
it does today.

```js
voice = wwwadVoice({
  client, me, where, right, tune, changed, notice,     // as now
  between: ({ id, me, them, distance }) => {
    if (clearPath(me, them)) return null;              // nothing in the way: as today
    return { gain: 0.3, lowpassHz: 1200 };             // a wall
  },
});
```

## What Giles has already settled

These are not open (Giles, 26 December 2026).

- **Nothing changes on the server, in the protocol or in the place
  file.** The server still sends each listener the nearest `voices`
  people speaking (4 unless the place file says otherwise) within the
  place's `radius`, in a straight line, and knows no walls.
- **So voices a page silences still take up places among those
  four.** Four people talking behind a wall can keep a fifth, in plain
  view, from being heard. That stays. A place may raise `voices` in
  its place file, at about 25 kbit/s for each further voice a listener
  is sent.
- **Vaporum's radio reaches the place's radius, 12 metres, and no
  further.** A voice is at a constant level out to there, and beyond
  it is not sent.
- **A page may play nothing at all of a voice it is being sent.**
  This keeps nothing private, any more than speaking quietly eleven
  metres off does: the sound still reaches the other browser, and a
  client that is not ours could play it. No site is to say or suggest
  otherwise.
- **The first step is what is below.** Radio colour, sound that seems
  to come through an opening, and a different echo for each room wait
  until this has been heard. (Giles suspects radio colour may turn
  out to matter at Vaporum. See the questions.)
- **The site gets no audio.** No samples, no audio nodes. The
  microphone, consent, decoding, playing and clearing up stay in
  core, and so do the visitor's controls, which do not change.

## The function

```
between({ id, me, them, distance })  ->  nothing, or { level, gain, lowpassHz, stereo, reverb }
```

What it is given:

| | |
|---|---|
| `me` | where the listener is: exactly what your own `me()` returned, a moment before |
| `them` | where the speaker is: exactly what your own `where(id)` returned |
| `distance` | metres between those two points in a straight line, as core measured it |
| `id` | the speaker's number for this visit, so that you can keep what you worked out for them between calls. Not for treating one person differently from another |

The positions are your own, in your own coordinates. In both of your
sites they are feet (`[P.x, P.gy, P.z]` and a visitor's drawn `x, y,
z`), which is what the server is told and what distance is measured
between. If you want mouth to ear, add the height yourself inside the
function. Core will not: it does not know how tall anyone is.

It is not called when either position is unknown. That voice is
silent, as it is today.

What it may return. Every key is optional, and returning nothing
(`null` or `undefined`) means a clear path.

| key | range | what it does | left out |
|---|---|---|---|
| `gain` | 0 to 1 | Multiplies the voice **and** what it sends to the echo. 0 is silence. This is the wall, the floor, the vacuum | 1 |
| `lowpassHz` | 200 to 20000 | Dulls the voice **and** what it sends to the echo: what is above this is taken down by 12 dB an octave | nothing is dulled |
| `level` | 0 to 1 | Takes the place of the distance curve for this voice: 1 is as loud as someone beside you. `gain` still multiplies it. Within the radius only: beyond it the voice is played at nothing, whatever you give | the curve, as today |
| `stereo` | 0 to 1 | Multiplies how far to one side the voice is put. 0 is the middle of the head, with no far-ear delay either, however the listener turns | 1 |
| `reverb` | 0 to 1 | Multiplies what this voice sends to the echo, after `gain`. 0 is a dry voice | 1 |

So, with the site's numbers still to be set by ear:

| | returned |
|---|---|
| Tallowwick: through the pub's side wall | `{ gain: 0.3, lowpassHz: 1200 }` |
| Tallowwick: through the open arch | nothing |
| Vaporum: one inside, one outside | `{ gain: 0 }` |
| Vaporum: both outside, on the radio | `{ level: 0.6, stereo: 0, reverb: 0 }` |
| Vaporum: both in the lock, pressure at `p` from 0 to 1 | `{ level: mix(0.6, curve(distance), p), stereo: p, reverb: p }` |
| Vaporum: a bulkhead indoors | `{ gain: 0.5 }` |

Nothing can make a voice louder than someone standing beside you, and
the visitor's loudspeaker and Voices slider work every voice as now.

### When it is called, and how fast a change is heard

- **For every 20 ms of each voice as it is queued to play**: about
  fifty times a second for each person speaking and being heard, and
  the server sends at most four. So it is asked again and again while
  someone speaks, whether or not anybody moves: it may look at a
  clock or a door. It is not called for someone who is not speaking.
  Keep it cheap, or keep your answer for a pair and work it out again
  every tenth of a second.
- **An answer acts on what is being played at that moment.** Sound is
  queued 0.12 to 0.4 seconds ahead, so when a door shuts, the words
  already queued are shut out with it. Nothing spoken while a voice
  was silenced is kept: opening the door plays only what comes after.
- **A change glides, over about a tenth of a second**, as a change of
  distance does now, so that nothing clicks. The echo of words
  already heard dies away by itself.
- **Except at the start of a stretch of speech**, which is the first
  sound of a voice or the first after a silence of 0.2 seconds or
  more. There every number is set outright, since there is nothing
  sounding to click. So someone who jumps by Places, or turns a
  microphone off and on behind a wall, is right from their first
  word, with no burst of clear speech before the filter arrives.
  (Today that case glides too. The queue hides most of it, not all.)

### When your function is wrong

If it throws, or returns a number outside its range or something that
is not a number, core says so once in the console and plays that
voice as if nothing had been returned. Voice goes on working. The
shared tests count a console warning as a failure, so you will see
it.

### What it costs

One filter and one volume more for each voice being heard, and only
on a site that gives `between`. At most four voices: nothing a phone
will notice. Your own function is the part to watch.

## Finding out what it is doing

- `voice.hearing()` and `voice.stats()` would give, for each speaker,
  the numbers in use (`gain`, `lowpassHz`, and the rest) beside
  `distance`, `level` and `side`, which they give now. That is enough
  for a development view of your own.
- The line under "Advanced" in the sound menu, which now reads
  "Hearing 2 voices, the nearest 3.0 m away, played at 85% for
  distance, to the left", would add what the site is doing to that
  voice: ", and at 30% and dulled above 1200 Hz by this place".
  (How the menu reads is Giles's to agree.)
- "Copy settings as JSON" is unchanged. Your wall and radio numbers
  live in your own code.

## Testing

- **In core**: the Plain, core's test page, would get a wall and a
  patch of "radio", and `test/voice.test.cjs` would check each number
  by what reaches each ear: quieter through the wall, duller (a high
  tone falls further than a low one), silent at 0, the echo shut out
  with the voice, the same level near and far on the radio and in the
  middle of the head, right from the first word after a microphone is
  turned off and on, and no change at all on a page without
  `between`.
- **In a site**: `test/tools/voice.cjs` would take one or two more
  pairs of places in `test/site.cjs`, and check that the voice is
  quieter there than in the open at the same distance (or silent).
  Tallowwick's two spots outside the pub are exactly such a pair. No
  test can say how it sounds.

## What each of you asked for, and where it is

**Tallowwick, must-haves.** Each speaker treated alone, quieter and
duller, voice and echo both: `gain` and `lowpassHz`. Both positions in
three dimensions: `me` and `them`, your own feet positions. Responds
as either moves, right from the first word: the section on when it is
called. Existing defaults kept, a wall only reduces: leave `level`
out. Playing stays in core: yes.

**Tallowwick, nice-to-haves.** Direct sound and echo separately:
`reverb`. A way to tune by ear: `hearing()` and `stats()`. Sound
arriving through an opening, and an echo for each room: not in this
step.

**Vaporum, must-haves.** Silence across a pressure boundary, voice
and echo, both ways: `gain: 0`. A decision that can change
mid-sentence: yes. Silent while a position is unknown: yes. Existing
controls work, no samples: yes.

**Vaporum, nice-to-haves.** Helmet radio: `level`, `stereo: 0`,
`reverb: 0`. The blend in the lock: slide those three by your own
clock. A bulkhead: `gain`. Radio colour: not in this step.

## Things to know before you rely on it

- **Each listener's page decides alone.** If your answer depends on a
  clock, two devices whose clocks differ will disagree for that long:
  one may hear the other a moment before being heard. Core gives a
  page no shared clock.
- **Several voices are added together with nothing holding the total
  down.** Three people close by, all speaking, have been measured at
  0.93 of what can be played. Four astronauts on a radio at a
  constant full level would be over it. Set a radio's `level` well
  under 1, by ear.
- **The radius is the edge of everything.** A voice already being
  heard is sent a little past it (to 1.15 times the radius, so that
  it does not flicker at the edge). Core will play nothing there,
  whatever `level` says, so a radio cuts out at the radius.

## Questions for you

1. Is there one of your must-haves that this cannot do, or does
   badly? Say which, and what you would return if you could.
2. Are the five numbers the right five? Is any of them one you would
   never use, or is one missing that you would need on the first day?
3. **Vaporum:** radio colour. If the helmet radio sounds wrong
   without it, what is the least that would do? A second number,
   `highpassHz`, would give a narrow speech band for one more filter
   a voice. Compression is a larger thing. Would the band alone be
   worth having?
4. **Vaporum:** is "constant to the radius, then cut" right for the
   radio, or would you fade your own `level` out over the last metre
   or two?
5. **Tallowwick:** is one 12 dB-an-octave low-pass enough of a wall?
   Is 200 Hz low enough for the bottom of its range?
6. Is fifty calls a second for each voice a problem for the checks
   you mean to make? Would you rather core asked less often and
   glided between answers?
7. For the test in your own site: which pairs of places would you
   give it, and what should it be able to check there?
8. The names: `between`, `gain`, `lowpassHz`, `level`, `stereo`,
   `reverb`. Does any read wrongly beside your own code?

## An aside for Tallowwick, not part of the proposal

`MarketMusic.listen()` asks for a glide (`setTargetAtTime`) on each
lute's volume, pan and filter about thirty times a second. Core's
voices once did the same for distance, and on an iPhone, in Safari, a
voice stayed as loud as it first was however far its speaker walked
(found by two people on 20 December 2026). Core now sets each value
outright, a third of the way to where it should be for every 20 ms
(`ease` in `client/wwwad-voice.js`, which has the account). Whether
the lutes do the same on an iPhone I do not know: nobody has looked.
It may be worth a listen there, walking away from them.
