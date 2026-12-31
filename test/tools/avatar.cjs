// A figure of a visitor's own, drawn by a site (docs/AVATARS.md). Run from a site's folder:
//   node node_modules/wwwad-core/test/tools/avatar.cjs
//
// Two parts. The first is the site's drawing, with no server and nobody joined in. The tool makes the plain form of this repository's four test figures (test/avatars/) with the server's own reader, has the
// page draw four made-up visitors wearing them, and takes pictures to be looked at: standing, walking, running, and walking
// seen from the side. They are written to the site's shots/ as avatars_*.jpg. It checks what a picture cannot show:
//   - the page draws them without an error or a warning, and says it drew four;
//   - if the page says how many triangles it drew, each figure added at least its own;
//   - someone whose figure cannot be worked out (the shared code gives null) is drawn as the site draws anyone, and so is
//     someone who takes theirs off;
//   - when they have all gone, nothing of them is left in the scene.
// It also says, without judging it, whether the page worked out figures that were behind the camera: a site need not, and
// with many people about it is most of the cost.
//
// The second part shows that the site has joined the shared code up, against wwwad-core's real server and the site's own
// place.json: the place takes avatars ("avatars": true); someone else who sends a file and comes in wearing it has their
// figure fetched by the page (which needs wwwad-avatar.js in it); and the You panel has its row, through which the visitor
// puts a figure on. Three more pictures: avatars_joined_up.jpg, of the one who came in wearing a figure, and
// avatars_you_panel.jpg and avatars_you_panel_phone.jpg, of the row as your page's styles leave it, with the visitor's own
// figure in its frame if the site shows it (`self: true` to wwwadVisitors). And seeing from its eyes: once the visitor wears the
// cat, whose eyes are a third of a metre from the ground, their view should be from there (`worn` to wwwadVisitors, which a site
// that walks hands to the walking library's setBody). The tool checks that the page's camera is lower than it was, and writes
// avatars_from_its_eyes.jpg, the other one seen from the cat's eyes. A page with no three.js camera at window.__dbg.camera is
// not judged, nor one whose test/site.cjs says `avatars: { eyes: false }` (a place that is swum, say). Before that, in the
// site's own figure: it is drawn a little larger or smaller for each visitor, and the view should have moved up or down by
// as much when they joined in (`worn` is handed that size as well; `sizes: false` for a site that sizes them its own way). How the sending and
// the refusals behave in every case is tested once, in wwwad-core, and not here.
//
// What it needs of the page, besides window.__ready and window.__dbg.view(shot) (docs/TESTING.md):
//   window.__dbg.drawVisitors(list, dt)   draws these people as the site's `draw` does, and gives back how many. An entry is as
//                                         the visitors code hands it: { id, x, y, z, yaw, pitch, speed, rise, ph, bob, s, tall,
//                                         colour, name, bot, avatar }. A site whose dress() adds to a visitor must add the same here.
//   window.__dbg.avatar(bytes)            wwwadAvatarBody(wwwadAvatarRead(new Uint8Array(bytes))): what a visitor wears
// and of test/site.cjs:
//   avatars: { at: [x, y, z],             the middle of a clear stretch of floor at least five metres wide, where they stand in a row
//              view: { walk: [x, z], yaw },    a shot for __dbg.view, some five metres off, that looks at them
//              eyes: false,               optional: this site does not put a wearer's view at the figure's eyes, and is not judged on it
//              sizes: false,              optional: this site draws its own figures all one size, or sizes them in its own way, and is not judged on that
//              cfg: { ... } }             optional: more test settings for the page that joins in, which draws all the time:
//                                         a heavy scene thinned out, as for the voice test, so that pictures of it do not time out
// The row runs across the view, and the figures face the camera. `facing` (degrees, as a visitor's heading) may be given if
// the view does not say which way it looks.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { site, launch, open, serveLibrary, watch, checker } = require('./browser.cjs');
const { startServer, asUser } = require('../server.cjs');
const { wwwadConnect } = require('../../client/wwwad.js');
const { wwwadAvatarRead } = require('../../client/wwwad-avatar.js');

const CORE = path.resolve(__dirname, '..', '..');
const FIGURES = ['walker', 'boxes', 'cartographer', 'cat'];
const COLOURS = ['#ff2e88', '#2ee6ff', '#ffb02e', '#7dff5a'];

(async () => {
  const scene = site(), said = scene.avatars;
  if (!said || !Array.isArray(said.at) || said.at.length !== 3 || !said.view) { console.error('test/site.cjs: "avatars" is missing: { at: [x, y, z], view: { ... } } (the top of ' + path.relative(scene.dir, __filename) + ' says what they are)'); process.exit(1); }
  const { check, finish } = checker();

  // The plain forms, as a site's server would make them of the files.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-avatar-'));
  const forms = FIGURES.map((name) => {
    const out = path.join(tmp, name + '.wwav');
    execFileSync('uv', ['run', '--project', path.join(CORE, 'server'), 'python', '-m', 'wwwad_server.avatar', path.join(CORE, 'test', 'avatars', name + '.glb'), '--plain', out], { stdio: 'pipe' });
    const bytes = fs.readFileSync(out);
    return { name, bytes: [...bytes], triangles: wwwadAvatarRead(bytes).triangles.length / 3 };
  });
  const all = forms.reduce((n, f) => n + f.triangles, 0);

  const browser = await launch();
  const { page, errs } = await open(browser, scene, { w: 1100, h: 700, cfg: Object.assign({}, scene.quick, { manual: true, server: null }) });
  const hooks = await page.evaluate(() => ['view', 'drawVisitors', 'avatar'].filter((k) => !window.__dbg || typeof window.__dbg[k] !== 'function'));
  if (hooks.length) { console.error('the page does not give window.__dbg.' + hooks.join(', window.__dbg.') + ' (the top of this file says what they are)'); await browser.close(); process.exit(1); }

  // Four people in a row across the view, 1.3 m apart, facing the camera unless told otherwise.
  const facing = (said.facing !== undefined ? said.facing : (said.view.yaw || 0) + 180) * Math.PI / 180;
  const across = [Math.cos(facing), -Math.sin(facing)];      // to the right of someone who looks along `facing` (heading 0 looks along -Z)
  await page.evaluate(([forms, at, across, colours]) => {
    const made = forms.map((f) => window.__dbg.avatar(f.bytes));
    window.__avatars = {
      made, stepped: 0,
      people: made.map((avatar, i) => ({ id: 'avatar-test-' + i, name: forms[i].name, colour: colours[i], bot: false,
        x: at[0] + across[0] * (i - 1.5) * 1.3, y: at[1], z: at[2] + across[1] * (i - 1.5) * 1.3, yaw: 0, pitch: 0, speed: 0, rise: 0, ph: 0, bob: 0, s: 1, tall: 1, avatar })),
      // Draw them for a while: `frames` sixtieths of a second, each going at `speed` and facing `yaw`.
      run(list, yaw, speed, frames) { let drew = 0; for (const v of list) { v.yaw = yaw; v.speed = speed; } for (let i = 0; i < frames; i++) drew = window.__dbg.drawVisitors(list, 1 / 60); return drew; },
    };
    for (const body of made) { const step = body.step; body.step = function (...a) { window.__avatars.stepped++; return step.apply(this, a); }; }
  }, [forms, said.at, across, COLOURS]);

  const seen = (shot) => page.evaluate((s) => window.__dbg.view(s), shot || said.view);
  const tris = (info) => (info && typeof info.tris === 'number' ? info.tris : null);
  const picture = async (name) => { const out = path.join(scene.shots, 'avatars_' + name + '.jpg'); await page.screenshot({ path: out, type: 'jpeg', quality: 88 }); console.log('  [picture] ' + path.relative(scene.dir, out)); };

  console.log('--- four figures from files, drawn by ' + (scene.called || scene.name));
  await page.evaluate(() => window.__dbg.drawVisitors([], 0));
  const empty = tris(await seen());
  if (empty === null) console.log('  (the page\'s __dbg.view does not say how many triangles it drew, as { tris }: the checks that count them are left out)');

  const cases = [['standing', facing, 0], ['walking', facing, 2.7], ['running', facing, 5.6], ['walking_from_the_side', facing + Math.PI / 2, 2.7]];
  for (const [name, yaw, speed] of cases) {
    const drew = await page.evaluate(([yaw, speed]) => window.__avatars.run(window.__avatars.people, yaw, speed, 47), [yaw, speed]);
    const info = await seen();
    check(name.replace(/_/g, ' ') + ': the page says it drew four', drew === 4, drew);
    if (empty !== null) check('    and each figure added at least its own triangles (' + all + ' in all)', tris(info) - empty >= all, { withNobody: empty, withThem: tris(info) });
    const moving = await page.evaluate(() => window.__avatars.made.map((b) => b.movement));
    check('    and each is ' + (speed ? 'moving' : 'standing'), moving.every((m) => (speed ? m !== 'stand' : m === 'stand')), moving);
    await picture(name);
  }
  const whole = tris(await seen());

  console.log('--- when a figure cannot be worn');
  // The first cannot be worked out, the second has taken theirs off: both are drawn as the site draws anyone.
  const drew = await page.evaluate(() => {
    const [a, b, ...rest] = window.__avatars.people;
    const broken = Object.assign({}, a, { avatar: { figure: a.avatar.figure, movement: 'stand', rate: 1, step: () => null } }), bare = Object.assign({}, b, { avatar: null });
    window.__avatars.mixed = [broken, bare, ...rest];
    return window.__avatars.run(window.__avatars.mixed, rest[0].yaw + Math.PI / 2 * 3, 0, 5);
  });
  const mixed = tris(await seen());
  check('one that cannot be worked out, and one taken off: the page still draws four', drew === 4, drew);
  if (empty !== null) check('    as its own figure for those two, and nothing left of theirs', mixed > empty && mixed < whole && mixed - empty >= forms[2].triangles + forms[3].triangles, { withNobody: empty, withAllFour: whole, now: mixed });
  await picture('two_without');

  console.log('--- out of view, and gone');
  // Looked at from four metres beyond them, facing the same way as the first view: they are all well behind the camera.
  const on = (said.facing !== undefined ? said.facing + 180 : said.view.yaw || 0) * Math.PI / 180, ahead = (d) => [said.at[0] - Math.sin(on) * d, said.at[1] + 1.6, said.at[2] - Math.cos(on) * d];
  const away = { pos: ahead(4), look: ahead(9) };
  await seen(away);
  const worked = await page.evaluate(() => { const before = window.__avatars.stepped; window.__avatars.run(window.__avatars.people, 0, 2.7, 10); return (window.__avatars.stepped - before) / 10; });
  console.log('  (with all four behind the camera, the page worked out ' + worked + ' of them a frame' + (worked ? ': it could leave them until they are in view' : '') + ')');
  await seen();
  check('back in view, they are drawn again', await page.evaluate(() => window.__avatars.run(window.__avatars.people, 0, 0, 3)) === 4 && (empty === null || tris(await seen()) - empty >= all));
  const none = await page.evaluate(() => window.__dbg.drawVisitors([], 1 / 60));
  const after = tris(await seen());
  check('when everyone has gone, the page says it drew nobody', none === 0, none);
  if (empty !== null) check('    and nothing of them is left in the scene', after === empty, { before: empty, after });
  check('no errors or warnings in the page', errs.length === 0, errs);

  console.log('--- joined up: the real server, someone who comes in wearing a figure, and the row in the You panel');
  const server = await startServer({ place: scene.place, page: scene.page });
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1 });
  await asUser(context, 'ada@example.com');
  const live = await context.newPage(), liveErrs = [], fetched = [];
  watch(live, liveErrs, 'joined up: ');
  live.on('response', (r) => { const at = new URL(r.url()); if (at.pathname.startsWith('/avatar/')) fetched.push(at.pathname + ' ' + r.status()); });
  await serveLibrary(live);
  await live.addInitScript(([flag, cfg]) => { window[flag] = cfg; }, [scene.flag, Object.assign({}, scene.quick, said.cfg, { manual: false })]);
  const until = (js, arg, ms = 30000) => live.waitForFunction(js, arg, { timeout: ms }).then(() => true, () => false);
  const settled = async () => { for (let tries = 0; ; tries++) { try { await live.waitForFunction('window.__ready === true && !window.__before', null, { timeout: 120000 }); return; } catch (err) { if (tries > 5 || !/context|navigat/i.test(err.message)) throw err; } } };
  await live.goto(server.http); await settled();
  await until('document.body.dataset.net === "watch"', null, 60000);
  const cameraHeight = () => live.evaluate(() => { const c = window.__dbg && window.__dbg.camera; return c && c.position && typeof c.position.y === 'number' ? c.position.y : null; });
  await live.evaluate((shot) => { window.__dbg.view(shot); }, said.view);
  await live.waitForTimeout(500);
  const heightWatching = await cameraHeight();             // how high the view is before they are anyone: the site's own figure at its middle size
  // Sign in (to the stand-in for Google and back, which loads the page again) and join in under a name, as voice.cjs does.
  await live.evaluate(() => { window.__before = true; });
  const back = live.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 120000 });
  await live.click('#chat .wwwad-join', { timeout: 120000 }); await back; await settled();
  await until('!document.getElementById("who").hidden'); await live.fill('#name', 'Ada'); await live.press('#name', 'Enter');
  check('the visitor signs in and joins in', await until('document.body.dataset.net === "on"'));
  await live.evaluate((shot) => { window.__dbg.view(shot); }, said.view);
  await live.waitForTimeout(500);
  const heightBefore = await cameraHeight();               // how high the view is in the site's own figure, at the size it is drawn for this visitor

  const walker = fs.readFileSync(path.join(CORE, 'test', 'avatars', 'walker.glb'));
  const ben = wwwadConnect({ url: server.ws, headers: { Cookie: await server.cookieFor('ben@example.com') } });
  const there = new Map(); ben.on('join', (p) => there.set(p.id, p)); ben.on('leave', (p) => there.delete(p.id));
  const spot = { p: said.at, yaw: (facing * 180 / Math.PI + 360) % 360 };
  const welcome = await new Promise((done) => { ben.on('welcome', done); ben.enter({ name: 'Ben', colour: COLOURS[0] }, spot); });
  check('the place takes avatars: its place.json says "avatars": true', !!welcome.avatars, welcome.avatars);
  // The site's own figure is drawn a little larger or smaller for each visitor (wwwad-visitors.js: v.s and v.tall, made from
  // the id of their stay, and written out again here), and the view should be at the eyes of the one drawn for this visitor.
  const ada = [...there.values()].find((p) => p.appearance.name === 'Ada');
  const n = ada ? (typeof ada.id === 'number' ? Math.abs(ada.id | 0) : [...String(ada.id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)) : 0;
  const larger = (0.95 + (n * 7 % 9) / 100) * (0.96 + (n * 5 % 10) / 100) - 1;
  if (said.eyes === false || said.sizes === false || heightBefore === null || heightWatching === null || !ada || Math.abs(larger) < 0.01) {
    console.log('  (not judged: whether the view is at the eyes of the site\'s own figure as it is drawn for this visitor' + (said.eyes === false || said.sizes === false ? ', which test/site.cjs says this site does not do)' : !ada ? ', the other one not having been told of them)' : heightBefore === null || heightWatching === null ? ', the page having no camera at window.__dbg.camera)' : ', who is drawn at the middle size)'));
  } else {
    const eyes = (heightBefore - heightWatching) / larger;  // where the figure's eyes would be at scale 1, if the view moved for the size alone
    check('the view is at the eyes of the site\'s own figure as it is drawn for this visitor, ' + (Math.abs(larger) * 100).toFixed(1) + ' per cent ' + (larger > 0 ? 'larger' : 'smaller') + ' than the middle size (`worn` is handed that size too: docs/AVATARS.md, "Seeing from its eyes")',
      eyes > 0.4 && eyes < 2.6, { watching: heightWatching, joined: heightBefore, larger });
  }
  if (welcome.avatars) {
    const taken = await ben.sendAvatar(walker);
    ben.enter({ name: 'Ben', colour: COLOURS[0], avatar: taken.avatar }, spot);
    check('someone sends a file and comes in wearing it: the page fetches the figure from the server (it needs wwwad-avatar.js in it)', await until((want) => performance.getEntriesByType('resource').some((e) => e.name.endsWith(want)), '/avatar/' + taken.avatar) && fetched.join() === '/avatar/' + taken.avatar + ' 200', fetched);
    await live.waitForTimeout(1500);
    await live.screenshot({ path: path.join(scene.dir, 'shots', 'avatars_joined_up.jpg'), type: 'jpeg', quality: 80 });
    console.log('  wrote shots/avatars_joined_up.jpg: look at it. He should be in his own figure, with his name over its head.');
    await live.click('#chat .wwwad-me');
    const row = () => live.evaluate(() => { const el = document.querySelector('#chat .wwwad-who-figure'); return el && { shown: el.getClientRects().length > 0, is: el.querySelector('.wwwad-figure-is').textContent, buttons: [...el.querySelectorAll('button')].filter((b) => b.getClientRects().length > 0).map((b) => b.textContent) }; });
    let r = await row();
    check('the You panel has the row for a figure, with buttons to choose a file and to give an address', !!r && r.shown && r.buttons.join() === 'Choose a file,From an address', r);
    await live.setInputFiles('#chat .wwwad-figure-file', path.join(CORE, 'test', 'avatars', 'cat.glb'));
    check('a file chosen there is sent and taken, and the row says what it is', await until(() => /^Your avatar: cat\.glb, \d+ triangles$/.test(document.querySelector('#chat .wwwad-figure-is').textContent)) && (r = await row()).buttons.join() === 'Choose a file,From an address,Take it off', await row());
    // Seeing yourself: a site that gives wwwadVisitors `self: true` is handed the visitor's own figure while the panel is open.
    const own = await until(() => { const el = document.querySelector('.wwwad-self'); return !!el && !el.hidden && el.getClientRects().length > 0; }, null, 3000);
    console.log(own ? '  the page shows the visitor their own figure, in a frame, while the panel is open' : '  (the page does not show the visitor their own figure: `self: true` to wwwadVisitors turns that on)');
    await live.waitForTimeout(1500);                        // for the figure to be fetched and drawn
    await live.screenshot({ path: path.join(scene.dir, 'shots', 'avatars_you_panel.jpg'), type: 'jpeg', quality: 80 });
    await live.setViewportSize({ width: 390, height: 780 }); await live.waitForTimeout(800);
    await live.screenshot({ path: path.join(scene.dir, 'shots', 'avatars_you_panel_phone.jpg'), type: 'jpeg', quality: 80 });
    await live.setViewportSize({ width: 1100, height: 700 }); await live.waitForTimeout(300);
    console.log('  wrote shots/avatars_you_panel.jpg and avatars_you_panel_phone.jpg: look at them. The row should sit well in your panel' + (own ? ', and the figure chosen should stand in its frame, clear of the panel, at both sizes.' : '.'));
    await live.click('#chat .wwwad-go');                    // the panel's Change: it is worn from now
    let found = false; for (let i = 0; i < 100 && !found; i++) { found = [...there.values()].some((p) => p.appearance.name === 'Ada' && typeof p.appearance.avatar === 'string'); if (!found) await live.waitForTimeout(100); }
    check('and when the visitor presses Change, the other one is told that they wear it', found, [...there.values()]);
    // Seeing from its eyes. The view was put at `said.view` above, and nothing has moved the visitor since.
    const height = cameraHeight;
    if (said.eyes === false || heightBefore === null) console.log('  (not judged: whether the visitor now sees from the figure\'s eyes' + (said.eyes === false ? ', which test/site.cjs says this site does not do)' : ', the page having no camera at window.__dbg.camera)'));
    else {
      let now = heightBefore; for (let i = 0; i < 100 && !(now < heightBefore - 0.3); i++) { await live.waitForTimeout(100); now = await height(); }
      check('the visitor now sees from the cat\'s eyes, far lower than before (give wwwadVisitors `worn`, and hand what it says to the walking library\'s setBody: docs/AVATARS.md, "Seeing from its eyes")', now < heightBefore - 0.3, { before: heightBefore, now });
      await live.waitForTimeout(1500);
      await live.screenshot({ path: path.join(scene.dir, 'shots', 'avatars_from_its_eyes.jpg'), type: 'jpeg', quality: 80 });
      console.log('  wrote shots/avatars_from_its_eyes.jpg: look at it. It is the other one seen from the cat\'s eyes, ' + (heightBefore - now).toFixed(2) + ' m lower than the view was: nothing should be cut away, and the ground should be whole.');
    }
    // Seeing yourself while looking up. The figure in the frame is stood along the line of the view, so with the view tipped
    // up it is above the visitor, and upright there it would show its underside: someone wearing a cat, who is mostly looking
    // up at people, opened the panel to the cat's belly. The shared code turns a figure from a file to stand square to that
    // line (body.turned), and the site need do nothing. Judged from what the site is handed, and the picture is to look at.
    if (own && heightBefore !== null) {
      await live.evaluate((shot) => { window.__dbg.view(shot); }, Object.assign({}, said.view, { pitch: 30 }));
      await live.click('#chat .wwwad-me');
      const framed = async () => live.evaluate(() => {
        const v = window.__dbg.net && window.__dbg.net.self, camera = window.__dbg.camera, T = v && v.avatar && v.avatar.turned;
        if (!T || !camera || !camera.matrixWorld) return null;
        // Its own upright, as the site draws it: turned by T.by, and then by the way it faces and half a turn more.
        const M = camera.matrixWorld.elements, t = v.yaw + Math.PI, cos = Math.cos(t), sin = Math.sin(t), u = [T.by[1], T.by[4], T.by[7]];
        const upright = [u[0] * cos + u[2] * sin, u[1], -u[0] * sin + u[2] * cos];
        const to = [v.x - M[12], v.y + T.about - M[13], v.z - M[14]], far = Math.hypot(to[0], to[1], to[2]);
        return { above: to[1] / far, along: (upright[0] * to[0] + upright[1] * to[1] + upright[2] * to[2]) / far, upTheView: upright[0] * M[4] + upright[1] * M[5] + upright[2] * M[6] };
      });
      let seen = null; for (let i = 0; i < 50 && !(seen && seen.above > 0.2); i++) { await live.waitForTimeout(100); seen = await framed(); }
      if (!seen) console.log('  (not judged: whether the figure in the frame is seen level when the visitor looks up, the page having no net or camera at window.__dbg)');
      else {
        check('looking up thirty degrees with the panel open, the visitor\'s own figure is above them, and is turned to be seen level and not from below (its upright square to the line of sight, and up the view)', seen.above > 0.2 && Math.abs(seen.along) < 0.02 && seen.upTheView > 0.95, seen);
        await live.waitForTimeout(1200);
        await live.screenshot({ path: path.join(scene.dir, 'shots', 'avatars_you_panel_looking_up.jpg'), type: 'jpeg', quality: 80 });
        console.log('  wrote shots/avatars_you_panel_looking_up.jpg: look at it. The cat in the frame should be seen from the side, as if from level with her, and not from underneath.');
      }
    }
  }
  check('no errors or warnings in the page that joined in', liveErrs.length === 0, liveErrs);
  ben.close(); await server.stop();

  await browser.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
