// The page's side of avatars (client/wwwad-avatar.js), with no browser: the plain form read and checked, a figure posed, and the
// sum that keeps feet in step. The plain forms are made here by the server's own reader from the figures in test/avatars/, so
// that the two are tested against each other and not against a copy.
// Run with: node --test client/test/avatar.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { wwwadAvatarRead, wwwadAvatarBody, wwwadAvatarCorners, wwwadAvatarMeasure, wwwadAvatarPoser, wwwadPace, WWWAD_AVATAR_LIMITS, WWWAD_AVATAR_NECK } = require('../wwwad-avatar.js');

const ROOT = path.join(__dirname, '..', '..'), NAMES = ['walker', 'boxes', 'cartographer', 'cat'];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-avatar-'));
const plain = {};
for (const name of NAMES) {
  const out = path.join(tmp, name + '.wwav');
  execFileSync('uv', ['run', '--project', path.join(ROOT, 'server'), 'python', '-m', 'wwwad_server.avatar', path.join(ROOT, 'test', 'avatars', name + '.glb'), '--plain', out], { stdio: 'pipe' });
  plain[name] = fs.readFileSync(out);
}
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The plain form taken apart and put together again, so that a test can spoil one thing in it. As avatar.py sets it out.
const KINDS = { parents: Int16Array, rest: Float32Array, boneNodes: Int16Array, boneMatrices: Float32Array, points: Float32Array, held: Uint8Array, shares: Float32Array, triangles: Uint16Array };
function apart(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), length = view.getUint32(8, true), header = JSON.parse(Buffer.from(bytes.subarray(12, 12 + length)).toString('ascii'));
  let at = 12 + length;
  const row = (Kind, count) => { const size = count * Kind.BYTES_PER_ELEMENT, copy = Uint8Array.from(bytes.subarray(at, at + size)); at += size + ((4 - (size % 4)) % 4); return new Kind(copy.buffer, 0, count); };
  const n = header.nodes, b = header.bones, p = header.points, t = header.triangles;
  const rows = { parents: row(Int16Array, n), rest: row(Float32Array, n * 10), boneNodes: row(Int16Array, b), boneMatrices: row(Float32Array, b * 12),
    points: row(Float32Array, p * 3), held: row(Uint8Array, p * 4), shares: row(Float32Array, p * 4), triangles: row(Uint16Array, t * 3), tracks: [] };
  for (const m of Object.values(header.movements)) for (const [, how, keys] of m.tracks) rows.tracks.push([row(Float32Array, keys), row(Float32Array, keys * (how === 'r' ? 4 : 3))]);
  assert.equal(at, bytes.length);
  return { header, rows };
}
function together({ header, rows }, version = 1) {
  let text = Buffer.from(JSON.stringify(header), 'ascii'); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const head = Buffer.alloc(12); head.write('WWAV'); head.writeUInt32LE(version, 4); head.writeUInt32LE(text.length, 8);
  const padded = (list) => { const raw = Buffer.from(list.buffer, list.byteOffset, list.byteLength); return Buffer.concat([raw, Buffer.alloc((4 - (raw.length % 4)) % 4)]); };
  return Buffer.concat([head, text, ...Object.keys(KINDS).map((k) => padded(rows[k])), ...rows.tracks.flatMap(([times, values]) => [padded(times), padded(values)])]);
}
// One figure, spoiled by `spoil(header, rows)`, and what reading it says.
function spoiled(spoil, name = 'walker', version = 1) {
  const parts = apart(plain[name]); spoil(parts.header, parts.rows);
  try { wwwadAvatarRead(together(parts, version)); return 'read'; } catch (e) { return e.message; }
}
const finite = (list) => { for (let i = 0; i < list.length; i++) if (!Number.isFinite(list[i])) return false; return true; };

test('the four figures are read, and come to what the server said of them', () => {
  const expected = { walker: [702, 6], boxes: [1200, 5], cartographer: [336, 6], cat: [722, 3] };
  for (const name of NAMES) {
    const figure = wwwadAvatarRead(plain[name]), { header } = apart(plain[name]);
    assert.equal(figure.triangles.length / 3, expected[name][0], name);
    assert.equal(figure.parts.length, expected[name][1], name);
    assert.equal(figure.parts.reduce((sum, part) => sum + part.triangles, 0), expected[name][0]);
    assert.equal(figure.points, header.points);
    assert.deepEqual(figure.size, header.size);
    assert.equal(figure.scale, header.scale);
    for (const part of figure.parts) { assert.match(part.colour, /^#[0-9a-f]{6}$/); assert.ok(part.rgb.every((v) => v >= 0 && v <= 1)); }
  }
  assert.deepEqual(wwwadAvatarRead(plain.walker).movements.walk, { seconds: apart(plain.walker).header.movements.walk.seconds, speed: 1.5 });
  assert.equal(wwwadAvatarRead(plain.cartographer).movements.walk.speed, null, 'the Cartographer does not say what its walk suits');
});

test('a figure says where it sees from and how far it reaches: as its file marks them, or by rule where it does not', () => {
  // The cat's file has a node called "eyes"; the walker's has none.
  const cat = wwwadAvatarRead(plain.cat), catSaid = apart(plain.cat).header, walker = wwwadAvatarRead(plain.walker), walkerSaid = apart(plain.walker).header;
  assert.equal(cat.marked, true);
  assert.deepEqual(cat.eyes, catSaid.eyes);
  assert.ok(cat.eyes[0] === 0 && cat.eyes[1] > 0.3 && cat.eyes[1] < 0.4 && cat.eyes[2] > 0.25 && cat.eyes[2] < 0.3, 'between her eyes: ' + cat.eyes);
  assert.deepEqual([cat.fore, cat.aft], [catSaid.reach.ahead, catSaid.reach.behind]);
  assert.ok(cat.fore > 0.3 && cat.fore < 0.36 && cat.aft > 0.4 && cat.aft < 0.5, 'nose and lifted tail: ' + [cat.fore, cat.aft]);
  assert.equal(walkerSaid.eyes, null);
  assert.equal(walker.marked, false);
  assert.deepEqual(walker.eyes, [0, 0.9 * walker.top, 0], 'nine tenths of the way up, over its middle');
  // A plain form made before any of this was said (a browser keeps one for a year): no eyes and no reach in its header.
  const old = wwwadAvatarRead(together((({ header, rows }) => { delete header.eyes; delete header.reach; return { header, rows }; })(apart(plain.cat))));
  assert.equal(old.marked, false);
  assert.deepEqual(old.eyes, [0, 0.9 * old.top, 0]);
  assert.deepEqual([old.fore, old.aft], [old.size.long * old.scale / 2, old.size.long * old.scale / 2], 'half its length each way');
});

test('where a figure sees from is kept inside it, whoever made the plain form, and what is not a place is refused', () => {
  const read = (spoil) => { const parts = apart(plain.cat); spoil(parts.header); return wwwadAvatarRead(together(parts)); };
  const cat = wwwadAvatarRead(plain.cat);
  assert.deepEqual(read((h) => { h.eyes = [9, 9, 9]; }).eyes, [0.5, cat.top, cat.fore]);
  assert.deepEqual(read((h) => { h.eyes = [-9, -9, -9]; }).eyes, [-0.5, 0, -cat.aft]);
  assert.deepEqual(read((h) => { h.eyes = [0, 1e300, 0]; }).eyes, [0, cat.top, 0]);
  assert.deepEqual(read((h) => { h.top = 50; h.eyes = [0, 40, 0]; }).eyes, [0, 2, 0], 'no figure is taller than the box');
  assert.deepEqual(read((h) => { h.top = -3; h.eyes = null; }).eyes, [0, 0, 0]);
  const far = read((h) => { h.reach = { ahead: 70, behind: -4 }; h.eyes = [0, 0.3, 60]; });
  assert.deepEqual([far.fore, far.aft, far.eyes[2]], [cat.size.long * cat.scale / 2, 0, cat.size.long * cat.scale / 2], 'nor reaches further than half its length');
  for (const eyes of ['high', 7, [0, 1], [0, 1, 2, 3], [0, '1', 0], [0, null, 0], {}, true, [[0, 1, 0]]]) assert.match(spoiled((h) => { h.eyes = eyes; }, 'cat'), /where it sees from/, JSON.stringify(eyes));
  for (const reach of ['far', 3, [1, 1], {}, { ahead: 1 }, { ahead: '1', behind: 1 }, { ahead: null, behind: 0 }]) assert.match(spoiled((h) => { h.reach = reach; }, 'cat'), /how far it reaches/, JSON.stringify(reach));
});

test('a figure\'s head tips as its wearer looks up and down: the bone its eyes hang from, and nothing else', () => {
  // The cat's file hangs her eyes from her head bone; the walker's marks no eyes, and so it has no head to tip.
  const cat = wwwadAvatarRead(plain.cat), said = apart(plain.cat), walker = wwwadAvatarRead(plain.walker), head = said.header.head, parents = said.rows.parents;
  assert.equal(cat.tips, true); assert.equal(walker.tips, false); assert.equal(apart(plain.walker).header.head, null);
  assert.ok(Number.isInteger(head) && parents[head] >= 0, 'the head is a node, and not the root: ' + head);
  // Which points are the head's alone, and which have nothing to do with it: by the bones that hold each.
  const under = (node) => { for (let n = node; n >= 0; n = parents[n]) if (n === head) return true; return false; };
  const ofHead = [], ofBody = [];
  for (let i = 0; i < cat.points; i++) {
    let inside = 0, outside = 0;
    for (let c = 0; c < 4; c++) { const share = said.rows.shares[i * 4 + c]; if (share > 0) { if (under(said.rows.boneNodes[said.rows.held[i * 4 + c]])) inside += share; else outside += share; } }
    if (outside === 0) ofHead.push(i); else if (inside === 0) ofBody.push(i);
  }
  assert.ok(ofHead.length > 20 && ofBody.length > 100, 'she has a head and a body: ' + [ofHead.length, ofBody.length]);
  const stood = (look) => { const body = wwwadAvatarBody(cat); if (look !== undefined) body.look = look; return Float32Array.from(body.step(0, 0)); };
  const level = stood(), up = stood(0.3), down = stood(-0.3);
  for (const i of ofBody) for (let c = 0; c < 3; c++) assert.equal(up[i * 3 + c], level[i * 3 + c], 'a point of the body does not move');
  // The head's points all turn together by 0.3 about one place: the joint, found here from the first of them. A turn about the
  // line from her left to her right, so nothing moves sideways; and upward, so what is ahead of the joint rises.
  const c = Math.cos(0.3), s = Math.sin(0.3), a = ofHead[0];
  const ky = up[a * 3 + 1] - (level[a * 3 + 1] * c + level[a * 3 + 2] * s), kz = up[a * 3 + 2] - (level[a * 3 + 2] * c - level[a * 3 + 1] * s);       // what is left over is the joint's doing
  const det = (1 - c) * (1 - c) + s * s, joint = [((1 - c) * ky + s * kz) / det, ((1 - c) * kz - s * ky) / det];
  for (const i of ofHead) {
    const y = level[i * 3 + 1] - joint[0], z = level[i * 3 + 2] - joint[1];
    assert.ok(Math.abs(up[i * 3] - level[i * 3]) < 1e-6 && Math.abs(up[i * 3 + 1] - (joint[0] + y * c + z * s)) < 1e-5 && Math.abs(up[i * 3 + 2] - (joint[1] + z * c - y * s)) < 1e-5, 'point ' + i + ' turned with the head');
    assert.ok(Math.abs(down[i * 3 + 1] - (joint[0] + y * c - z * s)) < 1e-5 && Math.abs(down[i * 3 + 2] - (joint[1] + z * c + y * s)) < 1e-5, 'and the other way, looking down');
  }
  assert.ok(joint[0] > 0.1 && joint[0] < cat.eyes[1] && joint[1] > 0 && joint[1] < cat.eyes[2], 'the joint is her neck\'s end: below her eyes and behind them: ' + joint + ' against ' + cat.eyes);
  const nose = ofHead.reduce((best, i) => (level[i * 3 + 2] > level[best * 3 + 2] ? i : best), a);
  assert.ok(up[nose * 3 + 1] > level[nose * 3 + 1] + 0.01 && down[nose * 3 + 1] < level[nose * 3 + 1] - 0.01, 'her nose goes up as she looks up, and down as she looks down');
  // No further than a neck goes, and nothing that is not a number.
  assert.deepEqual(stood(2), stood(WWWAD_AVATAR_NECK)); assert.deepEqual(stood(-2), stood(-WWWAD_AVATAR_NECK)); assert.notDeepEqual(stood(WWWAD_AVATAR_NECK), stood(0.3));
  for (const look of [NaN, null, 'up', 0]) assert.deepEqual(stood(look), level);
  // A figure with no head stands as it did, wherever its wearer looks.
  const plainWalker = (look) => { const body = wwwadAvatarBody(walker); body.look = look; return Float32Array.from(body.step(0, 0)); };
  assert.deepEqual(plainWalker(0.5), plainWalker(0));
  // A plain form made before a head was said (a browser keeps one for a year) has none; nor has one that names the root.
  const read = (spoil) => { const parts = apart(plain.cat); spoil(parts.header); return wwwadAvatarRead(together(parts)); };
  assert.equal(read((h) => { delete h.head; }).tips, false);
  assert.equal(read((h) => { h.head = parents.findIndex((above) => above < 0); }).tips, false);
  const old = wwwadAvatarBody(read((h) => { delete h.head; })); old.look = 0.5;
  assert.deepEqual(Float32Array.from(old.step(0, 0)), level);
  for (const bad of [said.header.nodes, 999, -1, 1.5, '3', [head], {}, true]) assert.match(spoiled((h) => { h.head = bad; }, 'cat'), /its head/, 'refused: ' + JSON.stringify(bad));
});

test('a body can be turned whole, about a spot above its feet: for the figure in the You panel\'s frame', () => {
  const cat = wwwadAvatarRead(plain.cat), stood = (turned) => { const body = wwwadAvatarBody(cat); if (turned !== undefined) body.turned = turned; return Float32Array.from(body.step(0, 0)); };
  const upright = stood(), about = 0.2;
  // A quarter turn that lays her on her back, nose up: what was ahead (+z) goes up, and what was up goes behind.
  const laid = stood({ by: [1, 0, 0, 0, 0, 1, 0, -1, 0], about });
  for (let i = 0; i < upright.length; i += 3) {
    assert.ok(Math.abs(laid[i] - upright[i]) < 1e-6 && Math.abs(laid[i + 1] - (about + upright[i + 2])) < 1e-6 && Math.abs(laid[i + 2] + (upright[i + 1] - about)) < 1e-6, 'point ' + i / 3);
  }
  // No turn asked, or the turn that changes nothing: as she stood. And what is not a turn is passed over.
  assert.deepEqual(stood(null), upright);
  assert.deepEqual(stood({ by: [1, 0, 0, 0, 1, 0, 0, 0, 1], about: 0.7 }), upright);
  for (const bad of [{}, { by: [1, 0, 0], about }, { by: [1, 0, 0, 0, 1, 0, 0, 0, NaN], about }, { by: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, { by: 'round', about }, 7, 'over']) assert.deepEqual(stood(bad), upright, JSON.stringify(bad));
  // It is a turn of what the movements and the look made, not in place of them.
  const looking = (turned) => { const body = wwwadAvatarBody(cat); body.look = 0.4; body.turned = turned; return Float32Array.from(body.step(0, 0)); };
  const a = looking(null), b = looking({ by: [1, 0, 0, 0, 0, 1, 0, -1, 0], about });
  for (let i = 0; i < a.length; i += 3) assert.ok(Math.abs(b[i + 1] - (about + a[i + 2])) < 1e-6 && Math.abs(b[i + 2] + (a[i + 1] - about)) < 1e-6);
});

test('it is read from an ArrayBuffer, and from the middle of a larger one at an odd place', () => {
  const bytes = plain.cat, larger = new Uint8Array(bytes.length + 7); larger.set(bytes, 3);
  const whole = wwwadAvatarRead(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), within = wwwadAvatarRead(larger.subarray(3, 3 + bytes.length));
  assert.equal(whole.points, within.points);
  assert.deepEqual([...whole.triangles.slice(0, 30)], [...within.triangles.slice(0, 30)]);
});

test('a figure is the size here that the server measured it to be', () => {
  // The server measured the file it was given; this measures the plain form, with this file's own sums. They are two programs
  // in two languages, and must agree, or a page would draw what was never checked.
  for (const name of NAMES) {
    const figure = wwwadAvatarRead(plain[name]), measured = wwwadAvatarMeasure(figure);
    for (const side of ['wide', 'tall', 'long']) assert.ok(Math.abs(measured[side] - figure.size[side]) < 2e-4, name + ' ' + side + ': ' + measured[side] + ' against ' + figure.size[side]);
    assert.ok(Math.abs(measured.top * figure.scale - figure.top) < 2e-4, name + ' stands ' + measured.top * figure.scale + ' against ' + figure.top);
  }
});

test('a figure as drawn is inside the box', () => {
  for (const name of NAMES) {
    const figure = wwwadAvatarRead(plain[name]), body = wwwadAvatarBody(figure);
    let wide = 0, tall = 0, long = 0;
    for (let i = 0; i < 900; i++) {                        // standing, then walking, then running, with the changes between
      const at = body.step(i < 200 ? 0 : i < 550 ? 2.7 : 5.6, 1 / 60);
      for (let p = 0; p < at.length; p += 3) { wide = Math.max(wide, Math.abs(at[p]) * 2); tall = Math.max(tall, at[p + 1]); long = Math.max(long, Math.abs(at[p + 2]) * 2); }
    }
    assert.ok(wide <= 1.02 && tall <= 2.02 && long <= 2.02, name + ': ' + [wide, tall, long].map((v) => v.toFixed(3)).join(' by '));
    assert.ok(tall > 0.3, name + ' is not flat');
  }
});

test('feet keep step: which movement, and how fast', () => {
  const near = (got, movement, rate) => { assert.equal(got.movement, movement); assert.ok(Math.abs(got.rate - rate) < 0.006, got.rate + ' against ' + rate); };
  const walker = { walk: 1.5, run: 3.8 }, cat = { walk: 0.57, run: 2.4 };
  near(wwwadPace(0, walker), 'stand', 1);
  near(wwwadPace(0.19, walker), 'stand', 1);
  near(wwwadPace(1.5, walker), 'walk', 1);
  near(wwwadPace(2.7, walker), 'run', 0.71);               // a site's walking pace is nearer this figure's run than its walk
  near(wwwadPace(2.3, walker), 'walk', 1.533);
  near(wwwadPace(2.5, walker), 'run', 0.658);              // half speed is as far off as double: 2.5 is nearer 1.5 than 3.8 as a difference, and nearer 3.8 as a ratio
  near(wwwadPace(5.6, walker), 'run', 1.474);
  near(wwwadPace(2.7, cat), 'run', 1.125);
  near(wwwadPace(40, walker), 'run', 2);                   // no faster than double
  near(wwwadPace(0.3, walker), 'walk', 0.5);               // no slower than half
  near(wwwadPace(0.3, walker, [0.25, 3]), 'walk', 0.25);   // unless the site says otherwise
  near(wwwadPace(2.7, { walk: 1.5 }), 'walk', 1.8);        // with no run, the walk
  near(wwwadPace(2.7, {}), 'stand', 1);
  near(wwwadPace(2.7, null), 'stand', 1);
  near(wwwadPace(2.7, { walk: 0, run: -3, hop: NaN }), 'stand', 1);
  for (const speed of [NaN, undefined, null, -3, 'fast', Infinity]) assert.ok(Number.isFinite(wwwadPace(speed, walker).rate), String(speed));
  near(wwwadPace(NaN, walker), 'stand', 1);
});

test('a body picks its movement from the speed, and says which', () => {
  const body = wwwadAvatarBody(wwwadAvatarRead(plain.walker));
  assert.equal(body.movement, 'stand');
  body.step(2.7, 1 / 60); assert.equal(body.movement, 'run'); assert.ok(Math.abs(body.rate - 2.7 / 3.8) < 1e-9);
  body.step(1.5, 1 / 60); assert.equal(body.movement, 'walk'); assert.equal(body.rate, 1);
  body.step(0, 1 / 60); assert.equal(body.movement, 'stand');
  // The Cartographer says no speeds: its movements are taken to suit the site's own paces, and are played as made.
  const carto = wwwadAvatarBody(wwwadAvatarRead(plain.cartographer));
  carto.step(2.7, 1 / 60); assert.equal(carto.movement, 'walk'); assert.equal(carto.rate, 1);
  carto.step(3.2, 1 / 60); assert.equal(carto.movement, 'walk'); assert.equal(carto.rate, 1);
  const slow = wwwadAvatarBody(wwwadAvatarRead(plain.cartographer), { paces: { walk: 1, run: 2 } });
  slow.step(1.9, 1 / 60); assert.equal(slow.movement, wwwadAvatarRead(plain.cartographer).movements.run ? 'run' : 'walk');
  // None of the four has a swim: in water each moves as it does on land.
  const wet = wwwadAvatarBody(wwwadAvatarRead(plain.cat));
  wet.step(2.4, 1 / 60, true); assert.equal(wet.movement, 'run');
});

test('a body moves: the same list each time, changed, and never a number that is not one', () => {
  for (const name of NAMES) {
    const figure = wwwadAvatarRead(plain[name]), body = wwwadAvatarBody(figure), first = body.step(0, 0), rest = Float32Array.from(first);
    assert.equal(first.length, figure.points * 3);
    let moved = 0;
    for (let i = 0; i < 600; i++) {
      const at = body.step(i < 100 ? 0 : i < 350 ? 1.5 : 5.6, 1 / 60);
      assert.equal(at, first, 'the same list is written over');
      assert.ok(finite(at), name + ' at step ' + i);
      for (let p = 0; p < at.length; p++) moved = Math.max(moved, Math.abs(at[p] - rest[p]));
    }
    assert.ok(moved > 0.05, name + ' moves when it walks');
  }
});

test('nothing leaps: not as a movement comes round again, nor as one gives way to another', () => {
  // Taken in steps of a two-thousandth of a second, so that a leap shows against honest speed. (The walker's foot, in its run
  // played half as fast again, swings at 20 metres a second: a third of a metre in a sixtieth of a second, and no fault.)
  for (const name of NAMES) {
    const body = wwwadAvatarBody(wwwadAvatarRead(plain[name])), last = Float32Array.from(body.step(0, 0));
    let most = 0;
    for (let i = 0; i < 20000; i++) {                      // ten seconds: standing, walking, running, a change in the middle of a change, standing
      const s = i / 2000, at = body.step(s < 1.7 ? 0 : s < 4.3 ? 1.5 : s < 6.9 ? 5.6 : s < 7 ? 1.5 : s < 8.5 ? 5.6 : 0, 1 / 2000);
      for (let p = 0; p < at.length; p++) most = Math.max(most, Math.abs(at[p] - last[p]));
      last.set(at);
    }
    assert.ok(most < 0.02, name + ': a point went ' + most.toFixed(4) + ' m in a two-thousandth of a second');
  }
});

test('"always" plays while standing', () => {
  // "always" plays while standing: the boxes turn about a figure that is going nowhere.
  const boxes = wwwadAvatarBody(wwwadAvatarRead(plain.boxes)), then = Float32Array.from(boxes.step(0, 0)), now = boxes.step(0, 0.5);
  assert.ok(now.some((v, i) => Math.abs(v - then[i]) > 0.01));
});

test('time does not run backward, and a page that was away does not leap', () => {
  const body = wwwadAvatarBody(wwwadAvatarRead(plain.walker));
  const start = Float32Array.from(body.step(1.5, 0));
  for (const dt of [-0.4, NaN, undefined, -Infinity]) { const at = body.step(1.5, dt); assert.ok(finite(at), String(dt)); assert.deepEqual([...at], [...start], 'no time has passed: ' + dt); }
  for (const dt of [Infinity, 1e9, 3600]) assert.ok(finite(body.step(1.5, dt)), String(dt));
  for (const speed of [NaN, -1, Infinity, undefined]) assert.ok(finite(body.step(speed, 1 / 60)), String(speed));
});

test('a corner for every triangle: the colours of the parts, and the points copied out', () => {
  const figure = wwwadAvatarRead(plain.cat), corners = wwwadAvatarCorners(figure), body = wwwadAvatarBody(figure), at = body.step(0, 0);
  assert.equal(corners.count, 722 * 3); assert.equal(corners.colours.length, 722 * 9);
  const into = corners.lay(at, new Float32Array(corners.count * 3));
  for (const corner of [0, 1, 500, 722 * 3 - 1]) for (let c = 0; c < 3; c++) assert.equal(into[corner * 3 + c], at[figure.triangles[corner] * 3 + c]);
  // The first part's colour is on its first triangle and the last part's on the last.
  const lastPart = figure.parts[figure.parts.length - 1];
  assert.deepEqual([...corners.colours.slice(0, 3)].map((v) => +v.toFixed(4)), figure.parts[0].rgb.map((v) => +v.toFixed(4)));
  assert.deepEqual([...corners.colours.slice(-3)].map((v) => +v.toFixed(4)), lastPart.rgb.map((v) => +v.toFixed(4)));
});

// A very small figure, made here: nodes [parent, place, turn, size], bones [node], points [[x, y, z], [[bone, share], ...]],
// and movements { name: { seconds, tracks: [[node, 't' | 'r' | 's', times, values, steps]] } }.
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
function tiny({ nodes = [[-1, [0, 0, 0], [0, 0, 0, 1], [1, 1, 1]]], bones = [0], points = [[[1, 0, 0], [[0, 1]]]], movements = {} }) {
  const header = { nodes: nodes.length, bones: bones.length, points: points.length, triangles: 0, parts: [], movements: {}, size: { wide: 1, tall: 1, long: 1 }, scale: 1, top: 1 };
  const four = (pairs, which) => pairs.map((pair) => pair[which]).concat([0, 0, 0, 0]).slice(0, 4);
  const rows = { parents: Int16Array.from(nodes.map((n) => n[0])), rest: Float32Array.from(nodes.flatMap((n) => [...n[1], ...n[2], ...n[3]])), boneNodes: Int16Array.from(bones),
    boneMatrices: Float32Array.from(bones.flatMap(() => IDENTITY)), points: Float32Array.from(points.flatMap((p) => p[0])), held: Uint8Array.from(points.flatMap((p) => four(p[1], 0))),
    shares: Float32Array.from(points.flatMap((p) => four(p[1], 1))), triangles: new Uint16Array(0), tracks: [] };
  for (const [name, m] of Object.entries(movements)) {
    header.movements[name] = { seconds: m.seconds, speed: null, tracks: m.tracks.map(([node, how, times, , steps]) => [node, how, times.length, steps ? 1 : 0]) };
    for (const [, , times, values] of m.tracks) rows.tracks.push([Float32Array.from(times), Float32Array.from(values)]);
  }
  return together({ header, rows });
}
// Where a tiny figure's points are, in a movement at a time.
const where = (bytes, movement, time) => [...wwwadAvatarPoser(wwwadAvatarRead(bytes), 1).pose(movement, time, null, 0, 0, 0)].map((v) => +v.toFixed(4));
const about = (theta) => [0, Math.sin(theta / 2), 0, Math.cos(theta / 2)];       // a turn of theta about the upright, which takes (1, 0, 0) to (cos, 0, -sin)

test('a point held by two bones is where each would put it, by how much each holds it', () => {
  const nodes = [[-1, [0, 0, 0], [0, 0, 0, 1], [1, 1, 1]], [-1, [0, 2, 0], [0, 0, 0, 1], [1, 1, 1]]];
  assert.deepEqual(where(tiny({ nodes, bones: [0, 1], points: [[[1, 0, 0], [[0, 0.5], [1, 0.5]]]] })), [1, 1, 0]);
  assert.deepEqual(where(tiny({ nodes, bones: [0, 1], points: [[[1, 0, 0], [[0, 0.25], [1, 0.75]]]] })), [1, 1.5, 0]);
  assert.deepEqual(where(tiny({ nodes, bones: [0, 1], points: [[[1, 0, 0], [[1, 1]]], [[0, 0, 3], [[0, 1]]]] })), [1, 2, 0, 0, 0, 3]);
  // A node inside another: its place is in its parent's space, and its parent's turn and size carry it.
  const inside = [[-1, [0, 1, 0], about(Math.PI / 2), [2, 2, 2]], [0, [1, 0, 0], [0, 0, 0, 1], [1, 1, 1]]];
  assert.deepEqual(where(tiny({ nodes: inside, bones: [1], points: [[[0, 0, 0], [[0, 1]]]] })), [0, 1, -2]);
});

test('a movement between its keys: eased, stepped, held at its ends, and round again', () => {
  const slide = (steps, times = [0, 1, 2], seconds = 2) => tiny({ movements: { walk: { seconds, tracks: [[0, 't', times, times.flatMap((t, i) => [i * 10, 0, 0]), steps]] } } });
  assert.deepEqual(where(slide(false), 'walk', 0.5), [6, 0, 0], 'half way from one key to the next');
  assert.deepEqual(where(slide(false), 'walk', 1.25), [13.5, 0, 0]);
  assert.deepEqual(where(slide(true), 'walk', 0.5), [1, 0, 0], 'a track that steps stays at its key until the next');
  assert.deepEqual(where(slide(true), 'walk', 1.99), [11, 0, 0]);
  assert.deepEqual(where(slide(false), 'walk', 2.5), [6, 0, 0], 'past its end a movement comes round again');
  assert.deepEqual(where(slide(false), 'walk', -1.5), [6, 0, 0], 'and before its start');
  // Keys that begin after the movement does and end before it: the first is held until its time, and the last from its time on.
  const late = slide(false, [1, 2, 3], 5);
  assert.deepEqual(where(late, 'walk', 0.5), [1, 0, 0]);
  assert.deepEqual(where(late, 'walk', 2.5), [16, 0, 0]);
  assert.deepEqual(where(late, 'walk', 4), [21, 0, 0]);
  // Two keys at one time: the later is the one in force from then on, and nothing is divided by nothing.
  assert.deepEqual(where(slide(false, [0, 1, 1, 2]), 'walk', 1), [21, 0, 0]);
  assert.deepEqual(where(slide(false, [0, 1, 1, 2]), 'walk', 1.5), [26, 0, 0]);
  // A movement of no length is its first key.
  assert.deepEqual(where(slide(false, [0], 0), 'walk', 7), [1, 0, 0]);
  // A movement the figure has not got: as the file has it at rest.
  assert.deepEqual(where(slide(false), 'run', 0.5), [1, 0, 0]);
});

test('a turn goes the short way round, at an even rate', () => {
  const turning = (from, to) => tiny({ movements: { walk: { seconds: 1, tracks: [[0, 'r', [0, 1], [...from, ...to], false]] } } });
  const at = (theta) => [+Math.cos(theta).toFixed(4), 0, +(-Math.sin(theta)).toFixed(4)].map((v) => v + 0);
  assert.deepEqual(where(turning(about(0), about(2)), 'walk', 0.5), at(1));
  assert.deepEqual(where(turning(about(0), about(2)), 'walk', 0.25), at(0.5), 'a quarter of the time is a quarter of the turn');
  // The same turn can be written two ways, one the other with every sign changed. Written the other way it is still the same
  // turn, and the figure goes the short way to it, not the long way round.
  assert.deepEqual(where(turning(about(0), about(2).map((v) => -v)), 'walk', 0.5), at(1));
  assert.deepEqual(where(turning(about(0), about(0.2).map((v) => -v)), 'walk', 0.5), at(0.1));
  assert.deepEqual(where(turning(about(0.3), about(0.3)), 'walk', 0.5), at(0.3), 'between a turn and itself');
});

test('a turn that is not of length one is brought to it, and one of no length is no turn', () => {
  const plainTurn = where(tiny({ nodes: [[-1, [0, 0, 0], about(1), [1, 1, 1]]] }));
  assert.deepEqual(where(tiny({ nodes: [[-1, [0, 0, 0], about(1).map((v) => v * 2), [1, 1, 1]]] })), plainTurn, 'at rest: the figure is not made four times the size');
  assert.deepEqual(where(tiny({ nodes: [[-1, [0, 0, 0], [0, 0, 0, 0], [1, 1, 1]]] })), [1, 0, 0]);
  const keyed = (turn) => where(tiny({ movements: { walk: { seconds: 1, tracks: [[0, 'r', [0], turn, false]] } } }), 'walk', 0.5);
  assert.deepEqual(keyed(about(1).map((v) => v * 3)), plainTurn, 'in a key');
  assert.deepEqual(keyed([0, 0, 0, 0]), [1, 0, 0]);
});

test('what is not the plain form is refused, with the reason', () => {
  const says = (bytes) => { try { wwwadAvatarRead(bytes); return 'read'; } catch (e) { return e.message; } };
  assert.match(says('WWAV'), /not handed bytes/);
  assert.match(says(null), /not handed bytes/);
  assert.match(says(new Uint8Array(0)), /not an avatar/);
  assert.match(says(Buffer.from('glTF' + 'x'.repeat(40))), /not an avatar/);
  assert.match(says(fs.readFileSync(path.join(ROOT, 'test', 'avatars', 'cat.glb'))), /not an avatar/, 'the file itself is not what a page draws from');
  assert.match(spoiled(() => {}, 'walker', 2), /version 2/);
  assert.equal(spoiled(() => {}), 'read', 'taken apart and put together unspoiled, it is read');
  // Cut short anywhere, or with anything after it.
  const bytes = plain.cartographer;
  for (const length of [5, 11, 12, 13, 200, 1000, bytes.length - 4, bytes.length - 1]) assert.match(says(bytes.subarray(0, length)), /^wwwadAvatar: /, 'cut to ' + length);
  assert.match(says(Buffer.concat([bytes, Buffer.alloc(4)])), /longer than its header says/);
  const long = Buffer.from(bytes); long.writeUInt32LE(0x7ffffffc, 8); assert.match(says(long), /header is not as long/);
  const odd = Buffer.from(bytes); odd.writeUInt32LE(odd.readUInt32LE(8) + 1, 8); assert.match(says(odd), /header is not as long/);
  const junk = Buffer.from(bytes); junk.write('{{{{', 12); assert.match(says(junk), /header cannot be read/);
});

test('a header that says what it should not is refused', () => {
  const cases = [
    [(h) => { h.nodes = 129; }, /nodes: 129, and the most is 128/],
    [(h) => { h.bones = 300; }, /bones: 300/],
    [(h) => { h.points = 1e9; }, /points: /],
    [(h) => { h.triangles = 5001; }, /triangles: 5001/],
    [(h) => { h.points = -1; }, /points/],
    [(h) => { h.nodes = 1.5; }, /nodes: not a whole number/],
    [(h) => { h.nodes = '12'; }, /nodes: not a whole number/],
    [(h) => { h.parts = 'all'; }, /parts are not a list/],
    [(h) => { h.parts[0].colour = 'red'; }, /no colour that can be read/],
    [(h) => { h.parts[0].colour = '#fff'; }, /no colour that can be read/],
    [(h) => { h.parts[0].colour = '#12345g'; }, /no colour that can be read/],
    [(h) => { h.parts[0].colour = '#ffffff"><script>'; }, /no colour that can be read/],
    [(h) => { h.parts[0].colour = ['#ffffff']; }, /no colour that can be read/],
    [(h) => { h.parts[0].triangles += 1; }, /triangles between them/],
    [(h) => { h.parts.pop(); }, /triangles between them/],
    [(h) => { h.movements = []; }, /movements are not/],
    [(h) => { h.movements.dance = h.movements.walk; }, /not one of the agreed/],
    [(h) => { h.movements = JSON.parse('{"__proto__": {"seconds": 1, "speed": null, "tracks": []}}'); }, /not one of the agreed/],
    [(h) => { h.movements.walk.seconds = 11; }, /length of "walk"/],
    [(h) => { h.movements.walk.seconds = -1; }, /length of "walk"/],
    [(h) => { h.movements.walk.seconds = '1'; }, /length of "walk"/],
    [(h) => { h.movements.walk.speed = 0; }, /speed "walk" suits/],
    [(h) => { h.movements.walk.speed = -2; }, /speed "walk" suits/],
    [(h) => { h.movements.walk.speed = 'brisk'; }, /speed "walk" suits/],
    [(h) => { h.movements.walk.tracks = 3; }, /"walk" cannot be read/],
    [(h) => { h.movements.walk.tracks[0][0] = h.nodes; }, /node of a track/],
    [(h) => { h.movements.walk.tracks[0][0] = -1; }, /node of a track/],
    [(h) => { h.movements.walk.tracks[0][1] = 'q'; }, /track of "walk" cannot be read/],
    [(h) => { h.movements.walk.tracks[0][3] = 2; }, /track of "walk" cannot be read/],
    [(h) => { h.movements.walk.tracks[0].push(0); }, /track of "walk" cannot be read/],
    [(h) => { h.movements.walk.tracks[0][2] = 0; }, /no keys/],
    [(h) => { h.movements.walk.tracks[0][2] = 20001; }, /keys of a track/],
    [(h) => { h.size = null; }, /how big/],
    [(h) => { h.size.wide = 'wide'; }, /its width/],
    [(h) => { h.scale = 0; }, /its scale/],
    [(h) => { h.scale = -1; }, /its scale/],
    [(h) => { h.scale = 1e9; }, /its scale/],
    [(h) => { delete h.scale; }, /its scale/],
    [(h) => { h.top = null; }, /how high/],
  ];
  for (const [spoil, reason] of cases) assert.match(spoiled(spoil), reason, String(spoil));
  // A count that the rows do not bear out: the figure is then shorter or longer than its header says.
  assert.match(spoiled((h) => { h.points += 1; }), /shorter|longer|held|corner/);
  assert.match(spoiled((h) => { h.nodes -= 1; }), /^wwwadAvatar: /);
  assert.match(spoiled((h) => { h.movements.walk.tracks[0][2] += 1; }), /^wwwadAvatar: /);
  // Keys over the limit when taken together, though no track alone is.
  assert.match(spoiled((h, r) => { const m = h.movements.walk; const one = m.tracks[0]; for (let i = 0; i < 3; i++) { m.tracks.push([one[0], one[1], 7000, 0]); r.tracks.push([new Float32Array(7000), new Float32Array(7000 * (one[1] === 'r' ? 4 : 3))]); } }), /keys: \d+, and the most is 20000|cannot be read/);
});

test('numbers that point at what the figure has not got, or are not numbers, are refused', () => {
  const cases = [
    [(h, r) => { r.parents[0] = 0; }, /parent does not come before it/],
    [(h, r) => { r.parents[1] = 1; }, /parent does not come before it/],
    [(h, r) => { r.parents[2] = 5; }, /parent does not come before it/],
    [(h, r) => { r.parents[1] = -2; }, /parent does not come before it/],
    [(h, r) => { r.boneNodes[0] = h.nodes; }, /bone that names a node/],
    [(h, r) => { r.boneNodes[0] = -2; }, /bone that names a node/],
    [(h, r) => { r.held[0] = h.bones; }, /held by a bone the figure has not got/],
    [(h, r) => { r.shares[0] = 0.5; }, /not wholly held/],
    [(h, r) => { r.shares[0] = 2; r.shares[1] = -1; }, /held by less than nothing/],
    [(h, r) => { r.shares.fill(0, 0, 4); }, /not wholly held/],
    [(h, r) => { r.triangles[4] = h.points; }, /corner the figure has not got/],
    [(h, r) => { r.triangles[4] = 65535; }, /corner the figure has not got/],
    [(h, r) => { r.points[7] = NaN; }, /a point: a number that is not one/],
    [(h, r) => { r.points[7] = Infinity; }, /a point: /],
    [(h, r) => { r.points[7] = 1e30; }, /a point: /],
    [(h, r) => { r.rest[3] = NaN; }, /how a node rests/],
    [(h, r) => { r.boneMatrices[5] = -Infinity; }, /matrix of a bone/],
    [(h, r) => { r.shares[2] = NaN; }, /how much a bone holds/],
    [(h, r) => { r.tracks[0][0][1] = NaN; }, /time of a key/],
    [(h, r) => { r.tracks[0][1][2] = NaN; }, /a key: /],
    [(h, r) => { r.tracks[0][0][0] = -0.5; }, /before its movement begins/],
    [(h, r) => { const t = r.tracks.find(([times]) => times.length > 2)[0]; t[2] = t[0]; }, /do not run forward/],
  ];
  for (const [spoil, reason] of cases) assert.match(spoiled(spoil), reason, String(spoil));
  // A held bone that holds nothing may be any number: the server writes 0, and a share of nothing is never looked up.
  assert.equal(spoiled((h, r) => { for (let i = 0; i < r.shares.length; i++) if (r.shares[i] === 0) r.held[i] = 255; }), 'read');
});

test('a figure whose numbers are each allowed but come to something that cannot be drawn gives nothing, not nonsense', () => {
  // Every node as big as a number may be, each inside the last: the sizes multiply down the chain past anything a list of
  // points can hold. The body says it cannot work the figure out, and the site draws its own.
  const parts = apart(plain.boxes);
  for (let i = 0; i < parts.header.nodes; i++) { parts.rows.parents[i] = i - 1; for (let c = 7; c < 10; c++) parts.rows.rest[i * 10 + c] = WWWAD_AVATAR_LIMITS.far; }
  parts.header.movements = {}; parts.rows.tracks = [];
  const figure = wwwadAvatarRead(together(parts)), body = wwwadAvatarBody(figure);
  assert.equal(body.step(0, 1 / 60), null);
  assert.equal(wwwadAvatarMeasure(figure), null);
  // Turns of no length at all, which the server never writes: the figure is still worked out, and in real numbers.
  const flat = apart(plain.walker); for (let i = 0; i < flat.header.nodes; i++) flat.rows.rest.fill(0, i * 10 + 3, i * 10 + 7);
  for (const [, values] of flat.rows.tracks) values.fill(0);
  const still = wwwadAvatarBody(wwwadAvatarRead(together(flat)));
  for (let i = 0; i < 120; i++) { const at = still.step(i < 40 ? 0 : 2.7, 1 / 60); assert.ok(at === null || finite(at)); }
});

test('two thousand damaged copies: each is refused with a reason or read, and what is read never gives a number that is not one', () => {
  let seed = 20261227; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let read = 0, refused = 0;
  for (let n = 0; n < 2000; n++) {
    const name = NAMES[n % 4], bytes = Buffer.from(plain[name]), how = n % 5;
    if (how === 0) for (let i = 0; i < 1 + Math.floor(rnd() * 8); i++) bytes[Math.floor(rnd() * bytes.length)] = Math.floor(rnd() * 256);       // bytes changed anywhere
    else if (how === 1) for (let i = 0; i < 4; i++) bytes[12 + Math.floor(rnd() * bytes.readUInt32LE(8))] = 32 + Math.floor(rnd() * 95);              // the header's text changed
    else if (how === 2) { const at = 12 + bytes.readUInt32LE(8) + Math.floor(rnd() * 400) * 4; if (at + 4 <= bytes.length) bytes.writeUInt32LE(Math.floor(rnd() * 0xffffffff), at); }       // a number near the start of the rows
    else if (how === 3) { const at = Math.floor(rnd() * (bytes.length - 4) / 4) * 4; bytes.writeFloatLE([NaN, Infinity, -Infinity, 1e38, -1e38, 1e-40][Math.floor(rnd() * 6)], at); }       // a number that is trouble
    let figure = null;
    try { figure = wwwadAvatarRead(how === 4 ? bytes.subarray(0, Math.floor(rnd() * bytes.length)) : bytes); } catch (e) { assert.match(e.message, /^wwwadAvatar: /, name + ' ' + n + ': ' + e.stack); refused++; continue; }
    read++;
    const body = wwwadAvatarBody(figure);
    for (let i = 0; i < 40; i++) { const at = body.step([0, 1.5, 2.7, 5.6][i >> 3 & 3], 1 / 30); assert.ok(at === null || finite(at), name + ' ' + n + ' step ' + i); }
    const measured = wwwadAvatarMeasure(figure); assert.ok(measured === null || (Number.isFinite(measured.wide) && Number.isFinite(measured.tall) && Number.isFinite(measured.long)));
  }
  assert.ok(read > 100 && refused > 100, read + ' read, ' + refused + ' refused: both kinds were met');
});
