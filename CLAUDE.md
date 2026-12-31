# wwwad-core

The shared part of World-wide WAD: the presence and chat server, the
protocol client, and the documents that say what a site must do. Sites are
built in other repositories and depend on this one.

Read `docs/PROTOCOL.md` before changing anything. The reasons behind it,
and every design decision so far, are in `DESIGN.md` of the
`world-wide-wad` repository (usually checked out beside this one), which
is still where decisions are recorded. Decision 23 there says what this
repository is for and how it is to grow.

## State of the repo

- Begun on 10 December 2026: the server, `client/wwwad.js`, their tests,
  the sign-in guide and the deploy files were moved here whole from
  `world-wide-wad`, with their history.
- `server/`: the presence and chat relay, in Python. Giles reads this
  code: keep it plain, commented where a reason is not obvious, and split
  as it is now (`protocol.py` checks messages, `room.py` holds the rules
  and does no I/O, `auth.py` is signing in with Google and the session
  cookie, `app.py` is the network). `server/tests/mock_google.py` is a
  stand-in for Google that every test server signs in against; the
  server's own sign-in code has no test-only path, and must not gain one.
- `client/wwwad.js`: the protocol client. No rendering, no dependencies;
  it must keep working in Node as well as in a browser.
- `client/wwwad-chat.js`, `client/wwwad-visitors.js` and
  `client/wwwad-links.js`: the chat box; other people apart from how they
  look (and signing in and joining in); portal links. Copied from
  `world-wide-wad` on 11 December 2026 at its commit `ba9bb7c`, then
  adapted: people are eased in all three directions, and each carries a
  speed along the ground and a rate of rise, so that a site whose
  visitors do not walk can use them. They need a page, and a site's own
  function to draw people.
- `test/page/`: the Plain, the least a site can be: a flat square seen
  from above on a 2D canvas, visitors as discs, one portal. It is what
  the page-side files are tested against (`test/page.test.cjs`, and
  `test/voice.test.cjs`, `test/voices.test.cjs` and
  `test/between.test.cjs` for voice),
  and the shortest example of a site using them. `build.cjs` joins it
  into one page, as a site's build does. Keep it plain: it is not a
  scene, and nothing in it should need three.js.
- `test/page.test.cjs`: the page-side files in a headless browser. Alone
  with no server; against a hostile server played by the test (markup in
  names and chat, bad colours, nonsense messages); and against the real
  server twice over, so that there is a portal to go through. Sites still
  test their own use of this code in their own repositories.
- `docs/BOTS.md`: bots (decision 27 in the project's
  design note, 14 December 2026). A bot is an ordinary client, let in by
  a key in a file the site's owner keeps (`auth.BotList`,
  `WWWAD_ALLOWED_BOTS`); the server enforces its name and marks it
  `bot: true` to everyone. No bot is kept here: the one to copy is
  `gpjt/wwwad-bot-template` (the echo bot lived in `bots/` until 16
  December 2026; decision 28). The client and the server each test a
  bot with a bare client and a key. **This is not a test-only way in, and must not be used
  as one**: the tests sign people in through the stand-in for Google as
  before, and use a bot's key only to test bots. Keys are secrets like
  the others: never in a repository or a conversation.
- `test/tools/`: the browser test tools that sites share (since 14
  December 2026; before that each site had a copy). `browser.cjs` is the
  helper (which site, start a browser, serve a page offline, collect
  errors, report); `prod.cjs` the page as published; `fail.cjs` what it
  says when it cannot start; `shot.cjs` pictures and expectations;
  `voice.cjs` (22 December 2026) voice chat as a site has joined it
  up, in two browsers, first run by the site template. They
  run from a site's folder and read its `test/site.cjs`. Nothing in them
  may assume how visitors move: tools for walking are `wwwad-walk`'s,
  built on these. `docs/TESTING.md` lists what the tools need of a page.
  **That list is an interface**: changing what a tool touches in a page
  changes every site's tests, so change the note with it and try the
  change in each site before pinning. They answer requests for three.js
  from the site's `node_modules`; that is as near as this repository
  comes to rendering, and nothing in `client/` may follow it.
- `scripts/serve.cjs`: runs a site locally from the site's folder (each
  site had a copy of this too).
- Static files (decision 30 in the project's design note, 17 December
  2026): the pictures, models and sounds a site keeps beside its page.
  `docs/STATIC.md` is the note. A site lists folders in its
  `place.json`; `server/wwwad_server/static.py` holds the rules for
  what is served and does no network (`app.py` does); the server serves
  them unless `WWWAD_SERVE_STATIC=no`. `client/wwwad-static.js` turns a
  name and a file into an address in the page, from names the site's
  build writes in. `scripts/static.cjs` is for everything that is not
  the server: the build, the test tools, and whoever deploys.
  **The server faces the internet with this** (a site with no web
  server of its own in front serves its files this way), so: nothing
  from outside a listed folder, nothing whose name starts with a dot,
  ordinary files only. `test/static-cases.json` is the list of requests
  and what each must find, and it is run three ways: against
  `static.find_file`, as real requests to a real socket
  (`server/tests/test_static.py`), and against the copy of the rules in
  `scripts/static.cjs` that the test tools use (`test/static.test.cjs`).
  **A change to the rules is a change to all three and to the cases**,
  and a new rule gets a case that fails without it: the rules were
  checked on 17 December 2026 by breaking each in turn and seeing a
  test fail. The nginx lines that `scripts/static.cjs` prints have not
  been run by anyone.
- Voice (decision 32 in the project's design note, 19 December 2026;
  milestone 8). **Both sides are here**: the server's, the asking in
  `client/wwwad.js`, and since 21 December 2026 the page's side,
  `client/wwwad-voice.js` (the microphone, sending, playing; it draws
  nothing) and `client/wwwad-sound.js` (the buttons and the menu, which
  bring their own markup and styles as the chat box does). Those two
  began in Amagasa Street and went through Nerathis first; how the
  controls behave was designed point by point with Giles (the street's
  `docs/DESIGN.md`, "The sound controls"): change it only at his
  word. The microphone is never turned on without a press in this
  visit. `test/voice.test.cjs` checks them in two browsers on the
  Plain (`npm run test:voice`, about three minutes).
  `test/voices.test.cjs` (23 December 2026; `npm run test:voices`,
  under a minute) has four browsers there, all speaking at once:
  each plays the other three together, each from its own distance
  and side, and the rest carry on when one turns a microphone off
  and on, walks out of earshot, leaves, or loads the page again. Its
  first run found a fault that two browsers had not: someone who
  turned their microphone off and on was not heard again by anyone
  who had heard them before, for up to twenty-two minutes (`play()`
  in `client/wwwad-voice.js` has the cure and the reason). Nothing
  holds down the sum of several voices; the test prints how loud
  three are together and checks nothing of it.
  **A site may say what lies between two people** (26 December 2026;
  `between`, an option of `wwwadVoice`; `docs/VOICE.md`, "What lies
  between two people"): for each voice being played the site's own
  function is asked, and answers with up to six numbers (`gain`,
  `lowpassHz`, `level`, `highpassHz`, `stereo`, `reverb`) that make
  that one voice quieter, duller, centred or dry. Asked for by
  Tallowwick (walls and floors) and Vaporum Base (vacuum, a helmet
  radio, an airlock), whose agents commented on a proposal before it
  was built (this repository's `26d8fff` has the proposal). It is in
  the listening page and nowhere else: the server and the protocol
  did not change, a silenced voice still takes one of a listener's
  places, and it keeps nothing private, which no site may suggest
  it does (Giles). For `gain` and `lowpassHz` a piece of sound is
  heard only as far as the path allowed both when it arrived and
  while it is played, so a door that shuts cuts off words waiting
  to be played and a door that opens lets through none that arrived
  while it was shut; the page asks again by the clock while anything
  is waiting. A site without `between` has none of it in its sound.
  `test/between.test.cjs` (`npm run test:between`, about three
  minutes) checks each number by what reaches a listener's ears,
  beside a second listener whose page has no `between`, and the
  timing. The Plain has a wall and a patch with no air for it
  (`?between` in the address). `test/tools/voice.cjs` checks pairs
  of spots in a site that lists them. Nobody has yet heard it: the
  numbers want setting by ear, by two people. A place file's `"voice": {"radius": ...}` turns it on
  (`place.py`); a denizen's page asks with `{"type": "voice"}` and is
  given the address of a second WebSocket, with a ticket in it
  (`room.py`); `server/wwwad_server/voice.py` holds the rules of who is
  sent whose sound and does no network (`app.py` does). The server
  never opens the sound: its tests use any bytes at all, and nothing
  about them needs a codec. `docs/PROTOCOL.md` ("Voice") is the
  contract, `docs/VOICE.md` the owner's guide. Earshot is a straight
  line with height counted, in every place (since 21 December 2026).
  The place file's `"max_speed_counts_height"` is about the speed
  check only; it was `"height_counts"` until that day, and a file
  with the old name is refused. Two things in
  `app.py`'s `_voice_request` lean on how the `websockets` library
  works (taking the offer of compression out of the request, and
  setting one connection's size limit), and `tests/test_server.py`
  checks both: keep those tests when the library is moved on. The
  rules were checked on 19 December 2026 by breaking each in turn and
  seeing a test fail. `VOICE_BACKLOG_BYTES` in `app.py` is a guess.
  `client/wwwad.js` tells a page of voice (`welcome`'s `voice`,
  `net.voice`), asks for a voice connection (`askForVoice()`) and
  hands over the address made whole (the `voice` event), and stops
  there: it opens nothing and knows nothing of sound.
  The pictures on the buttons are `client/wwwad-icons.js` (22
  December 2026), which the sound controls need before them in a
  build and which a site's own buttons can use with or without
  voice: it draws and does nothing else. A site gets none of the
  three files unless its build lists them. Amagasa Street has been
  deployed with voice since 19 December 2026, behind nginx with
  nothing added for `/voice`. Not tried: PythonAnywhere.
- `test/server.cjs`: starts a server for a test, with sign-in set up
  against the stand-in. Sites' own tests use it too. `test/place.json` is
  the tests' example place (it is Amagasa Street's).
- `docs/DEPLOY.md`, `docs/SIGN-IN-SETUP.md` and `deploy/`: for the owner
  of any site, with `example.org` and a site called `example` (rewritten
  14 December 2026; before that they described Giles's first three
  sites). `deploy/nginx.conf` is the common part of a machine's nginx
  configuration, meant to be installed as it is; `deploy/nginx-site.conf`
  and `deploy/site.service` are examples a site copies and keeps its own
  form of. Each site's own steps are in its repository. What describes
  only Giles's own machine is in no repository (decision 24 in
  `world-wide-wad`'s design note), and must not creep in here. Each guide's status
  paragraph says what has been carried out and what has not: keep that
  true, and put every command in a command block. A status names the
  configurations that were tried and those that were not, and says
  nothing of whose machine it was or how it came to be set up that way
  (Giles, 17 December 2026): the guides must not push anyone toward
  copying one person's arrangement. Each command that waits for
  something to be typed (`read`) gets a command block to itself: pasted
  together with the lines after it, it can take the next line as its
  answer.
- Avatars (milestone 9 in the project's design note, and its decision
  33): a figure of a visitor's own, in a file. Built here on 27 and 28
  December 2026, and in no deployed site yet. A site turns it on with
  `"avatars": true` in its place file. `server/wwwad_server/avatar.py`
  takes the bytes of a glTF binary and gives back a plain form for a
  page to draw from, or refuses with the reason; `avatars.py` holds
  the plain forms, in memory, and says who may send another;
  `tickets.py` is the tickets that voice and avatars both open their
  second connection with; `app.py` takes a file in on a WebSocket of
  its own, has it checked on a thread, and serves `/avatar/<hash>`.
  **The check shares a program with voice**: as Python comes, a check
  on a thread cost four speakers two fifths of their sound, and
  `GIVE_WAY_SECONDS` in `avatars.py` is what cures it
  (`test/voices.test.cjs` fails without; `docs/AVATARS.md`, "A check
  and voices at once").
  `client/wwwad-avatar.js` takes the plain form and works out each
  frame where the figure's points are, for a site to draw, playing its
  movements so that feet keep step; `client/wwwad.js` asks and sends;
  `client/wwwad-visitors.js` fetches each wearer's figure, hands a
  site `v.avatar`, and has the row in the You panel where a visitor
  chooses a file or gives an address for the page to read one from.
  The box for joining in is that same panel, row and frame and all
  (decision 34, 29 December 2026: the server tells every page that
  it takes avatars, and takes a file from anyone signed in).
  With `self: true` it also hands a site the visitor's own figure to
  draw while that panel is open (`docs/AVATARS.md`, "Seeing
  yourself"); where it stands comes from the camera, or from the
  site's `selfAt`. The frame round it is an element a site dresses
  in its own styles, and `v.square` is where a site may wash the
  scene out behind the figure. A lost connection does not shut the
  You panel (29 December 2026: a phone's file chooser). `docs/AVATARS.md` says what a file must be, the
  limits (all provisional), what a site does, and what is known
  against it; `docs/PROTOCOL.md`, "Avatars", has the messages.
  `test/tools/avatar.cjs` is a test that any site can run, of its
  drawing and of its being joined up to the real server (the site
  template is the worked example; this repository's own suite does
  not run that tool, so run the template's `npm run test:avatar`
  against a change to it). The reader and
  the page must do the same sums: the page's tests measure each test
  figure and hold it to the size the reader said. `npm run
  test:avatar` runs the page's tests and takes pictures
  (`test/avatar-shots/`) to be looked at. **The reader is written to be handed
  any bytes by a stranger**: every position the file names is checked
  (`_index`: Python would take -1 and True), nothing is read from
  outside the file, and the two ways a small file could ask for a great
  deal (one shape used by many nodes, one row of keys used by many
  tracks) are counted before anything is built. A change there gets a
  test that fails without it. **A hash is untrusted text** on both
  sides: used only if it is 64 hex characters in lower case
  (`protocol.is_avatar_hash`, `wwwadAvatarHash`), and never put in an
  address otherwise. `test/avatars/` has four figures made by
  a script and one made in Blender (`blender.py` there, which no test
  runs), all read by the tests. A movement begins at its first key,
  since Blender writes every key a frame late.
  **Where a figure sees from** (30 December 2026, Giles's answers
  that day; `docs/AVATARS.md`, "Seeing from its eyes"): a file may
  mark it with a node called `eyes` that carries no shape; the plain
  form's header has `eyes` and `reach` (how far the figure reaches
  ahead and behind as it stands), with the version still 1; the
  page's reader keeps both inside the figure's box whoever made the
  form, and gives nine tenths of the height where none is marked;
  and `wwwadVisitors` tells a site what its own visitor is seen as
  (`worn`), for the site to put their view there. Nothing here
  knows of walking: the walking library's `setBody` is what a site
  that walks hands it to. `worn` also says how the site's own
  figure is drawn for this visitor (`{ s, tall, colour }`, after
  the site's `dress`, which is called for the visitor's own figure
  too): each is drawn a little larger or smaller than the next,
  and a view from the wrong height is a gaze that misses (Giles,
  30 December 2026).
  **A figure's head tips as its wearer looks up and down** (31
  December 2026, a trial Giles agreed to that day;
  `docs/AVATARS.md`, "A head that tips"): the head is the bone the
  file's `eyes` hang from, which the plain form's header names
  (`head`, the version still 1); `body.look` is how far up the
  wearer looks, set by `wwwadVisitors` for everyone it hands a
  site, and `step` tips that one bone by it, to 34 degrees at most.
  A site does nothing for it. No message changed.
  **The visitor's own avatar in the You panel's frame is turned
  to be seen level** (the same day, after Giles opened the panel
  as a cat looking up and saw her belly): `selfLevel` in
  `wwwad-visitors.js` works out the turn and `body.turned` makes
  it. Only that one figure; a site's own figure in the frame is
  not turned yet.
- Not here: walking. It is in a repository of its own, `wwwad-walk`
  (Giles, 12 December 2026), because nothing here may assume how
  visitors move. The browser test tools for walking are there too,
  built on the ones in `test/tools/` here.
- The sites depend on this repository, each by a git address pinned to
  a commit in its `package.json`: Amagasa Street, the palace, Hainmoor,
  Nerathis and Tallowwick, and the two templates.

## Commands

```
npm install
npx playwright install chromium     # once, for test:page; or set CHROME_PATH
npm test              # test:server (pytest), test:client (the client against the real server, in Node), test:tools (static files outside the server, in Node and a browser), test:page (the page-side files in a browser), test:voice (voice in two browsers), test:voices (four browsers, all speaking at once), test:between (what a site says lies between two people); about eight minutes
npm run plain         # build the Plain and serve it on http://127.0.0.1:8769/ (no sign-in: everyone watches)
```

The server needs `uv`; the client tests need Node 22 or later. Playwright
is a development dependency only: a site that depends on this repository
does not get it.

## Rules for working here

- **A change to the protocol is a design decision.** It is written down in
  `docs/PROTOCOL.md` and at the top of `server/wwwad_server/protocol.py`;
  keep the two, the server, the client and their tests in step. Other
  people's sites depend on it: raise it with Giles first.
- **Nothing here may assume a scene.** No rendering, no three.js, nothing
  about how one moves. (`wwwad-visitors.js` is handed a camera to place
  names by; it does not load three.js.) A site with its own controls, or a plain page with
  chat, must be able to use all of it.
- **Keys and people's addresses never go in the repo**: Google client
  secrets, session secrets, and the lists of allowed or blocked emails. They live in
  files outside it (`docs/SIGN-IN-SETUP.md`). Do not ask Giles to paste a
  secret into a conversation.
- **What is kept about a visitor is written down.** A change to what
  the server or the page keeps, logs, stores in a browser or sends to
  anyone is a change to `docs/PRIVACY.md`, in the same commit. Sites'
  privacy pages are written from it.
- **Names and chat are untrusted text.** Use `wwwadCleanName`,
  `wwwadCleanText` and `wwwadCleanColour` from `client/wwwad.js`. The
  server cleans them, and a page must not rely on that: another site's
  server may not.
- **Fixes go here first.** While code exists both here and in
  `world-wide-wad`, this is where it is changed; it goes back there only
  when the deployed sites need it.

## Owner preferences

- Giles reviews design decisions. If a change contradicts the design
  note, stop and raise it; do not quietly redesign.
- Say what a claim rests on: read in the source, shown by a test,
  documented, or only plausible.
- Commit or push only when asked. Commit directly to `main`.
