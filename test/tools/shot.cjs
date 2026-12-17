// Headless render harness: load a site's built page, put the camera where asked, take pictures, and check what the page reports.
// usage, from a site's folder:   node node_modules/wwwad-core/test/tools/shot.cjs <spec.json>      or      ... shot.cjs '<json spec>'
// A spec file is looked for in the site's test/ if it is not found as given. Pictures (`out`) are written relative to the site's folder.
// It needs two things of the page: window.__ready, and window.__dbg.view(shot) for pictures. What an eval entry calls is the site's
// own business: a walking site's routes are entries that call its __dbg.walk.
// A page whose scene draws with files that arrive after it is ready (docs/STATIC.md) may also give window.__dbg.loaded(), a promise
// that settles when they have all arrived or been given up: it is waited for before anything else, so that pictures show the same
// thing each time. A file the page asks for and does not get is a problem, like a failed expectation.
// spec: { html, w, h, touch, mobile, cfg, noStatic, shots:[{out, ...view}], eval:[...], after:[...], tol, timeout }
// noStatic: true answers 404 for every static file, to see and test the place as it is when they do not come.
// An eval entry is a JS string, or { js, expect } to assert on the result. Numbers match within
// `tol` (default 0.15); objects need only contain the expected keys. Any failed expectation or
// page error makes the exit code 1.
// RECORD=1 with a spec file rewrites the file with the results just seen as the expectations.
// Do that only after checking by eye that the new behaviour is what you want.
const fs = require('fs');
const path = require('path');
const { site, launch, serve, refused } = require('./browser.cjs');

(async () => {
  const scene = site(), ROOT = scene.dir, ORIGIN = scene.origin;
  const arg = scene.rest[0] || '{}';
  const specFile = arg.trim().startsWith('{') ? null : fs.existsSync(arg) ? path.resolve(arg) : path.join(ROOT, 'test', arg);
  const spec = JSON.parse(specFile ? fs.readFileSync(specFile, 'utf8') : arg);
  const RECORD = !!process.env.RECORD && !!specFile;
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
  });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const stamp = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
  page.on('console', (m) => console.log(`[${stamp()} console.${m.type()}]`, m.text()));
  page.on('pageerror', (e) => { fails.push('page error: ' + e.message); console.log(`[${stamp()} pageerror]`, e.message, '\n', e.stack || ''); });
  page.on('requestfailed', (r) => console.log(`[${stamp()} requestfailed]`, r.url(), r.failure() && r.failure().errorText));
  // A file asked for and not got. With noStatic that is what was asked for, so it is only said.
  page.on('response', (r) => { const refusal = refused(r); if (!refusal) return; console.log(`[${stamp()} ${spec.noStatic ? 'as asked' : 'FAIL'}]`, refusal); if (!spec.noStatic) fails.push(refusal); });

  // The page, three.js and the site's static files, answered here; web fonts from the network (NO_FONTS=1 blocks them).
  await serve(page, scene, { html, noStatic: !!spec.noStatic });

  await page.addInitScript(([flag, cfg]) => { window[flag] = cfg; }, [scene.flag, spec.cfg || { manual: true }]);
  await page.goto(ORIGIN + 'index.html');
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

  const runEvals = async (list) => {
    for (let i = 0; i < (list || []).length; i++) {
      const item = list[i], js = typeof item === 'string' ? item : item.js;
      let r = await page.evaluate(js);
      if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { /* a plain string result */ } }
      if (RECORD) { list[i] = { js, expect: r }; console.log('[recorded]', js.slice(0, 70), '=>', JSON.stringify(r)); continue; }
      if (typeof item === 'string' || item.expect === undefined) { console.log('[eval]', js.slice(0, 70), '=>', JSON.stringify(r)); continue; }
      checked++;
      if (near(r, item.expect)) { console.log('[ok]', js.slice(0, 70), '=>', JSON.stringify(r)); continue; }
      fails.push(js);
      console.log('[FAIL]', js, '\n   got      ', JSON.stringify(r), '\n   expected ', JSON.stringify(item.expect));
    }
  };
  await runEvals(spec.eval);
  for (const shot of spec.shots || []) {
    const info = await page.evaluate((s) => window.__dbg.view(s), shot);
    await page.screenshot({ path: path.resolve(ROOT, shot.out), type: shot.out.endsWith('.jpg') ? 'jpeg' : 'png', quality: shot.out.endsWith('.jpg') ? 88 : undefined });
    console.log(`[${stamp()} shot]`, shot.out, JSON.stringify(info));
  }
  await runEvals(spec.after);
  await browser.close();
  if (RECORD) {
    const { eval: ev, after, ...rest } = spec;
    const lines = (name, list) => list ? [`"${name}":[\n` + list.map((x) => JSON.stringify(x)).join(',\n') + '\n]'] : [];
    const head = JSON.stringify(rest).slice(1, -1);
    fs.writeFileSync(specFile, '{' + [...(head ? [head] : []), ...lines('eval', ev), ...lines('after', after)].join(',') + '}\n');
    console.log('[harness] expectations written to', specFile);
  }
  console.log(`[harness] ${checked} expectations checked, ${fails.length} problems` + (checked || RECORD ? '' : ' (this spec asserts nothing)'));
  if (fails.length) process.exit(1);
})().catch((e) => { console.error('[harness error]', e); process.exit(1); });
