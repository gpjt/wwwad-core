// The client library against the real server, with no browser: this is also how a bot would use it.
// Run with: node --test client/test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { wwwadConnect, wwwadCleanText, wwwadCleanName, wwwadCleanColour, wwwadAvatarHash, wwwadAvatarAddress } = require('../wwwad.js');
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

// A place file like the tests' own, with voice turned on.
function placeWithVoice(voice) {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-test-')), 'place.json');
  fs.writeFileSync(file, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(PLACE, 'utf8')), { voice })));
  return file;
}

test('where a place has voice, a denizen is told, can ask for a voice connection, and sound sent on one reaches another nearby', async (t) => {
  const server = await startServer({ place: placeWithVoice({ radius: 12, voices: 3 }) });
  const [ada, ben, watcher] = await clients(server, ['ada@example.com', 'ben@example.com', null]);
  const sockets = [];
  t.after(async () => { for (const s of sockets) s.close(); ada.close(); ben.close(); watcher.close(); await server.stop(); });

  assert.equal(ada.voice, null, 'nothing is known of voice before entering');
  assert.equal(ada.askForVoice(), false);
  const adaIn = next(ada, 'welcome'), benIn = next(ben, 'welcome');
  ada.enter({ name: 'Ada', colour: '#2ee6ff' }, START); ben.enter({ name: 'Ben', colour: '#ff2e88' }, { p: [0.6, 0, 55], yaw: 0 });
  assert.deepEqual((await adaIn).voice, { radius: 12, voices: 3, bytesPerSecond: 6000, messageBytes: 1200 });
  await benIn;
  assert.deepEqual(ben.voice, { radius: 12, voices: 3, bytesPerSecond: 6000, messageBytes: 1200 });
  if (watcher.state !== 'open') await next(watcher, 'status', (s) => s.state === 'open');      // it may have connected long since
  assert.equal(watcher.voice, null); assert.equal(watcher.askForVoice(), false, 'a watcher has no voice to ask for');

  // Each asks, and is given a whole address made from the relative one the server sends.
  const open = async (net) => {
    const given = next(net, 'voice'); assert.equal(net.askForVoice(), true);
    const { url } = await given;
    assert.match(url, new RegExp('^ws://127\\.0\\.0\\.1:' + server.port + '/voice\\?ticket=[\\w-]{32,}$'));
    const socket = new WebSocket(url); socket.binaryType = 'arraybuffer'; sockets.push(socket);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('the voice connection did not open')); });
    return socket;
  };
  const adaVoice = await open(ada), benVoice = await open(ben);

  const heard = new Promise((resolve) => { benVoice.onmessage = (event) => resolve(new Uint8Array(event.data)); });
  adaVoice.send(new Uint8Array([1, 0, 7, 200, 201, 202]));
  const bytes = await heard, id = new DataView(bytes.buffer).getUint32(0);
  assert.equal(id, ada.you, 'the first four bytes say who is speaking');
  assert.deepEqual([...bytes.slice(4)], [1, 0, 7, 200, 201, 202], 'and the rest is what they sent, untouched');

  // Leaving the place takes the voice connection with it.
  const closed = new Promise((resolve) => { adaVoice.onclose = resolve; });
  ada.leave(); await closed;
  assert.equal(ada.voice, null);
});

test('where a place has no voice, a client is told nothing of it and does not ask', async (t) => {
  const server = await startServer({ place: PLACE });
  const [ada] = await clients(server, ['ada@example.com']);
  t.after(async () => { ada.close(); await server.stop(); });
  const adaIn = next(ada, 'welcome'); ada.enter({ name: 'Ada', colour: '#2ee6ff' }, START);
  assert.equal((await adaIn).voice, null);
  assert.equal(ada.askForVoice(), false);
});

test('a server cannot send a page anywhere but a WebSocket for voice, and nonsense about voice is no voice', async (t) => {
  let socket;
  class FakeSocket { constructor() { socket = this; this.readyState = 1; this.sent = []; setTimeout(() => this.onopen && this.onopen(), 0); } send(m) { this.sent.push(JSON.parse(m)); } close() { this.readyState = 3; } }
  const net = wwwadConnect({ url: 'wss://example.org/town/ws', WebSocket: FakeSocket });
  t.after(() => net.close());
  const given = []; net.on('voice', ({ url }) => given.push(url));
  await next(net, 'status', (s) => s.state === 'open');
  net.enter({ name: 'Ada' }, START);
  const say = (m) => socket.onmessage({ data: JSON.stringify(m) });

  say({ type: 'voice', url: 'voice?ticket=early' });
  assert.deepEqual(given, [], 'an address before we are present is not one we asked for');

  for (const nonsense of [undefined, null, 'yes', 12, {}, { radius: 0 }, { radius: -3 }, { radius: 'far' }, { radius: Infinity }]) {
    say({ type: 'welcome', v: 1, you: 7, people: [], voice: nonsense });
    assert.equal(net.voice, null, JSON.stringify(nonsense) + ' is not voice');
    assert.equal(net.askForVoice(), false);
  }
  say({ type: 'welcome', v: 1, you: 7, people: [], voice: { radius: 9, voices: 'many', bytes_per_second: -1 } });
  assert.deepEqual(net.voice, { radius: 9, voices: 4, bytesPerSecond: 6000, messageBytes: 1200 }, 'a radius is voice, and what else makes no sense has its usual value');
  assert.equal(net.askForVoice(), true);
  assert.deepEqual(socket.sent.at(-1), { type: 'voice' });

  say({ type: 'voice', url: 'voice?ticket=abc' });
  say({ type: 'voice', url: 'wss://sound.example.net/v?t=1' });
  assert.deepEqual(given, ['wss://example.org/town/voice?ticket=abc', 'wss://sound.example.net/v?t=1'],
    'a relative address is opened beside this connection, even under a path; a whole one, on another host, is followed as it is');
  given.length = 0;
  for (const bad of ['https://example.org/voice', 'javascript:alert(1)', 'data:text/plain,hello', 'file:///etc/passwd', '', null, 7, { href: 'wss://x' }, 'ws://[not a host'])
    say({ type: 'voice', url: bad });
  assert.deepEqual(given, [], 'nothing but ws: and wss: is handed to the page');
});

// --- avatars: figures of a visitor's own ---------------------------------------------------------------------------
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
// The test place, as a site that takes avatars would have it.
function avatarPlace() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-test-')), 'place.json');
  fs.writeFileSync(file, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(PLACE, 'utf8')), { avatars: true })));
  return file;
}
const figureFile = (name) => fs.readFileSync(path.join(__dirname, '..', '..', 'test', 'avatars', name + '.glb'));
const refusal = (promise) => promise.then(() => assert.fail('it was taken'), (err) => err.message);

test('a figure is sent and taken, and once its wearer comes back in it the others are told and can fetch it', async (t) => {
  const server = await startServer({ place: avatarPlace() });
  const [ada, ben] = await clients(server, ['ada@example.com', 'ben@example.com']);
  t.after(async () => { ada.close(); ben.close(); await server.stop(); });
  const walker = figureFile('walker'), hash = crypto.createHash('sha256').update(walker).digest('hex');

  const benIn = next(ben, 'welcome');
  ben.enter({ name: 'Ben' }, START);
  assert.deepEqual((await benIn).avatars, { maxBytes: 262144, held: false }, 'someone with no figure is told that the place takes them');

  // Ada's page has a figure from an earlier visit, which this server does not hold: she is told, and nobody else is told of it.
  let adaIn = next(ada, 'welcome'), benSees = next(ben, 'join');
  ada.enter({ name: 'Ada', avatar: hash }, START);
  assert.equal((await adaIn).avatars.held, false);
  assert.deepEqual((await benSees).appearance, { name: 'Ada' });
  assert.equal((await fetch(wwwadAvatarAddress(server.ws, hash))).status, 404);

  // So the file is sent, a typed array as a bot would have it...
  const taken = await ada.sendAvatar(new Uint8Array(walker));
  assert.equal(taken.avatar, hash);
  assert.equal(taken.report.triangles, 702);
  // ...and she enters again as she was, which reconnects. Now it is held, and Ben is told.
  adaIn = next(ada, 'welcome'); benSees = next(ben, 'join', (p) => p.appearance.name === 'Ada');
  ada.enter({ name: 'Ada', avatar: hash }, START);
  assert.equal((await adaIn).avatars.held, true);
  assert.equal(ada.avatars.held, true);
  assert.equal((await benSees).appearance.avatar, hash);
  const plain = await fetch(wwwadAvatarAddress(server.ws, hash));
  assert.equal(plain.status, 200);
  assert.equal(Buffer.from(await plain.arrayBuffer()).subarray(0, 4).toString(), 'WWAV');

  // The same file from someone else is taken at once, with the same report; an ArrayBuffer does as well as a typed array.
  assert.deepEqual(await ben.sendAvatar(walker.buffer.slice(walker.byteOffset, walker.byteOffset + walker.length)), taken);
});

test('a figure that is not taken is refused with a reason, and sending has its limits', async (t) => {
  const server = await startServer({ place: avatarPlace() });
  const [ada] = await clients(server, ['ada@example.com']);
  t.after(async () => { ada.close(); await server.stop(); });

  assert.match(await refusal(ada.sendAvatar(figureFile('walker'))), /takes no avatars/, 'not before entering');
  const adaIn = next(ada, 'welcome');
  ada.enter({ name: 'Ada' }, START);
  await adaIn;

  assert.equal(await refusal(ada.sendAvatar(Buffer.concat([Buffer.from('glTF'), Buffer.alloc(30)]))), 'glTF version 0; only version 2 is read', 'the reader\'s own reason');
  // Too big a file is not sent at all: the server would only close the connection on it.
  assert.equal(await refusal(ada.sendAvatar(new Uint8Array(262145))), 'file: 262145 bytes, limit 262144');
  assert.equal(await refusal(ada.sendAvatar('walker.glb')), 'that is not a file');
  // One at a time.
  const first = ada.sendAvatar(figureFile('cat'));
  assert.equal(await refusal(ada.sendAvatar(figureFile('walker'))), 'another file is still being sent');
  assert.equal((await first).report.triangles > 0, true);
  // Five straight away (two so far), and then the server asks for patience: the limit is the account's.
  for (const name of ['boxes', 'cartographer', 'walker']) await ada.sendAvatar(figureFile(name));
  assert.match(await refusal(ada.sendAvatar(figureFile('walker'))), /too often/);
  // What was asked for on a connection that goes is not left waiting for ever.
  const lost = refusal(ada.sendAvatar(figureFile('walker')));
  ada.leave();
  assert.match(await lost, /lost|too often/);
});

test('where a place takes no avatars, a client is told nothing of them and sends none', async (t) => {
  const server = await startServer({ place: PLACE });
  const [ada] = await clients(server, ['ada@example.com']);
  t.after(async () => { ada.close(); await server.stop(); });
  const adaIn = next(ada, 'welcome');
  ada.enter({ name: 'Ada', avatar: 'a'.repeat(64) }, START);
  assert.equal((await adaIn).avatars, null);
  assert.equal(ada.avatars, null);
  assert.match(await refusal(ada.sendAvatar(figureFile('walker'))), /takes no avatars/);
});

test('a client is told that a place takes avatars as it connects, and someone signed in sends a figure before entering', async (t) => {
  // Decision 34: a figure is chosen, checked and looked at before joining in, and worn from the first hello.
  const server = await startServer({ place: avatarPlace() });
  const stranger = wwwadConnect({ url: server.ws });
  const strangerSees = next(stranger, 'watching');
  const [ada, ben] = await clients(server, ['ada@example.com', 'ben@example.com']);
  t.after(async () => { stranger.close(); ada.close(); ben.close(); await server.stop(); });
  assert.deepEqual((await strangerSees).avatars, { maxBytes: 262144, held: false });
  assert.match(await refusal(stranger.sendAvatar(figureFile('cat'))), /sign in first/);
  const benIn = next(ben, 'welcome');
  ben.enter({ name: 'Ben' }, START);
  await benIn;
  assert.deepEqual(ada.avatars, { maxBytes: 262144, held: false });
  assert.equal(ada.you, null);
  const { avatar } = await ada.sendAvatar(figureFile('cat'));
  assert.equal(ada.you, null);
  assert.equal((await fetch(wwwadAvatarAddress(server.ws, avatar))).status, 200);
  const adaIn = next(ada, 'welcome'), benSees = next(ben, 'join', (p) => p.appearance.name === 'Ada');
  ada.enter({ name: 'Ada', avatar }, START);
  assert.equal((await adaIn).avatars.held, true);
  assert.equal((await benSees).appearance.avatar, avatar);
  // Asked for between "watching" and "welcome", as a page does whose connection has come back with a file waiting: its hello
  // has gone already, and "welcome", which comes on the same connection, must not lose the asking. (It did.)
  const [cy] = await clients(server, ['cy@example.com']);
  t.after(() => cy.close());
  let sent = null; cy.on('watching', () => { sent = cy.sendAvatar(figureFile('walker')); });
  const cyIn = next(cy, 'welcome');
  cy.enter({ name: 'Cy' }, START);
  await cyIn;
  assert.match((await sent).avatar, /^[0-9a-f]{64}$/);
});

test('a client says when it is on its way back in after a change of its own, and not when the connection was lost', async (t) => {
  // For the voice code, which keeps a microphone open across the one and lets it go at the other.
  let server = await startServer({ place: PLACE });
  const [ada] = await clients(server, ['ada@example.com']);
  t.after(async () => { ada.close(); await server.stop(); });
  let adaIn = next(ada, 'welcome');
  ada.enter({ name: 'Ada' }, START);
  assert.equal(ada.changing, false, 'entering for the first time is no change');
  await adaIn;
  const states = []; ada.on('status', ({ state }) => states.push([state, ada.changing]));
  adaIn = next(ada, 'welcome');
  ada.enter({ name: 'Ada Lovelace' }, START);
  assert.equal(ada.changing, true);
  await adaIn;
  assert.equal(ada.changing, false, 'back in');
  assert.deepEqual(states, [['connecting', true], ['open', true], ['present', false]]);
  states.length = 0;
  const lost = next(ada, 'status', ({ state }) => state === 'closed');
  const port = server.port; await server.stop(); await lost;
  assert.deepEqual(states[0], ['closed', false], 'a server that went away is a connection lost');
  server = await startServer({ place: PLACE, port });
  await next(ada, 'welcome', () => true, 20000);
  assert.ok(states.every(([, changing]) => !changing), 'and coming back from that is no change of its own: ' + JSON.stringify(states));
  // Changing, and the server is not there to come back to.
  const down = next(ada, 'status', ({ state }) => state === 'closed', 20000);
  const stopping = server.stop();
  ada.enter({ name: 'Ada' }, START);
  await down; await stopping;
  assert.equal(ada.changing, false, 'a change that found no server is a connection lost');
  server = await startServer({ place: PLACE, port });
});

test('a bot sends a figure and wears it, as anyone does', async (t) => {
  const key = 'k'.repeat(40);
  const server = await startServer({ place: avatarPlace(), bots: { Echo: key } });
  const bot = wwwadConnect({ url: server.ws, headers: { Authorization: 'Bearer ' + key } });
  const [ada] = await clients(server, ['ada@example.com']);
  t.after(async () => { bot.close(); ada.close(); await server.stop(); });
  const adaIn = next(ada, 'welcome');
  ada.enter({ name: 'Ada' }, START);
  await adaIn;
  let botIn = next(bot, 'welcome');
  bot.enter({}, START);
  await botIn;
  const { avatar } = await bot.sendAvatar(figureFile('cat'));
  botIn = next(bot, 'welcome'); const adaSees = next(ada, 'join', (p) => p.appearance.avatar === avatar);
  bot.enter({ avatar }, START);
  assert.equal((await botIn).avatars.held, true);
  assert.equal((await adaSees).bot, true);
});

test('a hash is used only if it is written as one, and a server cannot send a file anywhere but a WebSocket', async (t) => {
  const good = 'ab12'.repeat(16);
  assert.equal(wwwadAvatarHash(good), good);
  for (const bad of [good.toUpperCase(), good.slice(1), good + '0', 'g'.repeat(64), '../' + good.slice(3), ' ' + good.slice(1), good + '\n', '', null, undefined, 7, [good], { toString: () => good }]) {
    assert.equal(wwwadAvatarHash(bad), null);
    assert.equal(wwwadAvatarAddress('wss://example.org/ws', bad), null);
  }
  assert.equal(wwwadAvatarAddress('wss://example.org/town/ws', good), 'https://example.org/town/avatar/' + good);
  assert.equal(wwwadAvatarAddress('ws://127.0.0.1:8765/ws', good), 'http://127.0.0.1:8765/avatar/' + good);
  assert.equal(wwwadAvatarAddress('javascript:alert(1)', good), null);
  assert.equal(wwwadAvatarAddress('https://example.org/ws', good), null, 'only beside a WebSocket address');

  const opened = [], made = [];
  class FakeSocket {
    constructor(address) { opened.push(address); made.push(this); this.readyState = 1; this.sent = []; setTimeout(() => this.onopen && this.onopen(), 0); }
    send(m) { this.sent.push(m); } close() { this.readyState = 3; }
  }
  const net = wwwadConnect({ url: 'wss://example.org/town/ws', WebSocket: FakeSocket, sendAvatarMs: 300 });
  t.after(() => net.close());
  await next(net, 'status', (s) => s.state === 'open');
  const say = (m) => made[0].onmessage({ data: JSON.stringify(m) });
  net.enter({ name: 'Ada' });

  for (const nonsense of [undefined, null, 'yes', {}, { max_bytes: 0 }, { max_bytes: '262144' }, { max_bytes: -5, held: true }]) {
    say({ type: 'welcome', v: 1, you: 7, people: [], avatars: nonsense });
    assert.equal(net.avatars, null);
  }
  say({ type: 'welcome', v: 1, you: 7, people: [], avatars: { max_bytes: 1000, held: 'yes' } });
  assert.deepEqual(net.avatars, { maxBytes: 1000, held: false }, 'and only true is held');

  // An address that was not asked for opens nothing.
  say({ type: 'avatar', url: 'avatar?ticket=unasked' });
  assert.equal(opened.length, 1);
  // Asked for, and answered with addresses that are no WebSocket: nothing is opened, and the asking gives up in its time.
  const waiting = refusal(net.sendAvatar(new Uint8Array(10)));
  for (const url of ['javascript:alert(1)', 'https://example.org/steal', 'data:text/html,x', '', 7, null, { href: 'wss://x' }]) say({ type: 'avatar', url });
  assert.equal(opened.length, 1);
  assert.match(await waiting, /did not answer in time/);

  // Send a file, have the server give an address, and answer on the connection opened there. Returns the promise and that connection.
  const file = new Uint8Array([1, 2, 3]);
  async function sendAnd(url) { const promise = net.sendAvatar(file); say({ type: 'avatar', url }); await pause(5); return [promise, made.at(-1)]; }
  // A relative address is beside this connection's own, and a server may give a whole one on another host.
  let [promise, socket] = await sendAnd('avatar?ticket=abc');
  assert.equal(opened.at(-1), 'wss://example.org/town/avatar?ticket=abc');
  assert.deepEqual(socket.sent, [file], 'the file is sent as it is, once the connection is open');
  socket.onmessage({ data: JSON.stringify({ type: 'taken', avatar: good, report: 'not a report' }) });
  assert.deepEqual(await promise, { avatar: good, report: {} });
  assert.equal(socket.readyState, 3, 'and the connection is let go of');
  [promise, socket] = await sendAnd('wss://files.example.org/avatar?ticket=abc');
  assert.equal(opened.at(-1), 'wss://files.example.org/avatar?ticket=abc');
  socket.onmessage({ data: JSON.stringify({ type: 'refused', reason: '<b>a name from the file</b>' }) });
  assert.equal(await refusal(promise), '<b>a name from the file</b>', 'a reason is passed on as it came: it is for the page to show as text');
  // Nonsense for an answer is a refusal.
  for (const answer of ['not json', 'null', JSON.stringify({ type: 'taken', avatar: good.toUpperCase() }), JSON.stringify({ type: 'taken' }), JSON.stringify({ type: 'refused', reason: 7 }), JSON.stringify({ type: 'something else' })]) {
    [promise, socket] = await sendAnd('avatar?ticket=abc');
    socket.onmessage({ data: answer });
    assert.match(await refusal(promise), /makes no sense/, answer);
  }
  // And so is a connection that closes with no answer, which is what too big a file gets.
  [promise, socket] = await sendAnd('avatar?ticket=abc');
  socket.onclose();
  assert.match(await refusal(promise), /without an answer/);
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
