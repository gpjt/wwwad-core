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
- `test/server.cjs` starts a real server for a test, signed in against a
  stand-in for Google (`server/tests/mock_google.py`).
- `docs/SIGN-IN-SETUP.md` getting keys from Google.
- `docs/DEPLOY.md` and `deploy/` how the first three sites are deployed,
  as an example.

Code that touches a scene (other visitors, the chat box, portal links,
walking) is not here yet. It lives in the `world-wide-wad` repository and
comes across as the first site built on this one asks for it.

## Status

Begun on 10 December 2026 by moving the server and the client here from
`world-wide-wad`, with their history. Nothing depends on this repository
yet, and how a site should depend on it is not settled.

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
