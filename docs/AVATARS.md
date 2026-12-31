# Avatars: a figure of a visitor's own

Someone joining in at a site may ask to be drawn as a figure they
bring, in a file. The design is in `world-wide-wad`'s design note
(milestone 9, which has the design and the order of work, and
decision 33, which settles how a file is sent, kept and served). This note says what of it is built here.

Status, as of 28 December 2026.

- **Built:** the reader and checker, `server/wwwad_server/avatar.py`.
  It is handed the bytes of a file and gives back a plain form of our
  own for a page to draw from, or refuses with the reason.
- **Built:** the page's side, `client/wwwad-avatar.js`. It is handed
  the plain form and works out, each frame, where every point of the
  figure is, for a site to draw ("The page's side", below).
- **Built:** what joins the two (decision 33; "Sending, keeping and
  serving", below). A site turns avatars on in its place file. A
  wearer's page sends the file to the site's server, which checks it,
  keeps the plain form in memory and serves it; the protocol tells
  each page who wears what; the visitors code fetches each figure and
  hands it to the site's `draw`, and gives the wearer a row in the You
  panel to choose a file, or give the address of one, and take it off
  ("How a site draws one").
- **Built:** seeing yourself, for a site that asks for it. While the
  You panel is open, the site is handed the visitor's own figure to
  draw as well, in a frame ("Seeing yourself", below).
- **Built:** joining in with an avatar (decision 34, 29 December
  2026). The box for joining in is the You panel, row and frame and
  all: a figure is chosen, checked and looked at before its wearer
  is in the place.
- **One deployed site has it**, the palace, since 29 December 2026.
  Each other gets it when its keeper pins this
  core, draws `v.avatar` and adds `"avatars": true` to its place file.
  The site template is the worked example, and its `CHANGES.md` has
  the steps for a site made from an earlier copy.
- **Not built:** any limit on how many figures a page draws.
- **Tried:** the reader on small files built for its tests, on the
  same files broken in each way thought of, on four figures made by a
  script and one made in Blender (`test/avatars/`), and on 2,800
  copies of those damaged at random (`server/tests/test_avatar.py`).
  Twenty-five of its guards and rules were each broken in turn, in a
  copy, and a test failed for every one.
- **Tried:** the page's side on the plain forms the reader makes of
  those four figures: it measures each to be the size the reader said,
  to a fifth of a millimetre, which is two programs in two languages
  agreeing; on small figures made by hand for each rule of the sums;
  on the plain form spoiled in each way thought of, and on 2,000
  copies damaged at random (`client/test/avatar.test.cjs`). Thirty-six
  of its guards and rules were each broken in turn, and a test failed
  for every one. A browser draws the four from it, flat on a canvas,
  for pictures to look at (`test/avatar.test.cjs`).
- **Tried:** the whole path, by tests: a file sent to the real server
  by a page in a headless browser and by a client in Node, checked,
  held, named in a hello, fetched by another page and handed to its
  `draw`; the refusals; a server restarted, and the page sending its
  file again by itself (`server/tests/test_avatars.py`, the avatar
  tests in `test_server.py`, `client/test/client.test.cjs`, and
  `test/page.test.cjs`, "figures"). Twenty-nine of the server's guards
  and rules for it were each broken in turn, and a test failed for
  every one.
- **Tried:** a file from a modelling program, Blender 5.3.1 ("A
  figure from Blender", below). What its exporter writes as it comes
  was taken at the first go, and one thing was changed for it: a
  movement begins at its first key. The figure was made in Blender by
  a script and not by a person at its windows, and no other program
  and no other version of Blender has been tried.
- **Not tried:** anybody sending a
  figure from a real device, or seeing one move in a real place: the
  site template draws the four, and the pictures of that were looked
  at, but in a headless browser drawing in software, standing still
  for each picture. Nothing of it has run behind nginx or on
  PythonAnywhere.

## What a file must be

A glTF binary (`.glb`), in metres, standing on y = 0 and facing +z.
Only this much of it is read:

- **Shapes** of triangles, each in one flat colour: its material's base
  colour. A picture on a surface is not read, and the part is drawn in
  the material's colour.
- **What moves:** nodes one inside another, and skins, where a point is
  held by up to four joints.
- **Movements with agreed names:** `stand`, `walk`, `run`, `swim`, and
  `always` for one that never stops and plays beside whichever of the
  others is current. Capitals do not matter. Movements under other
  names are left out, and the check says which.
- **The speed a movement suits.** For `walk`, `run` and `swim`, a
  number called `speed` in the movement's `extras`: the metres a second
  that the movement covers when played as made. A page plays it faster
  or slower by that, so that feet keep step with the ground. Without
  it the movement is played as made. In Blender it is a custom
  property of the action ("A figure from Blender", below).
- **When a movement begins:** at its earliest key, whatever time the
  file gives that. Blender numbers frames from one and so writes every
  key a frame late; played as written, the figure would stand still
  for that frame each time round. (A file whose keys cannot be told
  apart in time once they are moved is refused: one made to be so, and
  not one a modelling program writes.)
- **Where it sees from** (since 30 December 2026): a node called
  `eyes`, capitals not mattering, that carries no shape. In Blender
  that is an Empty put where the eyes are ("A figure from Blender",
  below). Only where it is counts, as the figure stands (at the start
  of `stand`, or at rest if it has none), and not which way it is
  turned. A site that walks puts its wearer's view there ("Seeing from
  its eyes", below), so that someone drawn as a cat sees as a cat
  does. A file need not have one: a figure without is taken to see
  from nine tenths of its height, over its middle. A mark outside the
  figure is taken as the nearest place inside it, with a note; a
  *shape* called `eyes` is not the mark, with a note; two marks are
  refused.
- **Its head** (since 31 December 2026): the bone that the node
  called `eyes` hangs from, or is. Nothing more is marked: a maker
  who made the eyes a child of the head bone has said which bone the
  head is. A page tips that bone up and down as the wearer looks ("A
  head that tips", below), so that others can see where they are
  looking. Eyes that hang from no bone, or from the one at the root
  of the figure, give it no head: it is drawn as before, and the
  checker says so in a note. Tipping the root would tip the whole
  figure over.

Everything must be inside the one file and stored plainly. A file that
points to other files, needs an extension to be unpacked (Draco,
meshopt), or joins its keys with curves is refused: save a movement
with a key for every frame.

## The limits

All provisional. They are to be settled by making avatars and by trying
them on an old phone.

| | Limit |
|---|---|
| The file | 256 KB |
| Triangles | 5,000 |
| Bones (nodes that move or hold points) | 128 |
| The length of one movement | 10 seconds |
| Keys, over all movements | 20,000 |
| The figure | 1 m wide, 2 m tall, 2 m long |

A figure too big for the box is not refused: it is drawn smaller, until
it fits. One whose greatest measure is under 0.3 m is drawn larger, up
to that. Width and length are measured about the upright line through
the file's own middle (x = 0, z = 0), twice whichever side reaches
further, since that is the line a site turns the figure about. So a
figure a metre long that is all in front of that line counts as two
metres long.

The limit on keys is not one a file within 256 KB reaches if it stores
each row of keys once. It is there because one row may be named by any
number of tracks.

## Checking a file

The check a site's server will make can be run by whoever is making a
figure:

```
cd server
uv run python -m wwwad_server.avatar ../test/avatars/cat.glb
```

It says what the file comes to, or why it is not taken:

```
Taken. 45908 bytes of 262144; 722 triangles of 5000; 398 points; 17 bones of 128.
0.22 m wide, 0.67 tall, 1.34 long over every movement (the box is 1 by 2 by 2): drawn at 1.00 of its size, standing 0.63 m high.
  stand: 5.00 seconds
  walk: 0.70 seconds, suits 0.57 m a second
  run: 0.42 seconds, suits 2.4 m a second
As a page is sent it: 36620 bytes.
```

`--plain OUT` writes the plain form to a file as well.

## A figure from Blender

Tried on 28 December 2026 with Blender 5.3.1 and the glTF exporter it
comes with. The figure was made by a script, `test/avatars/blender.py`,
doing what someone following a tutorial would: boxes joined into one
mesh, an armature, "With Automatic Weights", three materials, three
actions keyed at a few frames, and File > Export > glTF 2.0. What it
wrote is kept as `test/avatars/blender.glb` and read by the tests. **No
person has yet made a figure at Blender's own windows and sent it.**

What to do, as far as that shows:

- **Make it in metres, standing on the ground, facing Blender's
  front** (towards −y, so that the front view shows its face). The
  exporter turns that to glTF's own way up, and the figure faced the
  right way in a site.
- **A material for each colour**, its Base Color set. A picture joined
  to the Base Color is left out, with a note, and the part is drawn in
  white.
- **An action for each movement, named `stand`, `walk`, `run`, `swim`
  or `always`.** Pushed down into the NLA or only kept (the shield
  button): both were written, with one armature in the file. Key it
  with Blender's curves as usual: the exporter writes a key for every
  frame, which is what is read.
- **The speed a movement suits** is a custom property of the action,
  called `speed`, a number. It is written only if **Include > Custom
  Properties** is ticked when exporting, which it is not as Blender
  comes. Where in Blender's windows an action's custom properties
  are set was not looked at: the script sets it.
- **Where it sees from** is an Empty called `eyes` (Add > Empty >
  Plain Axes, and rename it), put between the figure's eyes. Make it a
  child of the head bone (select the Empty, then the armature with the
  head bone active, Ctrl-P > Bone): it then goes with the head, and
  the bone it hangs from is the one a page tips as the wearer looks
  up and down. Left with no parent, where it sees from is read just
  the same, and the head does not tip. The exporter writes it as
  it comes, with no box to tick. Tried on 30 December 2026: an Empty
  at 1.64 m up and 0.11 m in front of the figure's middle, a child of
  the head bone, was read at exactly that, and with the armature
  turned and made half size it was read where Blender showed it.
- **Export as glTF Binary (.glb)**, which is what the exporter offers
  first, and leave the rest as it comes but for that one box.

What the reader made of each way the file was varied:

| Made or exported with | The reader |
|---|---|
| Everything as it comes | Taken; notes that `walk` and `run` say no speed |
| Custom Properties ticked | Taken, with the speeds |
| Shade Smooth | Taken, and the same figure: how a surface is lit is not read |
| Blender's own camera and light left in the scene | Taken: they are not written |
| A picture on a material, kept in the file | Taken, with a note that pictures are not read |
| A shape key, with an action that moves it | Taken; that action is left out by its name |
| The armature turned and made half size, never applied | Taken as Blender shows it: half as tall, facing the way it was turned |
| Actions kept and not pushed down | Taken, all three |
| "Set all glTF Animation starting at 0" ticked | Taken, and the same as without it: no key differs by a millionth of a second |
| Compression ticked (Draco) | Refused: "it needs KHR_draco_mesh_compression to be read, and nothing of that kind is" |
| Sampling Animations unticked | Refused: "run: keys joined by curves, which are not read. Save it with a key for every frame (sampled)" |
| Format: glTF Separate | Refused: "not a glTF binary file (.glb)" |

The figure as exported is 72 KB for 672 triangles and three movements,
of which the reader keeps 29 KB. For every bone Blender writes where it
is, how it is turned and how big it is, in every movement, whether or
not the movement changes them: what does not change costs two keys.

Looked at in the site template, worn by a visitor and seen in the
frame that shows them their own figure: it stands, walks and runs
facing the way it goes, its arms and legs swinging fore and aft and
its knees bending backwards, as made.

Not tried: a figure made by hand; a modifier left on the mesh (the
exporter does not apply them unless told to, so a figure mirrored by a
modifier may come out as half of one); a rig with bones that only steer
others, which are written as bones and count towards the limit; more
than one armature; any other program, or any other Blender.

## The plain form

What a page is to be sent is not the file but a plain form made from
it: a short header in JSON, then rows of numbers that a page can use as
they are. The top of `server/wwwad_server/avatar.py` describes it
exactly, and says how a figure is drawn from it. It is version 1:
the server makes it, serves it at `/avatar/<hash>`, and
`client/wwwad-avatar.js` reads it. Since a site's server and its page
are built from the same commit of this repository, a change to it is
a change to both files and their tests, and a page refuses a version
it does not know.

Its header gained two things on 30 December 2026, with the version
left at 1, since a page that does not know them loses nothing by
passing them over: `eyes`, where the figure sees from as it stands
(`[left, up, ahead]` in metres as drawn, or null if the file marks
none), and `reach`, how far it reaches ahead of its middle and behind
it as it stands. A browser keeps a plain form for a year, so a page
will meet forms made before that day, without either: it then takes
the eyes to be nine tenths of the way up and the reach to be half the
figure's length each way.

It gained a third on 31 December 2026, in the same way: `head`, the
number of the node that a page tips as the wearer looks up and down,
or null if the file's eyes hang from no bone but the root. A form
made before that day has none, and its figure does not tip its head
in a browser that still keeps it.

What the reader does on the way:

- Shapes that the file keeps apart become one list of points and one of
  triangles, with the triangles in order of colour.
- A node that never moves is worked into the points below it, so that
  only what moves is left.
- The same point twice becomes one point, and a point no triangle uses
  is dropped. A file with a normal at each corner of each triangle has
  three points a triangle, and comes out with far fewer.
- How much each joint holds a point is made to add up to 1.

## The page's side

`client/wwwad-avatar.js`, which a site's build puts in its page like
the rest of `client/`. No three.js, and nothing of the network: it is
handed bytes and hands back lists of numbers. The top of the file has
it in full; in short:

```js
const figure = wwwadAvatarRead(bytes);     // the plain form; throws an Error that says why not
const body = wwwadAvatarBody(figure);      // one for each person wearing it
const at = body.step(speed, dt);           // every frame: x y z for each point, or null
```

- **`figure`** has what does not change: `triangles` (three points
  each, in the order of the parts), `parts` (a colour and a count of
  triangles each), `top` (how high it stands, for where a name goes),
  `movements` (what the file has, and the speed each suits), and, for
  a site that puts its wearer's view at the figure's eyes, `eyes`
  (`[left, up, ahead]` in metres from the spot under its middle;
  `marked` says whether the file marked them or they are the rule's)
  and `fore` and `aft` (how far it reaches ahead of its middle and
  behind it as it stands). The eyes are kept inside the figure and the
  figure inside its box here too, whoever made the plain form.
  `tips` says whether it has a head that tips with its wearer's view.
- **`body.step(speed, dt)`** is given how fast the person is going, in
  metres a second, and the seconds since the last frame. It picks the
  movement, plays it so that feet keep step, eases from one movement
  to the next over a third of a second, and gives back the points: in
  metres, standing on y = 0 at x = 0 and z = 0, facing +z, already at
  the size the figure is allowed. The site puts that where the person
  is and turns it the way they face. It is the same list every time,
  written over by the next step. A third argument, `true`, says the
  person is swimming.
- **`body.look`** is how far up from level the wearer is looking, in
  radians, and the next step tips the figure's head by it ("A head
  that tips", below). The visitors code sets it for everyone it hands
  a site, so a site that uses that code sets nothing.
- **`null`** from `step` means the figure could not be worked out, and
  the site draws its own figure for that person.
- **`wwwadAvatarCorners(figure)`** is for a material that wants a
  colour at every corner: the colours once, and each frame the points
  copied out to a corner of its own for each triangle.
- **`wwwadPace(speed, { walk: 1.5, run: 3.8 })`** is the sum that keeps
  feet in step, for a site's own figures too. It gives the movement
  that needs the least change and the rate to play it at.

**Feet that keep step.** For `walk`, `run` and `swim` the file says the
speed each suits. Of walk and run, the one whose speed is nearest the
person's, as a ratio, is played faster or slower by that ratio, between
half speed and double. A movement that does not say is taken to suit
the site's own pace (2.7 metres a second walking and 5.6 running, the
walking library's, unless the site gives others) and is played as
made. Under 0.2 metres a second a figure stands.

**What it checks.** The bytes come from the site's own server, which
checked the file they were made from. They are checked again all the
same: every count, every number that points at another, every colour,
and that each number is a number and not far off. A figure whose
numbers are each allowed but multiply to something that cannot be
drawn gives `null`. What a site is handed is never a number that is
not one. The size is not checked again: the figure is drawn at the
scale the server worked out. `wwwadAvatarMeasure(figure)` measures it
as the server does, for a test.

**What it costs**, from a throwaway page run on five devices on 27
December 2026 (the project's design note, milestone 9, has the
readings): for sixty-four figures, about a thousandth of a second a
frame to work the points out and half that again to copy them to
corners, on a desktop, a laptop and two good phones. On the cheapest
phone to be had, ten times that; Giles has said that phone is not the
least a site must run on. This file's sums are a fifth to two fifths
quicker than that page's were (timed in Node). Two things learned
there bear on any site:

- A page with little to do is run at a fifth to a third of its
  device's speed, on phones and on desktops. Time spent posing,
  measured in a quiet page, is several times what it would be in a
  busy one. Whether there is too much to draw is told by frames coming
  late, not by that time.
- Safari's clock ticks once in a thousandth of a second. One figure's
  posing cannot be timed in a page: only sums over many frames.

**No limit on how many.** Every wearer in view is worked out, up to
the fifty a place holds (decision 33). The heaviest figure the limits
allow costs about 27 times an ordinary one to work out (237 millionths
of a second a frame against 3 to 18 for the four test figures, timed
in Node on a desktop), so fifty of the heaviest would be about 12
thousandths of a second a frame there, and more on a phone. A limit,
by a site's own number or by points worked out, is the cure on paper
if that is ever seen. A site need not ask for a step for anyone it is
not drawing.

### How a site draws one

Three things, and the rest is done by core's page code:

1. **The page has `client/wwwad-avatar.js` in it**, with the rest of
   `client/`.
2. **The site's `draw` draws whoever wears a figure** (below).
3. **The place file says `"avatars": true`.** Do this last: it is what
   lets people put figures on.

The visitors code (`client/wwwad-visitors.js`) gives each visitor in
the list it hands to a site's `draw` one more thing, `avatar`: `null`
for most, and for someone wearing a figure, the `body` above. `draw`
is also handed the seconds since the last frame. So a site's
`draw(list, dt)` does this for each visitor:

```js
const at = v.avatar ? v.avatar.step(v.speed, dt) : null;
if (at) { /* their own figure: at, with v.avatar.figure, put at v.x v.y v.z and turned to v.yaw */ }
else { /* the site's figure, as before */ }
```

- The figure faces +z and a visitor's heading 0 looks along -z, so it
  is turned by `v.yaw` and half a turn more.
- It is not scaled by `v.s` and `v.tall`: it is already the size it
  is allowed.
- Their name is put over the figure's own top by the visitors code.
  The site does nothing for that.
- `v.avatar` is `null` for the first moments after someone arrives,
  while their figure is fetched, and stays `null` if it cannot be had
  or read. Draw the site's figure whenever it is `null`, and expect it
  to change under a visitor already drawn.
- A site that never looks at `v.avatar` draws everyone as before, and
  nothing breaks, so long as its place file does not turn avatars on.
- `figures: { paces: { walk, run, swim } }`, given to `wwwadVisitors`,
  is the site's own paces, for figures whose files do not say what
  speed a movement suits.

What the visitors code does, which a site need not: it reads who wears
what from the server, fetches each figure once from `avatar/<hash>`,
checks it, and puts it on its wearer. And for the visitor themselves,
where the server says the site takes avatars, **a row in the You
panel**: what they wear ("Your avatar: walker.glb, 702 triangles",
or "Your avatar: site default"), a button to choose a file, and one
to take it off. A file chosen is sent to the server at once, to be
checked: the row then says how heavy it is, or why it was not taken,
in the reader's words. **It is put on, or taken off, when the panel's
Change is pressed**, as a new name or colour is (the client
reconnects); Cancel forgets it. The file is then kept in the
browser's `localStorage` for that site (`wwwad.avatar`: its name, its
hash, its weight and the file as text), one figure a site, and is
sent again by itself whenever the server no longer holds it. Where
the browser will keep nothing, a line in the chat says that it will
have to be chosen again next time. (What a visitor reads says "avatar", by
Giles's word, 28 December 2026: people know the word. These guides
say "figure" for the thing drawn.)

Two things found by the first person to put a figure on, on a phone
(Giles, in the palace, 29 December 2026), and what was done:

- **A lost connection leaves the panel open.** On coming back from
  the phone's file chooser he found the panel shut, where he had
  stood, and the file not worn. Not reproduced here. Read in the
  code: nothing shut the panel but its own buttons and a lost
  connection, and a file chosen while the panel shut was forgotten.
  So a lost connection is the likely cause (a phone may let go of
  one while another app is in front), and it no longer shuts the
  panel: the page asks again by itself, a name half typed stays,
  and a file chosen while the connection is down waits up to thirty
  seconds for it and is then sent (the row says "Sending ..."
  meanwhile). `test/page.test.cjs` stops the server with the panel
  open and chooses a file. He tried it on the phone the same day,
  and it cured what he saw. One thing was still wrong: the address
  box shut when the connection went, since the row forgot that the
  site takes avatars. The row now keeps what the server last said
  while the connection is down, and the chat's corner of the screen
  stays shown while the panel is open (it is hidden otherwise when
  there is no connection, and the panel blinked out and back).
- **Pressing You does not bring a phone's keyboard up.** The name
  box takes the keyboard only for someone joining in. For someone
  already in, the panel's main button has the keys (Enter is
  Change, Escape shuts it): they may have come for their colour or
  their avatar, and a keyboard covers half a phone's screen and
  their own figure with it.
- **The box for joining in is the You panel** (decision 34, the
  same day). At first it was given one line saying what would be
  worn; Giles wanted it "as close to identical to the You box as
  possible in all aspects, including the preview frame", and that
  needed the protocol changed, which was done while one site had
  avatars. The server now tells every page that it takes avatars
  as soon as the page connects, and takes a file from anyone who
  has signed in, in the place yet or not. So someone about to join
  in has the whole row and their own figure in its frame, and a
  figure chosen there is checked at once and worn on joining in.
  The main button says "Join in" where the other says "Change",
  and nothing else differs. If the browser remembers a figure that
  the server no longer holds, the file is sent as the box opens,
  so that they see it, and so that the others see them in it from
  the moment they join in.

The site template's `src/80-visitors.js` is the worked example, in
three.js: a mesh for each wearer in flat colours, and nobody worked
out who is outside the camera's view. `test/tools/avatar.cjs` is a
test that any site can run, of its drawing and of its being joined
up to the server (`docs/TESTING.md`), and
`test/page/plain.js` is the least a page can do, on a 2D canvas.

**Settled by Giles on 28 December 2026** (the project's decision 33),
each as it was built:

1. A file with `run` and no `walk` runs at every speed, slowed to half
   at the least. A slow jog is better than a figure that glides.
2. Someone swimming, in a figure with no `swim`, moves as the figure
   does on land. To be looked at again in a place that is swum.
3. A person whose speed hovers between what suits the walk and what
   suits the run changes from one to the other each time it crosses.
   The change is eased, and one that comes in the middle of another
   does not make the figure leap, but nothing holds a figure to the
   movement it is in. Left until someone has seen it in a site.

A figure made for these sites does well to say its walk suits about
2.7 metres a second, the pace people walk at here. One that says 1.5,
a real person's pace, is seen running, slowed, whenever its wearer
walks.

### Seeing from its eyes

Found by Giles and a friend on the deployed sites on 29 December
2026: someone wearing a cat still saw from a person's height, well
above their figure, and two people talking each seemed to the other
to be looking at the ground. Built on 30 December 2026.

`wwwadVisitors` takes a function, `worn`, and calls it with what the
site's own visitor is seen as by the others:

```js
worn: (figure, drawn) => walker.setBody(figure ? { eye: figure.eyes, fore: figure.fore, aft: figure.aft } : { eye: 1.6 * drawn.s * drawn.tall }),
```

(1.6 standing for where the site's own figure's eyes are, in metres,
at scale 1.)

- It is called with the figure once the visitor has come in wearing
  one of their own and it has been fetched and read, and with `null`
  when they come in wearing none. A figure only chosen in the panel
  is not yet worn, and nothing is said of it. `net.worn` is what was
  last told.
- If the server has lost the figure (it was restarted), the site is
  told `null`, and then the figure again a moment later when the file
  has been sent: what it is told is always what the others see.
- **Nothing here knows of walking.** The line above is for a site
  that walks with `wwwad-walk`, whose `setBody` moves the view to the
  eyes over a moment, keeps it at least 0.35 m above the ground,
  keeps a body longer than it is wide out of walls from nose to
  tail, and holds the view back from the eyes wherever a wall is
  close (the top of `wwwad-walk.js` has it). A site with its own way
  of moving does what suits it with `figure.eyes`, or nothing.
- **The body's own size does not change** (Giles, 30 December 2026,
  "for now"): a cat goes where a person does and no further.
- **The site's own figures are not all of a height either**, and
  that matters as much (Giles, 30 December 2026: a gaze that misses
  is seen at once). Each visitor's is drawn a little larger or
  smaller than the next one's, by `v.s` and `v.tall`, which are made
  from the id of their stay: together from 9 per cent shorter to 8
  per cent taller, so some 15 cm either way at the eyes. Until then
  a visitor's own page never worked its own out, and every view was
  from the middle height. So `worn` is handed a second thing,
  `drawn`: how the site's own figure is drawn for this visitor, as
  every other page draws it, `{ s, tall, colour }`. It is handed
  each time they come in, whatever they wear, and `net.drawnAs` is
  what was last told. A change of name or colour is a new stay and
  a new size, and `worn` is called again for it.
- **`dress` has its say first**, and is called for the visitor's own
  figure as for anyone's, with the number of their stay (the record
  has `self: true`, and no `el` or `person`). A site whose `dress`
  makes everyone one size is told that size. One whose figures
  differ in some other way, a build for each colour say, works the
  height of the eyes out from `drawn.colour`. No avatars are needed
  for any of this, only `worn`.
- **The figure in the You panel's frame is that size too**, once
  the visitor is in, and is dressed with the number of their stay:
  "as others see you" was the middle size, in the coat of visitor
  seven, until then.
- **Not yet for a place that is swum.** Nerathis's swimming is its
  own code, with the view at the middle of a dolphin 2.6 m long.

Looked at in the site template and the palace, wearing the test cat
beside a second visitor: the view is from 0.35 m up (her eyes are at
0.34 m, under the least a view may be) and 0.28 m ahead of her
middle; looking up shows the other's face from below, and the other
sees her looking at them. Nose to a wall, to a balustrade and on the
palace's water steps, the view was whole, with nothing seen through.
Backing into a wall, her tail stopped at it. **No person has yet
tried it.**

### A head that tips

A visitor can see which way another is turned, and not, until 31
December 2026, whether an avatar's wearer was looking up or down:
Giles, wearing the test cat in the palace, found that her head did
not move, so that her gaze could not be seen. Each site's own figures
were given heads that tip that day, and avatars the same.

- **Which bone.** The one the file's `eyes` hang from ("What a file
  must be", above). One bone only: a neck below it stays as the
  movements have it.
- **How far.** By as much as the wearer looks up or down, and no
  further than 0.6 of a radian (34 degrees) either way, which is
  `WWWAD_AVATAR_NECK`. A visitor may look nearly straight up; a neck
  does not go that far. The sites' own figures stop at the same
  angle.
- **About what.** The bone's own joint, round the line from the
  figure's left to its right, after the movements have had their
  say: a head that nods as it walks still nods, tipped. Whatever
  hangs from the head (ears, a hat, the eyes) goes with it.
- **A site does nothing.** The visitors code hands each wearer's look
  to their figure before the site's `draw` is called, and `step`
  does the rest. A site needs only this version of core. A site
  that does not use the visitors code sets `body.look` itself.
- **The view does not move.** A wearer sees from where the file says
  the eyes are as the figure stands, whichever way they look, as with
  a site's own figures.
- **The figure in the You panel's frame looks level.**
- **No message changed**, and the server sends nothing new: which way
  each person looks, up and down, was always sent (`pitch`,
  `docs/PROTOCOL.md`).

Looked at in `test/avatar-shots/` (`looking-up.png` and
`looking-down.png`, which `npm run test:avatar` writes): the cat
lifts and drops her nose, and the figure from Blender its whole head,
each about the top of its neck; the walker, whose file marks no
eyes, stands as it stood. **Tried by Giles in the deployed palace
that day**, wearing the cat, on a desktop and a phone, with a second
visitor: right.

### Seeing yourself

A site is seen through the visitor's own eyes, so they cannot tell how
they look. A site that gives the visitors code `self: true` is handed,
while the You panel is open, one more to draw: the visitor's own
figure. (The box for joining in is that same panel, so a site is
handed the figure there too, before its visitor has joined in.) Nothing else is asked of the site, since it comes in the same
list as everyone and is drawn by the same code.

- **What it is.** An entry like any other, with the id `'wwwad-self'`
  and `v.self` true. It is as the panel has it at that moment: the
  colour picked, and the avatar chosen, before Change is pressed. So
  a visitor sees a figure before they wear it. Where the site takes
  no avatars, or the visitor wears none, it has no `v.avatar` and the
  site draws its own figure.
- **What it does.** It turns, and it stands, walks and runs by turns,
  three and a half seconds each, at the speed that plays each
  movement as it was made.
- **Where it stands** is worked out from the screen and not from the
  place: in the middle of the part of the view that the panel leaves
  free (above the panel on a phone held upright, beside it
  otherwise), and far enough off that a square 2.3 metres across
  fits there. Its feet may be off the ground. The shared code draws a
  frame round that square, with the words "You, as others see you".
  A site's own figure is taken to be as tall as `headHeight`, where
  its name goes; if that is over two metres (someone under a parasol)
  the square takes in that and 0.3 m more, so that all of the figure
  is inside it. Found in the palace, whose parasols stood out of the
  top of the frame.
- **Seen level, whichever way the visitor is looking** (31 December
  2026, for a figure from a file). It is stood along the line of the
  view, so with the view tipped up it is above the visitor, and
  upright there it showed its underside: Giles, wearing a cat and
  looking up at someone, opened the panel to the cat's belly. The
  shared code now turns the figure about its middle to stand square
  to the line from the visitor's eye to it, its top toward the top
  of the view (`body.turned`, which `step` applies to the points it
  gives back). A site does nothing. Only this one figure is turned:
  nobody in the place itself is, and nobody else is told of it.
  **A site's own figure in the frame is not turned yet**, and is
  still seen from below by someone looking up. `net.self` is the
  entry as last handed to `draw`, or null, for a test to read.
- **Above a phone's keyboard.** A keyboard covers the foot of the
  view without making the view any shorter. The square is found in
  the part that can be seen (the browser's `visualViewport`), so
  the frame sits above the keyboard, smaller, or is left out where
  that leaves no room, as on a narrow phone with the panel and the
  keyboard both up.
- **Before joining in** it is shown as after: the figure the
  browser remembers, or one just chosen (decision 34).
- **What is behind the figure.** The entry has `v.square`: the four
  corners, in the place, of the square inside the frame, at the
  figure's distance (top left, top right, bottom right, bottom
  left; `null` for a page that gives `selfAt`). A site may draw
  something there behind its figure. The site template and the
  palace lay a pale sheet across it, half see-through, drawn after
  everything but the figure and over whatever is there, so that the
  scene inside the frame is washed out and the figure reads as a
  picture of the visitor, not as someone standing in the place
  (Giles, 29 December 2026: without it "it looks a bit
  artificial").
- **The frame is a site's to dress.** It is an element with the
  class `wwwad-self`, among the names over heads, and the words are
  a `span` inside it. As it comes it is a pale line three pixels
  wide with a dark edge either side, so that it shows on a pale
  scene and on a dark one; `--wwwad-frame` changes its colour. Any
  rule in a site's own style sheet takes the place of the shared
  one: `.wwwad-self { border: 18px solid ...; border-image: ...; }`
  makes a picture frame of it, or carved stone. The border may be as
  wide as the site likes, since the figure is fitted to what the
  border leaves, and `selfAt` is handed that inner square. Do not
  give the element a background: the figure is drawn in the view
  underneath it and would be covered. (Giles, 29 December 2026,
  after the first trial on a deployed site, where a line one pixel
  wide was lost against the palace's front. The palace's is gilt.)
- **Walls.** Nothing in the shared code knows where a wall is, so a
  wall nearer than the figure hides it, and the frame is then empty.
  A site that minds draws `v.self` over everything. The site template
  does, for a figure from a file and for its own figure: drawn last,
  with what the rest of the scene left of how near things are wiped
  first.
- **The camera.** The place is worked out from the `camera` given to
  the visitors code, which for this must see in perspective and have
  a `matrixWorld`, as three.js's does. A page with another kind of
  view gives `selfAt(box)`, which is handed the square (`{ left, top,
  size }`, in CSS pixels of the view) and answers where the figure's
  feet go, `[x, y, z]`, or `null` for no figure. `test/page/plain.js`
  does, for its map.
- **Who knows.** Nobody but the visitor: it is not in `net.visitors`,
  the server is not told, and a site's voice or other code that goes
  by who is present does not meet it. While it is shown, what `draw`
  returns, and so `net.drawn`, counts it.
- **A site that does things to everyone in the list** (lights each
  with a lantern, draws each several times, counts them) should look
  at what it does with `v.self` before turning this on. That is why
  it is off unless asked for.

### A figure from an address

Beside "Choose a file" the row has "From an address", which shows a
box for the address and a button, "Fetch". The visitor's own page
reads the file from there, and from then on it is as a file from the
device is: sent to the site's server to be checked, and worn at
Change.

- **Only `https`, and only from a host that lets other sites' pages
  read from it** (it must answer with `Access-Control-Allow-Origin`).
  That is the browser's rule. GitHub's address for a file as it is
  (`raw.githubusercontent.com`) does; the page that shows a file on
  `github.com` does not, and the row says to use the Raw address.
- **What the host learns:** that someone asked, from what network
  address, and when. It is sent no cookie and is not told which page
  asks. The address is kept in the visitor's browser beside the file
  and is sent nowhere: not to the site's server, and not to anyone
  who sees the figure, who fetch it from the site as ever.
- **It is read when Fetch is pressed and at no other time.** Opening
  the box again shows the address that was used, so that pressing
  Fetch reads it afresh. A figure whose owner changes the file is
  not changed for its wearers until they do that.
- **What can go wrong, in the row's words.** "That is not an
  address"; "the address must begin with https://"; "the host
  answered 404, and nothing was read"; "file: 300000 bytes, limit
  262144" (no more than the limit is read, whatever the host says);
  "the host did not answer in time", after thirty seconds; and, for
  everything a browser does not explain, "it could not be read: check
  the address, and that its host lets other sites read it".

## Sending, keeping and serving

Decision 33, built on 28 December 2026, and changed the next day by
decision 34 (who is told, and who may send). `docs/PROTOCOL.md`,
"Avatars", has every message; this is the shape of it.

- **Off unless the place file says `"avatars": true`.** Nothing else
  is set. The limits above are the same at every site, so that a
  figure taken at one is taken at all. A site that takes them says
  so to every page as it connects.
- **A figure is known by its hash**, the SHA-256 of the file as sent.
  A wearer's `appearance` carries it; the server passes it on to
  denizens only for a figure it holds, and to no watcher.
- **The wearer's page sends the file** when the server does not
  hold it: on a WebSocket of its own, opened with a ticket as voice
  is. Anyone who has signed in may, before joining in as well as
  after; nobody else. One message in, one answer out: taken, with what the
  reader found, or refused, with the reader's reason.
- **How often: five straight away, then one every thirty seconds**,
  counted by account.
- **Checked on a thread, one file at a time**
  (`server/wwwad_server/app.py`), and the reader gives up on a file
  that takes more than six seconds. The server sets how readily
  that thread gives way to the one that serves everybody
  (`GIVE_WAY_SECONDS` in `avatars.py`), and must: see "A check and
  voices at once", below.
- **Held in memory, at most 100** (`server/wwwad_server/avatars.py`).
  The one longest unasked for goes first, and never one being worn. A
  restart empties the store, and pages send again.
- **Served at `/avatar/<hash>`** by the site's own server, to anyone,
  to be kept by a browser for a year. A web server in front that hands
  everything on to this one, as core's own file for nginx does, needs
  no change. One that names each address it hands on must hand on
  `/avatar` and everything under it, with the WebSocket upgrade.
- **A bot may wear one**: `net.sendAvatar(bytes)` and then
  `net.enter({ avatar: hash }, at)`, with core's client (`docs/BOTS.md`).

### A check and voices at once

Decision 33 asked that core's test of four voices be run with a check
going on, since a check is seconds of work in the same program that
passes voices on. It was, on 28 December 2026
(`test/voices.test.cjs`: four people speaking at once, each heard by
the other three, while two files made to be slow are checked one
after the other: six seconds of it when the reader gave up at three,
as it did when the numbers below were taken, and nine now that each
is taken).

- **As Python comes, it fails.** Two fifths of everyone's sound came
  too late to play, twice running. Python runs one thread at a time,
  and a thread may keep going for 5 thousandths of a second before it
  gives way. The server waits that long not once for each message of
  sound but several times, once for each step of passing it on.
- **With the thread made to give way sooner, it passes.** At 2
  thousandths of a second a twelfth was lost; at 1, at a half and at a
  tenth, nothing. The server sets a tenth
  (`sys.setswitchinterval`, when it starts, if the place takes
  avatars). That is one line, and the thread stays.
- **Not known:** how it goes with more than four speaking, on a slower
  machine, or with one processor. The loss grew with the setting, so
  a tenth should leave room for several times four voices; that is a
  sum and not a measurement. A process of its own for the check is
  still the cure on paper if it is ever heard.

## What is known against it

- **A site's own figure in the You panel's frame is seen from below
  by someone looking up, and from above by someone looking down.**
  It is stood along the line the visitor is looking, far enough off
  to fit the frame, and upright: so with the view tipped up it is
  above them, and they see the underside of it. A figure from a
  file did the same until 31 December 2026, when Giles, wearing a
  cat, found it in the palace; that is cured ("Seeing yourself",
  "Seen level"). The site's own is left for when the frame comes to
  every site: the turn is the site's to make where it draws.
- **A figure fetched before 31 December 2026 does not tip its head,
  in the browser that fetched it.** A browser keeps a plain form for
  a year, and the forms made before that day do not say which node
  is the head. Clearing that site's cached files in the browser
  cures it; so does a year.
- **A head turned aside by a movement tips the wrong way round.** The
  tip is about the figure's left-to-right line, not the head's own.
  A movement that turns the head a little to one side, as the test
  figures' do, shows nothing of it; one that turned it a quarter
  turn would lean the head toward a shoulder when its wearer looked
  up.
- **Only the head tips.** A figure with a long neck in several bones
  bends at the last of them. A figure with no bone for a head (a
  fish, one stiff shape) does not show where its wearer looks.

- **Seeing yourself is placed by the screen.** The figure floats
  where there is room for it, which is not always on the ground. On
  a phone held upright the lines of chat above the panel can lie over
  the foot of the frame until they fade. In a site that does not draw
  `v.self` over everything, a wall hides it. A site whose drawing
  stops at a number of visitors drops it first when that many are
  there, since it is last in the list.

- **A file within every limit can still be refused for taking too
  long.** The four figures in `test/avatars/` are read in 3 to 190
  thousandths of a second. A file built to be slow (9,900 points that
  no two triangles share, each held by four of 128 bones, with every
  movement and `always`) takes 4.3 to 4.8 seconds on the machine
  this was written on. That is the most the limits allow, as far as
  is known, and it is why the reader gives up at six seconds and not
  at three, which refused it there (Giles, 28 December 2026). A
  server a third slower than that machine still refuses it: a figure
  that is heavy but honest might be taken by one site's server and
  refused by another's. Not yet measured on any machine but one.
  What six costs over three: someone on the site's list who sends
  five such files at once keeps the checking busy for thirty seconds
  and not fifteen, during which anyone else's file waits its turn,
  and after that for six seconds in every thirty. Four voices were
  not disturbed by nine seconds of it without a break (above).
- **What is held is lost when the server stops.** Each wearer's page
  sends its file again, which is a few seconds in which they are drawn
  as the site draws anyone.
- **The store is counted in figures and not in bytes.** A hundred of
  the largest plain forms would be about a hundred megabytes, by a
  sum and not a measurement; the four test figures come to 10 to 99
  kilobytes each.
- **A figure can be bigger between the moments it is measured at.** It
  is measured at sixteen moments of each movement, and at eight of
  `always` for each of those. That finds the reach of an honest file. A
  file made to cheat could put something large between them.

## The files in `test/avatars/`

Four figures, written by `make.mjs` there (`node test/avatars/make.mjs`
writes them again): a plain figure with a skin over twelve bones; a
figure of a hundred boxes, each a node of its own, in rings that turn
and sliding along the limbs; one of two parts with no legs; and a cat,
a metre from nose to the tip of her tail. They are kept in the
repository so that the server's tests need no Node. The cat alone
marks where she sees from, with a node called `eyes` hanging from her
head (since 30 December 2026, which changed her file and so her hash:
a browser that kept the earlier cat sends that one, and it is still
taken).

A fifth, `blender.glb`, written by Blender 5.3.1 from `blender.py`
there ("A figure from Blender", above; the top of the script says how
to run it). No test runs Blender: the file is kept so that the reader
goes on meeting what another program writes. Blender wrote the same
bytes each time it was asked. It was written again on 30 December
2026, with an Empty called `eyes` added as a child of the head bone.
