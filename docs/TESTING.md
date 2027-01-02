# Testing a site built on wwwad-core

The tools a site's own tests can use, and what a page has to provide for
them to work. They are in `test/tools/` and `test/server.cjs` here; a
site runs them from `node_modules`. Nothing in them knows how visitors
move. Tools for sites whose visitors walk are in `wwwad-walk`
(`test/tools/` and `docs/TESTING.md` there), and are built on these.

Written on 14 December 2026, when the tools were drawn out of four sites
that each had a copy. Until then what they expect of a page was written
down nowhere; the lists below were made by reading what the tools touch.

Changed on 17 December 2026, for static files (`docs/STATIC.md`). What
is different for a site that was already using the tools:

- The tools used to answer every address at the site's own made-up
  origin with the page. Now they answer as the site's server does: the
  page at `/` and `/index.html`, each static file that `place.json`
  lists at its address, and 404 for anything else.
- A file that the page asks for and is refused (answered 400 or more)
  is an error, wherever it was asked of: `watch()` adds it to the
  page's errors, and `shot.cjs` counts it as a problem.
- An error on the page's console is a problem to `shot.cjs` too
  (since 31 December 2026), as it always was to `watch()`. three.js
  says so there when a shader will not compile, and then draws the
  scene without whatever wore it: a picture with a hole in it was
  passing. Warnings are printed and not counted. Left out of both,
  as no fault of the page's: a slow graphics card, and a file or a
  connection that did not come (`HARMLESS` in `browser.cjs`).
- New, and optional: `hosts` and `needsStatic` in `test/site.cjs`, a
  third case in `fail.cjs`, `noStatic` in a spec for `shot.cjs`,
  `window.__dbg.loaded()`, and `serveStatic` for `startServer()`.

## What a site needs

- `playwright` and `three` among its own dependencies. The tools use the
  site's copies. Once: `npx playwright install chromium`, or set
  `CHROME_PATH` to an installed Chrome.
- Its page built to `dist/index.html`, and its `place.json`, in the
  folder the tools are run from. npm runs a package's scripts from its
  own folder, so `npm test` in a site does this.
- A file `test/site.cjs` that says what the site is:

  ```js
  module.exports = {
    name: 'palazzo',                  // the page is served to the tests at https://palazzo.test/
    flag: '__PALAZZO_TEST__',         // the global the page reads its test settings from
    quick: { q: { reflection: 256 } },// optional: settings that make it light enough to run under software rendering
    hosts: ['models.example.org'],    // optional: other hosts the page asks for things; host names and nothing more
    needsStatic: true                 // optional: the place cannot start at all without its static files (see fail.cjs)
  };
  ```

  Other tools read more from the same file; each says what at its top.

## The tools

Run from the site's folder, usually as npm scripts.

| Tool | What it does |
|---|---|
| `node node_modules/wwwad-core/test/tools/prod.cjs [desktop\|touch]` | The page as published: no test settings, no server. It starts by itself, asks for nothing but its own page and static files, three.js, web fonts and the `hosts` it lists, gets every file it asks for, and is the same place alone. |
| `node node_modules/wwwad-core/test/tools/fail.cjs` | What the page says when three.js does not arrive, and when there is no WebGL. And, for a site that lists static files: that the place still starts, with nothing in the page falling over, when none of them arrives. A site that says `needsStatic: true` is spared that last case. |
| `node node_modules/wwwad-core/test/tools/shot.cjs <spec>` | Pictures, and expressions run in the page with expected results. The spec is a JSON file in the site's `test/`, or JSON on the command line; the top of the file says what it holds. `"noStatic": true` in a spec withholds every static file, to picture and test the place as it is then. `"address": "?tour=courtyard.portal"` opens the page at that address, as a link would, for a page that reads its own address; and an entry `{ "reload": true }` among the expressions loads the page again at whatever its address is by then. Test such a page this way and not by a test setting that stands in for the address, which passes when the address itself is broken. `"reduced": true` makes the browser a visitor whose device asks for less motion (`prefers-reduced-motion`), to picture and test what the page leaves out or holds still for them. Expected numbers match within `tol`, 0.15 unless the spec gives one, which suits positions in metres: give a smaller `tol` in a spec that asserts levels of sound or other small numbers. `RECORD=new` writes an expectation for each entry that has none, from what the page does now, and nothing at all if an entry that had one fails: the way to record a route just added. `RECORD=all` rewrites every expectation in the file, and so records a route that broke as readily as one that was meant to move: only after checking each by eye. (It was `RECORD=1` until 18 December 2026; that is now refused, with a line saying which of the two to use.) A picture is taken with every CSS transition run to its end, so a start-up screen that fades away is never caught part-way. |
| `node node_modules/wwwad-core/test/tools/voice.cjs` | Voice chat in the site, against the real server, in two browsers, one of them given a sound file for a microphone. A denizen has the loudspeaker and the microphone, and the microphone is off; one speaks and the other is sent the voice, plays it, and hears it from the side the speaker is on; the microphone is let go when it is turned off. For a site that uses `client/wwwad-voice.js` and `client/wwwad-sound.js` (`docs/VOICE.md`). It reads `voice` from `test/site.cjs`: four shots for `__dbg.view`, described at the top of the tool, and for a site with a sound of its own `ownSound`, an expression that gives how loud that sound is being played (0 when it is not), with which the tool also checks that the loudspeaker and the menu's slider work the site's sound. It checks that voices are played at the site's own level for them (`mix`) to a visitor who has moved no slider, and prints that figure and the one for the site's own sound. For a site that gives `wwwadVoice` a `between` function it also reads `between` there, a list of pairs of spots and what the listener's page should make of the voice at each (as usual, less, nothing, or numbers), and checks each: the top of the tool, and `docs/VOICE.md`, "Testing it in your site". It takes three pictures of the controls, to be looked at: a desktop with the menu open, a phone, and the phone with its menu open. How the controls behave in every case is tested here, in `test/voice.test.cjs`, not by this tool. |
| `node node_modules/wwwad-core/test/tools/avatar.cjs` | Figures of a visitor's own in the site (`docs/AVATARS.md`), in two parts. The first is the site's drawing, with no server and nobody joined in. The page is handed four made-up visitors wearing this repository's four test figures. It takes pictures of them standing, walking, running and walking seen from the side (`shots/avatars_*.jpg`, to be looked at), and checks that each is drawn whole, that someone whose figure cannot be worked out or who has taken it off is drawn as the site draws anyone, and that nothing is left in the scene when they go. It says, without judging, whether the page works out figures that are behind the camera. The second part shows that the site is joined up, against the real server and the site's own `place.json`: the place takes avatars, someone who sends a file and comes in wearing it has their figure fetched by the page, and a visitor puts one on through the row in the You panel (three more pictures: `avatars_joined_up.jpg`, and `avatars_you_panel.jpg` and `avatars_you_panel_phone.jpg`, which also show the visitor's own figure in its frame if the site gives `self: true`; the tool says whether it does). Last, seeing from its eyes: wearing the cat, the visitor's view should be from her eyes, a third of a metre up, and the tool checks that the page's camera is lower than it was and writes `avatars_from_its_eyes.jpg` to be looked at. How the sending and the refusals behave in every case is tested once, here in core. |
| `require('wwwad-core/test/tools/browser.cjs')` | For a site's own tests: `site()`, `launch()`, `fakeMicrophone()`, `serve()`, `serveLibrary()`, `open()`, `watch()`, `checker()`. The top of the file shows how they go together. `serve(page, scene, { noStatic: true })` withholds the static files. |
| `require('wwwad-core/test/server.cjs')` | Starts this repository's real server for a test, with sign-in set up against a stand-in for Google: `startServer()`, `asUser()`. It serves the place's static files, as the server does by default; `startServer({ serveStatic: false })` starts one told not to. |

Also, not a test: `node node_modules/wwwad-core/scripts/serve.cjs --port 8766`
runs the site on this machine, with sign-in settings from
`~/.config/wwwad/dev.env` if that file exists. And
`node node_modules/wwwad-core/scripts/static.cjs` lists the site's
static files, or checks them on a running site (`docs/STATIC.md`).

The tools assert: a failed check prints `FAIL` and the exit code is 1.
They check behaviour, not appearance, so pictures still have to be
looked at. Run browser tests one at a time: several software-rendered
browsers at once make screenshots time out. **Between sites on one
machine the tools see to that themselves** (since 1 January 2027):
the first browser a test process starts waits for its turn, and
keeps it until the process ends, so a second site's tests, started
by someone who knows nothing of the first, print whose tests they
are waiting for and go on when those end. The turn is a port on the
machine itself (`127.0.0.1:47813`), which the system takes back when
the process ends, however it ends, so nothing is left behind by a
test that was killed. It is per machine. It never stops a test
from running: if the port cannot be used the tests say so and run.
`WWWAD_TEST_LOCK=off` runs without waiting, and a test of your own
has its turn by starting its browser with `launch()` from
`browser.cjs`. **Turns go to whoever has waited longest** (since 2
January 2027): a waiting test is told how many are ahead of it,
prints that every thirty seconds, and goes when those have gone.
Each command of an `npm test` waits afresh, so when several sites
are tested at once their suites run a command each in rotation.
**A suite may then take many times as long as it does alone, and
a single short test may wait minutes for its turn: that is not a
hang, and the lines it prints say whose tests it is behind.** Give
a command's time limit that much room, and do not stop a test for
waiting. Until then a site that had the turn kept it for its whole
suite, and one of five waited 48 minutes for its first browser. A
site on a copy of these tools from before the queue still takes
turns with the rest, in no order. Within one process nothing
waits: a test that starts two browsers has both. Web fonts are
fetched from the network, as deployed; `NO_FONTS=1` blocks them
and tests the fallback fonts, and the tests then need no network.

## What a page must provide

This is an interface: a site that keeps to it can use the tools, and a
change to it is a change to every site's tests.

**Loading**

- three.js is asked for from
  `https://cdn.jsdelivr.net/npm/three@0.185.1/`. The tools answer those
  requests from the site's `node_modules`.
- At the site's own address the tools answer as its server would: the
  page, the static files that `place.json` lists (`docs/STATIC.md`),
  and 404 for anything else. Which file a request finds is decided by
  a copy of the server's rules (`scripts/static.cjs`), and tests here
  hold the copy and the server to the same cases.
- Google Fonts, and the hosts that `test/site.cjs` names in `hosts`, are
  let through to the network. Every other host is refused.
- A file the page asks for and is refused is an error. A site's place
  must not depend on its static files to start (unless
  `test/site.cjs` says `needsStatic: true`): `fail.cjs` withholds them
  all and expects `document.body.dataset.ready` to become `"1"` all the
  same, with no uncaught error in the page.
- `document.body.dataset.ready` becomes `"1"` when the scene is ready to
  be used.
- The 3D view is the element `#view`, and fills the window.

**The log on the black screen** (decision 20 in `world-wide-wad`'s
design note)

- An element `#boot` holds one line a step while the page starts, each
  like `[  1.23] building the terrain`. There are at least six, and the
  last ends ` ready`. Once ready the element is hidden
  (`visibility: hidden`).
- If the 3D view cannot start, the last line says so and the log stays
  up: it contains `could not start the 3D view`, and when three.js did
  not arrive, `library did not load`.

**Alone**

- With no server answering, `#who` (the panel that asks for a name) is
  hidden, `#chat` is not displayed, and `#labels` (names over heads) is
  empty. `wwwadVisitors` and the chat box do this by themselves, given
  those three elements.

**Test settings and hooks**

- The page reads its test settings from the global named by `flag`, and
  only then defines `window.__dbg`. A page opened without the flag has
  no `__dbg`: `prod.cjs` checks that.
- Under test, `window.__ready` becomes `true` when the hooks can be
  used.
- `manual: true` in the settings asks the page not to run its own frame
  loop, so that a test steps it by hand. `shot.cjs` and `open()` set it
  unless told otherwise.
- `window.__dbg.view(shot)` puts the camera where `shot` says, draws one
  frame and returns something that can be printed. What `shot` holds is
  the site's own business. `shot.cjs` needs it for pictures, and
  `voice.cjs` to stand two visitors where the site says and to turn
  one of them.
- A spec for `shot.cjs`, or any script, that works the sound
  controls must press as a visitor does. The controls count nobody as
  having pressed anything until a `pointerup`, `keydown` or `touchend`
  reaches the window (a browser plays no sound before one), and a
  button's `click()` called from a script sends none of those. Send
  one first: `window.dispatchEvent(new PointerEvent('pointerup'))`,
  then `document.querySelector('.wwwad-sound-on').click()`. A test
  that drives the page with Playwright's own `click` needs nothing
  extra.
- For `voice.cjs` only: `window.__dbg.voice` is what `wwwadVoice`
  returned and `window.__dbg.sound` what `wwwadSound` returned. The
  page also has `#chat` and `#who` as the visitors code makes them,
  since the tool joins in through them. They are read when a check
  runs, not when the hooks are made, but a page that fills `__dbg`
  before it has called `wwwadVoice` and `wwwadSound` must give them
  as getters (`get voice() { return voice; }`), or they are `null`
  for good.
- For `avatar.cjs` only: `window.__dbg.drawVisitors(list, dt)` draws
  the people in `list` as the function the site gives the visitors
  code as `draw` does, and returns how many; and
  `window.__dbg.avatar(bytes)` returns
  `wwwadAvatarBody(wwwadAvatarRead(new Uint8Array(bytes)))`. An entry
  of the list is a visitor as the visitors code hands one over, with
  nothing added by the site's `dress`: a site that uses `dress` has
  the hook add the same. `test/site.cjs` says where they stand and
  where they are seen from: `avatars: { at: [x, y, z], view: { ... }
  }`, a clear stretch of floor five metres wide and a shot for
  `__dbg.view` some five metres off. `avatars.cfg`, optional, is
  more test settings for the page that joins in, which draws all the
  time: a heavy scene thinned out, as for the voice test, so that
  taking a picture of it does not time out. If what `__dbg.view` returns has
  `tris`, the number of triangles that frame drew, the tool checks
  the counts too; without it those checks are left out, and it says
  so. For seeing from a figure's eyes it reads the height of
  `window.__dbg.camera` (a three.js camera: `position.y`), and a page
  without one is not judged; nor is a site whose `test/site.cjs`
  says `avatars: { eyes: false }`, which is for a place where the
  view is not put at a wearer's eyes (one that is swum, say). It
  reads the same height before the visitor has joined in and after,
  and checks that the view moved as the size of the site's own
  figure for them says it should (`worn`'s second argument); `sizes:
  false` there is for a site that draws everyone one size, or sizes
  them in its own way.
- `window.__dbg.loaded()` is optional, and is for a page whose scene
  draws with files that arrive after it is ready. It returns a promise
  that settles when every one of them has arrived or been given up.
  `shot.cjs` waits for it (for up to a minute) before it does anything
  else, so that a picture shows the same thing each time it is taken.
  A site's own test that takes pictures can wait for it too.
- `server` in the settings names a WebSocket address to use in place of
  the page's own, or is `false` for none. The tools do not set it, but
  every site so far reads it, and a site's own tests may use it.

## What is not tested here

Nothing in these tools checks how a scene looks, how fast it runs on a
real graphics card, or any browser but headless Chromium.
