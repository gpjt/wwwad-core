# Avatars: a figure of a visitor's own

Someone joining in at a site may ask to be drawn as a figure they
bring, in a file. The design is in `world-wide-wad`'s design note
("Someday, maybe", "Avatars of a visitor's own", and milestone 9, which
has the order of work). This note says what of it is built here.

Status, as of 27 December 2026.

- **Built:** the reader and checker, `server/wwwad_server/avatar.py`.
  It is handed the bytes of a file and gives back a plain form of our
  own for a page to draw from, or refuses with the reason.
- **Not built:** everything else. Nothing sends a file to a server,
  nothing stores or serves one, the protocol says nothing of avatars,
  and no page draws one. No site is changed by this.
- **Tried:** the reader on small files built for its tests, on the
  same files broken in each way thought of, on four figures made by a
  script (`test/avatars/`), and on 2,100 copies of those damaged at
  random (`server/tests/test_avatar.py`). Twenty-two of its guards and
  rules were each broken in turn, in a copy, and a test failed for
  every one.
- **Not tried:** a file from a modelling program. Every file it has
  met was written by this repository's own code, so it is not yet known
  to read what Blender or anything else writes. Nor has anything yet
  drawn a figure from the plain form.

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
  it the movement is played as made. Where a modelling program lets
  this be set has not been looked into.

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

## The plain form

What a page is to be sent is not the file but a plain form made from
it: a short header in JSON, then rows of numbers that a page can use as
they are. The top of `server/wwwad_server/avatar.py` describes it
exactly, and says how a figure is drawn from it. It is version 1 and
**a draft**: nothing reads it yet but the tests, and it becomes part of
the protocol only when the sending and the serving are decided.

What the reader does on the way:

- Shapes that the file keeps apart become one list of points and one of
  triangles, with the triangles in order of colour.
- A node that never moves is worked into the points below it, so that
  only what moves is left.
- The same point twice becomes one point, and a point no triangle uses
  is dropped. A file with a normal at each corner of each triangle has
  three points a triangle, and comes out with far fewer.
- How much each joint holds a point is made to add up to 1.

## What is known against it

- **How long a file can take.** The four figures in `test/avatars/`
  are read in 3 to 190 thousandths of a second. A file built to be slow
  (9,900 points that no two triangles share, each held by four of 128
  bones, with every movement and `always`) took 4.6 seconds on the
  machine it was written on. The reading is to be done off the server's
  main loop, and only for someone signed in.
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
repository so that the server's tests need no Node.
