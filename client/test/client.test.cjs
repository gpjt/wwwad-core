// The client library against the real server, with no browser: this is also how a bot would use it.
// Run with: node --test client/test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { wwwadConnect, wwwadCleanText, wwwadCleanName, wwwadCleanColour } = require('../wwwad.js');
const { startServer } = require('../../test/server.cjs');

const PLACE = require('node:path').join(__dirname, '..', '..', 'test', 'place.json');
const START = { p: [0.6, 0, 58], yaw: 0 };
// Clients for people who have signed in to the site (as a bot would have to), or null for someone who has not. All the signing in is done
// first and the clients are then made together, so that a test can listen to each from its very first event.
async function clients(server, emails, options = {}) {
  const cookies = await Promise.all(emails.map((email) => (email ? server.cookieFor(email) : null)));
  return cookies.map((cookie) => wwwadConnect(Object.assign({ url: server.ws }, cookie ? { headers: { Cookie: cookie } } : {}, options)));
}

// Wait for the next event of one type, or for one that passes a test.
function next(net, type, accept = () => true, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no "' + type + '" event within ' + ms + ' ms')), ms);
    net.on(type, (data) => { if (accept(data)) { clearTimeout(timer); resolve(data); } });
  });
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('two clients see each other arrive, move, talk and leave', async (t) => {
  const server = await startServer({ place: PLACE });
  const [ada, ben] = await clients(server, ['ada@example.com', 'ben@example.com']);
  t.after(async () => { ada.close(); ben.close(); await server.stop(); });

  await next(ada, 'status', (s) => s.state === 'open');
  assert.equal(ada.you, null, 'not present until enter()');

  const adaWelcome = next(ada, 'welcome');
  ada.enter({ name: 'Ada', colour: '#2ee6ff' }, START);
  assert.deepEqual((await adaWelcome).people, []);
  assert.equal(ada.state, 'present');

  const adaSeesBen = next(ada, 'join'), benSeesAda = next(ben, 'join', (p) => p.appearance.name === 'Ada');       // Ben is shown a nameless figure first, while still a watcher
  ben.enter({ name: 'Ben', colour: '#ff2e88' }, { p: [0.6, 0, 55], yaw: 90 });    // enter() before the socket is open is fine
  const benThere = await adaSeesBen, adaThere = await benSeesAda;
  assert.deepEqual(benThere.appearance, { name: 'Ben', colour: '#ff2e88' });
  assert.deepEqual(benThere.p, [0.6, 0, 55]);
  assert.equal(benThere.yaw, 90);
  assert.equal(adaThere.appearance.name, 'Ada');
  assert.deepEqual(ben.people.map((p) => p.appearance.name), ['Ada']);

  const moved = next(ada, 'move');
  ben.move([1.1, 0, 54.2], 170);
  assert.deepEqual((await moved).p, [1.1, 0, 54.2]);
  assert.equal(benThere.p[0], 1.1, 'the person object is updated in place');

  const heardByBen = next(ben, 'say'), heardByAda = next(ada, 'say');
  assert.equal(ada.say("let's head over to the palazzo"), true);
  const b = await heardByBen, a = await heardByAda;
  assert.equal(b.text, "let's head over to the palazzo");
  assert.equal(b.person.appearance.name, 'Ada');
  assert.equal(b.mine, false);
  assert.equal(a.mine, true);
  assert.equal(a.person.appearance.name, 'Ada');

  const left = next(ada, 'leave'), benWatching = next(ben, 'status', (s) => s.state === 'open');
  ben.leave();
  assert.equal((await left).appearance.name, 'Ben');
  assert.deepEqual(ada.people, []);
  await benWatching;                                         // still watching for the server, but not present
  assert.equal(ben.you, null);
});

test('a watcher sees figures move, but no names and no words; a denizen is told how many watch', async (t) => {
  const server = await startServer({ place: PLACE });
  const [ada] = await clients(server, ['ada@example.com']);
  let wim;
  t.after(async () => { ada.close(); if (wim) wim.close(); await server.stop(); });
  const adaIn = next(ada, 'welcome'); ada.enter({ name: 'Ada', colour: '#2ee6ff' }, START); await adaIn;
  assert.equal(ada.watchers, 0);

  const counted = next(ada, 'watchers', (w) => w.n === 1);
  const wimCookie = await server.cookieFor('cy@example.com');
  wim = wwwadConnect({ url: server.ws, headers: { Cookie: wimCookie } });
  const seen = await next(wim, 'join');
  assert.match(seen.appearance.name, /^Denizen \d+$/);
  assert.equal(wim.state, 'open', 'a watcher is connected but not present');
  await counted;
  assert.equal(wim.watchers, 0, 'a watcher is not told the count');

  const moved = next(wim, 'move');
  ada.move([1.1, 0, 57.2], 170);
  assert.deepEqual((await moved).p, [1.1, 0, 57.2]);

  const heard = next(wim, 'say');
  ada.say('the code is 1234');
  const said = await heard;
  assert.equal(said.text, '…');
  assert.equal(said.person, seen);
  assert.equal(wim.say('can anyone hear me?'), false, 'a watcher cannot speak');

  // Joining in: the nameless figure goes (a clear-out, not a departure) and the real person appears.
  const cleared = next(wim, 'leave'), real = next(wim, 'join', (p) => p.appearance.name === 'Ada'), fewer = next(ada, 'watchers', (w) => w.n === 0);
  let wasClearing = null; wim.on('leave', () => { wasClearing = wim.clearing; });
  wim.enter({ name: 'Wim' }, START);
  await cleared; assert.equal(wasClearing, true);
  assert.deepEqual((await real).appearance, { name: 'Ada', colour: '#2ee6ff' });
  await fewer;
});

test('only someone who has signed in to the site can enter', async (t) => {
  const server = await startServer({ place: PLACE });
  const [mallory, stranger, ada] = await clients(server, [null, 'mallory@example.com', 'ada@example.com']);
  t.after(async () => { mallory.close(); stranger.close(); ada.close(); await server.stop(); });

  const [told, unknown, known] = await Promise.all([next(mallory, 'watching'), next(stranger, 'watching'), next(ada, 'watching')]);
  assert.deepEqual([told.account, told.signIn], [null, true], 'not signed in, at a site that has sign-in');
  const refused = next(mallory, 'error');
  mallory.enter({ name: 'Mallory' }, START);
  assert.equal((await refused).code, 'not_signed_in');
  assert.equal(mallory.state, 'open', 'still a watcher');

  // Signed in at Google, but not on this site's list: the server gives no cookie, so they are a watcher too.
  assert.equal(unknown.account, null);

  // Someone on the list is told the first name Google gave, to suggest as a display name.
  assert.deepEqual(known.account, { name: 'Ada' });
  const welcome = next(ada, 'welcome'); ada.enter({ name: 'Countess' }, START); await welcome;
});

test('a bot gets in with its key, goes by the name its owner gave it, and is marked as a bot to people and to watchers', async (t) => {
  const KEY = 'a-key-for-a-bot-in-the-tests-long-enough';
  const server = await startServer({ place: PLACE, bots: { Echo: KEY } });
  const [ada, watcher] = await clients(server, ['ada@example.com', null]);
  const bot = wwwadConnect({ url: server.ws, headers: { Authorization: 'Bearer ' + KEY } });
  const botWatching = next(bot, 'watching');              // listened for from the start: it comes as soon as the bot connects
  const stranger = wwwadConnect({ url: server.ws, headers: { Authorization: 'Bearer not-the-key-but-just-as-long-as-it-is' }, firstTries: 1 });
  t.after(async () => { ada.close(); watcher.close(); bot.close(); stranger.close(); await server.stop(); });

  const adaIn = next(ada, 'welcome'); ada.enter({ name: 'Ada', colour: '#2ee6ff' }, START); await adaIn;
  assert.deepEqual((await botWatching).account, { name: 'Echo' }, 'the server tells the bot which bot its key makes it');
  const adaSees = next(ada, 'join', (p) => p.bot), watcherSees = next(watcher, 'join', (p) => p.bot), botIn = next(bot, 'welcome');
  bot.enter({ name: 'Ada', colour: '#3dff8e' }, { p: [2, 0, 56], yaw: 0 });      // it asks for a person's name, and does not get it
  assert.deepEqual((await botIn).people.map((p) => [p.appearance.name, p.bot]), [['Ada', false]]);
  assert.equal((await adaSees).appearance.name, 'Echo');
  assert.match((await watcherSees).appearance.name, /^Denizen \d+$/, 'a watcher is told it is a bot, and still not its name');

  const heard = next(ada, 'say'); bot.say('hello from a program');
  const said = await heard;
  assert.deepEqual([said.person.appearance.name, said.person.bot, said.text], ['Echo', true, 'hello from a program']);

  await pause(600);
  assert.equal(stranger.state, 'closed', 'a key that is not on the list is not let in, even to watch');
});

test('moves are sent at most about ten a second, and only when the position changes', async (t) => {
  const server = await startServer({ place: PLACE });
  const [ada, ben] = await clients(server, ['ada@example.com', 'ben@example.com']);
  t.after(async () => { ada.close(); ben.close(); await server.stop(); });
  const adaIn = next(ada, 'welcome'); ada.enter({ name: 'Ada' }, START); await adaIn;
  const benIn = next(ben, 'welcome'); ben.enter({ name: 'Ben' }, START); await benIn;

  let moves = 0; ada.on('move', () => moves++);
  for (let i = 0; i < 100; i++) { ben.move([0.6, 0, 58 - i * 0.02], 0); await pause(10); }   // a second of walking, 100 calls
  await pause(300);
  assert.ok(moves >= 5 && moves <= 13, 'about ten moves relayed, got ' + moves);
  const after = moves;
  for (let i = 0; i < 30; i++) { ben.move([0.6, 0, 56.02], 0); await pause(10); }            // standing still
  await pause(200);
  assert.equal(moves, after, 'no moves while standing still');
});

test('with no server the client reports closed, gives up quietly, and nothing throws', async () => {
  const states = [];
  const net = wwwadConnect({ url: 'ws://127.0.0.1:9/ws', retryBaseMs: 20, firstTries: 3 });
  net.on('status', (s) => states.push(s.state));
  net.enter({ name: 'Ada' }, START); net.move([0, 0, 0], 0);
  assert.equal(net.say('anyone?'), false);
  await pause(1500);
  assert.equal(net.state, 'closed');
  assert.equal(states.filter((s) => s === 'connecting').length, 2, 'two more tries after the first, then stop: ' + states.join(','));
  net.close();
});

test('a client that loses the server comes back and is present again', async (t) => {
  let server = await startServer({ place: PLACE });
  const port = server.port;
  const [ada, ben] = await clients(server, ['ada@example.com', 'ben@example.com'], { retryBaseMs: 100, retryMaxMs: 400 });
  t.after(async () => { ada.close(); ben.close(); await server.stop(); });
  const adaIn = next(ada, 'welcome'); ada.enter({ name: 'Ada' }, START); await adaIn;
  const benIn = next(ada, 'join'); ben.enter({ name: 'Ben' }, START); await benIn;

  const gone = next(ada, 'leave'), closed = next(ada, 'status', (s) => s.state === 'closed');
  await server.stop();
  assert.equal((await gone).appearance.name, 'Ben', 'everyone leaves when the server goes');
  await closed;
  assert.equal(ada.you, null);

  ada.move([0.6, 0, 50], 0);                                // carries on walking while alone
  const back = next(ada, 'welcome', () => true, 15000), benBack = next(ada, 'join', () => true, 15000);
  server = await startServer({ place: PLACE, port });
  await back; await benBack;
  assert.equal(ada.state, 'present');
});

test('malformed and hostile messages from a server are ignored', async (t) => {
  // A stand-in for the WebSocket class, so the test can play the part of a server that misbehaves.
  let socket;
  class FakeSocket { constructor() { socket = this; this.readyState = 1; this.sent = []; setTimeout(() => this.onopen && this.onopen(), 0); } send(m) { this.sent.push(JSON.parse(m)); } close() { this.readyState = 3; } }
  const net = wwwadConnect({ url: 'ws://fake/ws', WebSocket: FakeSocket });
  t.after(() => net.close());
  const events = [];
  for (const type of ['join', 'move', 'say', 'leave']) net.on(type, (d) => events.push(type));
  await next(net, 'status', (s) => s.state === 'open');
  net.enter({ name: 'Ada' }, START);
  assert.deepEqual(socket.sent[0], { type: 'hello', v: 1, appearance: { name: 'Ada' }, at: START });
  const say = (m) => socket.onmessage({ data: typeof m === 'string' ? m : JSON.stringify(m) });

  say({ type: 'welcome', v: 1, you: 7, people: [{ id: 1, appearance: { name: 'Ok' }, p: [0, 0, 0], yaw: 0 }, { id: 2, p: 'nowhere' }, null, 5] });
  assert.deepEqual(net.people.map((p) => p.id), [1], 'only the well-formed person is kept');
  events.length = 0;

  for (const bad of ['not json', '[]', 'null', { type: 'join' }, { type: 'join', id: 3, p: [1, 2] }, { type: 'join', id: 4, p: [1, 'x', 3] },
    { type: 'join', id: 7, p: [0, 0, 0] }, { type: 'join', id: 1, p: [9, 9, 9] }, { type: 'move', id: 99, p: [0, 0, 0] }, { type: 'move', id: 1, p: [null, 0, 0] },
    { type: 'say', id: 99, text: 'ghost' }, { type: 'say', id: 1, text: { html: '<b>' } }, { type: 'leave', id: 99 }, { type: 'future-thing', data: 1 }]) say(bad);
  assert.deepEqual(events, [], 'none of those produced an event');
  assert.deepEqual(net.people[0].p, [0, 0, 0]);

  say({ type: 'join', id: 5, appearance: 'not an object', p: [1, 2, 3], yaw: 'north', bot: 'yes' });
  assert.deepEqual(net.people[1], { id: 5, appearance: {}, p: [1, 2, 3], yaw: 0, pitch: 0, bot: false });       // and nothing but a true from the server makes a bot: not 'yes', not 1
});

test('names, chat and colours from a server are cleaned before a page shows them', () => {
  assert.equal(wwwadCleanText('  two\nlines\tand   gaps ', 280), 'two lines and gaps');
  assert.equal(wwwadCleanText('a\u0000b\u200bc\u202ed\u2066e', 280), 'abcde', 'control, invisible and direction-reversing characters go');
  assert.equal(wwwadCleanText('evil\u0007\n\u200b  name \u202e x', 280), 'evil name x', 'taking a character out leaves no doubled space, as on the server');
  assert.equal(wwwadCleanText('<b>kept as text</b> & so on', 280), '<b>kept as text</b> & so on', 'markup is not removed: it is shown as text');
  assert.equal(wwwadCleanText('x'.repeat(500), 280).length, 280);
  for (const notText of [undefined, null, 7, {}, ['a']]) assert.equal(wwwadCleanText(notText, 280), '');
  assert.equal(wwwadCleanName('A'.repeat(40)), 'A'.repeat(24));
  assert.equal(wwwadCleanName(' \u200b '), 'Visitor');
  assert.equal(wwwadCleanName({ toString: () => 'x' }), 'Visitor');
  assert.equal(wwwadCleanColour('#FF2E88'), '#ff2e88');
  for (const bad of ['red', '#fff', '#ff2e88;background:url(x)', 'url(javascript:1)', 7, null]) assert.equal(wwwadCleanColour(bad), '#f5f0e4');
  assert.equal(wwwadCleanColour('nope', '#000000'), '#000000');
});
