// Headless render harness: load a site's built page, put the camera where asked, take pictures, and check what the page reports.
// usage, from a site's folder:   node node_modules/wwwad-core/test/tools/shot.cjs <spec.json>      or      ... shot.cjs '<json spec>'
// A spec file is looked for in the site's test/ if it is not found as given. Pictures (`out`) are written relative to the site's folder.
// It needs two things of the page: window.__ready, and window.__dbg.view(shot) for pictures. What an eval entry calls is the site's
// own business: a walking site's routes are entries that call its __dbg.walk.
// A page whose scene draws with files that arrive after it is ready (docs/STATIC.md) may also give window.__dbg.loaded(), a promise
// that settles when they have all arrived or been given up: it is waited for before anything else, so that pictures show the same
// thing each time. A file the page asks for and does not get is a problem, like a failed expectation.
// spec: { html, address, w, h, touch, mobile, reduced, cfg, noStatic, shots:[{out, ...view}], eval:[...], after:[...], tol, timeout }
// address: what follows the page's name in the address it is opened at ("?tour=courtyard.portal", "#position=on"), for a page
// that reads its own address. The page is then opened as a link opens it, which a test setting standing in for the address
// does not show. An entry { "reload": true } in eval or after loads the page again at whatever its address is by then, as a
// visitor pressing Reload would, and waits for it to be ready: for a page that writes where it is into its address.
// reduced: true makes the browser a visitor whose device asks for less motion (`prefers-reduced-motion: reduce`), to picture and
// test what the page leaves out or holds still for them.
// noStatic: true answers 404 for every static file, to see and test the place as it is when they do not come.
// An eval entry is a JS string, or { js, expect } to assert on the result. Numbers match within
// `tol` (default 0.15, which suits positions in metres: give a smaller one in a spec that asserts levels of sound or other small
// numbers, or 0.375 passes for 0.5); objects need only contain the expected keys. Any failed expectation or
// page error makes the exit code 1.
// RECORD=new with a spec file writes an expectation for each entry that has none (a route just added), from the result just seen.
// Entries that have one are checked as usual, and if any fails nothing is written: record new ones only when the old ones pass.
// RECORD=all rewrites every expectation in the file, the old ones too, whatever they were. That is for a change that was meant to
// move many of them, after checking by eye that each new result is what is wanted: it will record a route that broke as readily.
// (Until 18 December 2026 that was RECORD=1, and the only way to record. RECORD=1 is now refused, so that nobody rewrites a
// whole file from habit or from an old note when they meant to record one new route.)
// A picture is taken with every CSS transition run to its end, so that a start-up screen still fading out, or a view still fading
// in, is not caught part-way and differently each time. Animations that repeat are left as they are.
const fs = require('fs');
const path = require('path');
const { site, launch, serve, refused, HARMLESS } = require('./browser.cjs');

(async () => {
  const scene = site(), ROOT = scene.dir, ORIGIN = scene.origin;
  const arg = scene.rest[0] || '{}';
  const specFile = arg.trim().startsWith('{') ? null : fs.existsSync(arg) ? path.resolve(arg) : path.join(ROOT, 'test', arg);
  const spec = JSON.parse(specFile ? fs.readFileSync(specFile, 'utf8') : arg);
  const RECORD = !specFile || !process.env.RECORD ? null : process.env.RECORD;
  if (RECORD && RECORD !== 'new' && RECORD !== 'all') {
    console.error('RECORD=' + RECORD + ' is not taken. Nothing was run, and nothing written.\n'
      + '  RECORD=new   writes an expectation for each entry that has none, and nothing if an entry that has one fails. For a route just added.\n'
      + '  RECORD=all   rewrites every expectation in the file, right or wrong (what RECORD=1 did until 18 December 2026). Look at each one it changes.');
    process.exit(2);
  }
  let recorded = 0;
  const tol = spec.tol === undefined ? 0.15 : spec.tol;
  const fails = []; let checked = 0;
  const near = (a, e) => typeof e === 'number' ? typeof a === 'number' && Math.abs(a - e) <= tol
    : Array.isArray(e) ? Array.isArray(a) && a.length === e.length && e.every((v, i) => near(a[i], v))
    : e && typeof e === 'object' ? !!a && typeof a === 'object' && Object.keys(e).every((k) => near(a[k], e[k]))
    : a === e;
  const html = path.resolve(ROOT, spec.html || 'dist/index.html');
  const browser = await launch(['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage']);
  const ctx = await browser.newContext({
    viewport: { width: spec.w || 1280, height: spec.h || 720 },
    deviceScaleFactor: spec.dpr || 1,
    hasTouch: !!spec.touch,
    isMobile: !!spec.mobile,
    ...(spec.reduced ? { reducedMotion: 'reduce' } : {}),
  });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const stamp = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
  // What the page says on its console is printed, and an error there is a problem: three.js says that a shader would not
  // compile that way, and goes on to draw the scene without whatever wore it, so a picture with a hole in it was passing
  // (found in a site made from the template, December 2026). Warnings are only printed: three.js makes them freely.
  page.on('console', (m) => { console.log(`[${stamp()} console.${m.type()}]`, m.text()); if (m.type() === 'error' && !HARMLESS.test(m.text())) fails.push('console error: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => { fails.push('page error: ' + e.message); console.log(`[${stamp()} pageerror]`, e.message, '\n', e.stack || ''); });
  page.on('requestfailed', (r) => console.log(`[${stamp()} requestfailed]`, r.url(), r.failure() && r.failure().errorText));
  // A file asked for and not got. With noStatic that is what was asked for, so it is only said.
  page.on('response', (r) => { const refusal = refused(r); if (!refusal) return; console.log(`[${stamp()} ${spec.noStatic ? 'as asked' : 'FAIL'}]`, refusal); if (!spec.noStatic) fails.push(refusal); });

  // The page, three.js and the site's static files, answered here; web fonts from the network (NO_FONTS=1 blocks them).
  await serve(page, scene, { html, noStatic: !!spec.noStatic });

  await page.addInitScript(([flag, cfg]) => { window[flag] = cfg; }, [scene.flag, spec.cfg || { manual: true }]);
  if (spec.address !== undefined && !/^[?#]/.test(spec.address)) { console.error('"address" in a spec is what follows the page\'s name, and begins with ? or #. Nothing was run.'); await browser.close(); process.exit(2); }
  // Wait until the page says it is ready and its files have come. Done once it is opened, and again after each reload.
  const ready = async () => {
    try {
      await page.waitForFunction('window.__ready === true', null, { timeout: spec.timeout || 240000 });
    } catch (e) {
      console.log('[harness] not ready:', e.message.split('\n')[0]);
      await page.screenshot({ path: path.resolve(ROOT, 'shots/_notready.png') });
      await browser.close();
      process.exit(2);
    }
    console.log(`[${stamp()} harness] ready`);
    const files = await page.evaluate(() => (window.__dbg && typeof window.__dbg.loaded === 'function'
      ? Promise.race([Promise.resolve(window.__dbg.loaded()).then(() => 'arrived', (e) => 'failed: ' + (e && e.message)), new Promise((done) => setTimeout(() => done('not arrived after 60 s'), 60000))]) : null));
    if (files) console.log(`[${stamp()} harness] the page's files (window.__dbg.loaded): ${files}`);
    if (files && files !== 'arrived') fails.push('window.__dbg.loaded(): ' + files);
  };
  await page.goto(ORIGIN + 'index.html' + (spec.address || ''));
  await ready();

  const runEvals = async (list) => {
    for (let i = 0; i < (list || []).length; i++) {
      if (list[i] && list[i].reload) { console.log('[reload]', await page.evaluate(() => location.pathname + location.search + location.hash)); await page.reload(); await ready(); continue; }
      const item = list[i], js = typeof item === 'string' ? item : item.js;
      let r = await page.evaluate(js);
      if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { /* a plain string result */ } }
      const bare = typeof item === 'string' || item.expect === undefined;       // no expectation yet
      // 'new' leaves alone an entry that gives nothing back: it is there for what it does, not for its result.
      if (RECORD === 'all' || (RECORD === 'new' && bare && r !== undefined)) { list[i] = { js, expect: r }; recorded++; console.log(RECORD === 'new' ? '[new]' : '[recorded]', js.slice(0, 70), '=>', JSON.stringify(r)); continue; }
      if (bare) { console.log('[eval]', js.slice(0, 70), '=>', JSON.stringify(r)); continue; }
      checked++;
      if (near(r, item.expect)) { console.log('[ok]', js.slice(0, 70), '=>', JSON.stringify(r)); continue; }
      fails.push(js);
      console.log('[FAIL]', js, '\n   got      ', JSON.stringify(r), '\n   expected ', JSON.stringify(item.expect));
    }
  };
  await runEvals(spec.eval);
  for (const shot of spec.shots || []) {
    const info = await page.evaluate((s) => {
      const seen = window.__dbg.view(s);
      for (const a of document.getAnimations()) if (typeof CSSTransition === 'function' && a instanceof CSSTransition) a.finish();
      return seen;
    }, shot);
    await page.screenshot({ path: path.resolve(ROOT, shot.out), type: shot.out.endsWith('.jpg') ? 'jpeg' : 'png', quality: shot.out.endsWith('.jpg') ? 88 : undefined });
    console.log(`[${stamp()} shot]`, shot.out, JSON.stringify(info));
  }
  await runEvals(spec.after);
  await browser.close();
  if (RECORD === 'new' && fails.length) {
    console.log('[harness] nothing written: something that was already expected did not happen. Put that right first, then record the new ones.');
  } else if (RECORD) {
    const { eval: ev, after, ...rest } = spec;
    const lines = (name, list) => list ? [`"${name}":[\n` + list.map((x) => JSON.stringify(x)).join(',\n') + '\n]'] : [];
    const head = JSON.stringify(rest).slice(1, -1);
    fs.writeFileSync(specFile, '{' + [...(head ? [head] : []), ...lines('eval', ev), ...lines('after', after)].join(',') + '}\n');
    console.log(`[harness] ${recorded} expectation${recorded === 1 ? "" : "s"} written to`, specFile);
  }
  console.log(`[harness] ${checked} expectations checked, ${fails.length} problems` + (checked || RECORD ? '' : ' (this spec asserts nothing)'));
  if (fails.length) process.exit(1);
})().catch((e) => { console.error('[harness error]', e); process.exit(1); });
