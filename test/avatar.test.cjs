// Avatars in a browser (client/wwwad-avatar.js): the four figures of test/avatars/, made plain by the server's reader, worked
// out by the page's code and drawn. (A fifth, which came out of Blender, is drawn for looking up and down: it and the cat have heads that tip.) Drawn very plainly, on a flat canvas with no 3D of the browser's: core has no three.js and
// a site draws its own way. What this is for is pictures to look at, of figures that came the whole way from a file through
// both halves of core, and a check that a browser runs the code as Node does. The sums themselves are tested without a
// browser, in client/test/avatar.test.cjs.
//   node test/avatar.test.cjs        (npm run test:avatar)      pictures are written to test/avatar-shots/
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { launch, checker } = require('./tools/browser.cjs');

const ROOT = path.join(__dirname, '..'), NAMES = ['walker', 'boxes', 'cartographer', 'cat'], HEADS = ['walker', 'cat', 'blender'], SHOTS = path.join(__dirname, 'avatar-shots');
const { check, finish } = checker();

// The page: a canvas, the client code as a site would have it, the four plain forms, and the drawing.
function pageFor(plain) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Avatars</title>
<style>html, body { margin: 0; background: #20242b; } canvas { display: block; }</style></head><body>
<canvas id="view" width="1200" height="620"></canvas>
<script>${fs.readFileSync(path.join(ROOT, 'client', 'wwwad-avatar.js'), 'utf8')}</script>
<script>
const PLAIN = ${JSON.stringify(plain)};
const bytes = (text) => { const raw = atob(text), out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; };
const figures = {}; for (const name of Object.keys(PLAIN)) figures[name] = wwwadAvatarRead(bytes(PLAIN[name]));
const bodies = {}; for (const name of Object.keys(figures)) bodies[name] = wwwadAvatarBody(figures[name]);
const G = document.getElementById('view').getContext('2d', { willReadFrequently: true });       // the test reads the picture back
// Every figure moved on by some seconds at a speed, and all drawn in a row: seen from the front and a little to one side,
// from slightly above, the nearer triangles over the further, each in its part's colour and darker where it faces away.
// look is how far up each wearer is looking, in radians: a figure whose file marked a head tips it. which is the figures to
// draw, by name: left out, the four, each going on from where its movements had got to; given, each is begun afresh, standing.
function show(speed, seconds, turn, look, which) {
  const g = G, W = 1200, H = 620, scale = 250, c = Math.cos(turn), s = Math.sin(turn), tilt = 0.22, ct = Math.cos(tilt), st = Math.sin(tilt);
  g.fillStyle = '#868a93'; g.fillRect(0, 0, W, H); g.fillStyle = '#6f737c'; g.fillRect(0, 0, W, H * 0.3);
  const names = which || ['walker', 'boxes', 'cartographer', 'cat'], drawn = {};
  names.forEach((name, n) => {
    const figure = figures[name], body = which ? wwwadAvatarBody(figure) : bodies[name]; let at = which ? (body.look = look || 0, body.step(speed, 0)) : null;
    for (let i = 0; i < Math.round(seconds * 60); i++) at = body.step(speed, 1 / 60);
    if (!at) { drawn[name] = null; return; }
    const cx = W * (n + 0.5) / names.length, ground = H * 0.9, T = figure.triangles, list = [];
    const seen = (p) => { const x = at[p * 3], y = at[p * 3 + 1], z = at[p * 3 + 2], rx = x * c + z * s, rz = z * c - x * s; return [cx + rx * scale, ground - (y * ct + rz * st) * scale, rz * ct - y * st, rx, y, rz]; };
    let t = 0;
    for (const part of figure.parts) for (let i = 0; i < part.triangles; i++, t++) {
      const A = seen(T[t * 3]), B = seen(T[t * 3 + 1]), C = seen(T[t * 3 + 2]);
      const ux = B[3] - A[3], uy = B[4] - A[4], uz = B[5] - A[5], vx = C[3] - A[3], vy = C[4] - A[4], vz = C[5] - A[5];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const lit = 0.45 + 0.55 * Math.max(0, Math.abs(nx * -0.4 + ny * 0.7 + nz * 0.6));
      list.push([A[2] + B[2] + C[2], A, B, C, 'rgb(' + part.rgb.map((v) => Math.round(v * 255 * lit)).join(',') + ')']);
    }
    list.sort((p, q) => p[0] - q[0]);
    for (const [, A, B, C, colour] of list) { g.fillStyle = g.strokeStyle = colour; g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.lineTo(C[0], C[1]); g.closePath(); g.fill(); g.stroke(); }
    g.fillStyle = '#f2f2f2'; g.font = '15px sans-serif'; g.textAlign = 'center';
    g.fillText(name + ': ' + body.movement + ' at ' + body.rate.toFixed(2), cx, ground - figure.top * scale * ct - 14);
    let low = Infinity, high = -Infinity; for (let p = 1; p < at.length; p += 3) { low = Math.min(low, at[p]); high = Math.max(high, at[p]); }
    let front = 0; for (let p = 0; p < at.length; p += 3) if (at[p + 2] > at[front + 2]) front = p;       // the point furthest ahead: a nose, if it has one
    drawn[name] = { movement: body.movement, rate: body.rate, low, high, top: figure.top, real: at.every(Number.isFinite), triangles: list.length, tips: figure.tips, front: at[front + 1] };
  });
  return drawn;
}
window.__ready = true;
</script></body></html>`;
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-avatar-')), plain = {};
  for (const name of [...new Set([...NAMES, ...HEADS])]) {
    const out = path.join(tmp, name + '.wwav');
    execFileSync('uv', ['run', '--project', path.join(ROOT, 'server'), 'python', '-m', 'wwwad_server.avatar', path.join(ROOT, 'test', 'avatars', name + '.glb'), '--plain', out], { stdio: 'pipe' });
    plain[name] = fs.readFileSync(out).toString('base64');
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await launch(), page = await (await browser.newContext({ viewport: { width: 1200, height: 620 } })).newPage(), errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.setContent(pageFor(plain)); await page.waitForFunction('window.__ready === true');
  const lit = () => page.evaluate(() => { const d = G.getImageData(0, 0, 1200, 620).data, cols = [0, 0, 0, 0]; for (let y = 0; y < 620; y += 2) for (let x = 0; x < 1200; x += 2) { const i = (y * 1200 + x) * 4; if (Math.abs(d[i] - 0x86) + Math.abs(d[i + 1] - 0x8a) + Math.abs(d[i + 2] - 0x93) > 24 && Math.abs(d[i] - 0x6f) + Math.abs(d[i + 1] - 0x73) + Math.abs(d[i + 2] - 0x7c) > 24) cols[Math.floor(x / 300)]++; } return cols; });
  for (const [shot, speed, seconds, turn, movement] of [['standing', 0, 1, 0.6, 'stand'], ['walking', 2.7, 1.37, 0.6, null], ['running', 5.6, 1.21, 0.6, 'run'], ['walking-from-the-side', 2.7, 1.5, 1.45, null]]) {
    const drawn = await page.evaluate(([v, s, t]) => show(v, s, t), [speed, seconds, turn]);
    check(shot + ': every figure is worked out, in real numbers', NAMES.every((n) => drawn[n] && drawn[n].real), drawn);
    // Standing, a figure is as tall as the server said. Moving, it may crouch or leave the ground (the cat's back drops as she
    // runs, and the walker is in the air between strides), but it is neither under the floor nor far off it.
    if (speed === 0) check(shot + ': each stands on the ground and is as tall as the server said', NAMES.every((n) => drawn[n] && Math.abs(drawn[n].low) < 0.05 && Math.abs(drawn[n].high - drawn[n].top) < 0.05), drawn);
    else check(shot + ': each is on or near the ground, and of about its own height', NAMES.every((n) => drawn[n] && drawn[n].low > -0.12 && drawn[n].low < 0.4 && drawn[n].high > drawn[n].top * 0.5 && drawn[n].high < drawn[n].top * 1.25 + 0.1), drawn);
    if (movement) check(shot + ': each is in the movement its speed asks for', NAMES.every((n) => drawn[n] && (drawn[n].movement === movement || (movement === 'run' && n === 'cartographer'))), drawn);
    const seen = await lit();
    check(shot + ': something of each figure is on the canvas', seen.every((count) => count > 300), seen);
    await page.screenshot({ path: path.join(SHOTS, shot + '.png') });
  }
  // Looking up and down, as far as a neck goes, seen from the side. The cat's file and the one from Blender hang their eyes
  // from a head bone, which tips; the walker's marks no eyes, and it stands as it stood.
  const looking = {};
  for (const [shot, look] of [['looking-level', 0], ['looking-up', 0.6], ['looking-down', -0.6]]) {
    looking[shot] = await page.evaluate(([l, names]) => show(0, 0, 1.45, l, names), [look, HEADS]);       // no time passes, so that only the look differs
    check(shot + ': every figure is worked out, in real numbers', HEADS.every((n) => looking[shot][n] && looking[shot][n].real), looking[shot]);
    await page.screenshot({ path: path.join(SHOTS, shot + '.png') });
  }
  const level = looking['looking-level'], up = looking['looking-up'], down = looking['looking-down'];
  check('which figures have a head to tip: the cat and the one from Blender', HEADS.filter((n) => level[n].tips).join() === 'cat,blender', HEADS.map((n) => [n, level[n].tips]));
  check('the cat\'s nose rises as her wearer looks up and drops as they look down', up.cat.front > level.cat.front + 0.03 && down.cat.front < level.cat.front - 0.03, [down.cat.front, level.cat.front, up.cat.front]);
  check('a figure with no head stands as it stood', up.walker.front === level.walker.front && down.walker.front === level.walker.front && up.walker.high === level.walker.high, [down.walker, level.walker, up.walker]);
  check('no figure leaves the ground or grows much by looking', HEADS.every((n) => Math.abs(up[n].low) < 0.05 && Math.abs(down[n].low) < 0.05 && up[n].high < level[n].top + 0.06), [up, down]);
  check('the page had no errors', errs.length === 0, errs);
  await browser.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
