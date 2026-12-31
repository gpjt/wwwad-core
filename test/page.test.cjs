// The chat box, the visitors code and the portal links, in a browser, on the plainest page that can use them (test/page/):
// no 3D scene, so two browsers at once are cheap. Three parts:
//   1. alone: the page with no server behind it, served by the tools that sites' tests use
//   2. a hostile server: one played by this test, which sends the page markup, bad colours and overlong names
//   3. the real server, twice over, so that there is a portal to walk through: watching, signing in, joining in, seeing and
//      being seen, talking, a watcher's view, changing name, the portal and the Back button, signing out; and the page's
//      one static file, a picture, from a server that serves it and from one told not to
//   4. figures of a visitor's own, with the real server: someone else's, fetched and worn; and the visitor's own, chosen in
//      the You panel, refused, kept over a reload and a restart of the server, and taken off
//   node test/page.test.cjs          (npm run test:page)
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { launch, serve } = require('./tools/browser.cjs');       // the tools that sites' tests share: how a browser is started, and how a page is served with no server
const { readStatic } = require('../scripts/static.cjs');
const { startServer, asUser } = require('./server.cjs');
const { buildPage } = require('./page/build.cjs');
const { wwwadConnect } = require('../client/wwwad.js');

const PLACE = path.join(__dirname, 'page', 'place.json');
const FAKE = 'https://plain.test/';                        // where the page "is" when no real server serves it
const plain = (file) => ({ origin: FAKE, page: file, static: readStatic(PLACE) });       // the Plain as serve() wants a site described
const picture = (page) => page.evaluate(() => window.__plain.picture());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The plain form of one of the test figures (test/avatars/), made by the server's own reader as a site's server would make it.
function wwav(name) {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-avatar-')), name + '.wwav');
  execFileSync('uv', ['run', '--project', path.join(__dirname, '..', 'server'), 'python', '-m', 'wwwad_server.avatar', path.join(__dirname, 'avatars', name + '.glb'), '--plain', out], { stdio: 'pipe' });
  return out;
}

const fails = [];
const check = (name, ok, detail) => { console.log(ok ? '  ok  ' : '  FAIL', name, ok ? '' : JSON.stringify(detail === undefined ? '' : detail)); if (!ok) fails.push(name); };
// A page's errors and warnings. A refused WebSocket is not one: with no server the page must carry on alone.
function watch(page, errs) {
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/WebSocket connection to|ERR_FAILED|Failed to load resource/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
}
const ready = (page) => page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
const until = (page, js, arg) => page.waitForFunction(js, arg, { timeout: 15000 }).then(() => true, () => false);
const eventually = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return true; await sleep(100); } return false; };
const tags = (page) => page.evaluate(() => [...document.querySelectorAll('#labels .wwwad-tag')].map((t) => ({ name: t.querySelector('.wwwad-name').textContent, said: t.querySelector('.wwwad-said').textContent, colour: t.style.getPropertyValue('--c'), shown: t.style.display !== 'none', transform: t.style.transform })));
const lines = (page) => page.evaluate(() => [...document.querySelectorAll('#chat .wwwad-line')].map((l) => l.textContent));
const button = (page, cls) => page.evaluate((c) => { const b = document.querySelector('#chat .' + c); return b && !b.hidden ? b.textContent : null; }, cls);

async function alone(browser, file) {
  console.log('--- alone, with no server');
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } }), page = await context.newPage(), errs = [];
  watch(page, errs);
  const asked = []; page.on('response', (r) => asked.push([new URL(r.url()).pathname, r.status(), r.headers()['content-type'], r.headers()['x-content-type-options']]));
  await serve(page, plain(file));
  await page.goto(FAKE + '#arrive=far-side'); await ready(page);
  check('the page loads, and the link put the visitor at the place it names', await page.evaluate(() => window.__plain.me.x === 12 && window.__plain.me.z === -8), await page.evaluate(() => window.__plain.me));
  check('its picture comes from the folder place.json lists, asked for at the address the build wrote into the page', (await until(page, 'window.__plain.picture()[0] === "here"')) && JSON.stringify(await picture(page)) === JSON.stringify(['here', 96, FAKE + 'static/pictures/compass.svg']), await picture(page));
  check('sent as the server sends it: by its type, and not to be guessed at', JSON.stringify(asked.find((a) => a[0] === '/static/pictures/compass.svg')) === JSON.stringify(['/static/pictures/compass.svg', 200, 'image/svg+xml', 'nosniff']), asked);
  const others = await page.evaluate(async () => { const got = []; for (const path of ['static/pictures/missing.svg', 'static/pictures/', 'static/pictures/.hidden', 'static/', 'place.json', 'static/pictures/../../place.json', 'anything']) got.push((await fetch(path)).status); return got; });
  check('anything else asked of the site is not found, as the server would answer: not the page again', others.every((status) => status === 404), others);
  check('the client gives up on the server and says so', await until(page, 'document.body.dataset.net === "off"'), await page.evaluate(() => document.body.dataset.net));
  check('nothing of the chat or of joining in is shown', await page.evaluate(() => getComputedStyle(document.getElementById('chat')).display === 'none' && document.getElementById('who').hidden));
  await page.focus('#view'); await page.keyboard.down('ArrowLeft'); await sleep(500); await page.keyboard.up('ArrowLeft');
  check('and the visitor can still move', await page.evaluate(() => window.__plain.me.x < 11.5), await page.evaluate(() => window.__plain.me));
  check('nothing says where they are, since nobody asked', await page.evaluate(() => !document.querySelector('.wwwad-where')));
  check('with no server there is no voice, and the Plain makes no sound: no loudspeaker, arrow or microphone is shown', await page.evaluate(() => ['.wwwad-sound-on', '.wwwad-sound-more', '.wwwad-mic'].every((q) => { const b = document.querySelector(q); return !!b && b.getClientRects().length === 0; })));

  // Pictures for a site's own buttons (wwwad-icons.js): a button of words, and one that has a name already.
  const icons = await page.evaluate(() => {
    const words = document.createElement('button'), named = document.createElement('button');
    words.textContent = 'Full screen'; named.textContent = 'Places'; named.setAttribute('aria-label', 'Jump to a place'); named.title = 'Where to?';
    document.body.append(words, named);
    const back = wwwadIcon(words, 'fullscreen'); wwwadIcon(named, 'places');
    const showing = (b) => ['wwwad-off', 'wwwad-on'].map((c) => getComputedStyle(b.querySelector('.' + c)).display !== 'none').join();
    const unpressed = showing(words); words.setAttribute('aria-pressed', 'true'); const pressed = showing(words);
    let refused = ''; try { wwwadIcon(document.createElement('button'), 'toaster'); } catch (err) { refused = err.message; }
    const box = words.getBoundingClientRect();
    const got = { same: back === words, words: [words.getAttribute('aria-label'), words.title, words.textContent, words.querySelectorAll('svg').length, Math.round(box.width), Math.round(box.height)],
      named: [named.getAttribute('aria-label'), named.title, named.textContent, named.querySelectorAll('svg circle').length], unpressed, pressed, refused, styles: document.querySelectorAll('#wwwad-icons-css').length };
    words.remove(); named.remove(); return got;
  });
  check('a button of words becomes a round picture, and its words become its name for a screen reader and on hover', icons.same && JSON.stringify(icons.words) === JSON.stringify(['Full screen', 'Full screen', '', 1, 40, 40]), icons);
  check('a button that has a name keeps it', JSON.stringify(icons.named) === JSON.stringify(['Jump to a place', 'Where to?', '', 1]), icons);
  check('the picture follows aria-pressed', icons.unpressed === 'true,false' && icons.pressed === 'false,true', icons);
  check('a picture that does not exist is refused, with the ones that do', /toaster/.test(icons.refused) && /places, fullscreen, sound, more, microphone/.test(icons.refused), icons.refused);
  check('the styles are put in the page once', icons.styles === 1, icons.styles);

  // The readout of where the visitor stands, asked for in the page's address: it needs no server and no sign-in.
  const visit = async (hash) => { await page.goto('about:blank'); await page.goto(FAKE + hash); await ready(page); };      // by way of an empty page, or a change of # alone would not load the page afresh
  const where = () => page.evaluate(() => { const el = document.querySelector('.wwwad-where'); return el && !el.hidden ? el.querySelector('span').textContent : null; });
  await visit('#arrive=far-side&position=on');
  check('asked for in the address, it gives the place they arrived at and the way they face, in the protocol\'s degrees', (await where()) === '12, 0, -8 yaw 90', await where());
  await page.focus('#view'); await page.keyboard.down('ArrowLeft'); await sleep(500); await page.keyboard.up('ArrowLeft'); await sleep(300);
  const moved = await where(), at = await page.evaluate(() => window.__plain.me);
  check('it follows them as they move, to a tenth of a metre', moved === (+at.x.toFixed(1)) + ', 0, -8 yaw ' + Math.round(((at.yaw * 180 / Math.PI) % 360 + 360) % 360) % 360 && at.x < 11.5, { moved, at });
  await visit('#arrive=far-side');
  check('it is remembered: the same page without the request still shows it', (await where()) === '12, 0, -8 yaw 90', await where());
  await page.click('.wwwad-where .wwwad-where-hide');
  check('Hide puts it away', (await where()) === null);
  await visit('#arrive=far-side');
  check('and it stays away', (await where()) === null);
  await visit('#position=on'); const back = await where(); await visit('#position=off');
  check('the address can bring it back and send it away again', back === '0, 0, 0 yaw 0' && (await where()) === null, back);
  check('no errors or warnings', errs.length === 0, errs);
  await context.close();
}

async function hostile(browser, file) {
  console.log('--- a hostile server');
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } }), page = await context.newPage(), errs = [];
  watch(page, errs);
  const BAD_NAME = '<img src=x onerror="window.__pwned=1">', LONG = 'A'.repeat(300), SNEAKY = '‮evil\u0007\n​  name';
  const person = (id, name, colour, x, avatar) => ({ id, appearance: { name, colour, avatar }, p: [x, 0, 3], yaw: 0 });
  let socket = null; const got = [];
  await serve(page, plain(file));
  // Figures, from a server that is not to be trusted with them. Three hashes that are written as hashes: at the first is a real
  // figure, at the second one cut short, at the third nothing a figure could be. And three "hashes" that are something else.
  const REAL = '1'.repeat(64), SHORT = '2'.repeat(64), NOISE = '3'.repeat(64), walkerPlain = fs.readFileSync(wwav('walker'));
  const figureAsks = [];
  await page.route((url) => /avatar/.test(url.pathname) || url.hostname !== 'plain.test', (route) => {
    const at = new URL(route.request().url()); figureAsks.push(at.host + at.pathname);
    const body = { ['/avatar/' + REAL]: walkerPlain, ['/avatar/' + SHORT]: walkerPlain.subarray(0, 400), ['/avatar/' + NOISE]: Buffer.from('<script>window.__pwned=4</script>') }[at.pathname];
    return body && at.hostname === 'plain.test' ? route.fulfill({ status: 200, contentType: 'application/octet-stream', body }) : route.fulfill({ status: 404, body: 'Not found' });
  });
  await page.routeWebSocket(/\/ws$/, (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      const m = JSON.parse(raw); got.push(m);
      if (m.type === 'hello') ws.send(JSON.stringify({ type: 'welcome', v: 1, you: 'me', p: [0, 0, 0], yaw: 0, watchers: 0, people: [
        person('a', BAD_NAME, 'red;background:url(https://evil.example/x)', -3, SHORT), person('b', LONG, '#12', 0, '../../static/pictures/compass.svg'), person('c', SNEAKY, 'javascript:alert(1)', 3, NOISE), person('d', '\u0007​', '#ABCDEF', 6, REAL), person({ not: 'an id' }, 'ghost', '#ffffff', 9), { id: 'e', appearance: 'nonsense', p: [0, 'x', 0] }] }));
    });
    ws.send(JSON.stringify({ type: 'watching', v: 1, sign_in: true, account: { name: '<i>Ada</i>' + LONG }, people: [person(1, BAD_NAME, 'expression(alert(1))', 2)] }));
  });
  await page.goto(FAKE); await ready(page);
  check('a watcher is shown the one figure the server names', await until(page, 'window.__plain.net.drawn === 1'));
  let t = await tags(page);
  check('a name that is markup is shown as its text, cut to 24 characters', t.length === 1 && t[0].name === BAD_NAME.slice(0, 24).trim(), t);
  check('a colour that is not #rrggbb is not used', t[0].colour === '#f5f0e4', t);
  await page.click('#chat .wwwad-join');
  check('the account name the server gives is offered as text, cut to length', (await until(page, '!document.getElementById("who").hidden')) && (await page.inputValue('#name')) === '<i>Ada</i>' + 'A'.repeat(14), await page.inputValue('#name'));
  await page.fill('#name', 'Ada'); await page.press('#name', 'Enter');
  check('she joins in', await until(page, 'document.body.dataset.net === "on"'));
  check('the hello carries her name, a colour and where she is', (() => { const h = got.find((m) => m.type === 'hello'); return !!h && h.v === 1 && h.appearance.name === 'Ada' && /^#[0-9a-f]{6}$/.test(h.appearance.colour) && h.at.p.length === 3; })(), got);
  check('of six people, the four that make sense are drawn', await until(page, 'window.__plain.net.drawn === 4'), await page.evaluate(() => window.__plain.others()));
  t = await tags(page);
  check('names: markup as text, 300 letters cut to 24, direction marks and control characters gone, nothing left becomes "Visitor"', JSON.stringify(t.map((x) => x.name)) === JSON.stringify([BAD_NAME.slice(0, 24).trim(), 'A'.repeat(24), 'evil name', 'Visitor']), t.map((x) => x.name));
  check('colours: three bad ones replaced, a good one kept in lower case', JSON.stringify(t.map((x) => x.colour)) === JSON.stringify(['#f5f0e4', '#f5f0e4', '#f5f0e4', '#abcdef']), t.map((x) => x.colour));
  check('and the colours the page draws with are the cleaned ones', await page.evaluate(() => window.__plain.others().every((v) => /^#[0-9a-f]{6}$/.test(v.colour))));
  socket.send(JSON.stringify({ type: 'say', id: 'a', text: '<script>window.__pwned=2</script><b onmouseover="window.__pwned=3">hi</b>' + 'z'.repeat(400), t: 1 }));
  socket.send(JSON.stringify({ type: 'say', id: 'nobody', text: 'from no one', t: 1 }));
  socket.send(JSON.stringify({ type: 'join', id: 'f', appearance: { name: '</span><iframe src="https://evil.example">' }, p: [1, 0, -3], yaw: 0 }));
  socket.send(JSON.stringify({ type: 'move', id: 'a', p: [1e999, 0, 0], yaw: 'north' }));
  socket.send('not json at all'); socket.send(JSON.stringify(['an', 'array'])); socket.send(JSON.stringify({ type: 'from_the_future', anything: true }));
  check('what is said arrives as text, in the chat and over the speaker, cut to 280 characters', (await until(page, () => [...document.querySelectorAll('#chat .wwwad-line')].some((l) => l.textContent.includes('<script>')))) && (await tags(page))[0].said.length === 280, await tags(page));
  check('the chat line names the arrival as text', (await lines(page)).some((l) => l === '</span><iframe src="http arrived'), await lines(page));
  check('a line from someone the server never named is not shown', !(await lines(page)).some((l) => l.includes('from no one')), await lines(page));
  check('nothing the server sent became an element, and none of its script ran', await page.evaluate(() => document.querySelectorAll('#labels img, #chat img, iframe, #labels b, #labels i, #chat i, #chat script, #labels script, [onmouseover], [onerror]').length === 0 && window.__pwned === undefined));
  socket.send(JSON.stringify({ type: 'join', id: 'g', appearance: { name: 'Gus', avatar: '//evil.example/' + 'a'.repeat(49) }, p: [2, 0, -3], yaw: 0 }));       // 64 characters, and an address on another host if it were used as it came
  socket.send(JSON.stringify({ type: 'join', id: 'h', appearance: { name: 'Hal', avatar: REAL.toUpperCase().replace(/1/g, 'A') }, p: [3, 0, -3], yaw: 0 }));
  socket.send(JSON.stringify({ type: 'join', id: 'i', appearance: { name: 'Ida', avatar: { toString: REAL } }, p: [4, 0, -3], yaw: 0 }));
  check('of the figures the server names, the one that is a figure is worn', await until(page, () => window.__plain.others().filter((v) => v.wears).length === 1 && window.__plain.others().find((v) => v.wears).id === 'd'), await page.evaluate(() => window.__plain.others()));
  await sleep(300);
  check('one cut short, and one that is not a figure at all, are not: their wearers are drawn as anyone', await page.evaluate(() => window.__plain.net.drawn === 8 && window.__plain.others().filter((v) => v.wears).length === 1), await page.evaluate(() => window.__plain.others()));
  check('only what is written as a hash was asked for, and only of this site', JSON.stringify(figureAsks.slice().sort()) === JSON.stringify(['plain.test/avatar/' + REAL, 'plain.test/avatar/' + SHORT, 'plain.test/avatar/' + NOISE]), figureAsks);
  check('a move to nowhere is ignored', await page.evaluate(() => window.__plain.others().every((v) => v.at.every(Number.isFinite))), await page.evaluate(() => window.__plain.others()));
  check('no errors or warnings', errs.length === 0, errs);
  await context.close();
}

async function real(browser, file) {
  const BOT_KEY = 'a-key-for-the-bot-in-the-page-test';
  const here = await startServer({ place: PLACE, page: file, bots: { Echo: BOT_KEY } }), there = await startServer({ place: PLACE, page: file });      // the same place twice: a portal needs somewhere to lead
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
  await asUser(context, 'ada@example.com');
  await context.addInitScript((portal) => { window.__PLAIN_TEST__ = { portal }; }, ':' + there.port + '/');
  const page = await context.newPage(), errs = [];
  watch(page, errs);

  console.log('--- the real server: watching');
  const sent = page.waitForResponse((r) => r.url().endsWith('/static/pictures/compass.svg'), { timeout: 15000 });
  await page.goto(here.http); await ready(page);
  check('the page connects as a watcher', await until(page, 'document.body.dataset.net === "watch"'), await page.evaluate(() => document.body.dataset.net));
  const response = await sent, headers = response.headers();
  check('the server sends the page its picture, from the folder the place lists', response.status() === 200 && (await until(page, 'window.__plain.picture()[0] === "here"')) && JSON.stringify(await picture(page)) === JSON.stringify(['here', 96, here.http + 'static/pictures/compass.svg']), [response.status(), await picture(page)]);
  check('by its type, not to be guessed at, and to be asked about again before it is used again', headers['content-type'] === 'image/svg+xml' && headers['x-content-type-options'] === 'nosniff' && headers['cache-control'] === 'no-cache' && /^W\/"/.test(headers.etag || ''), headers);
  await page.goto(here.http + 'index.html#arrive=far-side'); await ready(page);
  check('and the same when the page is asked for by its file name', (await until(page, 'window.__plain.picture()[0] === "here"')) && (await picture(page))[2] === here.http + 'static/pictures/compass.svg', await picture(page));
  await page.goto(here.http); await ready(page);
  check('the button offers to sign in, and there is no Chat button', (await button(page, 'wwwad-join')) === 'Sign in with Google' && await page.evaluate(() => getComputedStyle(document.querySelector('#chat .wwwad-button')).display === 'none'), await button(page, 'wwwad-join'));
  const ben = wwwadConnect({ url: here.ws, headers: { Cookie: await here.cookieFor('ben@example.com') } });
  const heard = [], seen = new Map(), benErrors = []; let watchers = -1;
  ben.on('error', (e) => benErrors.push(e.code)); ben.on('say', (s) => heard.push(s.text)); ben.on('watchers', (w) => { watchers = w.n; });
  ben.on('join', (p) => seen.set(p.id, p)); ben.on('leave', (p) => seen.delete(p.id));
  // His colour is not one of the six the server shows watchers (WATCHER_COLOURS in protocol.py). With one of those, the server
  // would pick his own for his disguise one time in six, and the check that a watcher is not shown it would fail by chance.
  ben.enter({ name: '<b>Ben</b>', colour: '#8d6e4a' }, { p: [3, 0, -2], yaw: 90 });
  check('a watcher sees a figure arrive', await until(page, 'window.__plain.net.drawn === 1'));
  let t = await tags(page);
  check('named as the server names people to a watcher, in a colour that is not his', /^Denizen \d+$/.test(t[0].name) && t[0].colour !== '#8d6e4a', t);
  check('he is told that one is watching', await eventually(() => watchers === 1), watchers);
  ben.say('a secret');
  check('a watcher sees that something was said, and not what', (await until(page, () => [...document.querySelectorAll('#chat .wwwad-line')].length > 0)) && !(await lines(page)).some((l) => l.includes('secret')), await lines(page));

  console.log('--- signing in and joining in');
  await page.evaluate(() => { window.__plain.me.x = 5; window.__plain.me.z = 4; });      // somewhere that is not an arrival point, to be put back at
  const back = page.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 15000 });
  await page.click('#chat .wwwad-join'); await back; await ready(page);
  check('back from signing in, the panel that asks for a name is open, with her first name offered', (await until(page, '!document.getElementById("who").hidden')) && (await page.inputValue('#name')) === 'Ada', await page.inputValue('#name'));
  check('she is where she stood, and the address bar says nothing of the sign-in', await page.evaluate(() => window.__plain.me.x === 5 && window.__plain.me.z === 4 && !/signin/.test(location.href)), await page.evaluate(() => [window.__plain.me, location.href]));
  await page.fill('#name', '  Ada   Lovelace  '); await page.click('#swatches button:nth-child(2)'); await page.press('#name', 'Enter');
  check('she is a denizen, with Chat and You buttons', (await until(page, 'document.body.dataset.net === "on"')) && (await button(page, 'wwwad-button')) === 'Chat' && (await button(page, 'wwwad-me')) === 'You' && (await button(page, 'wwwad-join')) === null);
  check('he sees her arrive where she is, under the name she typed, tidied, in the colour she picked', await eventually(() => [...seen.values()].some((p) => p.appearance.name === 'Ada Lovelace' && p.appearance.colour === '#ff2e88' && p.p[0] === 5 && p.p[2] === 4)), [...seen.values()]);
  t = await tags(page);
  check('and she now sees him as he is: his name as text, his colour', (await until(page, () => document.querySelector('#labels .wwwad-name').textContent === '<b>Ben</b>')) && (await tags(page))[0].colour === '#8d6e4a' && await page.evaluate(() => document.querySelectorAll('#labels b').length === 0), await tags(page));
  check('he is told that nobody is watching now', await eventually(() => watchers === 0), watchers);

  console.log('--- moving');
  for (let i = 1; i <= 10; i++) { ben.move([3 + i * 0.3, 0, -2], 270); await sleep(110); }
  check('he walks, and the page eases him to where he went', await until(page, () => { const v = window.__plain.others()[0]; return Math.abs(v.at[0] - 6) < 0.05 && Math.abs(v.at[2] + 2) < 0.05; }), await page.evaluate(() => window.__plain.others()));
  check('his name is placed over his disc', await page.evaluate(() => { const v = window.__plain.others()[0], m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(document.querySelector('#labels .wwwad-tag').style.transform); return !!m && Math.abs(+m[1] - sx(v.at[0])) < 2 && +m[2] < sy(v.at[1], v.at[2]) && +m[2] > sy(v.at[1] + 1.2, v.at[2]); }), await tags(page));
  await page.focus('#view'); await page.keyboard.down('ArrowRight'); await sleep(600); await page.keyboard.up('ArrowRight');
  check('she walks, and he is told', await eventually(() => [...seen.values()].some((p) => p.appearance.name === 'Ada Lovelace' && p.p[0] > 6.5 && (p.yaw + 360) % 360 === 270)), [...seen.values()]);
  await page.click('#places button:nth-child(2)');
  check('she jumps to a place by the menu, and the server lets her', (await eventually(() => [...seen.values()].some((p) => p.p[0] === 12 && p.p[2] === -8))) && (await lines(page)).every((l) => !/not sent/.test(l)), [...seen.values()]);
  ben.move([0, 0, 0], 0); await sleep(150);
  check('he jumps to a place, and the page shows him there at once, not sliding', await until(page, () => { const v = window.__plain.others()[0]; return v.at[0] === 0 && v.at[2] === 0; }), await page.evaluate(() => window.__plain.others()));
  check('the server refused him nothing', benErrors.length === 0, benErrors);

  console.log('--- talking');
  ben.say('hello <i>there</i>');
  check('what he says shows in the chat and over him, as text', (await until(page, () => [...document.querySelectorAll('#chat .wwwad-line')].some((l) => l.textContent === '<b>Ben</b>hello <i>there</i>'))) && (await tags(page))[0].said === 'hello <i>there</i>' && await page.evaluate(() => document.querySelectorAll('#chat i, #labels i').length === 0), [await lines(page), await tags(page)]);
  await page.focus('#view'); await page.keyboard.press('Enter');
  check('Enter opens the chat box', await until(page, 'window.__plain.net.chat.isOpen'));
  const before = await page.evaluate(() => [window.__plain.me.x, window.__plain.me.z]);
  await page.keyboard.type('wasd hello Ben'); await page.keyboard.press('Enter');
  check('what she types is heard, and the letters did not move her', (await eventually(() => heard.includes('wasd hello Ben'))) && JSON.stringify(before) === JSON.stringify(await page.evaluate(() => [window.__plain.me.x, window.__plain.me.z])), heard);
  check('her own line comes back to her, and the box has closed', (await until(page, () => [...document.querySelectorAll('#chat .wwwad-line')].some((l) => l.textContent === 'Ada Lovelacewasd hello Ben'))) && !(await page.evaluate(() => window.__plain.net.chat.isOpen)), await lines(page));
  for (let i = 0; i < 7; i++) { await page.keyboard.press('Enter'); await page.keyboard.type('again ' + i); await page.keyboard.press('Enter'); }
  check('talking too fast, she is told that a line was not sent', await until(page, () => [...document.querySelectorAll('#chat .wwwad-line')].some((l) => /talking too fast/.test(l.textContent))), await lines(page));

  console.log('--- a bot');
  const bot = wwwadConnect({ url: here.ws, headers: { Authorization: 'Bearer ' + BOT_KEY } });
  bot.on('watching', () => bot.enter({ name: '<i>Ada Lovelace</i>', colour: '#ffb02e' }, { p: [2, 0, 2], yaw: 0 }));
  const marks = () => page.evaluate(() => ({
    over: [...document.querySelectorAll('#labels .wwwad-tag')].map((t) => [t.querySelector('.wwwad-name').firstChild.textContent, [...t.querySelectorAll('.wwwad-name > .wwwad-bot')].map((m) => m.textContent).join()]),
    chat: [...document.querySelectorAll('#chat .wwwad-line')].filter((l) => l.querySelector('.wwwad-bot')).map((l) => [l.querySelector('b').textContent, l.querySelector('.wwwad-bot').textContent, l.lastChild.textContent]),
    figure: [...window.__plain.net.visitors.values()].map((v) => [v.name, v.bot]) }));
  check('a bot is shown under the name its owner gave it, with BOT beside the name, and nobody else is marked', (await until(page, () => !!document.querySelector('#labels .wwwad-bot'))) && JSON.stringify((await marks()).over) === JSON.stringify([['<b>Ben</b>', ''], ['Echo', 'BOT']]), await marks());
  check('the site is told which of its visitors are bots, to draw them as it likes', JSON.stringify((await marks()).figure.sort()) === JSON.stringify([['<b>Ben</b>', false], ['Echo', true]]), (await marks()).figure);
  bot.say('Ada: hello <i>Ben</i>');
  check('what a bot says is marked in the chat too, and is text like anything else', (await until(page, () => !!document.querySelector('#chat .wwwad-line .wwwad-bot'))) && JSON.stringify((await marks()).chat) === JSON.stringify([['Echo', 'BOT', 'Ada: hello <i>Ben</i>']]) && await page.evaluate(() => document.querySelectorAll('#chat i, #labels i').length === 0), (await marks()).chat);
  bot.close();
  check('and it leaves like anyone', await until(page, () => !document.querySelector('#labels .wwwad-bot')), await marks());

  console.log('--- a second browser, watching');
  const other = await browser.newContext({ viewport: { width: 700, height: 600 } }), page2 = await other.newPage(), errs2 = [];
  watch(page2, errs2);
  await page2.goto(here.http); await ready(page2);
  check('a watcher sees two figures, neither by name', (await until(page2, 'window.__plain.net.drawn === 2')) && (await tags(page2)).every((x) => /^Denizen \d+$/.test(x.name)), await tags(page2));
  check('the denizen is told there is a watcher', await until(page, () => document.querySelector('#chat .wwwad-watchers').textContent === '1 watcher'), await page.evaluate(() => document.querySelector('#chat .wwwad-watchers').textContent));
  await other.close();
  check('and that there is none when it goes', await until(page, () => document.querySelector('#chat .wwwad-watchers').textContent === ''));
  check('the watching page had no errors or warnings', errs2.length === 0, errs2);

  console.log('--- where am I, from the You panel');
  await page.click('#chat .wwwad-me');
  check('the You panel offers to show her position, unticked', await page.evaluate(() => { const row = document.querySelector('#chat .wwwad-who-where'); return !row.hidden && row.textContent === 'Show my position' && !row.querySelector('input').checked && !document.querySelector('.wwwad-where'); }));
  await page.click('#chat .wwwad-who-where input');
  const standing = await page.evaluate(() => { const m = window.__plain.me; return (+m.x.toFixed(1)) + ', ' + (+m.y.toFixed(1)) + ', ' + (+m.z.toFixed(1)) + ' yaw ' + Math.round(((m.yaw * 180 / Math.PI) % 360 + 360) % 360) % 360; });
  check('ticked, a line gives where she stands', await page.evaluate((text) => { const el = document.querySelector('.wwwad-where'); return !el.hidden && el.querySelector('span').textContent === text; }, standing), standing);
  await page.click('.wwwad-where .wwwad-where-hide');
  check('its own Hide button puts it away and unticks the box', await page.evaluate(() => document.querySelector('.wwwad-where').hidden && !document.querySelector('#chat .wwwad-who-where input').checked));
  await page.click('#chat .wwwad-who-buttons button:nth-child(2)');       // Cancel

  console.log('--- changing name, and coming back');
  await page.click('#chat .wwwad-me'); await page.fill('#name', 'Countess'); await page.click('#chat .wwwad-go');
  check('she changes her name, and he sees her leave and come back under it', await eventually(() => [...seen.values()].some((p) => p.appearance.name === 'Countess') && ![...seen.values()].some((p) => p.appearance.name === 'Ada Lovelace')), [...seen.values()]);
  await page.reload(); await ready(page);
  check('reloading, still signed in and known here, she is a denizen again without being asked', (await until(page, 'document.body.dataset.net === "on"')) && await page.evaluate(() => document.getElementById('who').hidden && document.getElementById('name').value === 'Countess'));

  console.log('--- the portal');
  await page.evaluate(() => { const m = window.__plain.me; m.x = -6; m.z = 8; });
  check('away from the portal the sign says nothing', await page.evaluate(() => !document.getElementById('door').classList.contains('on')));
  await page.focus('#view'); await page.keyboard.down('ArrowLeft');
  check('coming up to it, the sign names where it leads and the host, as a browser shows a link', await until(page, (host) => { const d = document.getElementById('door'); return d.classList.contains('on') && d.textContent === 'To the other side · ' + host; }, '127.0.0.1:' + there.port), await page.evaluate(() => document.getElementById('door').textContent));
  await page.waitForURL((u) => u.port === String(there.port), { timeout: 15000 }).catch(() => {});
  await page.keyboard.up('ArrowLeft'); await ready(page);
  check('walking in takes the browser to the other site', new URL(page.url()).port === String(there.port), page.url());
  check('she arrives at the place the link named, and the address bar keeps only that', await page.evaluate(() => window.__plain.me.x === 12 && window.__plain.me.z === -8 && location.hash === '#arrive=far-side'), await page.evaluate(() => [window.__plain.me, location.href]));
  check('he saw her leave the first site', await eventually(() => ![...seen.values()].some((p) => p.appearance.name === 'Countess')), [...seen.values()]);
  const cy = wwwadConnect({ url: there.ws, headers: { Cookie: await there.cookieFor('cy@example.com') } }), seenThere = new Map();
  cy.on('join', (p) => seenThere.set(p.id, p)); cy.on('leave', (p) => seenThere.delete(p.id));
  cy.enter({ name: 'Cy', colour: '#3dff8e' }, { p: [10, 0, -8], yaw: 0 });
  check('at the other site she is a denizen under the name and colour she carried, without being asked', (await until(page, 'document.body.dataset.net === "on"')) && await eventually(() => [...seenThere.values()].some((p) => p.appearance.name === 'Countess' && p.appearance.colour === '#ff2e88' && p.p[0] === 12)), [await page.evaluate(() => document.body.dataset.net), [...seenThere.values()]]);
  await page.goBack(); await ready(page);
  check('the Back button brings her back to the first site, a denizen, not faded out and not in the portal', (await until(page, 'document.body.dataset.net === "on"')) && new URL(page.url()).port === String(here.port) && await page.evaluate(() => { const m = window.__plain.me, p = window.__plain.PORTAL; return !window.__plain.ways.leaving && !document.getElementById('fade').classList.contains('on') && Math.hypot(m.x - p.x, m.z - p.z) >= p.inside && window.__plain.keys.size === 0; }), await page.evaluate(() => [document.body.dataset.net, window.__plain.me, location.href]));
  check('and he sees her again', await eventually(() => [...seen.values()].some((p) => p.appearance.name === 'Countess')), [...seen.values()]);

  console.log('--- a link that names someone who has not signed in');
  const stranger = await browser.newContext({ viewport: { width: 700, height: 600 } }), page3 = await stranger.newPage(), errs3 = [];
  watch(page3, errs3);
  await page3.goto(here.http + '#arrive=far-side&from=elsewhere.example&name=Mallory&colour=%23b06bff'); await ready(page3);
  check('they stay a watcher, and are offered the way to sign in', (await until(page3, () => { const b = document.querySelector('#chat .wwwad-join'); return document.body.dataset.net === 'watch' && b && !b.hidden && b.textContent === 'Sign in with Google'; })) && ![...seen.values()].some((p) => p.appearance.name === 'Mallory'), [...seen.values()]);
  check('that page had no errors or warnings', errs3.length === 0, errs3);
  await stranger.close();

  console.log('--- signing out, and the server going away');
  await page.click('#chat .wwwad-me'); await page.click('#chat .wwwad-out'); await ready(page);
  check('signing out makes her a watcher, offered sign-in again', (await until(page, () => { const b = document.querySelector('#chat .wwwad-join'); return document.body.dataset.net === 'watch' && b && !b.hidden && b.textContent === 'Sign in with Google'; })) && await eventually(() => ![...seen.values()].some((p) => p.appearance.name === 'Countess')), [...seen.values()]);
  await page.reload(); await ready(page);
  check('and reloading does not bring her back in', (await until(page, 'window.__plain.net.drawn === 1')) && await page.evaluate(() => document.body.dataset.net === 'watch'));
  ben.close(); cy.close();
  check('when he goes, the page is told', await until(page, 'window.__plain.net.drawn === 0 && window.__plain.net.visitors.size === 0'));
  await here.stop();
  check('when the server goes, the page says so and carries on', (await until(page, 'document.body.dataset.net === "off"')) && await page.evaluate(() => { const x = window.__plain.me.x; window.__plain.goTo(1); return window.__plain.me.x !== x; }));
  check('no errors or warnings', errs.length === 0, errs);
  await context.close(); await there.stop();

  console.log('--- a server told to leave the static files to a web server, with none in front of it');
  const bare = await startServer({ place: PLACE, page: file, serveStatic: false });
  const lone = await browser.newContext({ viewport: { width: 900, height: 700 } }), page4 = await lone.newPage(), errs4 = [];
  watch(page4, errs4);
  const refused = page4.waitForResponse((r) => r.url().endsWith('/static/pictures/compass.svg'), { timeout: 15000 });
  await page4.goto(bare.http); await ready(page4);
  check('it answers that the picture is not there', (await refused).status() === 404 && (await until(page4, 'window.__plain.picture()[0] === "missing"')), await picture(page4));
  check('and the page is the Plain all the same: watching, and the visitor can move', (await until(page4, 'document.body.dataset.net === "watch"')) && await page4.evaluate(() => { const x = window.__plain.me.x; window.__plain.goTo(1); return window.__plain.me.x !== x; }));
  check('with no errors of its own', errs4.length === 0, errs4);
  await lone.close(); await bare.stop();

  console.log('--- a site whose list is of those kept out');
  const open = await startServer({ place: PLACE, page: file, blocked: ['mallory@example.com'] });
  const signInAs = async (email) => {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } }), pg = await ctx.newPage(), errs5 = [];
    await asUser(ctx, email); watch(pg, errs5);
    await pg.goto(open.http); await ready(pg);
    await until(pg, 'document.body.dataset.net === "watch"');
    const back = pg.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 15000 });
    await pg.click('#chat .wwwad-join'); await back; await ready(pg);
    return { ctx, pg, errs5 };
  };
  const newcomer = await signInAs('nobody.we.know@example.org');
  check('someone on no list signs in and is asked for a name', await until(newcomer.pg, '!document.getElementById("who").hidden'));
  await newcomer.pg.fill('#name', 'Stranger'); await newcomer.pg.press('#name', 'Enter');
  check('and joins in', await until(newcomer.pg, 'document.body.dataset.net === "on"'));
  const keptOut = await signInAs('mallory@example.com');
  check('someone on the list comes back a watcher, and is told so in words that fit either kind of list',
    (await until(keptOut.pg, () => [...document.querySelectorAll('#chat .wwwad-line')].some((l) => l.textContent === 'That Google account may not join in here, so you are still watching.')))
    && (await until(keptOut.pg, 'document.body.dataset.net === "watch"')) && await keptOut.pg.evaluate(() => document.getElementById('who').hidden), await lines(keptOut.pg));
  check('with no errors on either page', newcomer.errs5.length === 0 && keptOut.errs5.length === 0, [newcomer.errs5, keptOut.errs5]);
  await newcomer.ctx.close(); await keptOut.ctx.close();

  console.log('--- a link to the site\'s privacy page');
  // The link as a page shows it: null where there is none or it is hidden.
  const privacy = (pg) => pg.evaluate(() => { const a = document.querySelector('#chat .wwwad-privacy'); if (!a) return null;
    const shown = !a.hidden && getComputedStyle(a).display !== 'none' && a.getBoundingClientRect().width > 0;
    const seen = (e) => !e.hidden && getComputedStyle(e).display !== 'none', foot = a.parentElement;
    return { shown, text: a.textContent, href: a.getAttribute('href'), target: a.target, rel: a.rel, tag: a.tagName, clicks: getComputedStyle(a).pointerEvents,
      row: [...foot.children].filter(seen).map((e) => e.textContent), last: foot.lastElementChild === a, right: Math.round(a.getBoundingClientRect().right), wide: innerWidth }; });
  const withPrivacy = async (address, email) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 700 } }), pg = await ctx.newPage(), errs6 = [];
    if (email) await asUser(ctx, email);
    watch(pg, errs6);
    await pg.addInitScript((a) => { window.__PLAIN_TEST__ = { privacy: a }; }, address);
    await pg.goto(open.http); await ready(pg); await until(pg, 'document.body.dataset.net === "watch"');
    return { ctx, pg, errs6 };
  };
  const none = await withPrivacy(undefined);
  check('a site that gives no address has no link', (await button(none.pg, 'wwwad-join')) === 'Sign in with Google' && (await privacy(none.pg)) === null, await privacy(none.pg));
  const told = await withPrivacy('https://example.org/privacy.html', 'carol@example.org');
  await until(told.pg, () => { const a = document.querySelector('#chat .wwwad-privacy'); return a && !a.hidden; });
  let link = await privacy(told.pg);
  check('a watcher sees "Privacy" beside the button that signs in, before anything of theirs is sent', link && link.shown && link.text === 'Privacy' && link.last && link.row.join('|') === 'Sign in with Google|Privacy' && link.clicks === 'auto', link);
  check('it leads to the address the site gave, in a tab of its own, and tells that page nothing of this one', link && link.tag === 'A' && link.href === 'https://example.org/privacy.html' && link.target === '_blank' && link.rel === 'noopener noreferrer', link);
  check('and the row still fits a phone\'s width', link && link.right <= link.wide, link);
  const back6 = told.pg.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 15000 });
  await told.pg.click('#chat .wwwad-join'); await back6; await ready(told.pg);
  await until(told.pg, '!document.getElementById("who").hidden');
  await told.pg.keyboard.press('Escape'); await until(told.pg, 'document.getElementById("who").hidden');
  link = await privacy(told.pg);
  check('signed in and not yet joined in, it is still there, beside "Join in"', link && link.shown && link.row.join('|') === 'Join in|Privacy', link);
  await told.pg.click('#chat .wwwad-join');
  await until(told.pg, '!document.getElementById("who").hidden');
  link = await privacy(told.pg);
  check('while the panel is open it makes way, as the buttons do', link && !link.shown, link);
  await told.pg.fill('#name', 'Carol'); await told.pg.press('#name', 'Enter');
  await until(told.pg, 'document.body.dataset.net === "on"');
  await until(told.pg, () => document.querySelector('#chat .wwwad-watchers').textContent === '1 watcher');
  link = await privacy(told.pg);
  check('once they have joined in it is still there, last in the row, after Chat, the count of watchers and You', link && link.shown && link.last && link.row.join('|') === 'Chat|1 watcher|You|Privacy', link);
  check('and that longer row fits a phone\'s width too', link && link.right <= link.wide, link);
  await told.pg.click('#chat .wwwad-button'); await until(told.pg, 'document.querySelector("#chat").classList.contains("open")');
  link = await privacy(told.pg);
  check('it makes way for the box that chat is typed in', link && !link.shown, link);
  await told.pg.keyboard.press('Escape'); await until(told.pg, '!document.querySelector("#chat").classList.contains("open")');
  link = await privacy(told.pg);
  check('and is back when that box is shut', link && link.shown, link);
  for (const [bad, what] of [['javascript:alert(1)', 'a script'], ['data:text/html,<p>hello', 'a page written into the address'], ['', 'nothing'], [42, 'a number']]) {
    const wrong = await withPrivacy(bad);
    check('an address that is ' + what + ' makes no link', (await button(wrong.pg, 'wwwad-join')) === 'Sign in with Google' && (await privacy(wrong.pg)) === null && wrong.errs6.length === 0, [await privacy(wrong.pg), wrong.errs6]);
    await wrong.ctx.close();
  }
  const near = await withPrivacy('/privacy.html');
  await until(near.pg, () => { const a = document.querySelector('#chat .wwwad-privacy'); return a && !a.hidden; });
  check('an address on the site itself is taken too', ((await privacy(near.pg)) || {}).href === open.http + 'privacy.html', await privacy(near.pg));
  check('with no errors on any of these pages', none.errs6.length === 0 && told.errs6.length === 0 && near.errs6.length === 0, [none.errs6, told.errs6, near.errs6]);
  await none.ctx.close(); await told.ctx.close(); await near.ctx.close(); await open.stop();
}

// Figures of a visitor's own (docs/AVATARS.md), with the real server. Ada is in the browser and Ben is a client in Node, as a bot would be.
async function figures(browser, file) {
  const startHere = (port) => startServer({ place: PLACE, page: file, port });
  let here = await startHere(0);
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
  await asUser(context, 'ada@example.com');
  const page = await context.newPage(), errs = [];
  watch(page, errs);
  const fetched = [], sends = [];                          // figures the page asked the server for, and connections it opened to send one
  page.on('response', (r) => { const at = new URL(r.url()); if (at.pathname.startsWith('/avatar/')) fetched.push([at.pathname, r.status(), r.headers()['cache-control']]); });
  page.on('websocket', (ws) => { if (new URL(ws.url()).pathname === '/avatar') sends.push(ws.url()); });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-figures-'));
  const glb = (name) => path.join(__dirname, 'avatars', name + '.glb'), hashOf = (bytes) => require('crypto').createHash('sha256').update(bytes).digest('hex');
  const walker = fs.readFileSync(glb('walker')), walkerHash = hashOf(walker), catHash = hashOf(fs.readFileSync(glb('cat')));
  const row = () => page.evaluate(() => { const el = document.querySelector('#chat .wwwad-who-figure'), shown = (q) => { const e = el.querySelector(q); return !e.hidden && getComputedStyle(e).display !== 'none'; };
    return { shown: !el.hidden && getComputedStyle(el).display !== 'none', is: el.querySelector('.wwwad-figure-is').textContent, note: el.querySelector('.wwwad-figure-note').textContent, off: shown('.wwwad-figure-off'), picker: shown('.wwwad-figure-file'), markup: el.querySelectorAll('b, i, img').length }; });
  const rowIs = (text) => until(page, (t) => document.querySelector('#chat .wwwad-figure-is').textContent === t, text);
  const choose = (file) => page.setInputFiles('#chat .wwwad-figure-file', file);
  const kept = () => page.evaluate(() => { try { const k = JSON.parse(localStorage.getItem('wwwad.avatar') || 'null'); return k && Object.assign({ name: k.name, hash: k.hash, triangles: k.triangles, file: k.file.length }, k.from === undefined ? {} : { from: k.from }); } catch (err) { return 'not JSON'; } });

  console.log('--- figures: someone else\'s');
  await page.goto(here.http); await ready(page);
  const back = page.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 15000 });
  await page.click('#chat .wwwad-join'); await back; await ready(page);
  await until(page, '!document.getElementById("who").hidden'); await page.fill('#name', 'Ada'); await page.press('#name', 'Enter');
  await until(page, 'document.body.dataset.net === "on"');
  let ben = wwwadConnect({ url: here.ws, headers: { Cookie: await here.cookieFor('ben@example.com') } });
  const seen = new Map(), listen = (client) => { client.on('join', (p) => seen.set(p.id, p)); client.on('leave', (p) => seen.delete(p.id)); };
  const adaAsBenSeesHer = () => [...seen.values()].find((p) => p.appearance.name === 'Ada') || null;
  listen(ben);
  const BEN = { name: 'Ben', colour: '#8d6e4a' }, SPOT = { p: [3, 0, -2], yaw: 90 };
  ben.enter(BEN, SPOT);
  check('he arrives, drawn as the Plain draws anyone', (await until(page, 'window.__plain.net.drawn === 1')) && await page.evaluate(() => !window.__plain.others()[0].wears));
  const tagTop = () => page.evaluate(() => document.querySelector('#labels .wwwad-tag').getBoundingClientRect().bottom);
  await sleep(200); const before0 = await tagTop();
  const taken = await ben.sendAvatar(walker);
  ben.enter(Object.assign({ avatar: taken.avatar }, BEN), SPOT);
  check('he sends a file and comes back in wearing it: the page fetches the figure, and the site is handed where its points are', (await until(page, () => window.__plain.others().length === 1 && window.__plain.others()[0].wears)) && taken.avatar === walkerHash, await page.evaluate(() => window.__plain.others()));
  check('fetched once, from the address its hash makes, to be kept by the browser', JSON.stringify(fetched) === JSON.stringify([['/avatar/' + walkerHash, 200, 'public, max-age=31536000, immutable']]), fetched);
  const worn = await page.evaluate(() => { const v = [...window.__plain.net.visitors.values()][0]; return { top: v.avatar.figure.top, points: v.worn.length, numbers: [...v.worn].every(Number.isFinite), movement: v.avatar.movement }; });
  check('they are numbers, and he stands, being still', worn.numbers && worn.points > 100 && worn.movement === 'stand', worn);
  await sleep(200);
  check('his name is over the top of his own figure, which is taller than the Plain\'s', (await tagTop()) < before0 - 5, [before0, await tagTop(), worn.top]);
  ben.move([6, 0, -2], 90); await sleep(120); ben.move([9, 0, -2], 90);
  check('when he moves, it walks or runs', await until(page, () => /walk|run/.test([...window.__plain.net.visitors.values()][0].avatar.movement)), await page.evaluate(() => [...window.__plain.net.visitors.values()][0].avatar.movement));
  // Which way he looks, up or down, is handed to his figure, which tips its head by it if its file marked one (the sums are
  // tested in client/test/avatar.test.cjs). The site does nothing for it. He has just gone six metres in a tenth of a second,
  // and the server refuses a move that covers more ground than anyone could, the look with it: so it is sent until it is
  // taken, a little differently each time, since the client sends nothing that has not changed.
  const looks = async (degrees) => {
    for (let i = 0; i < 20; i++) {
      ben.move([9, 0, -2], 90, degrees + (i % 2) * 0.6);
      if (await page.waitForFunction((want) => Math.abs([...window.__plain.net.visitors.values()][0].avatar.look - want * Math.PI / 180) < 0.02, degrees, { timeout: 500 }).then(() => true, () => false)) return true;
    }
    return false;
  };
  check('when he looks up, his figure is told how far', await looks(20), await page.evaluate(() => [...window.__plain.net.visitors.values()][0].avatar.look));
  check('and when he looks down', await looks(-35), await page.evaluate(() => [...window.__plain.net.visitors.values()][0].avatar.look));
  // Someone who has not joined in is told of nobody's figure, and so fetches none.
  const other = await browser.newContext({ viewport: { width: 900, height: 700 } }), watcher = await other.newPage(), asked = [];
  watcher.on('request', (r) => { if (/avatar/.test(new URL(r.url()).pathname)) asked.push(r.url()); });
  await watcher.goto(here.http); await ready(watcher);
  check('a watcher sees two figures, each as the Plain draws anyone, and asks for no figure', (await until(watcher, 'window.__plain.net.drawn === 2')) && await watcher.evaluate(() => new Promise((done) => setTimeout(() => done(window.__plain.others().every((v) => !v.wears)), 400))) && asked.length === 0, asked);
  await other.close();
  ben.enter(BEN, SPOT);
  check('he takes it off: he is drawn as anyone again, with his name where it was', (await until(page, () => window.__plain.others().length === 1 && !window.__plain.others()[0].wears && !!document.querySelector('#labels .wwwad-tag'))) && (await sleep(200), Math.abs((await tagTop()) - before0) < 1.5), [before0, await tagTop()]);

  console.log('--- figures: the visitor\'s own');
  const NONE = 'Your avatar: site default', WALKER = 'Your avatar: walker.glb, 702 triangles';
  const change = () => page.click('#chat .wwwad-go'), cancel = () => page.click('#chat .wwwad-who-buttons >> text=Cancel'), openYou = () => page.click('#chat .wwwad-me');
  const adaWears = (hash) => eventually(() => { const a = adaAsBenSeesHer(); return a && a.appearance.avatar === hash; });
  await openYou();
  let r = await row();
  check('the You panel has a row for an avatar: none yet, a button to choose a file, nothing to take off', r.shown && r.is === NONE && !r.off && !r.picker && r.note === '', r);

  // Seeing yourself: while the panel is open the site is handed one more to draw, the visitor's own figure, in a frame.
  const mine = () => page.evaluate(() => window.__plain.self());
  const framed = () => page.evaluate(() => {
    const el = document.querySelector('.wwwad-self'), box = (e) => { const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
    return { shown: !!el && !el.hidden && el.getClientRects().length > 0, words: el ? el.textContent : '', frame: el ? box(el) : null, panel: box(document.getElementById('who')), view: box(document.getElementById('view')), scale: (document.getElementById('view').clientHeight < document.getElementById('view').clientWidth ? document.getElementById('view').clientHeight : document.getElementById('view').clientWidth) / 46 };
  });
  const apart = (a, b) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom, within = (a, b) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
  await until(page, () => !!window.__plain.self());
  let own = await mine(), f = await framed();
  const myColour = await page.evaluate(() => window.__plain.net.colour);
  check('with the panel open the site is handed her own figure to draw as well, marked as hers, in the colour she has, and as the Plain draws anyone', !!own && own.id === 'wwwad-self' && own.colour === myColour && own.wears === null && !own.worn && await page.evaluate(() => window.__plain.net.drawn === 2 && window.__plain.others().length === 1 && !window.__plain.net.visitors.has('wwwad-self')), own);
  check('a frame is drawn round where it stands, with words to say what it is, in the part of the view that the panel leaves free', f.shown && f.words === 'You, as others see you' && within(f.frame, f.view) && apart(f.frame, f.panel) && f.frame.right - f.frame.left >= 110, f);
  const middle = [(f.frame.left + f.frame.right) / 2 - (f.view.left + f.view.right) / 2, (f.frame.top + f.frame.bottom) / 2 - (f.view.top + f.view.bottom) / 2];
  check('and the figure stands where the Plain says the middle of that frame is', Math.abs(own.at[0] - middle[0] / f.scale) < 0.05 && Math.abs(own.at[2] - middle[1] / f.scale) < 0.05, [own.at, middle, f.scale]);
  const yawWas = own.yaw; await sleep(400);
  check('it turns', Math.abs((await mine()).yaw - yawWas) > 0.1, [yawWas, (await mine()).yaw]);
  await page.click('#swatches button[aria-checked="false"]');
  check('a colour picked in the panel is its colour at once, before Change', (await until(page, (was) => { const s = window.__plain.self(); return !!s && s.colour !== was && s.colour === window.__plain.net.colour; }, myColour)), [myColour, await mine()]);
  await page.setViewportSize({ width: 390, height: 780 }); await sleep(300);
  f = await framed();
  check('at a phone\'s width, where the panel fills the bottom of the view, the frame is above it', f.shown && within(f.frame, f.view) && f.frame.bottom <= f.panel.top && f.frame.right - f.frame.left >= 110, f);
  await page.setViewportSize({ width: 900, height: 700 }); await sleep(300);
  const where = await page.evaluate(() => { window.__plain.me.x = 4; window.__plain.me.z = 5; return [4, 5]; });
  await choose(glb('walker'));
  check('she chooses a file: it is sent and taken at once, and the row says what it is and how heavy', (await rowIs(WALKER)) && (r = await row()).off && r.note === '' && sends.length === 1, [await row(), sends]);
  await sleep(500);
  check('she does not wear it yet, and nothing is kept: that waits for Change', adaAsBenSeesHer().appearance.avatar === undefined && (await kept()) === null, [adaAsBenSeesHer(), await kept()]);
  check('but her own figure in the frame is the one she has chosen: she sees it before she wears it', (await until(page, (hash) => { const s = window.__plain.self(); return !!s && s.wears === hash && s.worn; }, walkerHash)), await mine());
  const moved = new Set();
  for (let i = 0; i < 130 && moved.size < 3; i++) { const s = await mine(); if (s && s.movement) moved.add(s.movement); await sleep(100); }
  check('and it stands, walks and runs by turns', ['stand', 'walk', 'run'].every((m) => moved.has(m)), [...moved]);
  await cancel(); await sleep(300);
  check('Cancel: her own figure is no longer drawn, and the frame is gone', (await mine()) === null && !(await framed()).shown && await page.evaluate(() => window.__plain.net.drawn === 1), [await mine(), await framed()]);
  await sleep(200); await openYou();
  check('Cancel: it is forgotten, and the row says she wears none', adaAsBenSeesHer().appearance.avatar === undefined && (await kept()) === null && (r = await row()).is === NONE && !r.off, [adaAsBenSeesHer(), await kept(), r]);
  // Chosen, and the panel closed before the server has answered: the answer comes late and chooses nothing.
  await page.evaluate((bytes) => { const picker = document.querySelector('#chat .wwwad-figure-file'), files = new DataTransfer(); files.items.add(new File([new Uint8Array(bytes)], 'walker.glb')); picker.files = files.files; picker.dispatchEvent(new Event('change')); [...document.querySelectorAll('#chat .wwwad-who-buttons button')].find((b) => b.textContent === 'Cancel').click(); }, [...walker]);
  await eventually(() => sends.length === 2); await sleep(500); await openYou();
  check('a file whose answer comes after the panel was closed is not chosen', (r = await row()).is === NONE && !r.off && sends.length === 2 && adaAsBenSeesHer().appearance.avatar === undefined, [r, sends]);
  await choose(glb('walker')); await rowIs(WALKER); await page.fill('#name', 'Ada Again');
  const told = () => page.evaluate(() => ({ told: window.__plain.wornTold, worn: window.__plain.net.worn && { eyes: window.__plain.net.worn.eyes, top: window.__plain.net.worn.top } }));
  let t = await told();
  check('the site has not been told that she wears anything: a figure chosen in the panel is not yet worn', t.told.length === 0 && t.worn === null, t);
  // How the site's own figure is drawn for her: a little larger or smaller than the next one's, made from the id of her
  // stay as every other page makes it (the sum is written out again here), so that a site can put her view at its eyes.
  const sizeFor = (id) => { const n = typeof id === 'number' ? Math.abs(id | 0) : [...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); return { s: 0.95 + (n * 7 % 9) / 100, tall: 0.96 + (n * 5 % 10) / 100 }; };
  const drawn = async () => { const d = await page.evaluate(() => ({ told: window.__plain.drawnTold, you: window.__plain.net.client.you, as: window.__plain.net.drawnAs, self: window.__plain.self() })); d.last = d.told[d.told.length - 1]; d.size = sizeFor(d.you); return d; };
  const heSees = (id) => { const her = [...seen.values()].find((p) => p.id === id); return her ? her.appearance.colour : null; };
  const sized = (d, figure) => !!d.last && d.last.s === d.size.s && d.last.tall === d.size.tall && d.last.colour === heSees(d.you) && d.last.figure === figure && JSON.stringify(d.as) === JSON.stringify({ s: d.size.s, tall: d.size.tall, colour: d.last.colour });      // the colour he sees her in, whatever the panel now shows
  let d = await drawn(); const stay1 = d.you, calls1 = d.told.length;
  check('but it was told, when she came in, how its own figure is drawn for her: the size every other page draws her, and her colour', sized(d, false) && d.last.colour === myColour, d);
  check('    and her own figure in the frame is that size', !!d.self && d.self.s === d.size.s && d.self.tall === d.size.tall, d);
  await change();
  check('Change: he sees her come back in wearing it, where she stood, under the name in the panel', await eventually(() => [...seen.values()].some((p) => p.appearance.name === 'Ada Again' && p.appearance.avatar === walkerHash && p.p[0] === where[0] && p.p[2] === where[1])), [...seen.values()]);
  check('the file is kept in this browser, with its hash and its name', JSON.stringify(await kept()) === JSON.stringify({ name: 'walker.glb', hash: walkerHash, triangles: 702, file: Math.ceil(walker.length / 3) * 4 }), await kept());
  check('her own figure was fetched from the server like anyone\'s, and from nowhere else', fetched.length >= 1 && fetched.every((one) => one[0] === '/avatar/' + walkerHash && one[1] === 200), fetched);
  check('and the site is told what she is seen as, once: the figure, with where it sees from (nine tenths of the way up, since the file marks no eyes) and how far it reaches',
    (await until(page, () => window.__plain.wornTold.length === 1)) && (t = await told()).told[0].marked === false && t.told[0].top > 1.7 && JSON.stringify(t.told[0].eyes) === JSON.stringify([0, 0.9 * t.told[0].top, 0])
    && t.told[0].fore > 0.1 && t.told[0].fore < 0.25 && t.told[0].aft > 0.1 && t.told[0].aft < 0.25 && !!t.worn && t.worn.top === t.told[0].top, t);
  d = await drawn(); const stay2 = d.you;
  check('    with the size the Plain would draw her now, this being a new stay, and the colour she changed to', stay2 !== stay1 && sized(d, true) && d.told.length > calls1 && d.last.colour !== myColour, d);
  await openYou(); await page.fill('#name', 'Ada'); await change();
  await adaWears(walkerHash); await sleep(300);
  check('a change of name alone tells the site of no other figure', (t = await told()).told.length === 1, t);
  d = await drawn();
  check('    but it is a new stay, and the site is told the size she is drawn now', d.you !== stay2 && sized(d, true), d);
  check('and Change with nothing chosen leaves her in it', (await adaWears(walkerHash)) && (await kept()).hash === walkerHash, adaAsBenSeesHer());

  await openYou();
  const sentBefore = sends.length;
  const bad = path.join(folder, 'bad.glb'); fs.writeFileSync(bad, Buffer.concat([Buffer.from('glTF'), Buffer.alloc(30)]));
  await choose(bad);
  check('a file that is no figure is refused, with the reader\'s reason', await until(page, () => document.querySelector('#chat .wwwad-figure-note').textContent === 'Not taken: glTF version 0; only version 2 is read'), await row());
  const big = path.join(folder, 'big.glb'); fs.writeFileSync(big, Buffer.alloc(300 * 1024));
  await choose(big);
  check('and one that is too big is not sent at all', (await until(page, () => document.querySelector('#chat .wwwad-figure-note').textContent === 'Not taken: file: 307200 bytes, limit 262144')) && sends.length === sentBefore + 1, [await row(), sends]);
  check('the row still says what she wears, and she wears it', (r = await row()).is === WALKER && (await kept()).hash === walkerHash && adaAsBenSeesHer().appearance.avatar === walkerHash, r);
  await cancel();                                          // the panel is shut here: the restart below no longer shuts it

  console.log('--- figures: from an address');
  // A host that is not this site's, made up here: the page asks it for files as a visitor's page would ask wherever they keep theirs.
  const boxes = fs.readFileSync(glb('boxes')), boxesHash = hashOf(boxes), HOST = 'https://figures.example', askedOf = [];
  const lets = { 'access-control-allow-origin': '*' };      // what a host sends to let other sites' pages read from it
  await page.route(HOST + '/**', (route) => {
    const q = route.request(), name = new URL(q.url()).pathname; askedOf.push({ name, headers: q.headers() });
    if (name === '/boxes.glb') return route.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: lets, body: boxes });
    // A host that does not let other sites' pages read from it. The refusal itself is the browser's, and is not made here (the
    // test tool lets every answer it makes through): what the page sees is a read that failed with no reason given, as this is.
    if (name === '/shut/boxes.glb') return route.abort('failed');
    if (name === '/big.glb') return route.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: lets, body: Buffer.alloc(300 * 1024) });
    if (name === '/bad.glb') return route.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: lets, body: fs.readFileSync(bad) });
    return route.fulfill({ status: 404, headers: lets, body: 'not here' });
  });
  // The server is started again first. It allows an account five files at once and then one every thirty seconds, and this
  // test sends more than that; her page comes back by itself and sends her figure again, as the next part looks at closely.
  ben.close(); seen.clear();
  await here.stop(); here = await startHere(here.port);
  ben = wwwadConnect({ url: here.ws, headers: { Cookie: await here.cookieFor('ben@example.com') } }); listen(ben); ben.enter(BEN, SPOT);
  await adaWears(walkerHash); await until(page, 'document.body.dataset.net === "on"');
  await openYou();
  const urlBox = () => page.evaluate(() => { const box = document.querySelector('#chat .wwwad-figure-url'); return { shown: box.getClientRects().length > 0, value: box.value }; });
  const note = (text) => until(page, (t) => document.querySelector('#chat .wwwad-figure-note').textContent === t, text);
  const fetchFrom = async (address) => { await page.fill('#chat .wwwad-figure-url', address); await page.click('#chat .wwwad-figure-fetch'); };
  check('the box for an address is not shown until it is askedOf for', !(await urlBox()).shown, await urlBox());
  await page.click('#chat .wwwad-figure-address');
  check('"From an address" shows a box for one, empty, and a button to fetch it', (r = await urlBox()).shown && r.value === '' && await page.evaluate(() => document.querySelector('#chat .wwwad-figure-fetch').getClientRects().length > 0), r);
  const sentAddr = sends.length;
  await fetchFrom('walker.glb');
  check('what is not an address is not askedOf for', await note('Not taken: that is not an address'), await row());
  await fetchFrom('http://figures.example/boxes.glb');
  check('nor an address that is not https', await note('Not taken: the address must begin with https://'), await row());
  await fetchFrom('https://github.com/someone/figures/blob/main/boxes.glb');
  check('nor a file\'s page on GitHub, of which it says what to use instead', await note('Not taken: that is the file\'s page on GitHub and not the file: use the address its Raw button gives'), await row());
  check('    and for none of those was anything askedOf of anyone', askedOf.length === 0 && sends.length === sentAddr, [askedOf, sends.length]);
  await fetchFrom(HOST + '/shut/boxes.glb');
  check('a host that does not let other sites\' pages read from it: it says so, as far as a page can know', await note('Not taken: it could not be read: check the address, and that its host lets other sites read it'), await row());
  await fetchFrom(HOST + '/nothing.glb');
  check('a file that is not there', await note('Not taken: the host answered 404, and nothing was read'), await row());
  await fetchFrom(HOST + '/big.glb');
  check('a file that is too big is not sent to the server', (await until(page, () => /^Not taken: file: (307200|more than 262144) bytes, limit 262144$/.test(document.querySelector('#chat .wwwad-figure-note').textContent))) && sends.length === sentAddr, [await row(), sends.length]);
  await fetchFrom(HOST + '/bad.glb');
  check('a file that is no figure is sent, and refused with the reader\'s reason', (await note('Not taken: glTF version 0; only version 2 is read')) && sends.length === sentAddr + 1, [await row(), sends.length]);
  check('through all of that she wears what she wore', (r = await row()).is === WALKER && adaAsBenSeesHer().appearance.avatar === walkerHash, r);
  check('the host is sent no cookie, and is not told which page asks', askedOf.length >= 4 && askedOf.every((q) => q.headers.cookie === undefined && q.headers.referer === undefined), askedOf.map((q) => [q.name, q.headers.cookie, q.headers.referer]));
  await fetchFrom(HOST + '/boxes.glb');
  check('a figure at an address is fetched, sent and taken, and the row says what it is', (await until(page, () => /^Your avatar: boxes\.glb, \d+ triangles$/.test(document.querySelector('#chat .wwwad-figure-is').textContent))) && (r = await row()).note === '' && sends.length === sentAddr + 2, [await row(), sends.length]);
  check('    and her own figure in the frame is that one', await until(page, (hash) => { const s = window.__plain.self(); return !!s && s.wears === hash && s.worn; }, boxesHash), await mine());
  await sleep(300);
  check('    and she does not wear it until Change', adaAsBenSeesHer().appearance.avatar === walkerHash && (await kept()).hash === walkerHash, adaAsBenSeesHer());
  await change();
  check('Change: he sees her in it, and the address is kept beside the file', (await adaWears(boxesHash)) && (r = await kept()).hash === boxesHash && r.name === 'boxes.glb' && r.from === HOST + '/boxes.glb', await kept());
  check('    which the server and he are not told', !JSON.stringify(adaAsBenSeesHer()).includes('figures.example'), adaAsBenSeesHer());
  const askedSoFar = askedOf.length;
  await page.reload(); await ready(page);
  await until(page, 'document.body.dataset.net === "on"'); await adaWears(boxesHash);
  await openYou(); await page.click('#chat .wwwad-figure-address');
  check('the page is loaded again: the box has the address in it, and nothing was read from it again', (r = await urlBox()).value === HOST + '/boxes.glb' && askedOf.length === askedSoFar, [r, askedOf.length, askedSoFar]);
  await page.click('#chat .wwwad-figure-fetch');
  check('Fetch reads it again, only then', (await eventually(() => askedOf.length === askedSoFar + 1)) && await until(page, () => /^Your avatar: boxes\.glb, \d+ triangles$/.test(document.querySelector('#chat .wwwad-figure-is').textContent)), askedOf.length);
  await cancel();
  // What a browser keeps can be tampered with: an address that is not an https one is not put in the box.
  await page.evaluate(() => { const k = JSON.parse(localStorage.getItem('wwwad.avatar')); k.from = 'javascript:window.__pwned=6'; localStorage.setItem('wwwad.avatar', JSON.stringify(k)); });
  await page.reload(); await ready(page);
  await until(page, 'document.body.dataset.net === "on"'); await adaWears(boxesHash);
  await openYou(); await page.click('#chat .wwwad-figure-address');
  check('an address kept in the browser that is not an https one is left out, and the figure is worn all the same', (r = await urlBox()).shown && r.value === '' && adaAsBenSeesHer().appearance.avatar === boxesHash && await page.evaluate(() => window.__pwned === undefined), r);

  const marked = path.join(folder, '<b>cat<img src=x onerror=window.__pwned=5>.glb'); fs.copyFileSync(glb('cat'), marked);
  await choose(marked);
  check('a file\'s name is shown as text, whatever it is', (await until(page, () => /^Your avatar: <b>cat<img src=x onerror=window.__pwned=5>.glb, \d+ triangles$/.test(document.querySelector('#chat .wwwad-figure-is').textContent))) && (r = await row()).markup === 0 && r.note === '' && await page.evaluate(() => window.__pwned === undefined), await row());
  await change();
  check('and with Change he sees her in the new figure', await adaWears(catHash), adaAsBenSeesHer());

  console.log('--- figures: coming back, and a server that has forgotten');
  const sentSoFar = sends.length;
  await page.reload(); await ready(page);
  check('the page is loaded again: she comes back in wearing it, and sends nothing, since the server has it', (await until(page, 'document.body.dataset.net === "on"')) && (await adaWears(catHash)) && (await page.evaluate(() => window.__plain.net.client.avatars.held)) && sends.length === sentSoFar, [adaAsBenSeesHer(), sends.length, sentSoFar]);
  ben.close(); seen.clear();
  await here.stop(); here = await startHere(here.port);    // the server is started again, and holds no figures
  ben = wwwadConnect({ url: here.ws, headers: { Cookie: await here.cookieFor('ben@example.com') } }); listen(ben); ben.enter(BEN, SPOT);
  check('the server is restarted and holds nothing: her page sends the file again by itself, once, and he sees her in it', (await adaWears(catHash)) && sends.length === sentSoFar + 1, [adaAsBenSeesHer(), sends.length, sentSoFar]);
  // What the site was told she is seen as, since the page was loaded: the cat; then nothing, for the moment the server did not have it; then the cat.
  check('the site was told she wears the cat, whose file marks its eyes, and was told the truth while the server did not have it',
    (await until(page, () => window.__plain.wornTold.length === 3)) && (t = await told()).told[1] === null && t.told[0].marked === true && t.told[2].marked === true && t.told[2].eyes[1] > 0.3 && t.told[2].eyes[1] < 0.4 && t.told[2].eyes[2] > 0.25 && t.told[2].aft > 0.4, t);
  await openYou();
  check('and the row still says what she wears', (r = await row()).shown && /^Your avatar: <b>cat.*triangles$/.test(r.is) && r.note === '', r);
  await page.click('#chat .wwwad-figure-off'); await sleep(500);
  check('she presses to take it off: the row says so, and she wears it still', (r = await row()).is === NONE && !r.off && adaAsBenSeesHer().appearance.avatar === catHash && (await kept()).hash === catHash, [await row(), adaAsBenSeesHer()]);
  await change();
  check('Change: he sees her as anyone, and nothing is kept', (await adaWears(undefined)) && (await kept()) === null, [adaAsBenSeesHer(), await kept()]);
  check('and the site is told she wears none', (await until(page, () => window.__plain.wornTold.length === 4)) && (t = await told()).told[3] === null && t.worn === null, t);
  await page.reload(); await ready(page);
  check('and it stays off', (await until(page, 'document.body.dataset.net === "on"')) && (await adaWears(undefined)) && sends.length === sentSoFar + 1);
  await sleep(300);
  check('a visitor who comes in wearing none is the site\'s own figure from the start, and the site is told nothing', (t = await told()).told.length === 0 && t.worn === null, t);
  // The connection lost while the You panel is open: a phone can let go of it while its file chooser is in front. The panel
  // stays as it is, and a file chosen while the connection is down is sent when the page is let in again.
  await openYou();
  // Opened by You, the panel does not put the cursor in the name box, which on a phone would bring the keyboard up over half
  // the screen: its main button has the keys. And where a keyboard does cover the foot of the view, the frame keeps above it.
  check('opened by You, the keys are with the Change button and not the name box', await page.evaluate(() => document.activeElement === document.querySelector('#chat .wwwad-go')));
  await page.keyboard.press('Escape');
  check('Escape shuts it all the same', await page.evaluate(() => document.getElementById('who').hidden));
  await openYou(); await until(page, () => { const el = document.querySelector('.wwwad-self'); return !!el && !el.hidden; });
  const whole = await framed();
  await page.evaluate(() => { window.__vv = Object.getOwnPropertyDescriptor(window, 'visualViewport'); Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => ({ offsetTop: 0, height: 330 }) }); });
  await sleep(300);
  let f2 = await framed();
  check('with a keyboard over the foot of the view, the frame is above it, and smaller', f2.shown && f2.frame.bottom <= 330 && f2.frame.bottom - f2.frame.top < whole.frame.bottom - whole.frame.top, [whole.frame, f2.frame]);
  await page.evaluate(() => { Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => ({ offsetTop: 0, height: 150 }) }); });
  await sleep(300);
  check('and where that leaves no room, there is no frame', !(await framed()).shown, await framed());
  await page.evaluate(() => { if (window.__vv) Object.defineProperty(window, 'visualViewport', window.__vv); else delete window.visualViewport; });
  await page.click('#chat .wwwad-figure-address'); await page.fill('#chat .wwwad-figure-url', HOST + '/cat.glb');
  await page.fill('#name', 'Ada L');
  ben.close(); seen.clear();
  await here.stop();
  check('the connection is lost with the You panel open: the panel stays open, with what was typed in it', (await until(page, 'document.body.dataset.net === "off"')) && await page.evaluate(() => !document.getElementById('who').hidden && document.getElementById('who').getClientRects().length > 0 && document.getElementById('name').value === 'Ada L'));
  check('the row is as it was: its buttons, and the address box with what was typed in it', (r = await row()).shown && (await page.evaluate(() => [...document.querySelectorAll('#chat .wwwad-who-figure button')].filter((b) => !b.hidden && b.getClientRects().length > 0).map((b) => b.textContent).join())) === 'Choose a file,From an address,Fetch' && (await urlBox()).shown && (await urlBox()).value === HOST + '/cat.glb', [await row(), await urlBox()]);
  await choose(glb('cat'));
  check('a file chosen while it is down waits, and the row says it is being sent', (await until(page, () => document.querySelector('#chat .wwwad-figure-is').textContent === 'Sending cat.glb…')) && (r = await row()).shown && r.note === '', await row());
  here = await startHere(here.port);
  ben = wwwadConnect({ url: here.ws, headers: { Cookie: await here.cookieFor('ben@example.com') } }); listen(ben); ben.enter(BEN, SPOT);
  check('the connection comes back: the file is sent, the row says what it is, and the panel is still open, the address box with it', (await until(page, () => /^Your avatar: cat\.glb, \d+ triangles$/.test(document.querySelector('#chat .wwwad-figure-is').textContent))) && (await urlBox()).shown && await page.evaluate(() => !document.getElementById('who').hidden && document.getElementById('name').value === 'Ada L'), [await row(), await urlBox()]);
  await page.fill('#name', 'Ada'); await change();
  check('and with Change he sees her in it', await adaWears(catHash), adaAsBenSeesHer());
  // The box for joining in is the You panel (decision 34): the same row, the same frame with her own figure in it, and
  // nothing different but the main button. The server tells every page that it takes avatars as soon as the page connects,
  // and takes a file from anyone signed in, so a figure can be chosen, checked and looked at before joining in.
  const panel = () => page.evaluate(() => {
    const vis = (e) => !!e && !e.hidden && e.getClientRects().length > 0, s = window.__plain.self();
    return { buttons: [...document.querySelectorAll('#who button')].filter(vis).map((b) => b.textContent || b.getAttribute('aria-label') || '?').join('|'), row: document.querySelector('#chat .wwwad-figure-is').textContent,
      where: vis(document.querySelector('#chat .wwwad-who-where')), frame: vis(document.querySelector('.wwwad-self')), wears: s && s.wears, worn: !!(s && s.worn), keys: document.activeElement ? document.activeElement.className : '' };
  });
  const inFrame = (hash) => until(page, (h) => { const s = window.__plain.self(); return !!s && s.wears === h && s.worn; }, hash);
  const toTheBox = async () => { await page.evaluate(() => localStorage.removeItem('wwwad.joined')); await page.reload(); await ready(page); await until(page, 'document.body.dataset.net === "watch"'); await page.click('#chat .wwwad-join'); };
  let joins = []; const count = (client) => client.on('join', (p) => { if (p.appearance.name === 'Ada') joins.push(p.appearance.avatar || null); });
  await openYou(); await inFrame(catHash);
  const asYou = await panel(); await cancel();
  await toTheBox(); await inFrame(catHash);
  const asBox = await panel();
  check('the box for joining in is the You panel but for its main button: the row, the frame with her figure in it, the tick, the keys', asYou.buttons.includes('Change') && JSON.stringify(asBox) === JSON.stringify(asYou).replace('Change', 'Join in') && asBox.frame && asBox.worn && asBox.where && asBox.row === 'Your avatar: cat.glb, 722 triangles' && /wwwad-go/.test(asBox.keys), [asYou, asBox]);
  count(ben);
  await choose(glb('walker'));
  check('a file chosen there is checked at once, and shown in the frame, before she has joined in', (await rowIs(WALKER)) && (await inFrame(walkerHash)) && await page.evaluate(() => document.body.dataset.net === 'watch'), [await row(), await mine()]);
  await page.click('#chat .wwwad-go');
  check('she joins in wearing it, and he sees her in it from the first', (await until(page, 'document.body.dataset.net === "on"')) && (await adaWears(walkerHash)) && (await sleep(1500), joins.length === 1 && joins[0] === walkerHash), joins);
  // The server has forgotten the figure by the time she comes to the box: her page sends the file as the box opens.
  await page.evaluate(() => localStorage.removeItem('wwwad.joined')); await page.goto('about:blank');
  ben.close(); seen.clear();
  await here.stop(); here = await startHere(here.port);
  ben = wwwadConnect({ url: here.ws, headers: { Cookie: await here.cookieFor('ben@example.com') } }); listen(ben); ben.enter(BEN, SPOT); joins = []; count(ben);
  const sentBox = sends.length;
  await page.goto(here.http); await ready(page); await until(page, 'document.body.dataset.net === "watch"'); await page.click('#chat .wwwad-join');
  check('a remembered figure the server no longer holds is sent as the box opens, once, and she is shown it', (await inFrame(walkerHash)) && sends.length === sentBox + 1 && (r = await row()).is === WALKER && r.note === '', [await row(), await mine(), sends.length, sentBox]);
  await page.click('#chat .wwwad-go');
  check('and joining in, she is seen in it from the first, with nothing more sent', (await until(page, 'document.body.dataset.net === "on"')) && (await adaWears(walkerHash)) && (await sleep(1500), joins.length === 1 && joins[0] === walkerHash) && sends.length === sentBox + 1, [joins, sends.length, sentBox]);
  await toTheBox(); await page.click('#chat .wwwad-figure-off');
  check('taken off in the box, the row says so', (r = await row()).shown && r.is === NONE && !r.off, r);
  await page.click('#chat .wwwad-go');
  check('and she joins in as anyone, with nothing kept', (await until(page, 'document.body.dataset.net === "on"')) && (await adaWears(undefined)) && (await kept()) === null, [adaAsBenSeesHer(), await kept()]);
  await page.evaluate(() => localStorage.removeItem('wwwad.name'));
  await toTheBox();
  check('with nothing kept the box offers a figure all the same; and someone who has given no name here has the cursor in the name box', (r = await row()).shown && r.is === NONE && (await panel()).buttons.includes('Choose a file|From an address') && await page.evaluate(() => document.activeElement === document.getElementById('name')), [await row(), await panel()]);
  await page.fill('#name', 'Ada'); await page.press('#name', 'Enter'); await until(page, 'document.body.dataset.net === "on"');
  // A browser that will keep nothing of that size: she wears it for this visit, and is told that it will not be remembered.
  await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'wwwad.avatar' && value) throw new DOMException('no room', 'QuotaExceededError'); return set.call(this, key, value); }; });
  await openYou(); await choose(glb('walker')); await rowIs(WALKER); await change();
  check('where the browser will not keep it, she wears it all the same, and is told in the chat that it will not be remembered', (await adaWears(walkerHash)) && (await until(page, () => document.querySelector('#chat').textContent.includes('This browser will not keep your avatar: you will have to choose it again next time.'))) && (await kept()) === null, [adaAsBenSeesHer(), await kept()]);
  check('no errors or warnings', errs.length === 0, errs);
  ben.close(); await context.close(); await here.stop();

  console.log('--- figures: a site that takes none');
  const bare = path.join(folder, 'place.json'); fs.writeFileSync(bare, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(PLACE, 'utf8')), { avatars: false, static: [] })));
  const none = await startServer({ place: bare, page: file });
  const context2 = await browser.newContext({ viewport: { width: 900, height: 700 } });
  await asUser(context2, 'ada@example.com');
  const page2 = await context2.newPage(), asked2 = [];
  page2.on('request', (q) => { if (/avatar/.test(new URL(q.url()).pathname)) asked2.push(q.url()); });
  await page2.goto(none.http); await ready(page2);
  await page2.evaluate(([hash, file]) => localStorage.setItem('wwwad.avatar', JSON.stringify({ name: 'walker.glb', hash, triangles: 702, file })), [walkerHash, walker.toString('base64')]);      // a figure from when the site took them
  const back2 = page2.waitForResponse((q) => q.url().includes('/auth/google/callback'), { timeout: 15000 });
  await page2.click('#chat .wwwad-join'); await back2; await ready(page2);
  await until(page2, '!document.getElementById("who").hidden'); await page2.fill('#name', 'Ada'); await page2.press('#name', 'Enter');
  await until(page2, 'document.body.dataset.net === "on"');
  const cy = wwwadConnect({ url: none.ws, headers: { Cookie: await none.cookieFor('cy@example.com') } }); let adaThere = null;
  cy.on('join', (p) => { adaThere = p; });
  cy.enter({ name: 'Cy', avatar: walkerHash }, SPOT);
  await page2.click('#chat .wwwad-me');
  check('its You panel has no row for a figure', await page2.evaluate(() => !document.getElementById('who').hidden && document.querySelector('#chat .wwwad-who-figure').hidden));
  check('nobody is told of anybody\'s figure, and nothing is asked for or sent', (await eventually(() => adaThere)) && adaThere.appearance.avatar === undefined && (await until(page2, 'window.__plain.others().length === 1')) && (await page2.evaluate(() => new Promise((done) => setTimeout(() => done(!window.__plain.others()[0].wears), 300)))) && asked2.length === 0, [adaThere, asked2]);
  check('her own figure, in the frame, is the Plain\'s own: the one she has kept is not worn here', await page2.evaluate(() => { const s = window.__plain.self(); return !!s && s.wears === null && !s.worn && window.__plain.net.drawn === 2; }), await page2.evaluate(() => window.__plain.self()));
  cy.close();
  await until(page2, 'window.__plain.others().length === 0');
  await page2.click('#chat .wwwad-who-buttons >> text=Cancel');
  check('with the panel shut and nobody else there, the site is told to draw nobody', await until(page2, 'window.__plain.net.drawn === 0 && window.__plain.self() === null'), await page2.evaluate(() => [window.__plain.net.drawn, window.__plain.self()]));
  await page2.close();

  console.log('--- figures: a site that does not ask to be shown the visitor\'s own');
  const page3 = await context2.newPage();
  await page3.addInitScript(() => { window.__PLAIN_TEST__ = { noSelf: true, oneSize: true }; });
  await page3.goto(none.http); await ready(page3);
  await until(page3, 'document.body.dataset.net === "on"');
  await page3.click('#chat .wwwad-me'); await sleep(500);
  check('a site whose dress() makes everyone one size is told that size for its own visitor, and not the one made from her id',
    await page3.evaluate(() => { const told = window.__plain.drawnTold, last = told[told.length - 1]; return told.length >= 1 && last.s === 1 && last.tall === 1 && last.figure === false && /^#[0-9a-f]{6}$/.test(last.colour); }), await page3.evaluate(() => window.__plain.drawnTold));
  check('without `self`, the panel opens and the site is handed nobody, with no frame', await page3.evaluate(() => !document.getElementById('who').hidden && window.__plain.self() === null && window.__plain.net.drawn === 0 && !document.querySelector('.wwwad-self')), await page3.evaluate(() => [window.__plain.self(), window.__plain.net.drawn]));
  await context2.close(); await none.stop();
}

(async () => {
  const file = buildPage();
  const browser = await launch(['--no-sandbox']);       // no 3D here, so none of the flags for software WebGL
  try { await alone(browser, file); await hostile(browser, file); await real(browser, file); await figures(browser, file); }
  catch (err) { console.error(err); fails.push('the test itself failed: ' + err.message); }
  await browser.close();
  console.log(fails.length ? fails.length + ' check(s) FAILED: ' + fails.join('; ') : 'all checks passed');
  process.exit(fails.length ? 1 : 0);
})();
