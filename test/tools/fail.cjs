// What does the page say when it cannot start? Case 1: the library never arrives. Case 2: no WebGL.
// A page shows a log on a black screen while it starts (window.__boot adds a line, window.__fail the last one): see docs/TESTING.md.
//   node node_modules/wwwad-core/test/tools/fail.cjs       (from a site's folder)
const { site, launch, serve, checker } = require('./browser.cjs');
(async () => {
  const scene = site(), { check, finish } = checker();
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
