// Static files, outside the server: the copy of the server's rules that the test tools use (scripts/static.cjs), held to the same
// cases as the server itself (test/static-cases.json, which server/tests/test_static.py also runs); the page's helper
// (client/wwwad-static.js); what a deployer is given (the nginx lines, and the check of a running site); and what the tools that
// sites' tests share (test/tools/browser.cjs) do about static files, in a browser.
//   node --test test/static.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '..');
const tools = require('../scripts/static.cjs');
const { startServer } = require('./server.cjs');
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'static-cases.json'), 'utf8'));

// The files, links and pipes the cases need, in a new empty folder. Returns the folder and the list its place file gives.
function build() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-static-')));
  for (const [name, text] of Object.entries(CASES.files)) { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); }
  for (const [name, target] of Object.entries(CASES.links)) fs.symlinkSync(target, path.join(root, name));
  for (const name of CASES.pipes) execFileSync('mkfifo', [path.join(root, name)]);
  const listed = CASES.static.map((entry) => Object.assign({}, entry, { dir: entry.dir.replace('ABS', root) }));
  fs.writeFileSync(path.join(root, CASES.place), JSON.stringify({ static: listed }));
  return { root, mappings: tools.readStatic(path.join(root, CASES.place)) };
}

test('what a request finds, case by case, is what the server finds', () => {
  const { root, mappings } = build();
  for (const [asked, finds, why] of CASES.cases) {
    assert.equal(tools.findFile(mappings, asked), finds === null ? null : fs.realpathSync(path.join(root, finds)), why + ': ' + asked);
  }
  assert.equal(tools.findFile([], '/static/pictures/a.jpg'), null);
  assert.equal(tools.findFile(mappings, '/static/pictures/' + 'a'.repeat(5000)), null);
});

test('a list of static files that makes no sense is refused, for the server\'s reasons', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-static-')), file = path.join(dir, 'place.json');
  for (const { place, complaint } of CASES.lists_refused) {
    fs.writeFileSync(file, JSON.stringify(place));
    assert.throws(() => tools.readStatic(file), (e) => e.message.includes(complaint), JSON.stringify(place) + ' should be refused: ' + complaint);
  }
  for (const place of CASES.lists_accepted) {
    fs.writeFileSync(file, JSON.stringify(place));
    assert.deepEqual(tools.readStatic(file).map((m) => [m.name, m.url]), (place.static || []).map((e) => [e.name, e.url]));
  }
  fs.writeFileSync(file, JSON.stringify({ static: [{ name: 'pictures', url: '/static/pictures/', dir: 'static/pictures' }, { name: 'models', url: '/m/', dir: '/srv/models' }] }));
  assert.deepEqual(tools.readStatic(file).map((m) => m.dir), [path.join(dir, 'static', 'pictures'), '/srv/models']);      // from the place file's folder; a full path is kept
  // The site's own folder may not be listed, however it is reached: here, by a link inside it that leads back to it.
  fs.mkdirSync(path.join(dir, 'static')); fs.symlinkSync(dir, path.join(dir, 'static', 'back-to-the-site'));
  fs.writeFileSync(file, JSON.stringify({ static: [{ name: 'p', url: '/p/', dir: 'static/back-to-the-site' }] }));
  assert.throws(() => tools.readStatic(file), /the site's own folder, or one above it/);
  // A folder beside the site's whose name is the start of the site's own name is not above it.
  const beside = dir.slice(0, -2); fs.mkdirSync(beside, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ static: [{ name: 'p', url: '/p/', dir: beside }] }));
  assert.deepEqual(tools.readStatic(file).map((m) => m.dir), [beside]);
});

test('the types are the server\'s', () => {
  const said = execFileSync('uv', ['run', '--project', path.join(REPO, 'server'), 'python', '-c',
    'import json; from wwwad_server.static import TYPES, OTHER_TYPE, RESERVED; print(json.dumps([TYPES, OTHER_TYPE, list(RESERVED)]))'], { encoding: 'utf8' });
  const [types, other, reserved] = JSON.parse(said);
  assert.deepEqual(tools.TYPES, types);
  assert.equal(tools.OTHER_TYPE, other);
  assert.deepEqual(tools.RESERVED, reserved);
  assert.equal(tools.contentType('/x/WALL.JPG'), 'image/jpeg');
  assert.equal(tools.contentType('/x/archive.tar.gz'), 'application/octet-stream');
  assert.equal(tools.contentType('/x/no-ending'), 'application/octet-stream');
});

test('the page\'s helper turns a name and a file into an address', () => {
  const { wwwadStatic, wwwadStaticUse } = require('../client/wwwad-static.js');
  assert.throws(() => wwwadStatic('pictures', 'a.jpg'), /built without its list/);
  wwwadStaticUse({ pictures: 'static/pictures/', models: 'm/' });
  assert.equal(wwwadStatic('pictures', 'a.jpg'), 'static/pictures/a.jpg');
  assert.equal(wwwadStatic('models', 'rooms/hall one.glb'), 'm/rooms/hall%20one.glb');
  assert.equal(wwwadStatic('pictures', 'ünï 100%.txt'), 'static/pictures/%C3%BCn%C3%AF%20100%25.txt');
  assert.throws(() => wwwadStatic('sounds', 'rain.ogg'), /lists no static files called "sounds". It lists: pictures, models/);
  assert.throws(() => wwwadStatic('toString', 'x'), /lists no static files/);                           // not fooled by what every object has
  for (const bad of ['../secret.txt', '/etc/passwd', 'a//b', 'a/', '', '.env', 'a/.git/config', 'a\\b', 'a\nb', '..']) assert.throws(() => wwwadStatic('pictures', bad), /not a file a server would send/, JSON.stringify(bad));
});

test('what a build puts in a page gives it the helper and the names, with addresses relative to the page', () => {
  const { root } = build();
  const made = tools.source(path.join(root, CASES.place));
  // As a page would have it: one script, the site's own code after this. The server finds what the page then asks for.
  const page = {}; vm.runInNewContext(made + '\nresult = [wwwadStatic("pictures", "sub/b.png"), wwwadStatic("models", "m.glb"), WWWAD_STATIC];', page);
  assert.deepEqual(JSON.parse(JSON.stringify(page.result)), ['static/pictures/sub/b.png', 'models/m.glb', { pictures: 'static/pictures/', models: 'models/' }]);
  const { mappings } = { mappings: tools.readStatic(path.join(root, CASES.place)) };
  assert.equal(tools.findFile(mappings, new URL(page.result[0], 'https://example.test/').pathname), fs.realpathSync(path.join(root, 'site/static/pictures/sub/b.png')));
  // A place that lists nothing still builds, and its helper says so when asked.
  fs.writeFileSync(path.join(root, 'empty.json'), '{}');
  const none = {}; vm.runInNewContext(tools.source(path.join(root, 'empty.json')) + '\ntry { wwwadStatic("pictures", "a.jpg"); } catch (e) { said = e.message; }', none);
  assert.match(none.said, /It lists: none/);
});

test('the lines for nginx name each address and its folder, and refuse dot-files', () => {
  const lines = tools.nginx([{ name: 'pictures', url: '/static/pictures/', dir: '/opt/site/static/pictures' }, { name: 'models', url: '/m/', dir: '/srv/models' }]);
  assert.match(lines, /^location \/static\/pictures\/ \{\n    alias \/opt\/site\/static\/pictures\/;\n    include mime\.types;\n    default_type application\/octet-stream;\n/);
  assert.match(lines, /\nlocation \/m\/ \{\n    alias \/srv\/models\/;\n/);
  assert.equal(lines.match(/location ~ \/\\\. \{ return 404; \}/g).length, 2);
  assert.equal(lines.match(/add_header Cache-Control no-cache;/g).length, 2);
});

test('the first file in a folder that would be served is found for the check, dot-files and dot-folders passed over', () => {
  const { root } = build(), pictures = path.join(root, 'site/static/pictures');
  assert.equal(tools.firstFile(pictures), '%61.txt');
  fs.mkdirSync(path.join(root, 'only'), { recursive: true }); fs.mkdirSync(path.join(root, 'only/.git')); fs.writeFileSync(path.join(root, 'only/.git/config'), 'x'); fs.writeFileSync(path.join(root, 'only/.env'), 'x');
  assert.equal(tools.firstFile(path.join(root, 'only')), null);
  fs.mkdirSync(path.join(root, 'only/deep/er'), { recursive: true }); fs.writeFileSync(path.join(root, 'only/deep/er/m.glb'), 'x');
  assert.equal(tools.firstFile(path.join(root, 'only')), 'deep/er/m.glb');
  assert.equal(tools.firstFile(path.join(root, 'no-such-folder')), null);
});

test('the real server, started as a site\'s tests start it, serves the listed files unless it is told not to; and the check says which', async () => {
  const { root, mappings } = build();
  const place = Object.assign(JSON.parse(fs.readFileSync(path.join(__dirname, 'place.json'), 'utf8')), JSON.parse(fs.readFileSync(path.join(root, CASES.place), 'utf8')));
  fs.writeFileSync(path.join(root, CASES.place), JSON.stringify(place));
  const quiet = async (run) => { const log = console.log, said = []; console.log = (...a) => said.push(a.join(' ')); try { return [await run(), said.join('\n')]; } finally { console.log = log; } };

  let server = await startServer({ place: path.join(root, CASES.place), signIn: false });
  try {
    const res = await fetch(server.http + 'static/pictures/a.jpg');
    assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('x-content-type-options'), await res.text()], [200, 'image/jpeg', 'nosniff', 'a picture']);
    assert.equal((await fetch(server.http + 'static/pictures/.hidden')).status, 404);
    assert.equal((await fetch(server.http + 'static/pictures/link-out.txt')).status, 404);
    assert.match(server.log(), /serving \/static\/pictures\/ from /);
    const [bad, said] = await quiet(() => tools.check(mappings, server.http));
    assert.equal(bad, 0, said);
    assert.match(said, /ok {4}http:\/\/127\.0\.0\.1:\d+\/static\/pictures\/%2561\.txt\n {6}200, text\/plain; charset=utf-8, \d+ bytes, the same as the file here; asked again with its label: 304 \(not sent twice\)/);
    assert.match(said, /ok {4}http:\/\/127\.0\.0\.1:\d+\/models\/m\.glb\n {6}200, model\/gltf-binary/);
    // Who sent it, and the sign that it was this server and not a web server in front reading the file itself.
    assert.match(said, /\n {6}the reply is signed: Python\/[\d.]+ websockets\/[\d.]+; it is sent whole or not at all, as the site's own server sends files/);
    assert.deepEqual(['bytes', ' Bytes ', 'none', null, 'acres'].map(tools.inParts), ['part of it can be asked for, as from a web server that read the file itself', 'part of it can be asked for, as from a web server that read the file itself',
      "it is sent whole or not at all, as the site's own server sends files", 'whether part of it can be asked for is not said', 'whether part of it can be asked for is not said']);
  } finally { await server.stop(); }

  server = await startServer({ place: path.join(root, CASES.place), signIn: false, serveStatic: false });
  try {
    assert.equal((await fetch(server.http + 'static/pictures/a.jpg')).status, 404);
    assert.match(server.log(), /\/static\/pictures\/ is not served from here \(WWWAD_SERVE_STATIC is no\)/);
    const [bad, said] = await quiet(() => tools.check(mappings, server.http));
    assert.equal(bad, 2, said);
    assert.match(said, /WRONG http:\/\/127\.0\.0\.1:\d+\/static\/pictures\/%2561\.txt\n {6}404/);
  } finally { await server.stop(); }
});

test('the check says so when a proxy named in the environment may be why it had no answer, and never shows the proxy itself', async () => {
  const dir = trialSite(), tool = path.join(REPO, 'scripts', 'static.cjs');
  // A port that nothing listens on: taken, then let go.
  const closed = await new Promise((done) => { const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  const run = (extra) => {
    const env = Object.assign({}, process.env, extra);
    for (const key of ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY', 'NODE_USE_ENV_PROXY']) if (!(key in extra)) delete env[key];
    return spawnSync(process.execPath, [tool, 'check', 'http://127.0.0.1:' + closed], { cwd: dir, encoding: 'utf8', env });
  };
  const plain = run({});
  assert.equal(plain.status, 1);
  assert.match(plain.stdout, /WRONG http:\/\/127\.0\.0\.1:\d+\/static\/pictures\/dot\.svg\n {6}no answer: /);
  assert.doesNotMatch(plain.stdout, /proxy/);
  // Which Nodes can be told to use a proxy, and so which of two things this one is advised.
  assert.deepEqual(['20.19.0', '22.20.0', '22.21.0', '22.22.1', '23.11.0', '24.0.0', '25.6.0'].map(tools.usesProxyWhenTold), [false, false, true, true, false, true, true]);
  const can = tools.usesProxyWhenTold(process.versions.node);
  const advice = can ? /names a proxy for the web \((https_proxy|HTTP_PROXY)\).*Put NODE_USE_ENV_PROXY=1 in front of the command\./ : /names a proxy for the web \((https_proxy|HTTP_PROXY)\).*cannot be told/;
  const behind = run({ https_proxy: 'http://someone:hunter2@127.0.0.1:' + closed });
  assert.equal(behind.status, 1);
  assert.match(behind.stdout, advice);
  assert.match(behind.stdout, /docs\/STATIC\.md, "Checking"/);
  assert.doesNotMatch(behind.stdout + behind.stderr, /hunter2|someone/);
  // Told to use it: a Node that can does, has no answer from a proxy that is not there, and is not advised to do what it has done.
  const told = run({ HTTP_PROXY: 'http://someone:hunter2@127.0.0.1:' + closed, NODE_USE_ENV_PROXY: '1' });
  assert.equal(told.status, 1);
  assert.match(told.stdout, /no answer: /);
  if (can) assert.doesNotMatch(told.stdout, /names a proxy/); else assert.match(told.stdout, advice);
  assert.doesNotMatch(told.stdout + told.stderr, /hunter2|someone/);
});

// --- the tools that sites' tests share ---------------------------------------------------------------------------------------

// A folder laid out as a site is, as far as the tools care: test/site.cjs, place.json, a built page, and one picture. The page
// asks for that picture, for one that is not there, and for something from each of two other hosts.
function trialSite(siteFile = "module.exports = { name: 'trial', flag: '__TRIAL_TEST__', hosts: ['listed.test'] };") {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-site-')));
  for (const folder of ['test', 'dist', 'static/pictures']) fs.mkdirSync(path.join(dir, folder), { recursive: true });
  fs.writeFileSync(path.join(dir, 'test', 'site.cjs'), siteFile);
  fs.writeFileSync(path.join(dir, 'place.json'), JSON.stringify({ static: [{ name: 'pictures', url: '/static/pictures/', dir: 'static/pictures' }] }));
  fs.writeFileSync(path.join(dir, 'static', 'pictures', 'dot.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="4"/></svg>');
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), `<!doctype html><title>trial</title><script>
    window.got = {};
    for (const address of ['static/pictures/dot.svg', 'static/pictures/gone.svg', 'https://listed.test/a.svg', 'https://unlisted.test/a.svg']) {
      const picture = new Image();
      picture.onload = () => { window.got[address] = 'here'; }; picture.onerror = () => { window.got[address] = 'missing'; };
      picture.src = address;
    }
  </script>`);
  return dir;
}

test('a site\'s tests are served its static files, are told of one that did not come, and reach only the hosts the site names', async () => {
  const { site, launch, serve, watch } = require('./tools/browser.cjs');
  const scene = site(trialSite());
  assert.deepEqual([scene.static.map((m) => m.url), scene.hosts], [['/static/pictures/'], ['listed.test']]);
  const browser = await launch(['--no-sandbox']);       // nothing 3D here
  try {
    const visit = async (options) => {
      const page = await (await browser.newContext()).newPage(), errs = [], failed = {};
      watch(page, errs);
      page.on('requestfailed', (r) => { failed[new URL(r.url()).host] = r.failure().errorText; });
      await serve(page, scene, options);
      await page.goto(scene.origin + 'index.html');
      await page.waitForFunction(() => Object.keys(window.got).length === 4, null, { timeout: 30000 });
      return { got: await page.evaluate(() => window.got), errs, failed };
    };
    let seen = await visit({});
    assert.deepEqual(seen.got, { 'static/pictures/dot.svg': 'here', 'static/pictures/gone.svg': 'missing', 'https://listed.test/a.svg': 'missing', 'https://unlisted.test/a.svg': 'missing' });
    assert.deepEqual(seen.errs, ['not found: https://trial.test/static/pictures/gone.svg answered 404']);
    // Neither host exists. The one the site names was looked for on the network; the other was stopped here, before that.
    assert.equal(seen.failed['unlisted.test'], 'net::ERR_FAILED');
    assert.ok(seen.failed['listed.test'] && seen.failed['listed.test'] !== 'net::ERR_FAILED', seen.failed['listed.test']);

    seen = await visit({ noStatic: true });
    assert.equal(seen.got['static/pictures/dot.svg'], 'missing');
    assert.deepEqual(seen.errs.sort(), ['not found: https://trial.test/static/pictures/dot.svg answered 404', 'not found: https://trial.test/static/pictures/gone.svg answered 404']);
  } finally { await browser.close(); }
});

test('what a site says of itself in test/site.cjs is checked', () => {
  const tool = path.join(__dirname, 'tools', 'browser.cjs');
  const start = (dir) => spawnSync(process.execPath, ['-e', 'const s = require(' + JSON.stringify(tool) + ').site(); console.log(JSON.stringify([s.hosts, s.static.length]))'], { cwd: dir, encoding: 'utf8' });
  let ran = start(trialSite());
  assert.deepEqual([ran.status, ran.stdout.trim()], [0, '[["listed.test"],1]'], ran.stderr);
  ran = start(trialSite("module.exports = { name: 'trial', flag: '__TRIAL_TEST__' };"));
  assert.deepEqual([ran.status, ran.stdout.trim()], [0, '[[],1]'], ran.stderr);
  for (const hosts of ["'listed.test'", "['https://listed.test']", "['listed.test/models/']", "[3]", "['*']"]) {
    ran = start(trialSite("module.exports = { name: 'trial', flag: '__TRIAL_TEST__', hosts: " + hosts + " };"));
    assert.equal(ran.status, 1, hosts);
    assert.match(ran.stderr, /"hosts" must be a list of host names and nothing more/, hosts);
  }
  // A list of static files that the server would refuse to start with stops the tests too, for the same reason.
  const dir = trialSite();
  fs.writeFileSync(path.join(dir, 'place.json'), JSON.stringify({ static: [{ name: 'pictures', url: '/ws/', dir: 'static/pictures' }] }));
  ran = start(dir);
  assert.equal(ran.status, 1);
  assert.match(ran.stderr, /is under \/ws, which is the server's own/);
});
