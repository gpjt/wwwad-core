// What a site's browser tests have in common: which site this is, how to start a browser that can draw a 3D scene without a
// graphics card, how to feed a page its files without the network, and how to report. Nothing here knows how visitors move.
// The tools beside this file (prod, fail, shot) use it, and so do wwwad-walk's and a site's own tests:
//   const { site, launch, serve, watch, checker } = require('wwwad-core/test/tools/browser.cjs');
//   const scene = site();                     // the site, from its test/site.cjs, with the command line's arguments in scene.rest
//   const browser = await launch(), page = await (await browser.newContext()).newPage();
//   await serve(page, scene);                 // the built page at scene.origin; three.js from node_modules; nothing else but fonts
//   await page.goto(scene.origin + 'index.html');
//
// A site is the folder the test is run from (npm runs scripts from the package's own folder). It says what it is in test/site.cjs:
//   module.exports = { name: 'palazzo', flag: '__PALAZZO_TEST__', quick: { q: { reflection: 256 } } };
// name: used for the made-up address the page is served at. flag: the global the page reads its test settings from.
// quick: settings that make the scene light enough to run a live frame loop under software rendering. Other tools read more
// from the same file. What a page must provide for these tools to work is in docs/TESTING.md.
const fs = require('fs');
const path = require('path');

const CDN = 'https://cdn.jsdelivr.net/npm/three@0.185.1/';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

// The site under test: test/site.cjs of the folder the test was started in, with where its files are filled in.
function site(dir = process.cwd()) {
  const file = path.join(dir, 'test', 'site.cjs');
  if (!fs.existsSync(file)) { console.error('no test/site.cjs in ' + dir + ': run this from a site\'s folder (see wwwad-core/docs/TESTING.md)'); process.exit(1); }
  const said = require(file);
  for (const key of ['name', 'flag']) if (typeof said[key] !== 'string') { console.error(file + ': "' + key + '" is missing'); process.exit(1); }
  const scene = Object.assign({ quick: {} }, said, { dir, shots: path.join(dir, 'shots'), page: path.join(dir, 'dist', 'index.html'), place: path.join(dir, 'place.json'),
    origin: 'https://' + said.name + '.test/', rest: process.argv.slice(2) });
  fs.mkdirSync(scene.shots, { recursive: true });
  return scene;
}

// three.js as the site has it installed: the pages ask jsDelivr for it, and the tests answer from the site's node_modules.
let threeDir = null;
function threeFolder() { return threeDir || (threeDir = path.resolve(path.dirname(require.resolve('three', { paths: [process.cwd()] })), '..')); }
const three = (route, url) => route.fulfill({ path: path.join(threeFolder(), url.slice(CDN.length)), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });

// Playwright is the site's own development dependency (or this repository's, for its own tests).
const GL = ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'];       // WebGL drawn in software
const launch = (args) => require('playwright').chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: args || GL });

// Serve a site's built page as if from its own address, with no server behind it. o.html: another file to serve as the page.
// o.noLib: the library fails to arrive. o.seen: a Set that collects every host asked for.
async function serve(page, s, o = {}) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (o.seen) o.seen.add(new URL(url).host + (url.startsWith(CDN) ? '/npm/three@0.185.1/…' : ''));
    if (url.startsWith(CDN)) return o.noLib ? route.abort() : three(route, url);
    if (url.startsWith(s.origin)) return route.fulfill({ path: o.html || s.page, contentType: 'text/html; charset=utf-8' });
    if (!process.env.NO_FONTS && FONTS.test(url)) return route.continue();       // web fonts come from the network, as deployed; NO_FONTS=1 blocks them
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
function watch(page, errs, label = '') {
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); if (!/GPU stall|ERR_FAILED|Failed to load resource|WebSocket connection to/.test(t)) errs.push(label + m.type() + ': ' + t); } });
  page.on('pageerror', (e) => errs.push(label + 'pageerror: ' + e.message));
}
// check(name, ok, detail) prints a line; finish() prints the verdict and exits with 1 if anything failed.
function checker() {
  const fails = [];
  const check = (name, ok, detail) => { console.log(ok ? '  ok  ' : '  FAIL', name, ok ? '' : JSON.stringify(detail === undefined ? '' : detail)); if (!ok) fails.push(name); };
  const finish = () => { console.log(fails.length ? fails.length + ' check(s) FAILED: ' + fails.join('; ') : 'all checks passed'); process.exit(fails.length ? 1 : 0); };
  return { check, fails, finish };
}

module.exports = { CDN, GL, site, threeFolder, launch, serve, serveLibrary, open, watch, checker };
