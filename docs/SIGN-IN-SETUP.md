# Setting up Google sign-in

> **Written for the first three sites.** This guide came here on 10
> December 2026 from the `world-wide-wad` repository, where Giles's three
> sites (the street, the palace and the moor) are built, and it still
> describes them: `npm run serve`, `scenes/`, `/opt/wwwad` and the
> `gpjt.dev` addresses are that repository's and those sites'. "Decision
> 21" and the like refer to its `docs/DESIGN.md`. Someone setting up a
> site of their own follows the same steps with their own names and
> addresses. It will be rewritten for any site once a site built on this
> repository has been deployed.

What Giles has to do at Google before sign-in (decision 21 in
`docs/DESIGN.md`) can be tried, and what to do with the keys that come out
of it. Nothing here costs money or needs a billing account.

Status: the sign-in code is built (9 December 2026) and tested against a
stand-in for Google that the tests run. Giles tried it with the real Google on a development server on 9 December
2026, in desktop Chrome with one ordinary and one Incognito window: both
began as watchers; each signed in and joined under a name of its own; the
other window saw a nameless denizen become a named one; and on walking
through the street's portal to Hainmoor each arrived a watcher, signed in
there, and behaved the same. Signing out worked too, and an account that
is not on the list came back a watcher and was told so. Not yet tried
with the real Google: a phone, and a deployed site.

What it rests on: the rules for clients and redirect addresses were checked
that day against Google's help page "Manage OAuth Clients"
(https://support.google.com/cloud/answer/15549257). The names of the
console's pages and buttons, and what the consent screen shows for an app
that has not been verified, are from memory: expect small differences.

## What you will end up with

| | Development | Deployed sites |
|---|---|---|
| Google Cloud project | `wwwad-dev` | `wwwad` |
| Who can sign in at Google | only the test users you list | anyone with a Google account |
| OAuth client | one, for `localhost` | one, for the three sites |
| Keys | a client ID and a client secret | another client ID and secret |
| Ours, not Google's | a session secret, a list of allowed emails | the same, for each site |

Two projects, because "who can sign in at Google" is a setting of the
project, not of the client, and Google's own advice is a separate project
for production. The sign-in code is the same in both; only the keys differ.

## The redirect address

After someone signs in, Google sends their browser back to an address on
our server. Google compares it, character for character, with the ones
registered for the client. Ours is:

```
<the site's address>/auth/google/callback
```

## Part 1: development

1. **Make the project.** Go to https://console.cloud.google.com/, open the
   project chooser at the top, choose "New project", and name it
   `wwwad-dev`. No organisation and no billing account are needed. Make
   sure it is the selected project for everything that follows.

2. **Register the app.** In the menu, go to "APIs & Services", then "OAuth
   consent screen" (the pages are headed "Google Auth Platform"). Press
   "Get started" and fill in:
   - App name: `World-wide WAD (dev)`. People see this on Google's screen.
   - User support email: your own.
   - Audience: **External**.
   - Contact email: your own.
   - Agree to the data policy, and create.

3. **Say what we ask for.** On the "Data access" page, add the scopes
   `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`.
   None of them is "sensitive", so Google asks for no review.

4. **List yourself as a test user.** On the "Audience" page the publishing
   status should say "Testing". Under "Test users", add the Google account
   you will sign in with, and any others you want to try (up to 100). In
   "Testing", nobody else can sign in.

5. **Make the client.** On the "Clients" page, press "Create client":
   - Application type: **Web application**.
   - Name: `wwwad dev`.
   - Authorised JavaScript origins: leave empty. We do not use Google's
     script in the page.
   - Authorised redirect URIs: add all six of these. `npm run serve` prints
     `127.0.0.1`, and a browser treats `localhost` and `127.0.0.1` as
     different sites, so both are listed.

     ```
     http://localhost:8765/auth/google/callback
     http://localhost:8766/auth/google/callback
     http://localhost:8767/auth/google/callback
     http://127.0.0.1:8765/auth/google/callback
     http://127.0.0.1:8766/auth/google/callback
     http://127.0.0.1:8767/auth/google/callback
     ```

     Plain `http` is allowed for these and for nothing else. An address on
     your home network such as `http://192.168.1.20:8765` is refused, which
     is why a phone cannot sign in against a development server.

6. **Save the secret at once.** When the client is created Google shows
   its client ID and client secret. **The secret is shown this one time
   only.** Copy both, or download the JSON file, before closing the box. If
   it is lost, add a new secret to the client and delete the old one.

7. **Wait if it does not work straight away.** Google says changes to a
   client can take from five minutes to a few hours to apply.

## Part 2: the deployed sites

Do this when the sites have their addresses. The examples assume
`amagasa.gpjt.dev`, `palazzo.gpjt.dev` and
`hainmoor.gpjt.dev`; use whatever they turn out to be, exactly.

1. **Make a second project**, `wwwad`, as in Part 1.

2. **Register the app** as before, with the name people should see:
   `World-wide WAD`. Your friends will see this name and your support
   email on Google's screen when they sign in.

3. **Scopes**: the same three.

4. **Open it to everyone.** On the "Audience" page, press "Publish app" so
   that the status is "In production". Then anyone with a Google account
   can get as far as our server, and our list of allowed emails decides
   who becomes a denizen. With only these three scopes Google should not
   ask for a review. Two things to know:
   - Until the app's branding is verified, Google may show its screen
     without the app's name or logo, and limits an unverified app to 100
     users in all. Neither matters for a dozen friends.
   - Verifying the branding is optional and can wait. It needs proof that
     you own `gpjt.dev` (through Google Search Console), a home page
     and a privacy policy page on that domain.

   If you would rather not publish yet, leaving it in "Testing" and
   listing each friend as a test user also works. It means keeping two
   lists, Google's and ours.

5. **Make the client**: type Web application, name `wwwad sites`, no
   JavaScript origins, and one redirect URI for each site:

   ```
   https://amagasa.gpjt.dev/auth/google/callback
   https://palazzo.gpjt.dev/auth/google/callback
   https://hainmoor.gpjt.dev/auth/google/callback
   ```

   They must be `https`, and match what the browser's address bar shows:
   no wildcard such as `*.gpjt.dev`, no trailing slash, no port.
   One client for all three is the simple choice. A client for each site
   is also possible, and would mean a leaked secret exposes one site only.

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
| `WWWAD_SESSION_SECRET` | a random key of our own, which signs the cookie that says "this browser signed in" |
| `WWWAD_ALLOWED_EMAILS` | the path of the file of allowed addresses |
| `WWWAD_PUBLIC_URL` | deployed sites only: the site's own address, such as `https://amagasa.gpjt.dev` |

All of the first four, or none. With none, the site runs and every visitor
is a watcher. With only some, the server refuses to start and says which
are missing.

`WWWAD_PUBLIC_URL` is how a server behind nginx knows its public address,
to tell Google where to send people back, and that its cookies must be
marked for `https` only. Without it the server uses the address the browser
asked for, as plain `http`, which is right for development and wrong for a
deployed site.

Make a session secret with:

```
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Use a different one for each site and for development. Changing it signs
everybody out of that site, and does no other harm.

Where to keep them:

- **Development**: a file outside the repo, for example
  `~/.config/wwwad/dev.env`, readable only by you (`chmod 600`), holding
  `NAME=value` lines. `npm run serve` reads that file if it exists (or the
  one named by `WWWAD_ENV_FILE`) and gives all three servers the same
  settings. One session secret for the three is fine: each site's cookie
  has its own name and says which place it is for.
- **Deployed**: one file for each site, for example
  `/etc/wwwad/amagasa.env`, owned by root and readable only by the user the
  server runs as. If systemd runs the server, name it with
  `EnvironmentFile=`.

## The list of allowed emails

A plain text file for each site, outside the repo:

```
# Friends who may join in at the street. One address to a line.
giles.thomas@example.com
ada@example.com
```

- Ask each friend for the address of their Google account **exactly as
  Google has it**, dots included. The server lower-cases both sides and
  compares, and does nothing else.
- Blank lines and lines starting with `#` are ignored.
- The server reads the file again when it changes, so adding or removing
  someone needs no restart.
- The same file can be used for all three sites, or one each.

## Checking it works

1. Put the dev keys, a session secret and the path of an allowed-emails
   file holding your own address in `~/.config/wwwad/dev.env`.
2. `npm run serve`. It should print "sign-in settings read from ...", and
   not the warning that no sign-in is set up.
3. Open http://127.0.0.1:8765/. You are a watcher, and the button at the
   bottom left says "Sign in with Google".
4. Press it and sign in with a test-user account that is in the file. You
   should come back to the street where you stood, with the panel asking
   for a name (your first name offered) and a colour. Press "Join in".
5. Open the palace on :8766. You are a watcher there until you sign in
   there too: each site keeps its own account of who has.
6. Try an account that is not in the file. It should come back still a
   watcher, with a line saying that the account is not on the list. The
   server's log names the address Google reported.
7. Reload the street. You should be a denizen at once, without being
   asked, under the same name and colour.
8. Press "You", beside Chat, then "Sign out". You should be a watcher
   again, in the same spot.

Staying signed in lasts 30 days on each site.

## If something goes wrong

- **"Error 400: redirect_uri_mismatch"**: the address our server sent does
  not match one registered for the client. Compare them character by
  character: `http` or `https`, `localhost` or `127.0.0.1`, the port, the
  path, a trailing slash. Then wait a few minutes after any change.
- **"Access blocked: this app has not completed the Google verification
  process"** or **"Error 403: access_denied"**: the project is in
  "Testing" and the account signing in is not in its list of test users.
- **Signed in at Google, but still a watcher**: the address is not in the
  allowed file as Google reports it. The server's log will say which
  address it was given.
