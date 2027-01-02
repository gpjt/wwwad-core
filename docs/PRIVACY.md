# What a site keeps, logs and sends

A site that lets people sign in holds a little of their data, and its
owner should be able to say what. This is that list, for the shared
code here: the server, and the page's side of it. It is written for
whoever writes a site's privacy page, and it says nothing of the law
anywhere.

**It is only half of a site's answer.** The other half is the site's
own: what its page fetches from elsewhere, any bot it lets in, and
above all the machine it runs on (the web server's log, how long logs
are kept, backups, who hosts it). "Your half" at the end lists what to
look at.

**Keep it true.** A change here to what is kept, logged, stored in a
browser or sent to anyone is a change to this file, in the same
commit.

A worked example, written from this file and from seven sites' own
code: https://wwwad.gpjt.dev/privacy.html (its source is
`gpjt/wwwad.gpjt.dev`).

## The link to a privacy page

A site gives the visitors code the address of its page, and a
"Privacy" link ends the row of buttons at the foot of the page:

```js
const net = wwwadVisitors({
  // ...
  privacy: 'https://example.org/privacy.html',
});
```

A watcher sees it beside "Sign in with Google", so a visitor can
read the page before anything about them reaches the server. Someone
who has joined in sees it in the same row, after Chat, the count of
watchers and You: it is their data the site holds, and they should
find the page where they first saw it. Like the buttons, it makes way
while the panel or the box for typing chat is open. It opens in a tab
of its own. With no address there is no link, and only an `http` or
`https` address makes one. A site whose server has no sign-in set up
shows no button, and so no link.

## A watcher: someone who has not joined in

- The server is sent nothing about them but the connection itself. It
  logs nothing of a watcher.
- Nobody is shown that a watcher is there. Denizens are told how many
  watchers there are, and no more.
- A watcher is sent every denizen's position and the way they face,
  with a number in place of a name ("Denizen 12"), a colour picked at
  random, and "…" in place of anything said, with the time it was
  said.

## Signing in with Google

- The server asks Google for `openid email profile`. What comes back
  can hold a full name and the address of a picture. The server reads
  four things and discards the rest: the account's number (`sub`), the
  email address, whether Google has verified it, and the first name.
- **A cookie** (`wwwad_session_<place>`) holds the number, the email
  address and the first name, with the place's name and when it runs
  out. Signed with the site's session secret, not encrypted. HttpOnly,
  so a page's scripts cannot read it; thirty days; one for each site.
  Signing out removes it.
- A second cookie (`wwwad_state_<place>`) lasts ten minutes while
  someone is at Google: a random value and the place in the scene to
  bring them back to.
- **There is no database.** The server holds an account only while
  its connection is open.
- **The site's list.** A list of those kept out holds their email
  addresses, in a file on the machine, until the owner takes them out.
  So does a list of those let in. It is checked on every connection,
  so a change takes hold at someone's next connection, and at once if
  the server is restarted.

## What the server logs

Each line has the time. Where they go is the machine's business: to
standard output, and so, under systemd, to the journal.

| When | What is in the line |
|---|---|
| Someone signs in | their email address |
| A sign-in fails or is refused | the reason, and the email address where there is one |
| Someone joins in | the name they chose, their email address, their number for this stay |
| Someone leaves | the name and that number |
| A voice connection closes | that number, and how many messages of sound were passed on and dropped |
| A figure of a visitor's own is taken or refused | that number, the figure's size, or why it was refused |
| A bot joins in or leaves | its name. Never its key |

So the log shows when each account came and went, and roughly for how
long each sent sound. Nothing typed, nothing said and nowhere anyone
went is logged.

## What other people are sent

- **Where a denizen is and the way they face**, as they move, to
  everyone in the place, watchers included.
- **The name and colour they chose**, to denizens.
- **Text chat**, to every denizen in the place, however far off, and
  to every bot. The server keeps no copy. Each page that was sent a
  line holds it, with the latest forty, until the page is closed.
- **Voice**, only while the microphone is on, which no page turns on
  without a press in that visit. It goes to denizens within the
  place's radius, at most a few voices to a listener; never to a
  watcher or a bot. It goes through the server and never from one
  browser to another, so nobody learns another's IP address. Nothing
  of it is kept. **Nothing in a scene makes it private**: where a
  site muffles or silences a voice behind a wall, the listener's
  browser has still been sent it.
- **A figure of a visitor's own**, where the site takes them. The file
  goes to the server, which checks it and holds its plain form in
  memory, not on disk: a hundred figures at most, the longest unworn
  making way for a new one. It is served to anyone who asks for it by
  its hash. A restart forgets them all.
- **A bot** is sent what a denizen is sent, but for voice: names,
  colours, positions and all the text chat. What it does with them is
  its own program's business, and the site's owner's to find out and
  say.

## Portals

A link through a portal carries, after the `#`: the site it came
from, the place to arrive, and, for a denizen, the name and colour
they chose. A browser does not send that part to a server. The page
that is arrived at reads it, takes all but the place to arrive out of
the address bar, keeps the name and colour in its own storage, and
offers them to its server, signed in there or not. **A portal to
someone else's site hands that site the name and colour.**

## What a browser keeps

In local storage, for each site:

| Key | What |
|---|---|
| `wwwad.name`, `wwwad.colour` | the name and colour chosen |
| `wwwad.joined` | that they have joined in here; with it, and while the cookie lasts, each visit joins them in as the page opens, with nothing pressed. Signing out removes it |
| `wwwad.sound` | the sound settings the visitor changed (the loudspeaker on or off, and the two sliders), and whether the microphone was on last time (for a notice; it is never turned on from this). Until 2 January 2027 also the voice code's numbers changed under "Advanced"; those are no longer kept, and what a browser held of them is removed when it next loads the page |
| `wwwad.where` | whether the readout of where they stand is showing |
| `wwwad.avatar` | the figure of their own they chose: the file, or the address it came from |

In session storage: `wwwad.signin`, where they stood, the way they
faced and the time, while they are away signing in or out. Removed on
their return, and not used after fifteen minutes.

Signing out removes the cookie and `wwwad.joined`, and leaves the
rest. Two buttons put something on the clipboard when pressed: where
the visitor stands and faces, and the sound settings.

## Your half

- **The web server in front** (nginx, say) logs each request: the IP
  address, the time, the address asked for, the page it came from and
  the browser's description of itself. While someone signs in or
  turns on voice, the address asked for holds a code that works once.
  With the server's own log, which has the moment of each sign-in
  too, it can tie an email address to an IP address.
- **How long logs are kept.** Nothing here sets it. Neither the
  journal nor nginx's logs are cleared by age unless the machine is
  told to; look, and do not assume.
- **Backups**, and who hosts the machine.
- **What the page fetches from elsewhere**: a library from a content
  delivery network, fonts, pictures. Each such company is told the
  visitor's IP address and which site they are on.
- **Bots.** What each is sent is above. What it keeps, and whether it
  sends what it hears to a model's provider, is in its own code.
- **Anything of your own** that the page stores in the browser.
