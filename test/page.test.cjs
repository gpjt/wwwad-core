// The chat box, the visitors code and the portal links, in a browser, on the plainest page that can use them (test/page/):
// no 3D scene, so two browsers at once are cheap. Three parts:
//   1. alone: the page with no server behind it, served by the tools that sites' tests use
//   2. a hostile server: one played by this test, which sends the page markup, bad colours and overlong names
//   3. the real server, twice over, so that there is a portal to walk through: watching, signing in, joining in, seeing and
//      being seen, talking, a watcher's view, changing name, the portal and the Back button, signing out; and the page's
//      one static file, a picture, from a server that serves it and from one told not to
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
  const person = (id, name, colour, x) => ({ id, appearance: { name, colour }, p: [x, 0, 3], yaw: 0 });
  let socket = null; const got = [];
  await serve(page, plain(file));
  await page.routeWebSocket(/\/ws$/, (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      const m = JSON.parse(raw); got.push(m);
      if (m.type === 'hello') ws.send(JSON.stringify({ type: 'welcome', v: 1, you: 'me', p: [0, 0, 0], yaw: 0, watchers: 0, people: [
        person('a', BAD_NAME, 'red;background:url(https://evil.example/x)', -3), person('b', LONG, '#12', 0), person('c', SNEAKY, 'javascript:alert(1)', 3), person('d', '\u0007​', '#ABCDEF', 6), person({ not: 'an id' }, 'ghost', '#ffffff', 9), { id: 'e', appearance: 'nonsense', p: [0, 'x', 0] }] }));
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

  console.log('--- a figure of his own (a draft: nothing yet tells a page who wears what, so the test puts it on him)');
  const plainForm = [...fs.readFileSync(wwav('walker'))];
  const tagTop = () => page.evaluate(() => document.querySelector('#labels .wwwad-tag').getBoundingClientRect().bottom);
  const before0 = await tagTop();
  const wear = (bytes) => page.evaluate((b) => { const net = window.__plain.net, v = [...net.visitors.values()][0]; return [net.wear(v.id, b && new Uint8Array(b)), !!v.avatar]; }, bytes);
  check('given the plain form of a file, he wears it', JSON.stringify(await wear(plainForm)) === '[true,true]');
  check('the site is handed where its points are, every frame', await until(page, () => window.__plain.others()[0].wears), await page.evaluate(() => window.__plain.others()));
  const worn = await page.evaluate(() => { const v = [...window.__plain.net.visitors.values()][0]; return { top: v.avatar.figure.top, points: v.worn.length, numbers: [...v.worn].every(Number.isFinite), movement: v.avatar.movement }; });
  check('they are numbers, and he stands, being still', worn.numbers && worn.points > 100 && worn.movement === 'stand', worn);
  await sleep(100);
  check('his name is over the top of his own figure, which is taller than the Plain\'s', (await tagTop()) < before0 - 5, [before0, await tagTop(), worn.top]);
  ben.move([3, 0, 0], 0); await sleep(120); ben.move([6, 0, 0], 0);
  check('when he moves, it walks or runs', await until(page, () => /walk|run/.test([...window.__plain.net.visitors.values()][0].avatar.movement)), await page.evaluate(() => [...window.__plain.net.visitors.values()][0].avatar.movement));
  ben.move([0, 0, 0], 0);
  const damaged = plainForm.slice(); damaged[2] ^= 0xff;
  check('bytes that are no figure are not worn, and he is drawn as anyone', JSON.stringify(await wear(damaged)) === '[false,false]' && await until(page, () => !window.__plain.others()[0].wears));
  check('put on again, and taken off with null', JSON.stringify(await wear(plainForm)) === '[true,true]' && JSON.stringify(await wear(null)) === '[false,false]');
  check('and nobody who is not here can be dressed', await page.evaluate(() => window.__plain.net.wear('nobody', new Uint8Array(8)) === false));
  await sleep(100);
  check('his name is back where it was', Math.abs((await tagTop()) - before0) < 1.5, [before0, await tagTop()]);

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
}

(async () => {
  const file = buildPage();
  const browser = await launch(['--no-sandbox']);       // no 3D here, so none of the flags for software WebGL
  try { await alone(browser, file); await hostile(browser, file); await real(browser, file); }
  catch (err) { console.error(err); fails.push('the test itself failed: ' + err.message); }
  await browser.close();
  console.log(fails.length ? fails.length + ' check(s) FAILED: ' + fails.join('; ') : 'all checks passed');
  process.exit(fails.length ? 1 : 0);
})();
