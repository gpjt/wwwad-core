// Makes four avatar files, as glTF binaries, by arithmetic alone. They are what the reader of avatars
// (server/wwwad_server/avatar.py) is tested on, and were first made for a trial page on 27 December 2026.
//   walker.glb        a plain figure with a skin over twelve bones
//   boxes.glb         Giles's figure of a hundred dark boxes in orbit about a head, a body and limbs
//   cartographer.glb  the Interstice's Cartographer, from the outlines in that site's source
//   cat.glb           a large white cat, a metre from nose to the tip of a stretched tail, with a skin over seventeen bones
// None of them came from a modelling program, so they show only that the reader reads what this script writes.
// Each stands on y = 0, faces +Z (glTF's front), is in metres, and has movements named stand, walk and run;
// the boxes have one named always as well. Colours are flat: a material is a colour and nothing more. Each of walk and run
// says in its extras what speed it suits, except the Cartographer's, who has no feet.
//
//   node test/avatars/make.mjs        writes the four files beside this one; they are kept in the repository
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compose, invert, point, qMul, qX, qY, qZ } from './m.mjs';

const OUT = path.dirname(fileURLToPath(import.meta.url));
const TAU = Math.PI * 2;

// --- a glTF binary, written by hand ---------------------------------------------------------------------
class Glb {
  constructor(name) {
    this.j = { asset: { version: '2.0', generator: 'wwwad-core test/avatars/make.mjs' }, scene: 0, scenes: [{ name, nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
    this.parts = []; this.length = 0; this.colours = new Map(); this.shared = new Map();
  }
  view(typed) {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength), pad = (4 - this.length % 4) % 4;
    if (pad) { this.parts.push(Buffer.alloc(pad)); this.length += pad; }
    this.j.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.length });
    this.parts.push(bytes); this.length += bytes.length;
    return this.j.bufferViews.length - 1;
  }
  accessor(typed, type, bounds = false) {
    const size = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const componentType = typed instanceof Float32Array ? 5126 : typed instanceof Uint32Array ? 5125 : typed instanceof Uint16Array ? 5123 : 5121;
    const a = { bufferView: this.view(typed), componentType, count: typed.length / size, type };
    if (bounds) {
      a.min = new Array(size).fill(Infinity); a.max = new Array(size).fill(-Infinity);
      for (let i = 0; i < typed.length; i++) { a.min[i % size] = Math.min(a.min[i % size], typed[i]); a.max[i % size] = Math.max(a.max[i % size], typed[i]); }
    }
    this.j.accessors.push(a);
    return this.j.accessors.length - 1;
  }
  times(list) {                                            // key times are shared between tracks that keep the same beat
    const key = list.map((t) => t.toFixed(5)).join(',');
    if (!this.shared.has(key)) this.shared.set(key, this.accessor(new Float32Array(list), 'SCALAR', true));
    return this.shared.get(key);
  }
  material(hex) {                                          // a colour as a screen shows it; glTF wants it as light
    if (!this.colours.has(hex)) {
      const lin = [16, 8, 0].map((sh) => { const c = (hex >> sh & 255) / 255; return +(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(5); });
      this.j.materials.push({ name: '#' + hex.toString(16).padStart(6, '0'), pbrMetallicRoughness: { baseColorFactor: [...lin, 1], metallicFactor: 0, roughnessFactor: 1 } });
      this.colours.set(hex, this.j.materials.length - 1);
    }
    return this.colours.get(hex);
  }
  node(o) { this.j.nodes.push(o); return this.j.nodes.length - 1; }
  child(parent, o) { const n = this.node(o); if (parent == null) this.j.scenes[0].nodes.push(n); else (this.j.nodes[parent].children ||= []).push(n); return n; }
  mesh(shape, skinned) {                                   // one primitive for each colour in the shape
    const primitives = [];
    for (const [hex, g] of shape.by) {
      const attributes = { POSITION: this.accessor(new Float32Array(g.pos), 'VEC3', true) };
      if (skinned) { attributes.JOINTS_0 = this.accessor(new Uint8Array(g.joints), 'VEC4'); attributes.WEIGHTS_0 = this.accessor(new Float32Array(g.weights), 'VEC4'); }
      primitives.push({ attributes, indices: this.accessor(new Uint16Array(g.idx), 'SCALAR'), material: this.material(hex), mode: 4 });
    }
    this.j.meshes.push({ primitives });
    return this.j.meshes.length - 1;
  }
  animation(name, tracks, speed) {                         // tracks: [{ node, path, times, values }]; speed: the metres a second it suits, played as made
    const a = { name, channels: [], samplers: [] };
    if (speed) a.extras = { speed };
    for (const t of tracks) {
      a.samplers.push({ input: this.times(t.times), output: this.accessor(new Float32Array(t.values.flat()), t.path === 'rotation' ? 'VEC4' : 'VEC3'), interpolation: 'LINEAR' });
      a.channels.push({ sampler: a.samplers.length - 1, target: { node: t.node, path: t.path } });
    }
    (this.j.animations ||= []).push(a);
  }
  write(file) {
    const pad = (4 - this.length % 4) % 4; if (pad) { this.parts.push(Buffer.alloc(pad)); this.length += pad; }
    this.j.buffers[0].byteLength = this.length;
    let json = Buffer.from(JSON.stringify(this.j)); if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - json.length % 4, 0x20)]);
    const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8), total = 12 + 8 + json.length + 8 + this.length;
    head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
    jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(this.length, 0); bh.writeUInt32LE(0x004e4942, 4);
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, file), Buffer.concat([head, jh, json, bh, ...this.parts]));
    return total;
  }
}

// --- shapes ------------------------------------------------------------------------------------------------
// A shape is points and triangles, kept apart by colour. `bind` says which bones hold a point: a bone's number, or a function of
// the point that gives [[bone, weight], ...]. It is ignored by a shape that will hang from a node of its own.
class Shape {
  constructor() { this.by = new Map(); }
  add(hex, points, tris, bind = 0, m = null) {
    if (!this.by.has(hex)) this.by.set(hex, { pos: [], idx: [], joints: [], weights: [] });
    const g = this.by.get(hex), base = g.pos.length / 3;
    for (const p0 of points) {
      const p = m ? point(m, p0) : p0;
      g.pos.push(p[0], p[1], p[2]);
      const held = typeof bind === 'function' ? bind(p) : [[bind, 1]], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
      held.forEach(([bone, weight], i) => { j[i] = bone; w[i] = weight; });
      g.joints.push(...j); g.weights.push(...w);
    }
    for (const t of tris) g.idx.push(base + t[0], base + t[1], base + t[2]);
    return this;
  }
  box(hex, at, size, bind, m) {                            // a box about `at`
    const pts = []; for (let i = 0; i < 8; i++) pts.push([at[0] + (i & 1 ? 0.5 : -0.5) * size[0], at[1] + (i & 2 ? 0.5 : -0.5) * size[1], at[2] + (i & 4 ? 0.5 : -0.5) * size[2]]);
    return this.add(hex, pts, [[1, 3, 7], [1, 7, 5], [0, 4, 6], [0, 6, 2], [2, 6, 7], [2, 7, 3], [0, 1, 5], [0, 5, 4], [4, 5, 7], [4, 7, 6], [0, 2, 3], [0, 3, 1]], bind, m);
  }
  // Turned on a lathe about the upright through (cx, cz): outline is [[radius, height], ...] from the bottom up. Ends that do not
  // come to a point are closed with a flat cap. flat squashes it front to back.
  lathe(hex, cx, cz, outline, segs, bind, { flat = 1, capTop = true, capBottom = true } = {}) {
    const pts = [], tris = [], rows = outline.length;
    for (const [r, y] of outline) for (let s = 0; s < segs; s++) { const a = TAU * s / segs; pts.push([cx + r * Math.cos(a), y, cz + r * Math.sin(a) * flat]); }
    for (let i = 0; i < rows - 1; i++) for (let s = 0; s < segs; s++) {
      const a = i * segs + s, b = i * segs + (s + 1) % segs, c = a + segs, d = b + segs;
      if (outline[i][0] > 0) tris.push([a, c, b]);
      if (outline[i + 1][0] > 0) tris.push([c, d, b]);
    }
    const cap = (row, up) => {
      if (!(outline[row][0] > 0)) return;
      const centre = pts.length; pts.push([cx, outline[row][1], cz]);
      for (let s = 0; s < segs; s++) { const a = row * segs + s, b = row * segs + (s + 1) % segs; tris.push(up ? [centre, b, a] : [centre, a, b]); }
    };
    if (capBottom) cap(0, false);
    if (capTop) cap(rows - 1, true);
    return this.add(hex, pts, tris, bind);
  }
  // A tube along Z about x = 0, for a body, a head or a tail: rings are [[z, height of the middle, half width, half height], ...]
  // from the back to the front. Both ends are closed.
  tube(hex, rings, segs, bind) {
    const pts = [], tris = [], n = rings.length;
    for (const [z, cy, rx, ry] of rings) for (let s = 0; s < segs; s++) { const a = TAU * (s + 0.5) / segs; pts.push([rx * Math.cos(a), cy + ry * Math.sin(a), z]); }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < segs; s++) { const a = i * segs + s, b = i * segs + (s + 1) % segs, c = a + segs, d = b + segs; tris.push([a, b, c], [b, d, c]); }
    const back = pts.length, front = back + 1, last = (n - 1) * segs;
    pts.push([0, rings[0][1], rings[0][0]], [0, rings[n - 1][1], rings[n - 1][0]]);
    for (let s = 0; s < segs; s++) tris.push([back, (s + 1) % segs, s], [front, last + s, last + (s + 1) % segs]);
    return this.add(hex, pts, tris, bind);
  }
  // Three corners and a tip.
  pyramid(hex, base, tip, bind) {
    const c = [...base, tip], mid = [0, 1, 2].map((k) => c.reduce((s, p) => s + p[k], 0) / 4), tris = [];
    for (const t of [[0, 1, 2], [0, 1, 3], [1, 2, 3], [2, 0, 3]]) {
      const [p, q, r] = t.map((i) => c[i]), u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      tris.push(n[0] * (p[0] - mid[0]) + n[1] * (p[1] - mid[1]) + n[2] * (p[2] - mid[2]) >= 0 ? t : [t[0], t[2], t[1]]);
    }
    return this.add(hex, c, tris, bind);
  }
  // Six faces through eight corners: the first four go round one face and the next four round the opposite one, in step.
  hexa(hex, c, bind) {
    const mid = [0, 1, 2].map((k) => c.reduce((s, p) => s + p[k], 0) / 8), tris = [];
    for (const [a, b, d, e] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) for (const t of [[a, b, d], [a, d, e]]) {
      const [p, q, r] = t.map((i) => c[i]), u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      tris.push(n[0] * (p[0] - mid[0]) + n[1] * (p[1] - mid[1]) + n[2] * (p[2] - mid[2]) >= 0 ? t : [t[0], t[2], t[1]]);       // turned to face outward
    }
    return this.add(hex, c, tris, bind);
  }
}

// --- the frame: twelve bones of a person, and how they stand, walk and run ----------------------------------
// +X is the figure's left. Arms hang at the sides.
const FRAME = [
  ['hips', null, [0, 0.95, 0]], ['spine', 'hips', [0, 1.08, 0]], ['chest', 'spine', [0, 1.26, 0]], ['head', 'chest', [0, 1.5, 0]],
  ['armL', 'chest', [0.235, 1.4, 0]], ['foreL', 'armL', [0.235, 1.12, 0]], ['armR', 'chest', [-0.235, 1.4, 0]], ['foreR', 'armR', [-0.235, 1.12, 0]],
  ['thighL', 'hips', [0.09, 0.92, 0]], ['shinL', 'thighL', [0.09, 0.5, 0]], ['thighR', 'hips', [-0.09, 0.92, 0]], ['shinR', 'thighR', [-0.09, 0.5, 0]],
];
const B = Object.fromEntries(FRAME.map(([name], i) => [name, i]));
const AT = Object.fromEntries(FRAME.map(([name, , at]) => [name, at]));

function frameNodes(glb) {                                 // a node for each bone; gives each bone's node
  const nodes = {};
  for (const [name, parent, at] of FRAME) nodes[name] = glb.child(parent ? nodes[parent] : null, { name, translation: parent ? at.map((v, k) => +(v - AT[parent][k]).toFixed(5)) : at });
  return nodes;
}

// A movement, as what each bone does at each point of its cycle. u runs from 0 to 1 over one cycle.
// Turning a hanging limb by a positive angle about X swings its end backward; a negative one, forward.
const GAITS = {
  stand: { seconds: 4, keys: 16, pose(u) {
    const s = Math.sin(TAU * u), c = Math.sin(TAU * u * 2);
    return { rot: { spine: qX(0.012 * s), chest: qX(0.014 * s), head: qMul(qY(0.07 * s), qX(0.02 * c)), armL: qZ(0.045 + 0.012 * s), armR: qZ(-0.045 - 0.012 * s), foreL: qX(-0.1), foreR: qX(-0.1) }, hips: [0, 0.004 * s, 0] };
  } },
  walk: { seconds: 1.05, speed: 1.5, keys: 16, pose(u) {
    const a = TAU * u, s = Math.sin(a), knee = (ph) => 0.12 + 0.75 * Math.max(0, Math.sin(a + ph)) ** 1.5;
    return { rot: { thighL: qX(-0.5 * s - 0.06), thighR: qX(0.5 * s - 0.06), shinL: qX(knee(Math.PI - 0.9)), shinR: qX(knee(-0.9)),
      armL: qMul(qZ(0.05), qX(0.42 * s)), armR: qMul(qZ(-0.05), qX(-0.42 * s)), foreL: qX(-0.28 - 0.18 * Math.max(0, -s)), foreR: qX(-0.28 - 0.18 * Math.max(0, s)),
      spine: qY(-0.07 * s), chest: qMul(qY(-0.08 * s), qX(0.03)), head: qY(0.12 * s), hips: qY(0.09 * s) }, hips: [0, -0.012 + 0.016 * Math.cos(2 * a), 0] };
  } },
  run: { seconds: 0.64, speed: 3.8, keys: 16, pose(u) {
    const a = TAU * u, s = Math.sin(a), knee = (ph) => 0.25 + 1.35 * Math.max(0, Math.sin(a + ph)) ** 1.3;
    return { rot: { thighL: qX(-0.85 * s - 0.2), thighR: qX(0.85 * s - 0.2), shinL: qX(knee(Math.PI - 0.8)), shinR: qX(knee(-0.8)),
      armL: qMul(qZ(0.08), qX(0.9 * s)), armR: qMul(qZ(-0.08), qX(-0.9 * s)), foreL: qX(-1.25), foreR: qX(-1.25),
      spine: qMul(qX(0.16), qY(-0.1 * s)), chest: qMul(qX(0.1), qY(-0.14 * s)), head: qMul(qX(-0.2), qY(0.2 * s)), hips: qMul(qX(0.1), qY(0.14 * s)) }, hips: [0, -0.03 + 0.035 * Math.cos(2 * a), 0] };
  } },
};
function gaitTracks(name, nodes) {
  const g = GAITS[name], times = [], rot = {}, hips = [];
  for (let k = 0; k <= g.keys; k++) {
    const u = k / g.keys, p = g.pose(k === g.keys ? 0 : u);        // the last key is the first again, so that it joins
    times.push(+(u * g.seconds).toFixed(5));
    for (const [bone, q] of Object.entries(p.rot)) (rot[bone] ||= []).push(q.map((v) => +v.toFixed(6)));
    hips.push(p.hips.map((v, i) => +(AT.hips[i] + v).toFixed(5)));
  }
  return [...Object.entries(rot).map(([bone, values]) => ({ node: nodes[bone], path: 'rotation', times, values })), { node: nodes.hips, path: 'translation', times, values: hips }];
}

// --- 1. the walker: one skin over the frame -------------------------------------------------------------------
function walker() {
  const glb = new Glb('walker'), nodes = frameNodes(glb), s = new Shape();
  const COAT = 0x2f7f86, TROUSERS = 0x2a2f3a, SKIN = 0xd9a47a, BOOT = 0x1d1b1a, HAIR = 0x3a2a20, VISOR = 0x14181d;
  const between = (y, rows) => {                           // which bones hold a point at this height: rows are [height, bone], bottom up, and a point between two is shared
    for (let i = 0; i < rows.length - 1; i++) if (y <= rows[i + 1][0] + 1e-6) {
      const [y0, b0] = rows[i], [y1, b1] = rows[i + 1], t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
      return b0 === b1 || t < 0.01 ? [[b0, 1]] : t > 0.99 ? [[b1, 1]] : [[b0, +(1 - t).toFixed(4)], [b1, +t.toFixed(4)]];
    }
    return [[rows[rows.length - 1][1], 1]];
  };
  const trunk = (p) => between(p[1], [[0.84, B.hips], [0.95, B.hips], [1.08, B.spine], [1.26, B.chest], [1.6, B.chest]]);
  s.lathe(TROUSERS, 0, 0, [[0.13, 0.84], [0.165, 0.92], [0.16, 1.0]], 10, trunk, { flat: 0.66, capTop: false });
  s.lathe(COAT, 0, 0, [[0.16, 1.0], [0.15, 1.08], [0.165, 1.17], [0.185, 1.26], [0.195, 1.38], [0.1, 1.46], [0.055, 1.5]], 10, trunk, { flat: 0.64, capBottom: false });
  s.lathe(SKIN, 0, 0.005, [[0.05, 1.49], [0.092, 1.54], [0.112, 1.63], [0.1, 1.71], [0.045, 1.765]], 10, B.head, { flat: 1.08 });
  s.lathe(HAIR, 0, -0.012, [[0.116, 1.64], [0.108, 1.72], [0.055, 1.778], [0, 1.79]], 10, B.head, { flat: 1.06, capBottom: false });
  s.box(VISOR, [0, 1.635, 0.112], [0.15, 0.034, 0.03], B.head);
  for (const [side, arm, fore, thigh, shin] of [[1, B.armL, B.foreL, B.thighL, B.shinL], [-1, B.armR, B.foreR, B.thighR, B.shinR]]) {
    const ax = side * 0.235, lx = side * 0.09;
    s.lathe(COAT, ax, 0, [[0.04, 0.87], [0.043, 1.0], [0.047, 1.12], [0.052, 1.26], [0.058, 1.4], [0.03, 1.44]], 7, (p) => between(p[1], [[0.8, fore], [1.0, fore], [1.12, fore], [1.26, arm], [1.5, arm]]));
    s.box(SKIN, [ax, 0.815, 0.005], [0.06, 0.12, 0.085], fore);
    s.lathe(TROUSERS, lx, 0, [[0.052, 0.1], [0.058, 0.3], [0.066, 0.5], [0.076, 0.71], [0.088, 0.9]], 8, (p) => between(p[1], [[0, shin], [0.3, shin], [0.5, shin], [0.71, thigh], [1, thigh]]), { capTop: false });
    s.box(BOOT, [lx, 0.05, 0.045], [0.1, 0.1, 0.25], shin);
  }
  // In a skin a point held by two bones bends between them: the elbows and knees above are shared half and half at their ring.
  for (const g of s.by.values()) for (let i = 0; i < g.weights.length; i += 4) {
    const y = g.pos[i / 4 * 3 + 1], x = Math.abs(g.pos[i / 4 * 3]);
    if (Math.abs(y - 1.12) < 1e-6 && x > 0.15) { g.joints[i + 1] = g.joints[i] === B.foreL ? B.armL : B.armR; g.weights[i] = g.weights[i + 1] = 0.5; }
    if (Math.abs(y - 0.5) < 1e-6 && x > 0.02 && x < 0.2) { g.joints[i + 1] = g.joints[i] === B.shinL ? B.thighL : B.thighR; g.weights[i] = g.weights[i + 1] = 0.5; }
  }
  const joints = FRAME.map(([name]) => nodes[name]);
  const ibm = FRAME.flatMap(([, , at]) => invert(compose(at, [0, 0, 0, 1], [1, 1, 1])));
  glb.j.skins = [{ joints, inverseBindMatrices: glb.accessor(new Float32Array(ibm), 'MAT4'), skeleton: nodes.hips }];
  glb.child(null, { name: 'body', mesh: glb.mesh(s, true), skin: 0 });
  for (const name of ['stand', 'walk', 'run']) glb.animation(name, gaitTracks(name, nodes), GAITS[name].speed);
  return glb.write('walker.glb');
}

// --- 2. the boxes ---------------------------------------------------------------------------------------------------
// The same frame and the same three movements, with no skin: about each bone, boxes. Round the head, the chest, the spine and the
// hips they go in rings, each ring a node that turns for ever; along each limb they slide up and down, through one another. Every
// box is a node of its own with the one box for its mesh, as someone building this in a modelling program would make it. All of
// that turning and sliding is the movement called `always`, eight seconds long, which plays whatever the figure is doing.
function boxes() {
  const glb = new Glb('boxes'), nodes = frameNodes(glb), ALWAYS = 8, tracks = [];
  let seed = 20261227; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296, span = (a, b) => a + (b - a) * rnd();
  const DARK = [0x0b0c0f, 0x101216, 0x15181d, 0x0d0f14, 0x1a1d24];
  const unit = DARK.map((hex) => glb.mesh(new Shape().box(hex, [0, 0, 0], [1, 1, 1]), false));       // one box, a metre each way, in each of five near-blacks
  const boxNode = (parent, at, size, extra = {}) => glb.child(parent, { translation: at.map((v) => +v.toFixed(4)), rotation: qMul(qY(span(0, TAU)), qX(span(-0.5, 0.5))).map((v) => +v.toFixed(5)), scale: size.map((v) => +v.toFixed(4)), mesh: unit[Math.floor(rnd() * unit.length)], ...extra });
  const cube = (lo, hi) => { const a = span(lo, hi); return [a * span(0.75, 1.3), a * span(0.75, 1.3), a * span(0.75, 1.3)]; };
  let count = 0;
  // rings: [bone, centre from the bone, radius, how many boxes, box size, turns in the eight seconds (the sign is the way round), tilt]
  const rings = [
    ['head', [0, 0.14, 0], 0.15, 2, [0.05, 0.075], 5, qX(0.0)], ['head', [0, 0.14, 0], 0.13, 2, [0.045, 0.07], -6, qX(1.05)], ['head', [0, 0.14, 0], 0.165, 2, [0.045, 0.07], 4, qMul(qZ(1.1), qX(0.5))],
    ['chest', [0, 0.1, 0], 0.24, 4, [0.07, 0.12], 2, qX(0.15)], ['chest', [0, 0.02, 0], 0.2, 4, [0.07, 0.11], -3, qZ(0.5)], ['chest', [0, 0.06, 0], 0.17, 4, [0.06, 0.1], 4, qMul(qZ(-0.45), qX(0.7))],
    ['spine', [0, 0.06, 0], 0.19, 4, [0.07, 0.11], -2, qX(-0.2)],
    ['hips', [0, 0.02, 0], 0.22, 4, [0.07, 0.12], 3, qZ(0.25)], ['hips', [0, -0.03, 0], 0.17, 4, [0.06, 0.1], -4, qMul(qX(0.6), qZ(-0.3))],
  ];
  for (const [bone, centre, radius, n, size, turns, tilt] of rings) {
    const lean = glb.child(nodes[bone], { translation: centre, rotation: tilt.map((v) => +v.toFixed(5)) });       // the plane of the ring: it does not move
    const spin = glb.child(lean, { name: 'ring' });
    const start = span(0, TAU), keys = Math.abs(turns) * 4, times = [], values = [];
    for (let k = 0; k <= keys; k++) { times.push(+(ALWAYS * k / keys).toFixed(5)); values.push(qY(Math.sign(turns) * k * Math.PI / 2).map((v) => +v.toFixed(6))); }       // a quarter turn a key: the shortest way between two keys is then the way meant
    tracks.push({ node: spin, path: 'rotation', times, values });
    for (let i = 0; i < n; i++) { const a = start + TAU * i / n; boxNode(spin, [radius * Math.cos(a), span(-0.02, 0.02), radius * Math.sin(a)], cube(...size)); count++; }
  }
  // limbs: [bone, length], eight boxes sliding along each
  for (const [bone, length] of [['armL', 0.28], ['armR', 0.28], ['foreL', 0.32], ['foreR', 0.32], ['thighL', 0.42], ['thighR', 0.42], ['shinL', 0.44], ['shinR', 0.44]]) for (let i = 0; i < 8; i++) {
    const beats = 3 + Math.floor(rnd() * 5), phase = span(0, TAU), reach = span(0.25, 0.5), mid = span(0.3, 0.7), off = [span(-0.03, 0.03), span(-0.03, 0.03)];
    const keys = beats * 8, times = [], values = [];
    for (let k = 0; k <= keys; k++) { times.push(+(ALWAYS * k / keys).toFixed(5)); values.push([off[0], +(-length * Math.min(1, Math.max(0, mid + reach * Math.sin(TAU * k / 8 + phase)))).toFixed(4), off[1]]); }
    const n = boxNode(nodes[bone], values[0], cube(0.05, 0.095), { name: 'slider' });
    tracks.push({ node: n, path: 'translation', times, values }); count++;
  }
  // six that keep still: a heart, a core to the head, hands and feet
  for (const [bone, at, lo, hi] of [['head', [0, 0.14, 0], 0.07, 0.085], ['chest', [0, 0.06, 0], 0.11, 0.13], ['foreL', [0, -0.33, 0], 0.07, 0.085], ['foreR', [0, -0.33, 0], 0.07, 0.085], ['shinL', [0, -0.45, 0.03], 0.085, 0.1], ['shinR', [0, -0.45, 0.03], 0.085, 0.1]]) { boxNode(nodes[bone], at, cube(lo, hi)); count++; }
  for (const name of ['stand', 'walk', 'run']) glb.animation(name, gaitTracks(name, nodes), GAITS[name].speed);
  glb.animation('always', tracks);
  return [glb.write('boxes.glb'), count];
}

// --- 3. the Cartographer ----------------------------------------------------------------------------------------
// The outlines are those in the Interstice's src/80-visitors.js (27 December 2026), turned so that he faces +Z as that
// site's figures do. He has no legs to move: he nods over his atlas when he stands, and sways a little as he goes.
function cartographer() {
  const glb = new Glb('cartographer'), ROBE = 0xe9e3d3, HAT = 0x3b3a44, BEARD = 0xf6f3ea, GLASS = 0x22262c, ATLAS = 0x7a5a3c, PAGE = 0xefe6cf;
  const body = new Shape(), head = new Shape(), H = 1.5;       // the head turns about its neck, so its own shapes are measured from there
  body.lathe(ROBE, 0, 0, [[0.4, 0], [0.33, 0.6], [0.23, 1.22], [0.27, 1.4], [0.13, 1.53]], 10);
  const lower = (outline) => outline.map(([r, y]) => [r, +(y - H).toFixed(4)]);
  head.lathe(ROBE, 0, 0, lower([[0.09, 1.5], [0.155, 1.6], [0.17, 1.72], [0.14, 1.83]]), 8);
  head.lathe(HAT, 0, 0, lower([[0.34, 1.83], [0.16, 1.86], [0.15, 1.98], [0.05, 2.08], [0, 2.09]]), 10);
  head.lathe(BEARD, 0, 0.12, lower([[0, 1.16], [0.07, 1.34], [0.11, 1.56], [0.1, 1.6]]), 6);
  for (const x of [-0.065, 0.065]) head.add(GLASS, [[x - 0.04, 1.685 - H, 0.175], [x + 0.04, 1.685 - H, 0.175], [x + 0.04, 1.745 - H, 0.172], [x - 0.04, 1.745 - H, 0.172]], [[0, 1, 2], [0, 2, 3]]);
  body.hexa(ATLAS, [[-0.36, 1.06, 0.26], [0, 1.0, 0.3], [0, 1.04, 0.3], [-0.36, 1.1, 0.26], [-0.36, 1.2, 0.62], [0, 1.14, 0.66], [0, 1.18, 0.66], [-0.36, 1.24, 0.62]]);
  body.hexa(ATLAS, [[0, 1.0, 0.3], [0.36, 1.06, 0.26], [0.36, 1.1, 0.26], [0, 1.04, 0.3], [0, 1.14, 0.66], [0.36, 1.2, 0.62], [0.36, 1.24, 0.62], [0, 1.18, 0.66]]);
  for (const sx of [-1, 1]) body.add(PAGE, [[sx * 0.33, 1.112, 0.29], [sx * 0.02, 1.057, 0.325], [sx * 0.02, 1.185, 0.64], [sx * 0.33, 1.239, 0.6]], sx < 0 ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]);       // the open pages
  for (const x of [-0.24, 0.24]) body.hexa(ROBE, [[x - 0.05, 1.3, 0.08], [x + 0.05, 1.3, 0.08], [x + 0.05, 1.38, 0.1], [x - 0.05, 1.38, 0.1], [x - 0.05, 1.06, 0.36], [x + 0.05, 1.06, 0.36], [x + 0.05, 1.14, 0.38], [x - 0.05, 1.14, 0.38]]);
  const root = glb.child(null, { name: 'body', mesh: glb.mesh(body, false) });
  const neck = glb.child(root, { name: 'head', translation: [0, H, 0], mesh: glb.mesh(head, false) });
  const cycle = (seconds, keys, f) => { const times = [], values = []; for (let k = 0; k <= keys; k++) { times.push(+(seconds * k / keys).toFixed(5)); values.push(f(k === keys ? 0 : TAU * k / keys).map((v) => +v.toFixed(6))); } return { times, values }; };
  glb.animation('stand', [{ node: neck, path: 'rotation', ...cycle(6, 12, (a) => qMul(qX(0.16 + 0.05 * Math.sin(a)), qY(0.06 * Math.sin(2 * a)))) }]);
  for (const [name, seconds, sway] of [['walk', 1.2, 0.022], ['run', 0.8, 0.04]]) glb.animation(name, [
    { node: root, path: 'rotation', ...cycle(seconds, 8, (a) => qMul(qZ(sway * Math.sin(a)), qX(name === 'run' ? 0.07 : 0.02))) },
    { node: root, path: 'translation', ...cycle(seconds, 8, (a) => [0, 0.012 - 0.012 * Math.cos(2 * a), 0]) },
    { node: neck, path: 'rotation', ...cycle(seconds, 8, (a) => qX(0.1 + 0.02 * Math.sin(2 * a))) }]);
  return glb.write('cartographer.glb');
}

// --- 4. the cat -------------------------------------------------------------------------------------------------------
// A large cat: a metre from her nose to the tip of her tail when it is stretched out behind, which is how she is built (the
// movements then lift and curl it). Seventeen bones under one skin: a back of three, a neck and a head, a tail of four, and two to
// each leg. Her walk puts down one foot at a time (left hind, left fore, right hind, right fore); her run is a bounding gallop in
// which the back arches as the hind feet come forward under her. She is white all over, which is a guess at "mostly white".
function cat() {
  const glb = new Glb('cat'), s = new Shape(), WHITE = 0xf3f0ea, PINK = 0xe2a09a, EYE = 0x26301c;
  const frame = [
    ['hips', null, [0, 0.23, -0.19]], ['spine', 'hips', [0, 0.225, -0.05]], ['chest', 'spine', [0, 0.225, 0.08]], ['neck', 'chest', [0, 0.25, 0.17]], ['head', 'neck', [0, 0.285, 0.21]],
    ['tail1', 'hips', [0, 0.25, -0.265]], ['tail2', 'tail1', [0, 0.25, -0.37]], ['tail3', 'tail2', [0, 0.25, -0.47]], ['tail4', 'tail3', [0, 0.25, -0.57]],
    ['armL', 'chest', [0.055, 0.19, 0.1]], ['pawL', 'armL', [0.055, 0.1, 0.1]], ['armR', 'chest', [-0.055, 0.19, 0.1]], ['pawR', 'armR', [-0.055, 0.1, 0.1]],
    ['thighL', 'hips', [0.06, 0.19, -0.19]], ['shinL', 'thighL', [0.06, 0.1, -0.19]], ['thighR', 'hips', [-0.06, 0.19, -0.19]], ['shinR', 'thighR', [-0.06, 0.1, -0.19]],
  ];
  const b = Object.fromEntries(frame.map(([name], i) => [name, i])), at = Object.fromEntries(frame.map(([name, , p]) => [name, p])), nodes = {};
  for (const [name, parent, p] of frame) nodes[name] = glb.child(parent ? nodes[parent] : null, { name, translation: parent ? p.map((v, k) => +(v - at[parent][k]).toFixed(5)) : p });
  // which bones hold a point: rows are [where, bone] in rising order, and a point between two rows is shared between their bones
  const share = (v, rows) => {
    for (let i = 0; i < rows.length - 1; i++) if (v <= rows[i + 1][0] + 1e-6) {
      const [v0, b0] = rows[i], [v1, b1] = rows[i + 1], t = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
      return b0 === b1 || t < 0.01 ? [[b0, 1]] : t > 0.99 ? [[b1, 1]] : [[b0, +(1 - t).toFixed(4)], [b1, +t.toFixed(4)]];
    }
    return [[rows[rows.length - 1][1], 1]];
  };
  s.tube(WHITE, [[-0.275, 0.235, 0.035, 0.04], [-0.25, 0.218, 0.08, 0.085], [-0.19, 0.205, 0.1, 0.102], [-0.05, 0.198, 0.108, 0.105], [0.08, 0.207, 0.096, 0.098], [0.15, 0.228, 0.07, 0.078], [0.2, 0.262, 0.05, 0.056]], 10,
    (p) => share(p[2], [[-0.3, b.hips], [-0.19, b.hips], [-0.05, b.spine], [0.08, b.chest], [0.15, b.chest], [0.2, b.neck]]));
  s.tube(WHITE, [[0.18, 0.275, 0.046, 0.05], [0.21, 0.3, 0.07, 0.065], [0.255, 0.305, 0.076, 0.067], [0.295, 0.292, 0.052, 0.045], [0.325, 0.284, 0.026, 0.021]], 10,
    (p) => share(p[2], [[0.17, b.neck], [0.185, b.neck], [0.215, b.head], [0.4, b.head]]));
  const tail = []; for (let i = 0; i <= 8; i++) { const z = -0.265 - 0.41 * i / 8; tail.push([+z.toFixed(4), 0.25, i === 8 ? 0.012 : 0.031 - 0.001 * i, i === 8 ? 0.012 : 0.031 - 0.001 * i]); }
  s.tube(WHITE, tail.reverse(), 6, (p) => share(p[2], [[-0.7, b.tail4], [-0.57, b.tail4], [-0.47, b.tail3], [-0.37, b.tail2], [-0.265, b.tail1], [0, b.tail1]]));
  s.box(PINK, [0, 0.287, 0.327], [0.016, 0.012, 0.012], b.head);
  for (const side of [1, -1]) {
    const x = side * 0.046;
    s.pyramid(WHITE, [[x - 0.028, 0.345, 0.25], [x + 0.026, 0.342, 0.25], [x, 0.348, 0.208]], [x * 1.2, 0.428, 0.236], b.head);
    s.add(PINK, [[x - 0.016, 0.36, 0.2515], [x + 0.015, 0.359, 0.2515], [x * 1.17, 0.409, 0.2425]], [[0, 1, 2]], b.head);       // the inside of the ear
    s.box(EYE, [side * 0.037, 0.32, 0.288], [0.022, 0.018, 0.02], b.head);
    const [arm, paw, thigh, shin] = side > 0 ? [b.armL, b.pawL, b.thighL, b.shinL] : [b.armR, b.pawR, b.thighR, b.shinR];
    s.lathe(WHITE, side * 0.055, 0.1, [[0.026, 0], [0.028, 0.03], [0.026, 0.1], [0.032, 0.19], [0.034, 0.25]], 7, (p) => share(p[1], [[0, paw], [0.06, paw], [0.14, arm], [0.3, arm]]));
    s.lathe(WHITE, side * 0.06, -0.19, [[0.026, 0], [0.028, 0.03], [0.027, 0.1], [0.042, 0.19], [0.046, 0.26]], 7, (p) => share(p[1], [[0, shin], [0.06, shin], [0.14, thigh], [0.3, thigh]]), { flat: 1.5 });
    s.box(WHITE, [side * 0.055, 0.013, 0.112], [0.054, 0.026, 0.066], paw);
    s.box(WHITE, [side * 0.06, 0.013, -0.178], [0.056, 0.026, 0.07], shin);
  }
  glb.j.skins = [{ joints: frame.map(([name]) => nodes[name]), inverseBindMatrices: glb.accessor(new Float32Array(frame.flatMap(([, , p]) => invert(compose(p, [0, 0, 0, 1], [1, 1, 1])))), 'MAT4'), skeleton: nodes.hips }];
  glb.child(null, { name: 'body', mesh: glb.mesh(s, true), skin: 0 });
  // Where she sees from: a node with no shape, hanging from her head, between her eyes and just behind their fronts. A site may
  // put the view of whoever wears her there.
  glb.child(nodes.head, { name: 'eyes', translation: [0, 0.32, 0.29].map((v, k) => +(v - at.head[k]).toFixed(5)) });

  // A leg: the upper bone swings (a positive turn about X takes its end backward) and the lower one folds as the foot comes forward.
  const leg = (a, swing, fold) => [qX(-swing * Math.sin(a)), qX(0.06 + fold * Math.max(0, Math.sin(a + Math.PI - 0.9)) ** 1.5)];
  // A tail lifts by a positive turn about X; each bone also swings from side to side a little after the one before it.
  const tailUp = (a, lift, wag) => Object.fromEntries(lift.map((up, i) => ['tail' + (i + 1), qMul(qX(up), qY(wag * (1 + 0.25 * i) * Math.sin(a - 0.8 * i)))]));
  const gaits = {
    stand: { seconds: 5, keys: 30, pose(u) {
      const a = TAU * u, sn = Math.sin(a), flick = Math.max(0, Math.sin(3 * a)) ** 2;
      const t = tailUp(a, [1.05, 0.2, 0.05, -0.5 + 0.3 * flick], 0.07);
      return { rot: { ...t, neck: qX(-0.12), head: qMul(qY(0.32 * sn), qX(-0.04 + 0.03 * Math.sin(2 * a))), spine: qY(0.015 * sn) }, hips: [0, 0.002 * Math.sin(2 * a), 0] };
    } },
    walk: { seconds: 0.7, speed: 0.57, keys: 16, pose(u) {
      const a = TAU * u, sn = Math.sin(a), [thL, shL] = leg(a, 0.55, 0.5), [arL, paL] = leg(a - Math.PI / 2, 0.55, 0.5), [thR, shR] = leg(a - Math.PI, 0.55, 0.5), [arR, paR] = leg(a - 1.5 * Math.PI, 0.55, 0.5);
      return { rot: { thighL: thL, shinL: shL, armL: arL, pawL: paL, thighR: thR, shinR: shR, armR: arR, pawR: paR, ...tailUp(a, [0.95, 0.18, 0.05, -0.4], 0.1),
        hips: qY(0.05 * sn), spine: qY(-0.05 * sn), chest: qY(-0.04 * sn), neck: qMul(qX(-0.08 + 0.03 * Math.sin(2 * a)), qY(0.02 * sn)), head: qY(0.02 * sn) }, hips: [0, -0.012 + 0.003 * Math.cos(2 * a), 0] };
    } },
    run: { seconds: 0.42, speed: 2.4, keys: 16, pose(u) {
      const a = TAU * u, f = Math.sin(a), [thL, shL] = leg(a, 0.85, 0.9), [thR, shR] = leg(a - 0.5, 0.85, 0.9), [arL, paL] = leg(a - Math.PI - 0.2, 0.8, 0.9), [arR, paR] = leg(a - Math.PI - 0.7, 0.8, 0.9);
      return { rot: { thighL: thL, shinL: shL, armL: arL, pawL: paL, thighR: thR, shinR: shR, armR: arR, pawR: paR,
        hips: qX(-0.18 * f), spine: qX(0.2 * f), chest: qX(0.2 * f), neck: qX(-0.1 - 0.12 * f), head: qX(-0.1 * f),
        tail1: qX(0.22 + 0.18 * f), tail2: qX(0.08 + 0.1 * Math.sin(a - 0.8)), tail3: qX(0.06 + 0.12 * Math.sin(a - 1.6)), tail4: qX(0.05 + 0.14 * Math.sin(a - 2.4)) }, hips: [0, -0.005 + 0.02 * f, 0] };
    } },
  };
  for (const [name, g] of Object.entries(gaits)) {
    const times = [], rot = {}, hips = [];
    for (let k = 0; k <= g.keys; k++) {
      const u = k / g.keys, p = g.pose(k === g.keys ? 0 : u);
      times.push(+(u * g.seconds).toFixed(5));
      for (const [bone, q] of Object.entries(p.rot)) (rot[bone] ||= []).push(q.map((v) => +v.toFixed(6)));
      hips.push(p.hips.map((v, i) => +(at.hips[i] + v).toFixed(5)));
    }
    glb.animation(name, [...Object.entries(rot).map(([bone, values]) => ({ node: nodes[bone], path: 'rotation', times, values })), { node: nodes.hips, path: 'translation', times, values: hips }], g.speed);
  }
  return glb.write('cat.glb');
}

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('walker.glb        ' + kb(walker()));
const [bytes, count] = boxes(); console.log('boxes.glb         ' + kb(bytes) + '   ' + count + ' boxes');
console.log('cartographer.glb  ' + kb(cartographer()));
console.log('cat.glb           ' + kb(cat()));
