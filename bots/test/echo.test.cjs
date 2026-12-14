// The echo bot: what it answers, by itself; and then the real bot beside a person, against the real server.
// Run with: node --test bots/test/
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { settings, answer, run } = require('../echo.cjs');
const { wwwadConnect } = require('../../client/wwwad.js');
const { startServer } = require('../../test/server.cjs');

const PLACE = path.join(__dirname, '..', '..', 'test', 'place.json');
const KEY = 'a-key-for-the-echo-bot-in-the-tests';
const AT = [2, 0, 50];                                     // where the bot stands in these tests
const person = (name, p, more = {}) => Object.assign({ appearance: { name, colour: '#2ee6ff' }, p, bot: false }, more);
const next = (net, type, accept = () => true, ms = 6000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('no "' + type + '" event within ' + ms + ' ms')), ms);
  net.on(type, (data) => { if (accept(data)) { clearTimeout(timer); resolve(data); } });
});

test('it answers what is said near it, or to it by name, and nothing else', () => {
  const me = { name: 'Echo', p: AT };
  assert.equal(answer(me, person('Ada', [3, 0, 51]), 'hello there', 3), 'Ada: hello there', 'someone standing by it');
  assert.equal(answer(me, person('Ada', [40, 0, 0]), 'hello there', 3), null, 'someone far away, talking to somebody else');
  assert.equal(answer(me, person('Ada', [40, 0, 0]), 'Echo, are you there?', 3), 'Ada: are you there?', 'by name, from anywhere');
  assert.equal(answer(me, person('Ada', [40, 0, 0]), 'echo: hi', 3), 'Ada: hi', 'whatever the case, and whatever follows the name');
  assert.equal(answer(me, person('Ada', [40, 0, 0]), 'Echoes are odd', 3), null, 'a word that only begins with its name is not its name');
  assert.equal(answer(me, person('Ada', [40, 0, 0]), 'Echo!', 3), null, 'its name alone is nothing to repeat');
  assert.equal(answer(me, person('Echo', [2, 0, 50], { bot: true }), 'Ada: hello', 3), null, 'never another bot, however near');
  assert.equal(answer(me, person('Ada', [2, 9, 50]), 'hello', 3), null, 'height counts: someone on a floor above is not near');
  assert.equal(answer(me, person('A\u202edA', [2, 0, 50]), '  two\nlines  ', 3), 'AdA: two lines', 'names and words are cleaned before they are repeated');
  assert.equal(answer(me, person('Ada', [2, 0, 50]), 'x'.repeat(400), 3).length, 280, 'and an answer is never longer than a line may be');
});

test('its settings come from the command line, and its key from the environment only', () => {
  const o = settings(['--url', 'wss://example.org/ws', '--at', '2.5,0,-17', '--yaw', '90'], { WWWAD_BOT_KEY: KEY });
  assert.deepEqual([o.url, o.at, o.yaw, o.near, o.key], ['wss://example.org/ws', [2.5, 0, -17], 90, 3, KEY]);
  assert.throws(() => settings(['--url', 'wss://example.org/ws', '--at', '2.5,0,-17'], {}), /WWWAD_BOT_KEY/);
  assert.throws(() => settings(['--url', 'https://example.org/', '--at', '2.5,0,-17'], { WWWAD_BOT_KEY: KEY }), /--url/);
  assert.throws(() => settings(['--url', 'wss://example.org/ws', '--at', 'the counter'], { WWWAD_BOT_KEY: KEY }), /--at/);
});

test('beside a person on a real server: it joins under its owner\'s name, and answers them', async (t) => {
  const server = await startServer({ place: PLACE, bots: { 'Noodle cook': KEY } });
  const ada = wwwadConnect({ url: server.ws, headers: { Cookie: await server.cookieFor('ada@example.com') } });
  const log = [];
  const bot = run({ url: server.ws, at: AT, yaw: 90, near: 3, colour: '#ffb02e', key: KEY }, (line) => log.push(line));
  t.after(async () => { ada.close(); bot.close(); await server.stop(); });

  const cook = next(ada, 'join', (p) => p.bot && p.appearance.name === 'Noodle cook');
  const adaIn = next(ada, 'welcome'); ada.enter({ name: 'Ada', colour: '#2ee6ff' }, { p: [3, 0, 51], yaw: 0 }); await adaIn;
  const seen = await cook;
  assert.deepEqual([seen.p, seen.yaw, seen.appearance.colour], [AT, 90, '#ffb02e']);

  let reply = next(ada, 'say', (s) => s.person.bot);
  ada.say('one bowl of ramen, please');
  assert.equal((await reply).text, 'Ada: one bowl of ramen, please');

  ada.move([0.4, 0, 10.5], 0);                               // jump to the crossing (a place, so the server allows it): too far to be talking to the cook
  await new Promise((r) => setTimeout(r, 400));
  const heard = [];
  ada.on('say', (s) => heard.push(s.text));
  ada.say('nobody in particular is being spoken to');
  ada.say('Noodle cook, the same again');
  await next(ada, 'say', (s) => s.person.bot);
  assert.deepEqual(heard.filter((text) => text.startsWith('Ada: ')), ['Ada: the same again']);
  assert.ok(log.some((line) => line.startsWith('Noodle cook is standing at')), log.join(' | '));
});
