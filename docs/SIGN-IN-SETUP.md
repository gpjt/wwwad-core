# Setting up Google sign-in

What the owner of a site has to do at Google before visitors can sign
in, and what to do with the keys that come out of it. Nothing here costs
money or needs a billing account.

A site needs none of this to run. Without it every visitor is a watcher:
they can look round and see others, and cannot be seen or speak. Sign-in
is what lets people join in under a name: those on a site's list, or,
on a site its owner has opened, anyone who is not on its list of
those kept out. Why it works this way is decision 21 in the design
note of `gpjt/world-wide-wad`.

**Google is the only way to sign in that is supported for now.** That is
a starting point, chosen to get sites up and running, and not a view
that every site should use it: how a site's visitors sign in ought to be
its owner's choice. If you want something else, please say so on the
issue that tracks this, https://github.com/gpjt/wwwad-core/issues/1,
with a thumbs-up or a comment about what you need. That is what will
tell us when to do it.

Status, as of 17 December 2026. What has been tried, all of it with the
real Google:

- **Part 1**, in desktop Chrome with one ordinary and one Incognito
  window: both began as watchers; each signed in and joined under a
  name of its own; the other window saw a nameless denizen become a
  named one; on going through a portal to a second site each arrived a
  watcher, signed in there, and behaved the same; signing out worked;
  and an account not on the list came back a watcher and was told so.
  Also a site on another port, with its redirect address added to the
  same client.
- **Part 2**: one client serving several sites, each added as one more
  redirect address; people other than the client's owner signing in
  and joining in; signing in from a desktop and from an Android phone.

- **An app left in "Testing"** (22 December 2026): an account that was
  not among the project's test users, and had no part in the Google
  Cloud project, signed in at Google and came back to the site
  refused by the site's own list.
  So Google's list of test users keeps nobody out of an app that asks
  only for what this one asks; "Who can sign in at Google", below, has
  what Google says about it.

- **A site open to everyone** (a list of those kept out, 30 December
  2026): three deployed sites were opened that day, the app still in
  "Testing". An account that was on no list, the same one as on the
  22nd, signed in and joined in; an address put in the list was
  turned away and told so; and the log gave the address behind a
  name, by the command in "Keeping someone out of an open site".

Not known to have been tried: a client for each site; an app that has
been published ("In production"); more than a handful of different
people signing in to an open site, which is what would show whether
Google limits their number. **Nobody but
the people who wrote this guide has yet followed it from the start.**

What it rests on: the rules for clients and redirect addresses were
checked on 9 December 2026 against Google's help page "Manage OAuth
Clients" (https://support.google.com/cloud/answer/15549257). The names
of the console's pages and buttons, and what the consent screen shows
for an app that has not been verified, are from memory: expect small
differences. What "Testing" and "In production" mean was checked on 22
December 2026 against Google's help page "Manage App Audience"
(https://support.google.com/cloud/answer/15549945). The server's side
was read in `server/wwwad_server/auth.py` and `app.py`.

The examples use `example.org` for a deployed site and port 8765 for
development. `<yours>` is a name of your choosing. **Use your own
site's port wherever 8765 appears**: it is the one in the `serve` line
of the site's `package.json`, and the one `npm run serve` prints.

## What you will end up with

| | Development | Deployed sites |
|---|---|---|
| Google Cloud project | `<yours>-dev` | `<yours>` |
| Who can sign in at Google | anyone with a Google account (see below) | the same |
| OAuth client | one, for `localhost` | one, for all your sites, or one each |
| Keys | a client ID and a client secret | another client ID and secret |
| Ours, not Google's | a session secret, a list of emails (those let in, or those kept out) | the same, for each site |

Two projects, because Google's own advice is a separate project for
production, and because the name people see on Google's screen is the
project's. The sign-in code is the same in both; only the keys differ.

## Who can sign in at Google

**The site's own list of emails is the only gate.** A new project
is in "Testing", with a list of "test users", and it is natural to
think that list keeps everyone else out. For this sign-in it does not.
Google's page says that an app asking only for a name, an email
address and a profile (the three scopes below) is an exception: its
users "do not need to be in the trusted user list", see no warning,
and are not signed out after seven days. That was seen to be so on 22
December 2026. An app that asked for anything more would be held to
its test users.

So there are not two lists to keep, and a friend needs only to be in
the site's own file. And a site that is open to everyone ("The site's
list of emails", below) is open to everyone with a Google account,
with nothing to do at Google: by its pages, the limit of 100 users
that it puts on some unverified projects is for those that ask for
sensitive or restricted scopes, which these three are not. That is
Google's wording, read on 30 December 2026, and not something tried
here with a hundred people.

## The redirect address

After someone signs in, Google sends their browser back to an address on
the site's server. Google compares it, character for character, with the
ones registered for the client. It is:

```
<the site's address>/auth/google/callback
```

One client can have many redirect addresses, so one client can serve
several sites. Each site still keeps its own account of who has signed
in: signing in at one does not sign anyone in at another.

## Part 1: development

1. **Make the project.** Go to https://console.cloud.google.com/, open the
   project chooser at the top, choose "New project", and name it
   `<yours>-dev`. No organisation and no billing account are needed. Make
   sure it is the selected project for everything that follows.

2. **Register the app.** In the menu, go to "APIs & Services", then "OAuth
   consent screen" (the pages are headed "Google Auth Platform"). Press
   "Get started" and fill in:
   - App name: one that says it is for development, such as
     `<yours> (dev)`. People see this on Google's screen.
   - User support email: your own.
   - Audience: **External**.
   - Contact email: your own.
   - Agree to the data policy, and create.

3. **Say what the site asks for.** On the "Data access" page, add the scopes
   `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`.
   None of them is "sensitive", so Google asks for no review.

4. **Leave it in "Testing".** On the "Audience" page the publishing
   status should say "Testing". You may add yourself under "Test
   users", and it does no harm, but with only these three scopes
   Google does not hold sign-in to that list ("Who can sign in at
   Google", above).

5. **Make the client.** On the "Clients" page, press "Create client":
   - Application type: **Web application**.
   - Name: `<yours> dev`.
   - Authorised JavaScript origins: leave empty. The page does not use
     Google's script.
   - Authorised redirect URIs: two for each port you serve a site on.
     The server prints `127.0.0.1`, and a browser treats `localhost` and
     `127.0.0.1` as different sites, so both are listed.

     ```
     http://localhost:8765/auth/google/callback
     http://127.0.0.1:8765/auth/google/callback
     ```

     Working on several sites at once means a port each, and two lines
     more for each port. Plain `http` is allowed for these and for
     nothing else. An address on your home network such as
     `http://192.168.1.20:8765` is refused, which is why a phone cannot
     sign in against a development server.

6. **Save the secret at once.** When the client is created Google shows
   its client ID and client secret. **The secret is shown this one time
   only.** Copy both, or download the JSON file, before closing the box. If
   it is lost, add a new secret to the client and delete the old one.

7. **Wait if it does not work straight away.** Google says changes to a
   client can take from five minutes to a few hours to apply.

8. **Give the keys to your development server.** Part 2 is for a
   deployed site and can wait until there is one. Carry on below at
   "What to do with the keys", then "The site's list of emails" and
   "Checking it works". Until that is done the site has no sign-in, and
   its page shows no sign-in button.

## Part 2: a deployed site

Do this when the site has its address. The examples assume
`https://example.org`; use the real one, exactly.

1. **Make a second project**, `<yours>`, as in Part 1.

2. **Register the app** as before, with the name people should see.
   Your friends will see this name and your support email on Google's
   screen when they sign in.

3. **Scopes**: the same three.

4. **Publishing is optional, and nothing here needs it.** Left in
   "Testing", anyone with a Google account can already get as far as
   the site's server, and the site's own list of emails decides
   who becomes a denizen ("Who can sign in at Google", above). The
   "Publish app" button on the "Audience" page makes the status "In
   production". Nobody has tried that for this guide. What Google's
   pages say of it, for an app with only these three scopes:
   - No review is required, unless you want the app's name and logo
     shown. Until its branding is verified, Google shows the site's
     domain in their place.
   - Verifying the branding needs proof that you own the domain
     (through Google Search Console), a public home page that is more
     than a sign-in page, and a privacy policy page on that domain.
   - Google limits some unverified apps to 100 users in all, for the
     life of the project. Its pages say this of apps that ask for
     more than these scopes, and do not say either way for one that
     does not.
   - They do not say whether an app can be put back to "Testing".

5. **Make the client**: type Web application, name `<yours> sites`, no
   JavaScript origins, and one redirect URI for each site:

   ```
   https://example.org/auth/google/callback
   ```

   It must be `https`, and match what the browser's address bar shows:
   no wildcard such as `*.example.org`, no trailing slash, no port. One
   client for all your sites is the simple choice, and a site added
   later is one more line here. A client for each site is also
   possible, and would mean a leaked secret exposes one site only.

6. **Save the secret at once**, as before.

## What to do with the keys

Never put a client secret or a session secret in the repo, in a page, or in
a conversation with Claude. The client ID is not secret (it appears in the
address bar during sign-in), but it is simplest to keep it with the rest.

Each server process reads these from its environment:

| Variable | What it is |
|---|---|
| `WWWAD_GOOGLE_CLIENT_ID` | the client ID, ending `.apps.googleusercontent.com` |
| `WWWAD_GOOGLE_CLIENT_SECRET` | the client secret |
| `WWWAD_SESSION_SECRET` | a random key of your own, at least 32 characters, which signs the cookie that says "this browser signed in" |
| `WWWAD_ALLOWED_EMAILS` | the path of a file of the addresses that may join in, and nobody else: a site for friends |
| `WWWAD_BLOCKED_EMAILS` | or, in its place, the path of a file of the addresses that may not: a site open to anyone else with a Google account |
| `WWWAD_PUBLIC_URL` | deployed sites only: the site's own address, such as `https://example.org` |

The first three and one of the two lists, or none of them. With none,
the site runs and every visitor is a watcher. With only some, the
server refuses to start and says which are missing. It refuses with
both lists too, and with neither: whether a site is open to strangers
is something its owner says, in one line, and never what happens when
a line is forgotten.

`WWWAD_PUBLIC_URL` is how a server behind nginx knows its public address,
to tell Google where to send people back, and that its cookies must be
marked for `https` only. Without it the server uses the address the browser
asked for, as plain `http`, which is right for development and wrong for a
deployed site.

(The server also reads `WWWAD_GOOGLE_AUTH_URL` and
`WWWAD_GOOGLE_TOKEN_URL`. They exist so that this repository's tests can
point it at a stand-in for Google. Leave them unset.)

Make a session secret with:

```
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Use a different one for each site and for development. Changing it signs
everybody out of that site, and does no other harm.

Where to keep them:

- **Development**: a file outside the repo, for example
  `~/.config/wwwad/dev.env`, readable only by you (`chmod 600`), holding
  `NAME=value` lines. `scripts/serve.cjs` here, which a site's
  `npm run serve` calls, reads that file if it exists (or the one named
  by `WWWAD_ENV_FILE`). Several sites on one machine can share it, one
  session secret and all: each site's cookie is named after its place
  and says which place it is for.
- **Deployed**: one file for each site, for example
  `/etc/wwwad/example.env`, owned by root and readable only by the user
  the server runs as. If systemd runs the server, name it with
  `EnvironmentFile=`. `docs/DEPLOY.md` has the whole of it.

## The site's list of emails

A site has one list, and its owner chooses which kind (since 30
December 2026; until then there was only the first). Either way it is
a plain text file, outside the repo, and anyone at all may watch: the
list is about who may join in.

**A site for friends**: `WWWAD_ALLOWED_EMAILS` names a file of those
who may join in, and nobody else may.

```
# Friends who may join in here. One address to a line.
ada@example.com
grace@example.com
```

**A site open to everyone**: `WWWAD_BLOCKED_EMAILS` names a file of
those who may not, and anyone else with a Google account may. It may
be empty, and must exist.

```
# Kept out of here. One address to a line.
mallory@example.com
```

For both:

- An address is written **exactly as Google has it**, dots included.
  The server lower-cases both sides and compares, and does nothing
  else.
- Blank lines and lines starting with `#` are ignored.
- The server reads the file again when it changes, so adding or removing
  someone needs no restart.
- Several sites can use the same file, or each its own.
- **If the file cannot be read, nobody can join in**, with either
  kind, and the server's log says so. A list of people kept out that
  has gone missing does not let them back.

### Keeping someone out of an open site

What a stranger can do once in is what a friend can: be seen, chat,
speak where the site has voice, and send a figure of their own to be
checked where it takes them. There is nothing else to moderate with:
the list is all of it.

1. **Find their address.** The server's log has a line for each
   arrival, with the name the person chose and the address of the
   account behind it:

   ```
   sudo journalctl -u example --since "2 hours ago" --no-pager | grep arrived
   ```

   (where systemd runs the server as `example`; elsewhere, wherever the
   server's output goes). The line reads `example: Mallory,
   mallory@example.com, (id 7) arrived`. **What that prints is other
   people's addresses**: read it, and do not paste it anywhere.
2. **Add the address to the file**, on a line of its own. From their
   next connection on they are a watcher, and are told that their
   account may not join in.
3. **To put them out at once, restart the server.** Someone added
   while they are here stays until their connection ends. A restart
   ends everyone's; pages come back by themselves within a few seconds,
   and theirs comes back watching.

**It is a low fence.** Someone kept out can make another Google
account and come back under it. It stops the idle and the lazy, which
is most of what there is.

## Checking it works

In development, in the site's folder:

1. Put the dev keys, a session secret and the path of an allowed-emails
   file holding your own address in `~/.config/wwwad/dev.env`. (These
   steps are for a list of those let in. With a list of those kept
   out, step 5 is the other way about: put an address in the file and
   that account is the one refused.)
2. Start the site:

   ```
   npm run serve
   ```

   It should print "sign-in settings read from ...", and not the warning
   that no sign-in is set up.
3. Open the address it prints, such as http://127.0.0.1:8765/. You are a
   watcher, and the page offers "Sign in with Google". (If the server
   is on another machine, see below.)
4. Press it and sign in with an account that is in the file.
   You should come back to the site where you were, with the panel
   asking for a name (your first name offered) and a colour. Press
   "Join in".
5. Try an account that is not in the file. It should come back still a
   watcher, with a line saying that the account may not join in here.
   The server's log names the address Google reported.
6. Reload. You should be a denizen at once, without being asked, under
   the same name and colour.
7. Press "You", beside Chat, then "Sign out". You should be a watcher
   again, in the same spot.
8. With a second site running on another port, go to it. You are a
   watcher there until you sign in there too.

Staying signed in lasts 30 days on each site. The checks for a deployed
site are in `docs/DEPLOY.md`.

**If the development server is on another machine** than your browser
(a virtual machine, a server you work on from afar), its address on
the network will not do: Google sends people back only to an address
registered for the client, and takes no address of that kind. Forward
the port, so that your browser reaches the server as `localhost`:

```
ssh -L 8765:127.0.0.1:8765 <the other machine>
```

and open http://localhost:8765/ while that is connected. The settings
file belongs on the machine the server runs on. (This is how `ssh`
forwarding ordinarily works; it has not been tried for this guide.)

To look round without signing in, from a phone on the same network
say, no forwarding is needed. Start the server so that other machines
can reach it, and open the machine's own address:

```
npm run serve -- --host 0.0.0.0
```

## If something goes wrong

- **There is no "Sign in with Google" button at all**: the server has
  no sign-in settings, so its pages have nothing to offer. Nothing on
  the page says so. The server does, as it starts: "no sign-in is set
  up". In development, `npm run serve` also says which file it looked
  in. That file has to be on the machine the server runs on, and the
  server has to be started again after it is written. (A passing test
  is no evidence either way: the tests start a server of their own,
  with a stand-in for Google.)
- **"Error 400: redirect_uri_mismatch"**: the address the server sent does
  not match one registered for the client. Compare them character by
  character: `http` or `https`, `localhost` or `127.0.0.1`, the port, the
  path, a trailing slash. Then wait a few minutes after any change.
- **"Access blocked: this app has not completed the Google verification
  process"** or **"Error 403: access_denied"**: by Google's account,
  this is what someone who is not a test user gets from an app in
  "Testing" that asks for more than the three scopes above. Check the
  "Data access" page for a scope that should not be there. (Not seen
  while writing this guide.)
- **Signed in at Google, but still a watcher**: the address is not in the
  allowed file as Google reports it. The server's log will say which
  address it was given.
