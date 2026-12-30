# wwwad-core

The shared part of World-wide WAD: a cheap-and-cheerful metaverse in which
each world is an ordinary web page, a shared protocol lets visitors see
each other and chat, and portals between worlds are plain links.

This repository holds what a site needs whatever it looks like:

- `docs/PROTOCOL.md` the protocol and the conventions every site follows.
  This is the whole contract; the code here is a convenience.
- `server/` the presence and chat relay, in Python. One process serves one
  place and its page. It signs people in with Google against the site's
  list of emails: those let in, or those kept out.
- `client/wwwad.js` the protocol client: no rendering, no dependencies,
  runs in a browser and in Node.
- `client/wwwad-chat.js` the chat box. It needs a page and the client, and
  no scene.
- `client/wwwad-visitors.js` other people, apart from how they look: who
  is here, names over them, signing in and joining in, the chat box's
  wiring. A site gives it a camera and a function that draws the list.
  Also an optional readout of where the visitor stands, for someone
  building a site or placing a bot (`#position=on`).
- `client/wwwad-links.js` portal links: building one, reading the one
  that brought a visitor, and what a site does when a visitor nears a
  portal or goes into it.
- `client/wwwad-icons.js` pictures for the round buttons at the top of
  a site: a pin, full screen, and the three the sound controls use. It
  draws a button and does nothing else.
- `client/wwwad-avatar.js` a figure of a visitor's own: reads the plain
  form the server makes of their file and works out where its points
  are each frame, for a site to draw. A site turns avatars on in its
  place file; the server then takes a wearer's file, checks it, and
  serves the plain form, and the visitors code does the rest
  ([docs/AVATARS.md](docs/AVATARS.md)).
- `client/wwwad-voice.js` and `client/wwwad-sound.js` voice chat on a
  page: the microphone and playing the people nearby, each quieter with
  distance and from the side they are on; and the loudspeaker, the
  microphone button and the sound menu a visitor works it with.
  `docs/VOICE.md` is the guide. A site that knows its own walls may
  say what lies between two people (`between`: a wall, a floor, a
  shut door, a helmet radio), and each voice is made quieter, duller,
  centred or dry accordingly: "What lies between two people" there.
- `docs/PRIVACY.md` what a site keeps, logs, stores in a browser and
  sends to anyone, for whoever writes a site's privacy page; and the
  "Privacy" link a site may show in the row of buttons at its foot.
- `docs/STATIC.md` static files: the pictures, models and sounds a site
  keeps beside its page. A site lists them in its `place.json`; its page
  asks for them by name (`client/wwwad-static.js`); the server serves
  them unless it is told to leave them to a web server in front.
  `scripts/static.cjs` is what a site's build and whoever deploys it
  use: the names for the page, a check of a running site, and the lines
  for nginx.
- `test/server.cjs` starts a real server for a test, signed in against a
  stand-in for Google (`server/tests/mock_google.py`).
- `docs/BOTS.md` says how a site's owner lets a bot in, what visitors
  see, and how to write one. A bot to start your own from is in
  [`gpjt/wwwad-bot-template`](https://github.com/gpjt/wwwad-bot-template).
- `docs/VOICE.md` voice: hearing the people near you. A site turns it on
  in its `place.json`. The server's side is built, and the client
  asks for it (19 December 2026); the page's side is not here yet.
- `test/tools/` what a site's own browser tests can use: `prod.cjs`,
  `fail.cjs`, `shot.cjs`, `voice.cjs` (voice chat in the site, in two
  browsers), and `browser.cjs` for tests a site writes itself. `docs/TESTING.md` says how, and what a page must provide.
- `scripts/serve.cjs` runs a site on a developer's machine, from that
  site's folder.
- `test/page/` the Plain: the least a site can be, a flat square drawn on
  a 2D canvas with visitors as discs and one portal. The page-side files
  are tested against it (`test/page.test.cjs`, and `test/voice.test.cjs`,
  `test/voices.test.cjs` and `test/between.test.cjs` for voice), and `plain.js` in it is
  the shortest example of a site that uses them.
- `docs/DEPLOY.md` putting a site on the internet, with an example
  service file and nginx configuration in `deploy/`.
- `docs/SIGN-IN-SETUP.md` getting keys from Google, for a site whose
  owner wants visitors to be able to join in.

Walking is not here: nothing in this repository assumes how visitors
move. Sites whose visitors go on foot use
[wwwad-walk](https://github.com/gpjt/wwwad-walk), which also has the
browser test tools for walking sites, built on the ones here.

## Sign-in

A site runs with no sign-in at all, and then every visitor is a watcher:
they see the place and each other, and cannot be seen by name or speak.
For visitors to join in, the site's owner sets up sign-in with Google
and a list of who is allowed (`docs/SIGN-IN-SETUP.md`).

**Google is the only way to sign in that is supported for now.** That is
a starting point, chosen to get sites up and running, and not a view
that every site should use it: how a site's visitors sign in ought to be
its owner's choice. If you want something else, please say so on the
issue that tracks this, https://github.com/gpjt/wwwad-core/issues/1,
with a thumbs-up or a comment about what you need. That is what will
tell us when to do it.

## Status

Begun on 10 December 2026 by moving the server and the client here from
`world-wide-wad`, with their history. The chat box, visitors and portal
links were copied here on 11 December 2026 and adapted so that they do
not assume walking. Four sites depend on this repository, each by a git
address in its `package.json`: `gpjt/amagasa`, `gpjt/palazzo`,
`gpjt/hainmoor` and `gpjt/nerathis`, all deployed. Since 12 December 2026 the three
page-side files have a browser test of their own here, and a place file
may say that height counts when the server judges how far a move is
(`"max_speed_counts_height"`, called `"height_counts"` until 21 December 2026).
Since 17 December 2026 a place file may list static files, which the
server serves; no deployed site uses that yet.

## Depending on this

A site depends on this repository by a git address pinned to a commit:

```
npm install "git+https://github.com/gpjt/wwwad-core.git#<commit>"
```

Under npm 12 the site needs `allow-git=all` in its `.npmrc`. No GitHub
account or SSH key is needed: the repository is public. npm records the
address in the site's `package.json` as `github:gpjt/wwwad-core#<commit>`
and in its lock file as an SSH address, and fetches over HTTPS all the
same (tried on 15 December 2026 with npm 11.8, a clean cache and SSH
made to fail). To move to a newer core, run the same line with the new
commit.

## Commands

```
npm install
npx playwright install chromium     # once, for test:page; or set CHROME_PATH
npm test              # the server's tests (pytest), the client against a real server (Node), static files outside the server, the page-side files in a browser
npm run test:server
npm run test:client
npm run test:tools
npm run test:page
npm run test:voice    # voice and the sound controls, in two browsers on the Plain; about three minutes
npm run test:voices   # several people speaking at once, in four browsers on the Plain; under a minute
npm run test:between  # what a site says lies between two people (a wall, a door, a radio), in four browsers on the Plain; about three minutes
npm run plain         # the Plain, on http://127.0.0.1:8769/
```

The server needs `uv` (https://docs.astral.sh/uv/), which fetches the
rest. The client tests need Node 22 or later. `npm install` fetches
Playwright, for `test:page` only.

To run a server by hand:

```
uv run --project server wwwad-server --place test/place.json --port 8765
```

With none of the sign-in settings it runs with no sign-in, and everyone is
a watcher; see `docs/SIGN-IN-SETUP.md`.

## Licence

Apache 2.0; see `LICENSE`.
