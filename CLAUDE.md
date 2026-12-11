# wwwad-core

The shared part of World-wide WAD: the presence and chat server, the
protocol client, and the documents that say what a site must do. Sites are
built in other repositories and depend on this one.

Read `docs/PROTOCOL.md` before changing anything. The reasons behind it,
and every design decision so far, are in `docs/DESIGN.md` of the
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
  function to draw people. **They have no tests here**: they are tested
  through Nerathis's browser tests. A browser test of a plain page in
  this repository is still to be written.
- `test/server.cjs`: starts a server for a test, with sign-in set up
  against the stand-in. Sites' own tests use it too. `test/place.json` is
  the tests' example place (it is Amagasa Street's).
- `docs/DEPLOY.md`, `docs/SIGN-IN-SETUP.md` and `deploy/` still describe
  the first three sites; each says so at its top.
- Not here: the walking library and the browser test tools. Those are
  copied and adapted from `world-wide-wad` only when a site built on this
  repository needs them. Do not move them across ahead of need: finding
  their right shape is the point.
- Nerathis depends on this repository, by a git address pinned to a
  commit in its `package.json`. The three walking sites in
  `world-wide-wad` do not yet: they still have their own copies.

## Commands

```
npm test              # test:server (pytest), then test:client (the client against the real server, in Node)
```

The server needs `uv`; the client tests need Node 22 or later.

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
  secrets, session secrets, and the lists of allowed emails. They live in
  files outside it (`docs/SIGN-IN-SETUP.md`). Do not ask Giles to paste a
  secret into a conversation.
- **Names and chat are untrusted text.** Use `wwwadCleanName`,
  `wwwadCleanText` and `wwwadCleanColour` from `client/wwwad.js`. The
  server cleans them, and a page must not rely on that: another site's
  server may not.
- **Fixes go here first.** While code exists both here and in
  `world-wide-wad`, this is where it is changed; it goes back there only
  when the deployed sites need it.
- No real brands, people or copied artwork in examples.

## Owner preferences

- Giles reviews design decisions. If a change contradicts the design
  note, stop and raise it; do not quietly redesign.
- Say what a claim rests on: read in the source, shown by a test,
  documented, or only plausible.
- Commit or push only when asked. Commit directly to `main`.
