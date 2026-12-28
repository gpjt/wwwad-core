// A figure of a visitor's own, drawn by a site (docs/AVATARS.md). Run from a site's folder:
//   node node_modules/wwwad-core/test/tools/avatar.cjs
//
// A draft, like the rest of avatars: nothing yet tells a page who wears what, so there is no server here and nobody joins in.
// The tool makes the plain form of this repository's four test figures (test/avatars/) with the server's own reader, has the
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
// What it needs of the page, besides window.__ready and window.__dbg.view(shot) (docs/TESTING.md):
//   window.__dbg.drawVisitors(list, dt)   draws these people as the site's `draw` does, and gives back how many. An entry is as
//                                         the visitors code hands it: { id, x, y, z, yaw, pitch, speed, rise, ph, bob, s, tall,
//                                         colour, name, bot, avatar }. A site whose dress() adds to a visitor must add the same here.
//   window.__dbg.avatar(bytes)            wwwadAvatarBody(wwwadAvatarRead(new Uint8Array(bytes))): what a visitor wears
// and of test/site.cjs:
//   avatars: { at: [x, y, z],             the middle of a clear stretch of floor at least five metres wide, where they stand in a row
//              view: { walk: [x, z], yaw } }   a shot for __dbg.view, some five metres off, that looks at them
// The row runs across the view, and the figures face the camera. `facing` (degrees, as a visitor's heading) may be given if
// the view does not say which way it looks.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { site, launch, open, checker } = require('./browser.cjs');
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

  await browser.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
