# wwwad-core

The shared part of World-wide WAD: a cheap-and-cheerful metaverse in which
each world is an ordinary web page, a shared protocol lets visitors see
each other and chat, and portals between worlds are plain links.

This repository holds what a site needs whatever it looks like:

- `docs/PROTOCOL.md` the protocol and the conventions every site follows.
  This is the whole contract; the code here is a convenience.
- `server/` the presence and chat relay, in Python. One process serves one
  place and its page. It signs people in with Google against a list of
  allowed emails.
- `client/wwwad.js` the protocol client: no rendering, no dependencies,
  runs in a browser and in Node.
- `client/wwwad-chat.js` the chat box. It needs a page and the client, and
  no scene.
- `client/wwwad-visitors.js` other people, apart from how they look: who
  is here, names over them, signing in and joining in, the chat box's
  wiring. A site gives it a camera and a function that draws the list.
- `client/wwwad-links.js` portal links: building one, reading the one
  that brought a visitor, and what a site does when a visitor nears a
  portal or goes into it.
- `test/server.cjs` starts a real server for a test, signed in against a
  stand-in for Google (`server/tests/mock_google.py`).
- `docs/SIGN-IN-SETUP.md` getting keys from Google.
- `docs/DEPLOY.md` and `deploy/` how the first three sites are deployed,
  as an example.

The walking library and the browser test tools are not here. They live
in the `world-wide-wad` repository and come across if a site built on
this one asks for them.

## Status

Begun on 10 December 2026 by moving the server and the client here from
`world-wide-wad`, with their history. The chat box, visitors and portal
links were copied here on 11 December 2026 and adapted so that they do
not assume walking. One site depends on this repository, Nerathis, by a
git address in its `package.json`. The three page-side files have no
tests of their own here: they are tested through Nerathis.

## Commands

```
npm test              # the server's tests (pytest), then the client against a real server (Node)
npm run test:server
npm run test:client
```

The server needs `uv` (https://docs.astral.sh/uv/), which fetches the
rest. The client tests need Node 22 or later. There is nothing to install
with npm.

To run a server by hand:

```
uv run --project server wwwad-server --place test/place.json --port 8765
```

With none of the sign-in settings it runs with no sign-in, and everyone is
a watcher; see `docs/SIGN-IN-SETUP.md`.

## Licence

Apache 2.0; see `LICENSE`.
