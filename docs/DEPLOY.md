# Deploying a site built on wwwad-core

How to put a World-wide WAD site on the internet: what has to run, what
the web server in front of it must do, and the steps, with example
files in `deploy/`.

Status, as of 18 December 2026.

- **Tried:** several sites on one machine, each installed and updated
  from a repository of its own, by these steps as its own
  `docs/DEPLOY.md` gives them; on Arch Linux, under systemd, with nginx
  set up from the two files in `deploy/` and another web server in
  front of it ending TLS. All of them work, sign-in included. The
  latest was added to that machine with a coding agent that was new to
  the project doing the guiding, from the site's own copy of these
  steps. Step 1 of "Installing a site" and the server's start command
  were also rehearsed from a fresh clone of a site with no sign-in
  settings: the page was served. One of those sites has static files
  (three small pictures), served first by its own server and then by
  nginx (`docs/STATIC.md`). The commands for looking at a machine that
  is already set up, and for copying the Google lines from another
  site's settings, were each run once, for one site, by that site's
  builder (18 December 2026).
- **Not tried:** this note followed from top to bottom on a new
  machine; nginx ending TLS itself; Debian or Ubuntu; any web server
  but nginx.

Facts about the server were read in `server/wwwad_server/`.

The files in `deploy/` are examples. What a site needs of the machine
and of the web server is under "What a deployed site is" and "What the
web server in front must do"; anything that meets those will do.

## What a deployed site is

One process, `wwwad-server` from this repository, given two files:

- `place.json`: what the server is told about the place (its name, its
  bounds, how fast a visitor may go, where visitors may arrive).
- the site's page, one HTML file.

That process serves the page at `/`, the WebSocket at `/ws`, and, when
sign-in is set up, `/auth/google/login`, `/auth/google/callback` and
`/auth/signout`. Where the place has voice, a second WebSocket at
`/voice`; where it takes avatars, one at `/avatar` and the figures
themselves under `/avatar/` (`docs/AVATARS.md`). It keeps nothing on
disk, and listens on `127.0.0.1` unless told otherwise.

If `place.json` lists static files (pictures, models, sounds kept
beside the page), the process serves those too, each folder at the
address the list gives it, unless the setting `WWWAD_SERVE_STATIC=no`
tells it to leave them to the web server in front. `docs/STATIC.md` is
the note for all of that: what the server will and will not send, what
it is not good at, and how to check a deployed site's files.

It can listen on a Unix domain socket in place of a host and port:
`--socket /path/to/the.sock`. That is for a host that gives a site a
socket to bind to and puts its own web server in front. Everything
still comes through the one listener. Added on 15 December 2026 and
tried only on a developer's machine: the page was fetched over the
socket, and a test opens a WebSocket over one. What the web server in
front must do (below) holds whichever way it reaches the server.

Its settings (sign-in, the list of bots) come from the environment. For
a host that starts the server with a fixed command and gives no way to
set its environment, `--env-file /path/to/site.env` reads them from a
file of `NAME=value` lines as well; anything set in the environment
wins. Added on 15 December 2026.

In front of it goes a web server that ends TLS and passes everything
on. The page and the server that speaks to it come from the same
process, so they cannot get out of step.

```
browser ── https ──▶ web server (TLS, the site's name)
                         │ http to 127.0.0.1:<port>, Host header unchanged
                         ▼
                     wwwad-server --place place.json --page dist/index.html
```

Several sites can share a machine: one process and one port each, and
one name each at the web server. A site moves to another machine by
changing where the web server passes its name.

## What the web server in front must do

Every web server on the way, if there is more than one:

- **Pass the `Host` header unchanged** (in nginx:
  `proxy_set_header Host $host;`). The server refuses, with `403`, a
  WebSocket opened by a page whose address does not match the `Host` it
  was asked for. (A page served from somewhere else needs
  `--allow-origin https://that.address` on the server.)
- **Pass the WebSocket upgrade** for `/ws`, and for `/voice` and
  `/avatar` where the site has voice or takes avatars: HTTP 1.1, with
  the `Upgrade` and `Connection` headers. Core's own file for nginx
  passes it for every address.
- **Not time out a quiet connection too soon.** The server pings every 20
  seconds (the `websockets` library's default), so nginx's default of 60
  seconds may do; the example sets an hour to be safe.
- **Serve the site over `https`**, and redirect `http` to it. Google
  sends nobody back to a plain `http` address other than `localhost`.
- **Compress**, if it can. The server sends the page as it is, and a
  page is commonly a few hundred kilobytes of script.

It may also serve the site's static files itself, in place of the
server (`docs/STATIC.md`, "A web server in front: nginx"; tried on one
site).

`deploy/nginx.conf` does all of that but TLS: as it comes it listens on
plain `http`. That is enough where another web server in front of it
ends TLS, which is the arrangement it has been tried in. Where nginx is
the only web server it must end TLS itself: each site's file then needs
`listen 443 ssl;` and its certificate, which a tool such as certbot can
add, and `http` must be sent on to `https`. That has not been tried
here. The file holds no site: each site adds a file of its own, like
`deploy/nginx-site.conf`.

## What the site's repository must hold

These steps assume a site laid out as `gpjt/wwwad-site-template` is,
which is the one to start from.

- `package.json` with this repository as a git dependency pinned to a
  commit, so that `npm ci` puts the server and the client files in
  `node_modules/wwwad-core`. Under npm 12 that needs `allow-git=all` in
  the site's `.npmrc`.
- A build (`npm run build`) that joins core's client files and the
  site's own into `dist/index.html`.
- `place.json`.

None of that is required by the server: any way of getting this
repository's `server/` folder, a `place.json` and a page onto the
machine will do.

**Portals are links, and lead where they say.** A site writes the other
sites' real addresses in its source, as a page writes a link's; nothing
about the build or the machine changes where a portal leads.

## Setting up the machine, once

**This is done once for a machine, not once for a site.** If the
machine already runs a site built on this repository, all of it is
there: go to "Installing a site".

To see what such a machine has, before changing anything. These only
read, and what they print is ports, public addresses and the names of
files, with no key and nobody's address:

```
id wwwad
ls -l /opt/ /etc/nginx/wwwad/
grep -H -E 'listen|server_name|proxy_pass|location|alias' /etc/nginx/wwwad/*.conf
sudo sh -c 'ls -l /etc/wwwad/; grep -H -E "^(PORT|WWWAD_PUBLIC_URL|WWWAD_ALLOWED_EMAILS|WWWAD_BLOCKED_EMAILS|WWWAD_ALLOWED_BOTS|WWWAD_SERVE_STATIC)=" /etc/wwwad/*.env'
sudo nginx -T 2>/dev/null | grep -E '^\s*(include|listen)' | sort | uniq -c
```

What to read from it:

- **The ports that are taken**, and the names: a new site needs one of
  each to itself.
- **Whether the sites share a list of who may join in**
  (`WWWAD_ALLOWED_EMAILS` naming the same file in each), or of who
  may not (`WWWAD_BLOCKED_EMAILS`: such a site is open to anyone
  else). A new site given that file shares it too; given another, it
  has its own.
- **Who serves the static files.** A `location` with an `alias` in a
  site's nginx file, and `WWWAD_SERVE_STATIC=no` in its settings, say
  that nginx serves that site's. Who serves the new one's is the
  owner's decision, on this machine or any other, and whoever is
  helping them asks: it changes the settings file and the nginx file,
  so it is decided before either is written (`docs/STATIC.md` has
  both ways and what each is good for).
- **Who provides `https`.** If nginx listens on port 80 only, something
  in front of it does, and a new site's name must be added there too.

**`sudo` and a `*`.** Once the settings folder is closed to ordinary
users (step 2 of "Installing a site" closes it), a command such as
`sudo grep PORT /etc/wwwad/*.env` finds nothing. The shell fills in
the `*` before `sudo` runs, as the ordinary user, who cannot see into
the folder. Give the whole command to a shell that `sudo` runs, as the
fourth line above does: `sudo sh -c '...'`.

It needs `git`, Node 22 or later (only to fetch and build), `uv` (which
fetches Python and the server's one dependency) and a web server. On
Arch Linux, with nginx:

```
sudo pacman -S --needed git nginx nodejs npm uv
sudo systemctl enable --now nginx
```

A user for the servers to run as, and a folder for settings:

```
sudo useradd --system --create-home --home-dir /var/lib/wwwad --shell /usr/bin/nologin wwwad
sudo mkdir /etc/wwwad
```

The user needs a home folder that it can write to: `npm` and `uv` keep
what they have fetched there, and `uv` may put a Python of its own
there, which the server then runs from. So the home must not be under
`/home`: the example service sets `ProtectHome=true`, which hides
`/home` from the server. (The `useradd` line has not been run as
written. Sites have been installed and run under a user whose home is
`/var/lib/wwwad`, made another way.)

nginx, with a folder for the sites' files. `deploy/nginx.conf` is the
whole configuration: **it replaces the one the package installed, so
use it only on an nginx that serves nothing else.** (On Debian and
Ubuntu change its `user` line, as the file says.) It can be fetched by
itself. The first line keeps the configuration that was there, and
does nothing if a copy has been kept already:

```
[ -e /etc/nginx/nginx.conf.orig ] || sudo cp /etc/nginx/nginx.conf /etc/nginx/nginx.conf.orig
sudo curl -fsS -o /etc/nginx/nginx.conf https://raw.githubusercontent.com/gpjt/wwwad-core/main/deploy/nginx.conf
sudo mkdir -p /etc/nginx/wwwad
sudo nginx -t && sudo systemctl reload nginx
```

Until a site is added, nginx answers nothing.

If the machine's nginx already serves other things, leave its
configuration as it is. Give each site a `server` block of its own
there, like `deploy/nginx-site.conf`, and see that requests reach the
site as "What the web server in front must do" says: the settings that
do it are the `map` and the `proxy_` lines in `deploy/nginx.conf`. This
has not been tried here.

## Installing a site

The examples are for a site called `example`, in a repository
`github.com/you/example`, served at `https://example.org` on port 8765.
Each site on a machine needs a port of its own, and it need not be the
one the site uses on its builder's machine (`npm run serve`). To see
that a port is free:

```
ss -ltn | grep -w 8765 || echo "port 8765 is free"
```

1. **The code, the page and the server.**

   ```
   sudo git clone https://github.com/you/example.git /opt/example
   sudo chown -R wwwad:wwwad /opt/example
   ```

   Then as `wwwad`:

   ```
   sudo -u wwwad -H bash
   cd /opt/example
   npm ci --omit=dev
   uv sync --project node_modules/wwwad-core/server --no-dev
   npm run build
   exit
   ```

   `uv sync` makes `node_modules/wwwad-core/server/.venv`, with the
   `wwwad-server` command in it.

2. **Settings.** Make `/etc/wwwad/example.env`:

   ```
   PORT=8765
   WWWAD_PUBLIC_URL=https://example.org
   WWWAD_GOOGLE_CLIENT_ID=...
   WWWAD_GOOGLE_CLIENT_SECRET=...
   WWWAD_SESSION_SECRET=...
   WWWAD_ALLOWED_EMAILS=/etc/wwwad/allowed.txt
   ```

   No trailing slash on the address. The four lines after it are
   sign-in: where the keys come from, how to make a session secret and
   what goes in `allowed.txt` are in `docs/SIGN-IN-SETUP.md`. Leave all
   four out and the site runs with every visitor a watcher; give only
   some and the server refuses to start, and says which are missing.
   That last line makes it a site for the friends listed in the file.
   For one open to anyone with a Google account, write
   `WWWAD_BLOCKED_EMAILS=/etc/wwwad/blocked.txt` in its place, naming a
   file of the addresses kept out, which may be empty and must exist
   (`docs/SIGN-IN-SETUP.md`, "The site's list of emails", which also
   says how to keep someone out).
   Never put this file in a repository. One more line,
   `WWWAD_ALLOWED_BOTS=<a file>`, lets the bots listed in that file join
   in: `docs/BOTS.md`. Another, `WWWAD_SERVE_STATIC=no`, is for a site
   whose static files the web server serves: `docs/STATIC.md`.

   ```
   sudo chown -R root:wwwad /etc/wwwad
   sudo chmod 750 /etc/wwwad
   sudo sh -c 'chmod 640 /etc/wwwad/*'
   ```

   (The last line is given to a shell that `sudo` runs because the
   line before it closes the folder: see "`sudo` and a `*`" above.
   Until 18 December 2026 it was `sudo chmod 640 /etc/wwwad/*`, which
   fails on a folder that is already closed.)

   **A second site that uses the same Google client** (one client for
   all of an owner's sites is what `docs/SIGN-IN-SETUP.md` recommends)
   need not have the keys typed again. Its two lines can be copied
   from the first site's settings without being shown, here from a
   site called `first` into the one being made:

   ```
   sudo grep -E '^WWWAD_GOOGLE_CLIENT_(ID|SECRET)=' /etc/wwwad/first.env | sudo tee -a /etc/wwwad/example.env > /dev/null
   ```

   The session secret is not copied: each site has its own. To see
   which settings a file has, by name and with no value:

   ```
   sudo cut -d= -f1 /etc/wwwad/example.env
   ```

3. **The service.** `deploy/site.service` here is written for a site
   called `example` in `/opt/example`. For that site:

   ```
   sudo cp /opt/example/node_modules/wwwad-core/deploy/site.service /etc/systemd/system/example.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now example
   ```

   Give the server a few seconds, then read its log. `systemctl` comes
   back as soon as the server has been started, before it has written
   anything: read in the same breath, the log stops at "Started".

   ```
   sudo journalctl -u example -n 20 --no-pager
   ```

   For a site of another name, change the name throughout the file
   first; the top of the file gives the command. (A site made from the
   template keeps its own in `deploy/`.) The log should say
   `listening on http://127.0.0.1:8765/`, and should not carry the
   warning that no sign-in is set up, unless none is. `journalctl` needs
   `sudo`: the service's records are not shown to other users. A site
   with static files gets a line for each folder, saying where it is
   served from, or that it is left to the web server. A folder outside
   the site's own must be one the service can read: the example's
   `ProtectHome=true` hides everything under `/home` from it.

4. **The web server.** Give it the site's name, passed to the port, as
   under "What the web server in front must do". With nginx set up as
   above, that is one file, like `deploy/nginx-site.conf` here with the
   site's name and port. A site should keep its own in its repository
   (the template keeps it as `deploy/nginx.conf`):

   ```
   sudo cp /opt/example/deploy/nginx.conf /etc/nginx/wwwad/example.conf
   sudo nginx -t && sudo systemctl reload nginx
   ```

5. **Google**, if there is sign-in: the client's redirect addresses must
   include exactly

   ```
   https://example.org/auth/google/callback
   ```

## Checking it

From anywhere:

```
curl -s -o /dev/null -D - https://example.org/ | head -5          # 200, text/html
curl -s -o /dev/null -D - -H 'Accept-Encoding: gzip' https://example.org/ | grep -i content-encoding     # gzip
curl -s -o /dev/null -D - https://example.org/auth/google/login | grep -i '^location'    # accounts.google.com, with redirect_uri=https%3A%2F%2Fexample.org...
```

(These make ordinary GET requests and print the headers. `curl -I` asks
with HEAD, which the server does not answer.)

A site with static files: on a machine that has the site's files, in
the site's folder (this compares what the site sends with the files
there, and says who sent them; `docs/STATIC.md`, "Checking"):

```
node node_modules/wwwad-core/scripts/static.cjs check https://example.org
```

The last one matters: if `redirect_uri` there starts `http%3A` or names
`127.0.0.1`, `WWWAD_PUBLIC_URL` is not reaching the server.

Then in a browser:

1. The page loads and you are a watcher, with "Sign in with Google"
   offered. If that button is missing, either the server has no
   sign-in settings (its log says "no sign-in is set up" as it starts)
   or the WebSocket is not getting through: look for `403` in the
   browser's network panel (the `Host` header is being changed on the
   way) or a failed upgrade.
2. Sign in, join in, and see yourself from a second browser, signed
   in and joined in there too. A browser that has not signed in is a
   watcher, and a watcher is not shown people as they are: each has a
   number for a name and a colour picked at random, so the colour you
   chose will look wrong from there, and is meant to.
3. Stay still for two minutes and check that you are still there in the
   second browser: that is the proxy timeouts.
4. Go through each portal. Its label should name the real host, and you
   should arrive at the other site.
5. On a phone: sign in, and check the chat box sits above the keyboard.

## Updating

As `wwwad`, in `/opt/example`:

```
git pull
npm ci --omit=dev
uv sync --project node_modules/wwwad-core/server --no-dev
npm run build
```

then:

```
sudo systemctl restart example
```

`npm ci` empties `node_modules` and fills it again, which takes the
server's `.venv` with it; that is why `uv sync` is run every time, and
why the service is restarted afterwards. **Never `npm ci` without the
two that follow it.** A site left with no `.venv` runs on from what
its server has in memory, looks well, and cannot start again after a
restart, a crash or a reboot: three sites were left so around 1
January 2027, by updates that moved a pin and were taken for changes
to the page alone. To see that the program is there before
restarting:

```
ls -l node_modules/wwwad-core/server/.venv/bin/wwwad-server
```

When only the site's own page
has changed (`package.json` and `place.json` untouched), `git pull` and
the build are enough, with no restart, **and with no `npm ci`**: the
server reads the page from disk for each request. The same goes for
static files, which are read as they are asked for. The list of them
in `place.json` is read when the server starts. Which update it is
goes by those two files and nothing else: a pin moved for a test tool
alone has still moved. The site template's build refuses when
`node_modules` does not hold the commits `package.json` names, and
says so when the server has no `.venv`.

A restart drops every connection. Pages reconnect by themselves within a
few seconds and denizens rejoin without being asked, but everyone sees
everyone else vanish and come back.

Adding or removing a friend is an edit to the file of allowed emails,
with no restart. So is keeping someone out of a site that is open to
everyone, in its file of blocked emails, though it takes a restart
to put out someone who is there at the time.

## Not done

- **No limit on connections from one address.** The server does not read
  `X-Forwarded-For`, so behind a web server it sees every visitor as
  `127.0.0.1`. nginx's `limit_conn` in front is the simple stopgap.
- **A reply has ten seconds to leave the server**, the page as much as
  any static file, and is in memory whole while it is sent
  (`docs/STATIC.md`, "What the server is not good at"). A page of a few
  hundred kilobytes has not been seen to fall foul of it. nginx as
  set up by `deploy/nginx.conf` takes each reply whole and feeds the
  visitor itself, so a slow visitor should not run into it. Until 17
  December 2026 that file had nginx pass a reply on only as fast as
  the visitor took it; a machine set up from it then still does
  (`docs/STATIC.md`, "What the server is not good at", says what to
  change). Not measured either way: a big file and a slow visitor.
- **The page is no longer sent whole on every visit** (since 17
  December 2026): it carries an `ETag`, and a returning browser that
  asks with it gets a 304 and uses its copy. Tried against the server
  itself, and through nginx, which compresses the page on the way and
  passes the label on: asked again with it, a deployed site answered
  304.
- **No monitoring** beyond `systemctl status` and the journal.
- **Nothing backs anything up, and nothing needs to be**: the server
  keeps no state on disk. The settings file and the list of allowed
  emails are the only things on the machine that are not in a
  repository.
