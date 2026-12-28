# Bots

A bot is a program that is present in a place as a person is: it has a
name, stands somewhere, can move, and hears and says things. It is an
ordinary client of the protocol (`docs/PROTOCOL.md`), using the same
file a page uses, `client/wwwad.js`, which also runs in Node. There is
no separate way in for bots, apart from how they are let in.

Status: built on 14 December 2026. Shown by test: the server's part,
the client's, and the mark on a page. The bot that was first kept here,
the echo bot, is now
[`gpjt/wwwad-bot-template`](https://github.com/gpjt/wwwad-bot-template),
a repository to start a bot of your own from, with tests that run it
beside people on this server. Whether a bot has run on a
deployed site is recorded in `world-wide-wad`'s `DESIGN.md`, not here.

## For a site's owner: letting a bot in

A bot cannot sign in with Google, having no browser. The owner lets one
in by name, with a key.

**That is the whole of what a site does for any one bot.** Nothing in
its page or its repository names a particular bot, places it or draws
it. A new bot is a line in a file on the server, and never a change to
the site, a rebuild or a redeploy. So the owner can let in a bot that
somebody else wrote and runs, and a bot's author needs only a name and
a key from them. (Knowing that there are such things as bots is
another matter, and a site is welcome to: "What visitors see", below.)

1. **Make a key.** Any long random string with no spaces, 32 characters
   or more:

   ```
   python3 -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

2. **List the bot** in a text file outside any repository, one bot to a
   line, its name and then its key:

   ```
   # The bots that may join in here. Name: key
   Echo: 3q2-7wEx...the-key-you-made
   ```

   The name is what everybody sees. The bot cannot choose another, so a
   key that leaks cannot be used to appear under a friend's name. Blank
   lines and lines starting with `#` are ignored. A line that is wrong
   is left out, and the server's log says which, without printing the
   key.

3. **Tell the server where the file is**, in its environment:

   ```
   WWWAD_ALLOWED_BOTS=/etc/wwwad/example-bots.txt
   ```

   and restart the server once. After that the file is read again
   whenever it changes: adding a bot, changing its name or key, or
   shutting it out by removing its line needs no restart. A bot whose
   line is removed stays until its connection next drops; restart the
   server to put it out at once.

4. **Give the key to whoever runs the bot**, privately. It is a secret:
   never in a repository, a page or a conversation with Claude. Keep
   the file readable only by the server's user, like the file of
   settings.

This setting is separate from sign-in: a site may have bots, people who
sign in, both or neither.

A bot counts as one of the people in the place (there is room for 50),
and is held to the same limits on how fast it may move and talk.

## What visitors see

Everywhere a visitor is described, the server says whether it is a bot.
Core's page code shows **BOT** in a small box beside the name, over the
figure and on each line it says in the chat. It is an element of its
own, not part of the name, so nobody can pass for a bot, or hide being
one, by choosing a name. Watchers are told which figures are bots too,
though not their names.

How the figure looks is the site's business, as it is for people. Two
things are easily run together here, and only one of them is wanted:

- **Bots as a kind: the site's to handle, and it is encouraged to.** A
  site's `dress` and `draw` functions are given `bot: true` on a
  visitor that is one. A site may give bots a figure of their own, a
  different stance or a tint, list them apart, or treat them
  differently in some other way that suits the place. The mark already
  does this much everywhere; a site may do more. None built so far
  does, and a bot is drawn as any visitor is, from the colour it
  chose.
- **One particular bot: not the site's business.** A site should not
  look for a certain name, colour or position in order to draw that
  bot specially, or to behave differently because it is that one. That
  bakes a program into the place: the site is tied to something its
  owner may not run, the next bot becomes a change to the site, and
  the bot and the scene stop being two things. If one bot should look
  a certain way, let it be by what any visitor may choose (a colour,
  and whatever the site makes of a colour), or by how the site draws
  every bot.

## Writing a bot

[`gpjt/wwwad-bot-template`](https://github.com/gpjt/wwwad-bot-template)
is a small one, and is meant to be copied: start there. In outline:

```js
const { wwwadConnect } = require('wwwad-core/client/wwwad.js');
const net = wwwadConnect({ url: 'wss://example.org/ws', headers: { Authorization: 'Bearer ' + process.env.WWWAD_BOT_KEY }, firstTries: Infinity });
net.on('watching', ({ account }) => net.enter({ name: account.name, colour: '#ffb02e' }, { p: [2.5, 0, -17], yaw: 90 }));
net.on('say', ({ person, text, mine }) => { if (!mine && !person.bot) net.say('you said: ' + text); });
```

Things to know:

- **The key goes in the `Authorization` header** when the socket opens.
  A key the site does not know is refused with `401`, and the bot is
  not let in even to watch. Take the key from the environment, not from
  the command line, where others on the machine could read it.
- **The server tells the bot its name** (`account.name` in the
  `watching` event). Whatever name it sends is replaced by that one.
- **Where it may stand** is anywhere inside the site's bounds
  (`place.json`). The server does not know about walls: a bot that
  moves must be given a route that a visitor could walk, or know the
  site's floors and colliders for itself, which no bot does yet. The
  template's bot can walk a fixed route, and has a tool to check one
  against a site's walls.
- **To find the numbers for a spot**, go and stand on it. Open the
  site with `#position=on` after its address
  (`https://example.org/#position=on`), or, once joined in, tick "Show
  my position" in the You panel. A line at the top of the page gives
  where you stand and the way you face, as `x, y, z yaw degrees`, in
  the form `--at` and `--yaw` take. It works without signing in.
  `#position=off`, or the line's own Hide button, puts it away.
- **Everything said in a place is heard by everyone in it.** There is no
  message addressed to one visitor. The template's bot takes as said
  to it whatever is said by someone standing within three metres of
  it, and whatever has its name in it from someone within twelve. Another bot may choose differently.
- **Never answer a bot** (`person.bot`), or two bots will talk for ever.
- **Do not talk faster than the server allows**: a line every two
  seconds, after a first few. More than that gets the error
  `slow_down` and is not sent.
- **Names and chat are untrusted text**, for a bot as for a page. Clean
  them (`wwwadCleanText`, `wwwadCleanName`) before repeating them or
  passing them to anything else.
- **A figure of its own**, at a site that takes avatars
  (`docs/AVATARS.md`): a bot may wear one, as a person may. It sends
  the file and then enters again naming it, which reconnects:
  `const { avatar } = await net.sendAvatar(fs.readFileSync('figure.glb'));
  net.enter({ avatar }, at);`. `welcome` says whether the site takes
  them (`avatars`, null where it does not) and whether the server
  still holds the figure (`avatars.held`); when it does not, as after
  the site's server has been restarted, send the file again. How
  often a file may be sent is counted by the bot's key: five straight
  away, then one every thirty seconds. The mark that says it is a bot
  stays beside its name whatever it wears.
- **Say what you are.** The mark is the least of it. If a language
  model is answering, the people talking to it should be able to find
  that out by asking.

## Running one

`gpjt/wwwad-bot-template`'s `docs/RUNNING.md` has the steps: on your
own machine, in a site of your own, and left running as a service. A
bot keeps trying if the site is not there, so it can be started before
the site and left running. On the machine that runs the site it can
connect to the server directly (`ws://127.0.0.1:<port>/ws`), without
going out through the web server in front.

## Not done

- **No way to manage bots from inside a place**, as Telegram's
  BotFather does for that service. The list is a file the owner edits.
- **One key can be used by several connections at once**, each a bot of
  the same name. Nothing stops it.
- **No bot knows a site's walls.** One can walk a route it was given
  (see "Where it may stand" above), and no more.
- **Nothing addresses a message to one visitor.**
