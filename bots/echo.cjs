#!/usr/bin/env node
// Echo: the smallest World-wide WAD bot. It joins a place, stands where it is told, and repeats what is said to it.
// It is here as something to copy. A bot is an ordinary client of the protocol (client/wwwad.js, the same file a page uses),
// let in by a key that the site's owner gave it: docs/BOTS.md.
//
//   WWWAD_BOT_KEY=<the key>  node bots/echo.cjs --url wss://example.org/ws --at 2.5,0,-17 --yaw 90
//
//   --url      the site's WebSocket address: its page's address with wss:// (or ws://) and /ws
//   --at       where to stand, x,y,z in the site's metres: the same numbers as a place in its place.json
//   --yaw      which way to face, in degrees (0 looks along -Z, positive turns left). Default 0.
//   --colour   its colour, as #rrggbb. Default #f5f0e4.
//   --near     how close someone must be for what they say to count as said to the bot, in metres. Default 3.
//
// The key comes from the environment and not from the command line, where anyone on the machine could read it.
// The bot's name is not set here: the site's owner chose it, in the site's list of bots, and the server tells the bot what it is.
//
// What counts as said to it, since everything said in a place is heard by everyone there:
//   - anything said by someone standing within --near metres of it, or
//   - anything that begins with its name, from anywhere: "Echo, hello".
// It answers with who it is answering and what they said: "Ada: hello". It never answers another bot, or two bots would
// talk for ever, and it never says more than the server allows (one line every two seconds or so; the rest wait their turn).

const path = require('path');
const { wwwadConnect, wwwadCleanText, wwwadCleanName, WWWAD_SAY_LENGTH } = require(path.join(__dirname, '..', 'client', 'wwwad.js'));

// --- settings ---------------------------------------------------------------------------
function settings(argv, env) {
  const given = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error('expected --name value pairs, at "' + argv[i] + '"');
    given[argv[i].slice(2)] = argv[i + 1];
  }
  const at = String(given.at || '').split(',').map(Number);
  if (!/^wss?:\/\//.test(given.url || '')) throw new Error('--url must be the site\'s WebSocket address, like wss://example.org/ws');
  if (at.length !== 3 || !at.every(Number.isFinite)) throw new Error('--at must be three numbers, like 2.5,0,-17');
  if (!env.WWWAD_BOT_KEY) throw new Error('set WWWAD_BOT_KEY to the key the site\'s owner gave this bot');
  const number = (name, otherwise) => { const n = given[name] === undefined ? otherwise : Number(given[name]); if (!Number.isFinite(n)) throw new Error('--' + name + ' must be a number'); return n; };
  return { url: given.url, at, yaw: number('yaw', 0), near: number('near', 3), colour: given.colour || '#f5f0e4', key: env.WWWAD_BOT_KEY };
}

// --- what to answer -----------------------------------------------------------------------
// What the bot should say back to `text` from `person`, or null if it was not said to the bot.
// `me` is { name, p }: the bot's name and where it stands. Kept apart from the network so that it can be tested by itself.
function answer(me, person, text, near) {
  if (person.bot) return null;
  let said = wwwadCleanText(text, WWWAD_SAY_LENGTH);
  const name = me.name.toLowerCase();
  const byName = said.toLowerCase().startsWith(name) && !/[\p{L}\p{N}]/u.test(said.charAt(name.length));      // "Echo, hi" and "echo hi", but not "Echoes are odd"
  const close = Math.hypot(person.p[0] - me.p[0], person.p[1] - me.p[1], person.p[2] - me.p[2]) <= near;
  if (!byName && !close) return null;
  if (byName) said = said.slice(name.length).replace(/^[\s,:;.!?-]+/, '');
  if (!said) return null;
  return (wwwadCleanName(person.appearance.name) + ': ' + said).slice(0, WWWAD_SAY_LENGTH);
}

// --- running ------------------------------------------------------------------------------
function run(o, log = console.log) {
  const SAY_EVERY_MS = 2200, MOST_WAITING = 5;             // the server allows a line every two seconds; more than a few waiting are dropped, not saved up
  const net = wwwadConnect({ url: o.url, headers: { Authorization: 'Bearer ' + o.key }, firstTries: Infinity });       // keep trying for ever: the site may start after the bot does
  const waiting = [];
  let name = null, lastSaid = 0, timer = null;

  function sayNext() {
    timer = null;
    if (!waiting.length || net.state !== 'present') { waiting.length = 0; return; }
    const wait = lastSaid + SAY_EVERY_MS - Date.now();
    if (wait > 0) { timer = setTimeout(sayNext, wait); return; }
    net.say(waiting.shift()); lastSaid = Date.now();
    if (waiting.length) timer = setTimeout(sayNext, SAY_EVERY_MS);
  }

  net.on('watching', ({ account }) => {                    // connected. The server says which bot this key is; then join in.
    if (!account) { log('connected, but the server does not know this bot: is the key in the site\'s list of bots?'); return; }
    name = account.name;
    net.enter({ name, colour: o.colour }, { p: o.at, yaw: o.yaw });
  });
  net.on('welcome', () => log(name + ' is standing at ' + o.at.join(', ')));
  net.on('say', ({ person, text, mine }) => {
    if (mine || name === null) return;
    const reply = answer({ name, p: o.at }, person, text, o.near);
    if (reply === null || waiting.length >= MOST_WAITING) return;
    waiting.push(reply);
    if (!timer) sayNext();
  });
  net.on('error', ({ code, message }) => log('the server said: ' + code + ' (' + message + ')'));
  net.on('status', ({ state }) => { if (state === 'closed') log('not connected; trying again. If this goes on, check the address and the key.'); });
  return net;
}

if (require.main === module) {
  let o;
  try { o = settings(process.argv.slice(2), process.env); } catch (err) { console.error('echo: ' + err.message); process.exit(2); }
  const net = run(o);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { net.close(); process.exit(0); });
}

module.exports = { settings, answer, run };
