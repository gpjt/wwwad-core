# Static files: pictures, models and sounds beside the page

A site's page is one HTML file. Whatever else the place is drawn or
heard with, and is too big or too awkward to build into that file, is
kept beside it as ordinary files. This note says how a site lists them,
how its page asks for them, who serves them, and what to check. The
reasons are decision 30 in `world-wide-wad`'s design note.

Status, as of 17 December 2026.

- **Tried:** the server serving a place's files and refusing what it
  must (`server/tests/test_static.py` sends every case in
  `test/static-cases.json` as a real request); the same cases against
  the copy of the rules that the test tools use; a page asking for a
  picture by name in a browser, served by the test tools, by the real
  server, and by a server told not to serve it (`test/page.test.cjs`);
  the `check` command below, against a server on the same machine. All
  on Linux.
- **Tried on one deployed site**, on 17 December 2026: three pictures
  of 7 to 30 kB, behind nginx 1.30 on Arch Linux with a second nginx
  in front of that ending TLS. First the site's own server sent them,
  through nginx; then nginx read them itself, by the lines under "A
  web server in front: nginx", with the server told not to. Each claim
  made there was checked on that machine, and the `check` command was
  run against the site from another.
- **Not tried:** a host that puts a web server of its own in front of
  the site's (PythonAnywhere); the `check` command on a machine that
  reaches the web through a proxy; a file of more than 30 kB on a
  deployed site; sound or video; macOS or Windows.

## Listing them

In the site's `place.json`, beside the description of the place:

```json
"static": [
  {"name": "pictures", "url": "/static/pictures/", "dir": "static/pictures"}
]
```

Each entry is one folder of files.

- `name`: what the page's code calls this set of files. Letters, digits,
  `-` and `_`.
- `url`: the address they are served under. It starts and ends with `/`.
  Each part between is made of letters, digits and `. _ ~ -`, and does
  not start with a dot. It may not be under `/ws`, `/auth` or
  `/index.html`, which are the server's own, and one entry's address
  may not be inside another's. An address under `/static/` is
  recommended: the server will not answer for anything there itself,
  whatever it comes to do later.
- `dir`: the folder. A path from the folder `place.json` is in, or a
  full path. It may be anywhere, outside the site's folder included. It
  may not be the site's own folder or one above it.

A file `static/pictures/sign.png` is then served at
`/static/pictures/sign.png`, and a file in a folder inside that one at
the address to match.

**Everything in a listed folder is public**: sent to anyone who asks,
signed in or not. List only folders that hold nothing but what you mean
to publish.

The server reads the list when it starts, and refuses to start if the
list makes no sense, saying why. A folder that is listed and is not
there is a warning in the log, and nothing is served from it. The files
are read each time they are asked for: add, change or remove one, and
the next request sees it, with no restart. A change to the list needs a
restart.

To see what a site lists, and where each folder is, from the site's
folder:

```
node node_modules/wwwad-core/scripts/static.cjs
```

## Asking for them from the page

The page's code asks for a file by the name of its set:

```js
const address = wwwadStatic('pictures', 'sign.png');     // 'static/pictures/sign.png'
```

`wwwadStatic` is `client/wwwad-static.js`. It knows the names because
the build writes them into the page: a page must work with nothing
answering but the web server that sent it, so it cannot ask for the
list. A site's build puts this in, before the site's own code:

```js
const { source } = require('wwwad-core/scripts/static.cjs');
code = source('place.json') + code;
```

which is `wwwad-static.js` followed by one line that sets the names.
(In a build that is an ES module:
`import tools from 'wwwad-core/scripts/static.cjs'`, then
`tools.source('place.json')`.)

The address is relative to the page, with no `/` in front, so a page
and its files can sit together under any address. A name that
`place.json` does not list is an error, and so is a file whose path the
server would refuse.

Three things for the page to hold to:

- **The files arrive after the page.** Start the place without them and
  put each in as it comes: a flat colour where a picture will be, say.
  A visitor on a slow connection is then in the place at once.
- **Some may never arrive.** The place must still start, and nothing in
  the page may fall over. `fail.cjs` tests that (`docs/TESTING.md`).
- **Tell the tests when they have all arrived**, if the tests take
  pictures: `window.__dbg.loaded()` (`docs/TESTING.md`).

**Opened straight from disk, a page gets none of them.** With no web
server at all, the page starts as it does when its files never arrive,
and stays so: a browser will not let a page opened from disk read
other files into its scene. Seen in Chromium on 17 December 2026 with
a site's built page, for pictures used as textures: each was refused
as a request to another origin, with the files put beside the page and
without. Nothing is done about it: a page opened that way has no other
visitors, no chat and no sign-in either, and is not a use the project
sets out to support (Giles, 17 December 2026). To see a place with its
files, serve it: `npm run serve` in the site's folder.

Another site's scene cannot draw with these files: the server gives
other sites' pages no permission to read them. They are as public as
the page all the same, and anyone can fetch one.

## Who serves them

**The site's own server, unless it is told not to.** `wwwad-server`
serves what its place file lists, with nothing to set up. That is how
it is on a developer's machine, and on a host where nothing else can
serve files for the site.

**A web server in front, if the site's owner sets one up to.** The
server is then told to leave the files alone, with one line in its
settings:

```
WWWAD_SERVE_STATIC=no
```

Told that, it answers 404 for them, as it does for anything it does not
know. The setting is `yes` or `no`; anything else stops the server from
starting, and left out it is `yes`. As it starts, the server's log says
which way it is, with one line for each entry:

```
The Plain: serving /static/pictures/ from /opt/example/static/pictures
The Plain: /static/pictures/ is not served from here (WWWAD_SERVE_STATIC is no): requests for it get 404 unless a web server in front serves /opt/example/static/pictures
```

Which way to have it is the owner's choice. What is known about each
follows.

## What the server will and will not send

This is written to be safe facing the internet, and is not a
convenience for development only.

- Nothing from outside a listed folder, whatever the request says (`..`
  in any spelling) and wherever a link inside the folder points. A link
  that stays inside the folder is followed.
- Nothing whose name starts with a dot, nor anything in a folder whose
  name does: `.env`, `.git`, `.htpasswd`. That holds for where a link
  leads, too.
- Only ordinary files. A folder's address gives 404: there are no
  listings, and no `index.html` is looked for.
- Only `GET`. A query (`?v=3`) is ignored.
- The type sent is chosen by the file's ending, from a list in
  `server/wwwad_server/static.py` (pictures, models, sound, video,
  fonts, text, script), and the browser is told not to guess another
  (`X-Content-Type-Options: nosniff`). An ending that is not in the
  list goes as `application/octet-stream`, which a script can read and
  a browser will not show.
- Every reply says `Cache-Control: no-cache`, and carries an `ETag` and
  a `Last-Modified`. The browser keeps its copy, asks each time whether
  it is still good, and gets a 304 with nothing in it when it is.
  Nobody is shown an old file, and an unchanged one is not sent twice.
  The page itself is sent the same way.

A page or an SVG picture in a listed folder, opened at its own address,
runs as part of the site: it can do for a signed-in visitor whatever
the site's own page can. That is right for files that are yours, and it
is why a folder that anyone else can write to must not be listed.

What these rest on: the tests, run on Linux, where a file has one name.
On a file system that takes different spellings as the same name, a
file can be reached by each spelling. It is still reached only if it is
in a listed folder.

## What the server is not good at

The server is built on a WebSocket library, which sends a reply as one
block, as part of opening a connection. So:

- **A file is in memory whole** while it is being sent, once for each
  visitor being sent it at that moment.
- **A reply has ten seconds to leave the server.** What a visitor has
  not taken by then is not sent, and their browser is left with a
  broken file. Measured on 17 December 2026 on one machine, with
  nothing in front of the server: 30 MB asked for at 2 MB a second
  stopped after ten seconds, 4 MB short. 3 MB asked for at 200 kB a
  second arrived whole, because the operating system took all of it
  from the server at once and passed it on at the asker's pace. How
  much it takes that way differs from one machine and one connection
  to the next.
- **It cannot send part of a file.** Not tried: sound or video played
  by the browser's own player, which may ask for a part.

A web server in front changes the second of those, if it takes each
reply whole from the server and feeds the visitor itself. nginx does so
unless `proxy_buffering` is off (its documentation). `deploy/nginx.conf`
here turned it off until 17 December 2026 and now leaves it alone. A
machine set up from the file as it was still has the line
`proxy_buffering off;` in `/etc/nginx/nginx.conf`: take it out, or
change `off` to `on`, and reload nginx. That was done for one machine's
sites that day: pages still arrived whole, a WebSocket's first message
still came the moment it opened, and signing out and in still worked.
Not measured: a big file and a slow visitor, with it on and with it
off. Whether another host's web server takes a reply whole is a thing
to test: the last check below.

So the server's own serving suits pictures and small models. A file of
more than 8 MB gets a line in the server's log the first time it is
sent. Big files, and sound and video, are better served by a web
server.

## Checking

With the site running, from its folder, on any machine that has the
same files:

```
node node_modules/wwwad-core/scripts/static.cjs check https://example.org
```

For each entry this asks the site for the first file in the folder,
compares what comes back with the file on disk, and says who answered:

```
ok    https://example.org/static/pictures/compass.svg
      200, image/svg+xml, 516 bytes, the same as the file here; asked again with its label: 304 (not sent twice)
      the reply is signed: Python/3.14 websockets/16.1.1; it is sent whole or not at all, as the site's own server sends files
```

The command's exit code is 1 if any file did not come back as it is on
disk.

The signature is the reply's `Server` header. The one above is this
repository's server, asked directly. It does not show who read the
file: a web server in front puts its own name on every reply, those it
only passed on included (nginx does, by its documentation of
`proxy_hide_header`), and where two stand in front the name is the
outer one's. (Until 18 December 2026 the line began `sent by:`, which
a site's builder read as naming whoever read the file.) What follows
it is the surer sign. This repository's server sends a file whole or
not at all, and says so in the reply (`Accept-Ranges: none`), which a
web server in front passes on; a web server that reads the file itself
will send part of one, and says that. Both were seen on 17 December
2026 with nginx, through a second nginx in front of it.

Where a web server has been given the files, the plainest proof is on
the machine itself: the site's own server, asked at its own port, no
longer has them, and answers 404 ("A web server in front: nginx",
above, has the command). `404` there and `ok` here is a file that the
web server read.

Some machines reach the web only through a proxy, named in a setting
such as `https_proxy`: the consoles of a free PythonAnywhere account
are like that, by PythonAnywhere's account of them. `curl`, `npm` and
`git` use the proxy unasked. Node goes straight out, past it, and the
command then prints `no answer` for every file, with a line saying
that this may be why. Node 22.21, and 24 and later, use the proxy when
told to as they start (from Node's documentation; seen here, on Node
25, only as far as that it then asks the proxy and not the site):

```
NODE_USE_ENV_PROXY=1 node node_modules/wwwad-core/scripts/static.cjs check https://example.org
```

With an older Node, or if that fails, `curl` makes the same check of
one file, with the file's own address and name in both lines:

```
curl -s -o /tmp/arrived -w '%{http_code} %{content_type}\n' https://example.org/static/pictures/compass.svg
cmp /tmp/arrived static/pictures/compass.svg && echo "the same as the file here"
```

Then look at the place in a browser, on a desktop and on a phone. Is
every picture there? The browser's network panel lists each file with
its status and its type.

For a site whose own server serves files of more than a megabyte or
two: find out whether a slow visitor gets them. Ask for the biggest
slowly enough that it takes more than ten seconds. This asks at 100 kB
a second:

```
curl -s -o /dev/null --limit-rate 100k -w '%{http_code}, %{size_download} bytes in %{time_total}s, exit %{exitcode}\n' https://example.org/static/models/hall.glb
```

`exit 0` with the file's full size: it arrived. `exit 18` with fewer
bytes: it was cut short, and that file needs a web server to serve it,
or to take it from the server whole.

## A web server in front: nginx

**Tried once**, on 17 December 2026: nginx 1.30 on Arch Linux, one
site, three pictures. The lines were written from nginx's
documentation, and each claim under them was then checked on that
machine, but for the two marked.

```
node node_modules/wwwad-core/scripts/static.cjs nginx
```

prints a block for each entry, to go in the site's `server` block
beside its `location /`:

```
location /static/pictures/ {
    alias /opt/example/static/pictures/;
    include mime.types;
    default_type application/octet-stream;
    add_header Cache-Control no-cache;
    add_header X-Content-Type-Options nosniff;
    location ~ /\. { return 404; }
}
```

- `alias`: the folder. The user nginx runs as must be able to read it,
  and to pass through every folder above it.
- `include mime.types` and `default_type`: the types, from nginx's own
  list, which is not the server's. An ending nginx does not know goes
  as `application/octet-stream`.
- The two `add_header` lines: what the server would send. nginx adds an
  `ETag` and a `Last-Modified` by itself, and answers 304. (nginx
  applies `add_header` lines from an outer level only where the inner
  level has none. Headers that your configuration adds everywhere must
  be repeated in this block. From the documentation; not tried.)
- The inner `location`: nothing whose name starts with a dot. A file
  called `.trial`, put in the folder for the purpose, got 404.

The folder in the block is the one `place.json` gives on the machine
where the command is run. Run it on the machine nginx is on, or put the
path right by hand.

**The order that leaves nothing missing**, on a site that is already
running with its own server sending the files. First nginx: put the
block in and reload it. Ask nginx itself for a file, on the machine,
under the site's name:

```
curl -s -o /dev/null -D - -H 'Host: example.org' http://127.0.0.1/static/pictures/compass.svg
```

`Accept-Ranges: bytes` among the lines says that nginx read the file.
`Accept-Ranges: none` says the request is still being passed on to the
site's server, and the block is not in use. A 403 says the user nginx
runs as may not read the folder.

Only then put `WWWAD_SERVE_STATIC=no` in the site's settings and
restart the server. Asked on its own port (8765 here), it should now
say 404 for a file:

```
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8765/static/pictures/compass.svg
```

and the check above, run against the site's public address, should
say `ok` for each entry, and `part of it can be asked for`. A file
that arrives while the server refuses it was served by nginx. To go
back, the other way about: the setting out and a restart, then the
block out and a reload.

Where nginx differs from the server: it follows a link wherever it
leads, unless `disable_symlinks` is set (from its documentation; not
tried); a folder's address gives 403 (seen), or the `index.html` in the
folder if there is one; it sends part of a file when asked (seen), and
sends a big one without holding it in memory. Its label for a file is
not the server's, so a browser that has a file from the one is sent it
once more by the other.

## In tests

The tools that sites' tests share serve a site's listed files to its
page, by the server's rules, and count a file that the page asked for
and did not get as a failure. A file name typed wrongly fails
`npm test`; it does not wait for a visitor to find it. The tools can
also withhold every file, to show the place as it is then.
`docs/TESTING.md` has the details.
