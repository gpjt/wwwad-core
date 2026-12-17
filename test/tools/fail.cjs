// What does the page say when it cannot start? Case 1: the library never arrives. Case 2: no WebGL.
// A page shows a log on a black screen while it starts (window.__boot adds a line, window.__fail the last one): see docs/TESTING.md.
// And what does it do when it can start, but its static files never arrive? Case 3, for a site whose place.json lists any: every
// one is answered 404, and the place must start all the same, with nothing in the page falling over. A site that cannot be a
// place at all without its files says `needsStatic: true` in test/site.cjs, and the case is left out.
//   node node_modules/wwwad-core/test/tools/fail.cjs       (from a site's folder)
const { site, launch, serve, checker } = require('./browser.cjs');
(async () => {
  const scene = site(), { check, finish } = checker();
  if (scene.static.length && scene.needsStatic) console.log('nostatic: not tried, because test/site.cjs says the place needs its static files');
  if (scene.static.length && !scene.needsStatic) {
    const browser = await launch(), fell = [];
    const page = await (await browser.newContext({ viewport: { width: 600, height: 400 } })).newPage();
    page.on('pageerror', (e) => fell.push(e.message));
    await serve(page, scene, { noStatic: true });
    await page.goto(scene.origin + 'index.html');
    const started = await page.waitForFunction('document.body.dataset.ready === "1"', null, { timeout: 180000 }).then(() => true, () => false);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: require('path').join(scene.shots, 'fail_nostatic.png') });
    const msg = await page.evaluate(() => document.getElementById('boot').textContent);
    console.log('nostatic =>', JSON.stringify([started, fell]));
    check('nostatic: the place starts without its static files', started, msg);
    check('nostatic: and nothing in the page falls over for want of them', fell.length === 0, fell);
    await browser.close();
  }
  for (const mode of ['nolib', 'nogl']) {
    const browser = await launch(mode === 'nogl' ? ['--disable-3d-apis', '--no-sandbox'] : undefined);
    const page = await (await browser.newContext({ viewport: { width: 600, height: 400 } })).newPage();
    await serve(page, scene, { noLib: mode === 'nolib' });
    await page.goto(scene.origin + 'index.html'); await page.waitForTimeout(2500);
    const [msg, stuck] = await page.evaluate(() => { const b = document.getElementById('boot'); return [b.textContent, getComputedStyle(b).visibility === 'visible' && document.body.dataset.mode !== 'walk']; });
    await page.screenshot({ path: require('path').join(scene.shots, 'fail_' + mode + '.png') });
    console.log(mode, '=>', JSON.stringify([msg, stuck]));
    check(mode + ': says the 3D view could not start', /could not start the 3D view/.test(msg), msg);
    if (mode === 'nolib') check('nolib: names the missing library', /library did not load/.test(msg), msg);
    check(mode + ': the log stays up and the page does not pretend to have started', stuck === true, stuck);
    await browser.close();
  }
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
