// What a site's browser tests have in common: which site this is, how to start a browser that can draw a 3D scene without a
// graphics card, how to feed a page its files without the network, and how to report. Nothing here knows how visitors move.
// The tools beside this file (prod, fail, shot) use it, and so do wwwad-walk's and a site's own tests:
//   const { site, launch, serve, watch, checker } = require('wwwad-core/test/tools/browser.cjs');
//   const scene = site();                     // the site, from its test/site.cjs, with the command line's arguments in scene.rest
//   const browser = await launch(), page = await (await browser.newContext()).newPage();
//   await serve(page, scene);                 // the built page and its static files at scene.origin; three.js from node_modules; nothing else but fonts
//   await page.goto(scene.origin + 'index.html');
//
// A site is the folder the test is run from (npm runs scripts from the package's own folder). It says what it is in test/site.cjs:
//   module.exports = { name: 'palazzo', flag: '__PALAZZO_TEST__', quick: { q: { reflection: 256 } } };
// name: used for the made-up address the page is served at. flag: the global the page reads its test settings from.
// quick: settings that make the scene light enough to run a live frame loop under software rendering.
// hosts: other hosts the page asks for things, like ['models.example.org']; they are let through to the network, as the fonts are.
// Other tools read more from the same file. What a page must provide for these tools to work is in docs/TESTING.md.
const fs = require('fs');
const path = require('path');
const { readStatic, findFile, contentType } = require('../../scripts/static.cjs');

const CDN = 'https://cdn.jsdelivr.net/npm/three@0.185.1/';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

// The site under test: test/site.cjs of the folder the test was started in, with where its files are filled in.
function site(dir = process.cwd()) {
  const file = path.join(dir, 'test', 'site.cjs');
  if (!fs.existsSync(file)) { console.error('no test/site.cjs in ' + dir + ': run this from a site\'s folder (see wwwad-core/docs/TESTING.md)'); process.exit(1); }
  const said = require(file);
  for (const key of ['name', 'flag']) if (typeof said[key] !== 'string') { console.error(file + ': "' + key + '" is missing'); process.exit(1); }
  if (said.hosts !== undefined && !(Array.isArray(said.hosts) && said.hosts.every((h) => typeof h === 'string' && /^[a-z0-9.-]+(:\d+)?$/.test(h)))) {
    console.error(file + ': "hosts" must be a list of host names and nothing more, like [\'models.example.org\']'); process.exit(1);
  }
  const scene = Object.assign({ quick: {}, hosts: [] }, said, { dir, shots: path.join(dir, 'shots'), page: path.join(dir, 'dist', 'index.html'), place: path.join(dir, 'place.json'),
    origin: 'https://' + said.name + '.test/', rest: process.argv.slice(2) });
  // The static files the place lists (docs/STATIC.md): serve() answers for them as the site's server would.
  try { scene.static = fs.existsSync(scene.place) ? readStatic(scene.place) : []; } catch (e) { console.error(e.message); process.exit(1); }
  fs.mkdirSync(scene.shots, { recursive: true });
  return scene;
}

// three.js as the site has it installed: the pages ask jsDelivr for it, and the tests answer from the site's node_modules.
let threeDir = null;
function threeFolder() { return threeDir || (threeDir = path.resolve(path.dirname(require.resolve('three', { paths: [process.cwd()] })), '..')); }
function three(route, url) {
  const file = path.join(threeFolder(), url.slice(CDN.length).split('?')[0]);
  if (!fs.existsSync(file)) { console.log('[cdn miss]', url); return route.fulfill({ status: 404, body: 'not found' }); }
  return route.fulfill({ path: file, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
}

// Playwright is the site's own development dependency (or this repository's, for its own tests).
const GL = ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'];       // WebGL drawn in software

// One site's browser tests at a time on a machine. A browser that draws in software takes most of a machine, several at once
// make every test slow and some time out, and a machine may have several agents at work on several sites, none of which knows
// of the others. So the first browser a test process starts waits for its turn, and keeps it until the process ends.
//
// The turn is a port on this machine alone (127.0.0.1). Only one process can be listening on a port, and the system takes it
// back when that process ends, however it ends: a turn is never left behind by a test that was killed, and nothing is kept
// in any file.
//
// Turns go to whoever has waited longest. A waiting process stays connected to the one that has the turn, and tells it when
// it began to wait; the one with the turn tells each of them how many are ahead of it, and again whenever that changes. When
// it ends, the system drops those connections at once, so every waiting process knows in the same moment: the one with
// nobody ahead takes the port straight away, and each of the others holds back a little for every one ahead of it, so that a
// process which should have gone first and has died holds nobody up. Whoever did not get it connects to whoever did, and
// says again when it began, so the order is kept from turn to turn though nothing outlives a turn to remember it.
// Until 2 January 2027 a waiting process only asked again every two seconds or so, and a process just begun asked at once.
// A site's `npm test` is a chain of commands, each starting a moment after the last lets go, so a site with the turn kept it
// for its whole chain, and with five sites at work one of them waited 48 minutes for its first browser.
//
// It is per machine: tests on two machines never wait for each other. It holds between processes, not within one: a test that
// starts two browsers has both. Between the commands of one `npm test` the turn goes to whoever has waited longest, so
// several sites' suites run a command each in rotation, and a suite may take many times as long as it does alone.
// WWWAD_TEST_LOCK=off runs without waiting. WWWAD_TEST_LOCK=<port> uses another port (this repository's test of it does).
// If the port cannot be used, or is held by something that does not answer as a test does, the tests say so and go on
// without a turn: this never stops a test from running, it only makes it wait for another test.
// What is said over the port, all of it text in lines: the one with the turn says who it is ("wwwad-tests: palazzo (process
// 123)"); a waiting one says "waiting <when it began, in milliseconds> <its process number>"; the one with the turn answers
// "ahead <how many>" as often as it changes. A copy of this file from before the queue says nothing when it waits, and is
// hung up on, as it expects; when it has the turn it hangs up at once, and a waiting process then asks again as the old
// copies did. So old and new copies still take turns with each other, only not in order.
const TURN = process.env.WWWAD_TEST_LOCK || '47813', MINE = 'wwwad-tests: ', STEP = 300;       // STEP: the milliseconds held back for each one ahead
let turn = null;
function myTurn() {
  if (TURN === 'off') return Promise.resolve();
  if (!turn) turn = new Promise((resolve) => {
    const net = require('net'), began = Date.now();
    const me = MINE + path.basename(process.cwd()) + ' (process ' + process.pid + ')';
    let said = 0, silent = 0;
    const without = (why) => { console.log('[tests] ' + why + ': going on without waiting for other tests'); resolve(); };

    // Having the turn: the line of those waiting, each socket with when its process began to wait and its process number.
    const line = new Map();
    const places = () => [...line].sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1]).forEach(([socket], i) => socket.write('ahead ' + i + '\n'));
    const answer = (asker) => {
      asker.unref(); asker.on('error', () => {});           // unref: those waiting must not keep this process from ending
      asker.write(me + '\n');
      let heard = '';
      const quiet = setTimeout(() => asker.end(), 300); quiet.unref();      // an older copy says nothing, and waits to be hung up on
      asker.on('data', (d) => {
        heard += d;
        const m = /^waiting (\d{1,15}) (\d{1,10})\n/.exec(heard);
        if (m && !line.has(asker) && line.size < 100) { clearTimeout(quiet); line.set(asker, [+m[1], +m[2]]); places(); }
        else if (heard.length > 100) asker.destroy();       // anything may connect to a port: what is not a waiting test is not listened to
      });
      asker.on('close', () => { clearTimeout(quiet); if (line.delete(asker)) places(); });
    };

    const attempt = () => {
      const server = net.createServer(answer);
      server.once('error', (err) => {
        if (err.code !== 'EADDRINUSE') return without('port ' + TURN + ' cannot be used (' + err.code + ')');
        // Someone has the turn: join their line, and stay until they end.
        let unread = '', who = '', ahead = null, nobody = false;
        const say = () => {
          if (Date.now() - said < 29000) return;
          said = Date.now();
          console.log('[tests] waiting for another site\'s browser tests: ' + who.slice(MINE.length).trim() + ', ' + Math.round((Date.now() - began) / 1000) + ' s so far'
            + (ahead === null ? '' : ahead ? ', and ' + ahead + ' more ahead of this one' : ', and this one is next'));
        };
        const ask = net.connect({ port: +TURN, host: '127.0.0.1' }, () => ask.write('waiting ' + began + ' ' + process.pid + '\n'));
        const deaf = setTimeout(() => ask.destroy(), 2000);       // it must say who it is within two seconds
        const again = setInterval(say, 30000);
        ask.on('data', (d) => {
          unread += d;
          for (let end = unread.indexOf('\n'); end >= 0; end = unread.indexOf('\n')) {
            const words = unread.slice(0, end); unread = unread.slice(end + 1);
            if (!who) { who = words || '?'; clearTimeout(deaf); if (!who.startsWith(MINE)) return ask.destroy(); }
            else if (/^ahead \d{1,3}$/.test(words)) ahead = +words.slice(6);
          }
          if (unread.length > 300) return ask.destroy();
          if (ahead !== null) say();
        });
        ask.on('error', (e) => { if (e.code === 'ECONNREFUSED') nobody = true; });
        ask.on('close', () => {
          clearTimeout(deaf); clearInterval(again);
          if (!who && unread) who = unread;
          if (who && !who.startsWith(MINE)) return without('port ' + TURN + ' is held by something that is not a test');
          silent = who ? 0 : silent + 1;                    // no answer: it ended just then, or it is not a test
          if (silent >= 6) return without('port ' + TURN + ' is held by something that does not answer');
          if (who && ahead === null) say();                 // an older copy, which has hung up: ask again as the old copies did
          // Whoever had the turn has ended. Nobody ahead: take it now. Otherwise hold back for each one ahead, in case they are gone.
          setTimeout(attempt, ahead !== null ? ahead * STEP : nobody ? 100 : 1500 + Math.random() * 1000);
        });
      });
      server.listen(+TURN, '127.0.0.1', () => { server.unref(); if (said) console.log('[tests] they have finished: going on'); resolve(); });
    };
    attempt();
  });
  return turn;
}
const launch = async (args) => { await myTurn(); return require('playwright').chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: args || GL }); };

// For a test of voice: what to start a browser with so that it has a "microphone". It says yes when a page asks for one, and
// plays a sound file in its place: a second and a half of a buzz that rises and falls as a voice does, then two seconds of
// nothing, over and over, so that the voice code's gate has something to open for and something to close on. Sound may start
// without a press, as it may for a person who has pressed a button.   launch(GL.concat(fakeMicrophone()))
// For a test with several speakers, each can be given a voice of their own: { speaks, rests } are the seconds of buzz and of
// nothing, and { hz } is how low the buzz is (180 unless said).   fakeMicrophone({ speaks: 3, rests: 0.6, hz: 140 })
function fakeMicrophone({ speaks = 1.5, rests = 2, hz = 180 } = {}) {
  const rate = 48000, seconds = speaks + rests, samples = new Int16Array(Math.round(rate * seconds));
  for (let i = 0; i < rate * speaks; i++) {
    const t = i / rate, swell = Math.sin(Math.PI * t / speaks) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t));
    samples[i] = Math.round(9000 * swell * (Math.sin(2 * Math.PI * hz * t) + 0.5 * Math.sin(2 * Math.PI * 2 * hz * t) + 0.3 * Math.sin(2 * Math.PI * 5 * hz * t)));
  }
  const data = Buffer.from(samples.buffer), head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  const file = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'wwwad-voice-')), 'microphone.wav');
  fs.writeFileSync(file, Buffer.concat([head, data]));
  return ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + file, '--autoplay-policy=no-user-gesture-required'];
}

// Serve a site as if from its own address, with no server behind it: its built page, and the static files its place.json lists.
// Each is answered as the site's real server answers it, and so is anything else asked of that address: 404. (Which file a
// request finds is decided by scripts/static.cjs, a copy of the server's rules that is tested against the same cases.)
// o.html: another file to serve as the page. o.noLib: the library fails to arrive. o.noStatic: no static file arrives; each is
// answered 404, as by a server told to leave them to a web server that is not there. o.seen: a Set that collects every host asked for.
async function serve(page, s, o = {}) {
  const own = new URL(s.origin).origin, files = (!o.noStatic && s.static) || [], hosts = s.hosts || [];
  await page.route('**/*', (route) => {
    const url = route.request().url(), asked = new URL(url);
    if (o.seen) o.seen.add(asked.host + (url.startsWith(CDN) ? '/npm/three@0.185.1/…' : ''));
    if (url.startsWith(CDN)) return o.noLib ? route.abort() : three(route, url);
    if (asked.origin === own) {
      if (asked.pathname === '/' || asked.pathname === '/index.html') return route.fulfill({ path: o.html || s.page, contentType: 'text/html; charset=utf-8' });
      const file = findFile(files, asked.pathname);
      if (file) return route.fulfill({ path: file, contentType: contentType(file), headers: { 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' } });
      return route.fulfill({ status: 404, contentType: 'text/plain; charset=utf-8', body: 'Not found\n' });
    }
    if (!process.env.NO_FONTS && FONTS.test(url)) return route.continue();       // web fonts come from the network, as deployed; NO_FONTS=1 blocks them
    if (hosts.includes(asked.host)) return route.continue();                      // so does what a host the site names sends (test/site.cjs)
    return route.abort();                                                         // everything else fails the way a blocked host would
  });
}
// For a page that comes from a real server: only three.js is served from here, and NO_FONTS=1 blocks the fonts.
async function serveLibrary(page) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(CDN)) return three(route, url);
    if (process.env.NO_FONTS && FONTS.test(url)) return route.abort();
    return route.continue();
  });
}
// A page with the site loaded and ready, alone, with its test hooks. o: { w, h, touch, cfg } (cfg is merged into the test settings;
// the default { manual: true } asks the page not to run its own frame loop, so that a test steps it by hand).
async function open(browser, s, o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.w || 1280, height: o.h || 720 }, deviceScaleFactor: 1, hasTouch: !!o.touch, isMobile: !!o.touch });
  const page = await ctx.newPage(), errs = [];
  watch(page, errs);
  await page.addInitScript(([flag, cfg]) => { window[flag] = cfg; }, [s.flag, Object.assign({ manual: true }, o.cfg)]);
  await serve(page, s);
  await page.goto(s.origin + 'index.html');
  await page.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  return { page, errs, ctx };
}
// Collect a page's errors and warnings into errs. A refused WebSocket is not one: with no server the page must carry on alone.
// A file that the page asked for and did not get is one: a picture, a model or a sound answered 404, or with any refusal.
// What a browser says on its console that is no fault of the page's: a slow graphics card, and a file or a connection that did
// not come, which the tests that care about those count for themselves.
const HARMLESS = /GPU stall|ERR_FAILED|Failed to load resource|WebSocket connection to/;
function watch(page, errs, label = '') {
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); if (!HARMLESS.test(t)) errs.push(label + m.type() + ': ' + t); } });
  page.on('pageerror', (e) => errs.push(label + 'pageerror: ' + e.message));
  page.on('response', (r) => { const refusal = refused(r); if (refusal) errs.push(label + refusal); });
}
// What to say of a response that refuses the page a file it asked for, or null. Pages the browser was sent to are left out:
// where a test goes is its own business, and a test of sign-in goes to addresses that refuse it on purpose.
function refused(response) {
  return response.status() >= 400 && !response.request().isNavigationRequest() ? 'not found: ' + response.url() + ' answered ' + response.status() : null;
}
// check(name, ok, detail) prints a line; finish() prints the verdict and exits with 1 if anything failed.
function checker() {
  const fails = [];
  const check = (name, ok, detail) => { console.log(ok ? '  ok  ' : '  FAIL', name, ok ? '' : JSON.stringify(detail === undefined ? '' : detail)); if (!ok) fails.push(name); };
  const finish = () => { console.log(fails.length ? fails.length + ' check(s) FAILED: ' + fails.join('; ') : 'all checks passed'); process.exit(fails.length ? 1 : 0); };
  return { check, fails, finish };
}

module.exports = { CDN, GL, site, threeFolder, launch, myTurn, fakeMicrophone, serve, serveLibrary, open, watch, refused, checker, HARMLESS };
