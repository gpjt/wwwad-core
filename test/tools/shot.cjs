// Headless render harness: load a site's built page, put the camera where asked, take pictures, and check what the page reports.
// usage, from a site's folder:   node node_modules/wwwad-core/test/tools/shot.cjs <spec.json>      or      ... shot.cjs '<json spec>'
// A spec file is looked for in the site's test/ if it is not found as given. Pictures (`out`) are written relative to the site's folder.
// It needs two things of the page: window.__ready, and window.__dbg.view(shot) for pictures. What an eval entry calls is the site's
// own business: a walking site's routes are entries that call its __dbg.walk.
// spec: { html, w, h, touch, mobile, cfg, shots:[{out, ...view}], eval:[...], after:[...], tol, timeout }
// An eval entry is a JS string, or { js, expect } to assert on the result. Numbers match within
// `tol` (default 0.15); objects need only contain the expected keys. Any failed expectation or
// page error makes the exit code 1.
// RECORD=1 with a spec file rewrites the file with the results just seen as the expectations.
// Do that only after checking by eye that the new behaviour is what you want.
const fs = require('fs');
const path = require('path');
const { site, launch, CDN, threeFolder } = require('./browser.cjs');

(async () => {
  const scene = site(), ROOT = scene.dir, ORIGIN = scene.origin, THREE_DIR = threeFolder();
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

  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(CDN)) {
      const f = path.join(THREE_DIR, url.slice(CDN.length));
      if (fs.existsSync(f)) {
        return route.fulfill({ path: f, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
      }
      console.log('[cdn miss]', url);
      return route.fulfill({ status: 404, body: 'not found' });
    }
    if (url.startsWith(ORIGIN)) {
      return route.fulfill({ path: html, contentType: 'text/html; charset=utf-8' });
    }
    // Web fonts come from the network, as deployed. NO_FONTS=1 blocks them to exercise the fallback.
    if (!process.env.NO_FONTS && /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) return route.continue();
    // Everything else fails the way a blocked host would.
    return route.abort();
  });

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
