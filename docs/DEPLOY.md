# Deploying the three sites

> **Written for the first three sites.** This guide came here on 10
> December 2026 from the `world-wide-wad` repository, where Giles's three
> sites (the street, the palace and the moor) are built, and it still
> describes them: `npm run serve`, `scenes/`, `/opt/wwwad` and the
> `gpjt.dev` addresses are that repository's and those sites'. "Decision
> 21" and the like refer to its `docs/DESIGN.md`. Someone setting up a
> site of their own follows the same steps with their own names and
> addresses. It was to be rewritten for any site once a site built on this
> repository had been deployed. Two now have been: Nerathis (12 December
> 2026) and Hainmoor (reported 13 December 2026, since when the moor is no
> longer in `world-wide-wad` and no `wwwad@hainmoor` runs). Until the
> rewrite, the `docs/DEPLOY.md` of either of those repositories is the
> closer model for a site built on this one.

How the street, the palace and the moor are put on the internet as
`amagasa.gpjt.dev`, `palazzo.gpjt.dev` and
`hainmoor.gpjt.dev`.

Status: **carried out by Giles on 10 December 2026**, on an Arch VM, by
following this document; he reports that it went smoothly and that the
sites are up. Which of the checks under "Checking it" he ran is not
recorded here, and nothing has been measured. The same day the first
person other than Giles, a friend, signed in and joined, and Giles showed
him round.

## The shape of it

```
browser ── https ──▶ front nginx (the Proxmox host: TLS, Let's Encrypt)
                         │ http, Host header unchanged
                         ▼
                     nginx on the VM (port 80: gzip, one server block a site)
                         │ http to 127.0.0.1
          ┌──────────────┼──────────────┐
          ▼              ▼              ▼
     wwwad@amagasa  wwwad@palazzo  wwwad@hainmoor
       port 8765      port 8766      port 8767
```

- One VM runs all three sites. Each is its own process with its own
  settings, so moving one to a machine of its own later is a change to
  nginx and nothing else.
- Each server process serves its page as well as its WebSocket and its
  sign-in addresses. A site is one HTML file, and nginx gains little by
  serving it; this way the page and the server that speaks to it cannot
  get out of step.
- The servers listen on `127.0.0.1` only. The VM's nginx is the way in.

## What each nginx must do

Both the front one and the VM's:

- **Pass the `Host` header unchanged** (`proxy_set_header Host $host;`). A
  server refuses a WebSocket opened by a page whose address does not match
  the `Host` it was asked for.
- **Pass the WebSocket upgrade** for `/ws`: HTTP 1.1, with the `Upgrade`
  and `Connection` headers.
- **Not time out a quiet connection too soon.** The server pings every 20
  seconds (the `websockets` library's default), so the default 60 seconds
  may do; the VM's configuration sets an hour to be safe.

The front nginx also redirects `http` to `https`. The VM's is in
`deploy/nginx.conf`.

## Setting up the VM, once

The VM runs Arch Linux. It needs `git`, `nginx`, Node 22 or later (only
to build the pages) and `uv`:

```
sudo pacman -S --needed git nginx nodejs npm uv
sudo systemctl enable --now nginx
```

(On another distribution the steps are the same, apart from the package
names and the `user` line at the top of `deploy/nginx.conf`.)

1. **A user and the code.**

   ```
   sudo useradd --system --home /opt/wwwad --shell /usr/bin/nologin wwwad
   sudo git clone https://github.com/gpjt/world-wide-wad.git /opt/wwwad
   sudo chown -R wwwad:wwwad /opt/wwwad
   ```

   (If the repo is private, that address will ask for a login: use a
   deploy key, or copy the code over another way.)

2. **Build the pages for deployment, and install the server.** Run these as
   `wwwad` (`sudo -u wwwad -H bash`, then `cd /opt/wwwad`):

   ```
   WWWAD_SITES=deploy/sites.json npm run build
   uv sync --project server --no-dev
   ```

   `WWWAD_SITES=deploy/sites.json` is what makes the portals lead to the
   real addresses. Without it they lead to ports 8765 to 8767 of whatever
   host the page came from, which is right only on a developer's machine.
   `uv sync` makes `server/.venv`, with the `wwwad-server` command in it.

3. **Settings, one file a site.** Make `/etc/wwwad/`, and in it
   `amagasa.env`, `palazzo.env` and `hainmoor.env`, named after the
   folders in `scenes/` as the addresses are. For the street:

   ```
   PORT=8765
   WWWAD_PUBLIC_URL=https://amagasa.gpjt.dev
   WWWAD_GOOGLE_CLIENT_ID=...
   WWWAD_GOOGLE_CLIENT_SECRET=...
   WWWAD_SESSION_SECRET=...
   WWWAD_ALLOWED_EMAILS=/etc/wwwad/allowed.txt
   ```

   The palace is the same with `PORT=8766` and
   `https://palazzo.gpjt.dev`; the moor with `PORT=8767` and
   `https://hainmoor.gpjt.dev`. No trailing slash on the address.
   The Google keys are the deployed sites' client from Part 2 of
   `docs/SIGN-IN-SETUP.md`, the same in all three files. Give each site a
   session secret of its own. One `allowed.txt` can serve all three.

   ```
   sudo chown -R root:wwwad /etc/wwwad
   sudo chmod 750 /etc/wwwad
   sudo chmod 640 /etc/wwwad/*
   ```

4. **The services.**

   ```
   sudo cp /opt/wwwad/deploy/wwwad@.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now wwwad@amagasa wwwad@palazzo wwwad@hainmoor
   systemctl status 'wwwad@*'
   sudo journalctl -u wwwad@amagasa -n 20
   ```

   Each log should say `listening on http://127.0.0.1:876x/` and should
   not carry the warning that no sign-in is set up.

5. **nginx on the VM.**

   ```
   sudo cp /etc/nginx/nginx.conf /etc/nginx/nginx.conf.orig
   sudo cp /opt/wwwad/deploy/nginx.conf /etc/nginx/nginx.conf
   sudo nginx -t && sudo systemctl reload nginx
   ```

   `deploy/nginx.conf` is the whole configuration in one file: it
   replaces the one the package installed and includes nothing else.

6. **The front nginx**: three sites, each passing everything to the VM's
   port 80 with the `Host` header and the WebSocket upgrade, as above.

7. **Google.** The deployed client's redirect addresses must be exactly
   these (Part 2 of `docs/SIGN-IN-SETUP.md`):

   ```
   https://amagasa.gpjt.dev/auth/google/callback
   https://palazzo.gpjt.dev/auth/google/callback
   https://hainmoor.gpjt.dev/auth/google/callback
   ```

## Checking it

From anywhere:

```
curl -s -o /dev/null -D - https://amagasa.gpjt.dev/ | head -5          # 200, text/html
curl -s -o /dev/null -D - -H 'Accept-Encoding: gzip' https://amagasa.gpjt.dev/ | grep -i content-encoding     # gzip
curl -s -o /dev/null -D - https://amagasa.gpjt.dev/auth/google/login | grep -i '^location'    # accounts.google.com, with redirect_uri=https%3A%2F%2Famagasa...
```

(These make ordinary GET requests and print the headers. `curl -I` asks
with HEAD, which the server does not answer.)

The last one matters: if `redirect_uri` there starts `http%3A` or names
`127.0.0.1`, `WWWAD_PUBLIC_URL` is not reaching that server.

Then in a browser, for each site:

1. The page loads and you are walking, a watcher, with "Sign in with
   Google" at the bottom left. If that button is missing, the WebSocket is
   not getting through: look for `403` in the browser's network panel (the
   `Host` header is being changed on the way) or a failed upgrade.
2. Sign in, join in, and see yourself from a second browser.
3. Stand still for two minutes and check that you are still there in the
   second browser: that is the proxy timeouts.
4. Walk through each portal. The label should name the real host, and you
   should arrive at the other site.
5. On a phone: sign in, and check the chat box sits above the keyboard.

## Updating

As `wwwad`, in `/opt/wwwad`:

```
git pull
WWWAD_SITES=deploy/sites.json npm run build
uv sync --project server --no-dev
```

then `sudo systemctl restart 'wwwad@*'`.

A page change needs only the build: the server reads the page from disk
for each request. A restart drops every connection. Pages reconnect by
themselves within a few seconds and denizens rejoin without being asked,
but everyone sees everyone else vanish and come back.

Adding or removing a friend is an edit to `/etc/wwwad/allowed.txt`, with no
restart.

## Not done yet

- **No limit on connections from one address.** The servers do not read
  `X-Forwarded-For`, so they see every visitor as `127.0.0.1`. nginx's
  `limit_conn` on the front proxy is the simple stopgap.
- **The page is sent whole on every visit.** It is marked `no-cache` and
  has no `ETag`, so a returning browser downloads it again (compressed).
- **No monitoring** beyond `systemctl status` and the journal.
- **Nothing backs anything up, and nothing needs to be**: the servers keep
  no state on disk. The settings files and `allowed.txt` are the only
  things on the VM that are not in the repo.
