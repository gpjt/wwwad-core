// The page exactly as published: no test flag at all, no server. It must start by itself, ask for nothing but its own page and
// static files, three.js, web fonts and what test/site.cjs lists as `hosts`, get every file it asks for, and be the same place
// with nobody else in it. Nothing here knows how visitors move.
//   node node_modules/wwwad-core/test/tools/prod.cjs [desktop|touch]       (from a site's folder)
// A library for one way of moving adds its own checks of real input: wwwad-walk's test/tools/prod.cjs calls published() with
//   started(page, t)   run once the page is up and has been looked at: t is { check, scene, touch, vp }
//   settled(page, t)   run after it has been left alone for six more seconds
const path = require('path');
const { site, launch, serve, watch, checker } = require('./browser.cjs');

async function published(more = {}) {
  const scene = site(), touch = scene.rest[0] === 'touch';
  const browser = await launch();
  const ctx = await browser.newContext(touch ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 } : { viewport: { width: 900, height: 520 } });
  const page = await ctx.newPage(); const errs = [], reqs = new Set();
  const { check, finish } = checker();
  watch(page, errs);
  await serve(page, scene, { seen: reqs });
  const t0 = Date.now();
  await page.goto(scene.origin + 'index.html');
  await page.waitForFunction('document.body.dataset.ready === "1"', null, { timeout: 180000 });
  console.log('ready after', ((Date.now() - t0) / 1000).toFixed(1) + 's', '| hosts asked for:', [...reqs].join(', '));
  console.log('test hooks present:', await page.evaluate(() => typeof window.__dbg), '| boot log:\n' + (await page.evaluate(() => document.getElementById('boot').textContent)));
  check('no test hooks on the published page', await page.evaluate(() => typeof window.__dbg === 'undefined'));
  const boot = await page.evaluate(() => { const b = document.getElementById('boot'); return { lines: b.textContent.trim().split('\n'), hidden: getComputedStyle(b).visibility === 'hidden' || getComputedStyle(b).opacity < 1 }; });
  check('the boot log lists the steps and ends with ready', boot.lines.length >= 6 && boot.lines.every((l) => /^\[ *\d+\.\d\d\] \S/.test(l)) && / ready$/.test(boot.lines[boot.lines.length - 1]) && !boot.lines.some((l) => /ERROR/.test(l)), boot.lines);
  const strangers = [...reqs].filter((h) => h !== new URL(scene.origin).host && !scene.hosts.includes(h) && !/^(cdn\.jsdelivr\.net\/npm\/three@0\.185\.1\/…|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(h));
  check('only the site itself, three.js, the web fonts and the hosts it lists are asked for anything', strangers.length === 0, strangers);
  const vp = page.viewportSize(), t = { check, scene, touch, vp };
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(scene.shots, touch ? 'prod_touch_start.jpg' : 'prod_start.jpg'), type: 'jpeg', quality: 85 });
  const st = () => page.evaluate(() => { const c = document.getElementById('view'); return { canvas: [c.width, c.height], css: [c.clientWidth, c.clientHeight] }; });
  let s = await st(); console.log('once ready', JSON.stringify(s));
  check('it starts with nothing to press, and the boot log has gone', await page.evaluate(() => getComputedStyle(document.getElementById('boot')).visibility === 'hidden'), s);
  const alone = await page.evaluate(() => ({ nameBox: !document.getElementById('who').hidden, chat: getComputedStyle(document.getElementById('chat')).display !== 'none', labels: document.getElementById('labels').children.length }));
  check('with no server there is no name box, no chat and nobody else', !alone.nameBox && !alone.chat && alone.labels === 0, alone);
  check('the view fills the window', s.css[0] === vp.width && s.css[1] === vp.height, s);
  if (more.started) await more.started(page, t);
  await page.waitForTimeout(6000);                           // let a quality tuner have a few turns
  s = await st(); console.log('after 6s more', JSON.stringify(s));
  check('still a drawable view after 6 s', s.canvas[0] > 0 && s.canvas[1] > 0, s);
  await page.screenshot({ path: path.join(scene.shots, touch ? 'prod_touch_walk.jpg' : 'prod_walk.jpg'), type: 'jpeg', quality: 85 });
  if (more.settled) await more.settled(page, t);
  check('no page errors or warnings, and every file it asked for came', errs.length === 0, errs);
  await browser.close();
  finish();
}

module.exports = { published };
if (require.main === module) published().catch((e) => { console.error(e); process.exit(1); });
