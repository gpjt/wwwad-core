# Testing a site built on wwwad-core

The tools a site's own tests can use, and what a page has to provide for
them to work. They are in `test/tools/` and `test/server.cjs` here; a
site runs them from `node_modules`. Nothing in them knows how visitors
move. Tools for sites whose visitors walk are in `wwwad-walk`
(`test/tools/` and `docs/TESTING.md` there), and are built on these.

Written on 14 December 2026, when the tools were drawn out of four sites
that each had a copy. Until then what they expect of a page was written
down nowhere; the lists below were made by reading what the tools touch.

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
    quick: { q: { reflection: 256 } } // optional: settings that make it light enough to run under software rendering
  };
  ```

  Other tools read more from the same file; each says what at its top.

## The tools

Run from the site's folder, usually as npm scripts.

| Tool | What it does |
|---|---|
| `node node_modules/wwwad-core/test/tools/prod.cjs [desktop\|touch]` | The page as published: no test settings, no server. It starts by itself, asks for nothing but its own page, three.js and web fonts, and is the same place alone. |
| `node node_modules/wwwad-core/test/tools/fail.cjs` | What the page says when three.js does not arrive, and when there is no WebGL. |
| `node node_modules/wwwad-core/test/tools/shot.cjs <spec>` | Pictures, and expressions run in the page with expected results. The spec is a JSON file in the site's `test/`, or JSON on the command line; the top of the file says what it holds. `RECORD=1` rewrites a spec file's expectations from what the page does now: only after checking by eye that the new behaviour is wanted. |
| `require('wwwad-core/test/tools/browser.cjs')` | For a site's own tests: `site()`, `launch()`, `serve()`, `serveLibrary()`, `open()`, `watch()`, `checker()`. The top of the file shows how they go together. |
| `require('wwwad-core/test/server.cjs')` | Starts this repository's real server for a test, with sign-in set up against a stand-in for Google: `startServer()`, `asUser()`. |

Also, not a test: `node node_modules/wwwad-core/scripts/serve.cjs --port 8766`
runs the site on this machine, with sign-in settings from
`~/.config/wwwad/dev.env` if that file exists.

The tools assert: a failed check prints `FAIL` and the exit code is 1.
They check behaviour, not appearance, so pictures still have to be
looked at. Run browser tests one at a time: several software-rendered
browsers at once make screenshots time out. Web fonts are fetched from
the network, as deployed; `NO_FONTS=1` blocks them and tests the
fallback fonts, and the tests then need no network.

## What a page must provide

This is an interface: a site that keeps to it can use the tools, and a
change to it is a change to every site's tests.

**Loading**

- three.js is asked for from
  `https://cdn.jsdelivr.net/npm/three@0.185.1/`. The tools answer those
  requests from the site's `node_modules`, and refuse every other host
  but Google Fonts.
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
  the site's own business. Only `shot.cjs` needs it, and only for
  pictures.
- `server` in the settings names a WebSocket address to use in place of
  the page's own, or is `false` for none. The tools do not set it, but
  every site so far reads it, and a site's own tests may use it.

## What is not tested here

Nothing in these tools checks how a scene looks, how fast it runs on a
real graphics card, or any browser but headless Chromium.
