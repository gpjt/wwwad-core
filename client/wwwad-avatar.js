// ===========================================================================
// World-wide WAD avatars: a figure of a visitor's own, worked out in the page
// from the plain form that a site's server makes of the file they brought
// (docs/AVATARS.md; the form itself is set out at the top of
// server/wwwad_server/avatar.py).
//
// This reads the plain form, and works out each frame where every point of
// the figure is. It draws nothing: the site draws, in its own manner, from
// plain lists. No three.js, and nothing of the network: the bytes are handed
// in.
//
//   const figure = wwwadAvatarRead(bytes);       // an ArrayBuffer or a typed array; throws an Error that says why not
//   figure.points                                // how many points it has
//   figure.triangles                             // a Uint16Array, three points a triangle, in the order of the parts
//   figure.parts                                 // [{ colour: '#rrggbb', rgb: [r, g, b] (each 0 to 1), triangles: how many }]
//   figure.top                                   // metres: how high it stands, for where its name goes
//   figure.eyes                                  // [left, up, ahead] in metres: where it sees from as it stands, from the spot under its middle. From the
//                                                // file's node called "eyes" if it has one (figure.marked is then true), and else nine tenths of the way
//                                                // up, over its middle. A site that walks may put the view of whoever wears it there: wwwad-walk's setBody
//   figure.fore, figure.aft                      // metres: how far it reaches ahead of its middle, and behind it, as it stands
//   figure.tips                                  // whether it has a head that tips up and down as its wearer looks: see body.look
//   figure.movements                             // { walk: { seconds, speed }, ... }: what the file has; speed is null if it does not say
//
//   const body = wwwadAvatarBody(figure);        // one for each person wearing it: it keeps where their movements have got to
//   const at = body.step(speed, dt);             // every frame: how fast they are going (metres a second) and the seconds since the last
//   // `at` is a Float32Array, x y z for each point, in metres, as the figure is to be drawn: standing on y = 0 at x = 0, z = 0 and
//   // facing +z, already brought to the size it is allowed. It is the same array every time, written over by the next step. It is
//   // null when the figure could not be worked out, and the site should then draw its own figure for that person.
//   body.movement, body.rate                     // which movement is playing now, and how fast against how it was made
//
//   body.step(speed, dt, true)                   // the third says they are swimming, in a place where people do
//
//   body.look = 0.3;                             // how far up from level its wearer is looking, in radians (down is less than 0). The next step tips
//                                                // the figure's head by that much, as far as a neck goes (WWWAD_AVATAR_NECK). The head is the bone the
//                                                // file's node called "eyes" hangs from; a figure whose file marks none does not tip (figure.tips is
//                                                // false). wwwad-visitors.js sets this for everyone it hands a site, so a site need do nothing
//
//   body.turned = { by: [nine numbers], about: 0.2 };   // or null. After the points are worked out, the whole figure is turned by `by` (a turn, written a row
//                                                // at a time) about the spot `about` metres above its feet. wwwad-visitors.js sets it for the visitor's
//                                                // own figure in the You panel's frame alone, so that it is seen level whichever way they are looking;
//                                                // nobody in the place itself is turned
//
// Feet that keep step. A file says, for its walk and its run, the speed each
// suits when played as made. Whichever needs the least change is played
// faster or slower so that the feet keep step with the ground, between half
// speed and double. A movement that does not say is taken to suit the site's
// own pace and is played as made. wwwadAvatarBody(figure, { paces: { walk:
// 2.7, run: 5.6, swim: 2.7 } }) gives the site's paces; those are the
// defaults, the walking library's. The sum is there for a site's own figures
// too:
//
//   wwwadPace(speed, { walk: 1.5, run: 3.8 })    // { movement: 'run', rate: 0.71 } at 2.7 metres a second
//
// A corner for every triangle. Each part is one flat colour, so a site whose
// material wants a colour at every corner needs each triangle to have corners
// of its own:
//
//   const corners = wwwadAvatarCorners(figure);  // once for a figure
//   corners.colours                              // a Float32Array, r g b for each corner of each triangle (each 0 to 1, as on the screen)
//   corners.lay(at, into)                        // every frame: copies the points in `at` out to `into`, x y z for each corner
//
// The bytes come from the site's own server, which checked the file they were
// made from. They are checked again here all the same, so that a damaged or a
// mistaken one is refused with a reason and cannot put numbers that are not
// numbers into a site's scene. What is not checked here is the size: the
// figure is drawn at the scale the server worked out. wwwadAvatarMeasure
// (figure) measures it as the server does, for a test or a careful site.
//
// A browser's clock may tick only every thousandth of a second (Safari's
// does), so the cost of one figure cannot be timed in a page: only sums over
// many frames.
// ===========================================================================

const WWWAD_AVATAR_VERSION = 1;
// As the server's limits (avatar.py), so that what it makes is always read. The header's length and how far off a number may be are
// this file's own: enough for anything honest, and small enough that nothing worked out from them can overflow.
const WWWAD_AVATAR_NECK = 0.6;                            // the most a figure's head tips up or down with its wearer's view, in radians: 34 degrees. A visitor may look nearly straight up or down, and a neck does not go that far
const WWWAD_AVATAR_LIMITS = { header: 256 * 1024, nodes: 128, bones: 128, triangles: 5000, points: 15000, keys: 20000, seconds: 10, far: 1e4,
  box: { wide: 1, tall: 2, long: 2 } };                    // metres: the box every figure is drawn inside
const WWWAD_AVATAR_MOVEMENTS = ['stand', 'walk', 'run', 'swim', 'always'];
const WWWAD_AVATAR_MOMENTS = 16, WWWAD_AVATAR_ALWAYS_MOMENTS = 8;      // where the server measures a figure: wwwadAvatarMeasure does the same
const WWWAD_PACES = { walk: 2.7, run: 5.6, swim: 2.7 };    // metres a second: what the walking library moves a person at
const WWWAD_PACE_RATE = [0.5, 2];                          // how much slower or faster a movement may be played to keep its feet in step
const WWWAD_PACE_STILL = 0.2;                              // below this, metres a second, someone is standing
const WWWAD_AVATAR_FADE = 0.3;                             // seconds from one movement to the next
const WWWAD_AVATAR_HELD = 1;                               // in place of a movement's name: the figure as it stood a moment ago

// Which movement suits a speed, and how fast to play it. `suits` gives the speed, in metres a second, that each movement covers when
// played as made: { walk: 1.5, run: 3.8 }. The one that needs the least change is chosen (least as a ratio: half speed is as far off
// as double), and its rate is kept within `rates`, [slowest, fastest]. Standing still, or with nothing to choose from: 'stand'.
function wwwadPace(speed, suits, rates) {
  const low = rates ? rates[0] : WWWAD_PACE_RATE[0], high = rates ? rates[1] : WWWAD_PACE_RATE[1];
  if (!(speed >= WWWAD_PACE_STILL) || !suits) return { movement: 'stand', rate: 1 };       // written so that a speed that is not a number stands too
  let best = null, least = Infinity;
  for (const name of Object.keys(suits)) {
    if (!(suits[name] > 0)) continue;
    const off = Math.abs(Math.log(speed / suits[name]));
    if (off < least) { least = off; best = name; }
  }
  if (best === null) return { movement: 'stand', rate: 1 };
  return { movement: best, rate: Math.min(high, Math.max(low, speed / suits[best])) };
}

// The plain form, read and checked. Throws an Error whose message says what is wrong with it.
function wwwadAvatarRead(data) {
  const L = WWWAD_AVATAR_LIMITS, no = (why) => { throw new Error('wwwadAvatar: ' + why); };
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : no('it was not handed bytes');
  if (bytes.length < 12 || bytes[0] !== 0x57 || bytes[1] !== 0x57 || bytes[2] !== 0x41 || bytes[3] !== 0x56) no('this is not an avatar in the plain form');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), version = view.getUint32(4, true), length = view.getUint32(8, true);
  if (version !== WWWAD_AVATAR_VERSION) no('it is version ' + version + ' of the plain form, and this page reads version ' + WWWAD_AVATAR_VERSION);
  if (length % 4 || length > L.header || 12 + length > bytes.length) no('its header is not as long as it says');
  let header = null;
  try { header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + length))); } catch (e) { no('its header cannot be read'); }
  const thing = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!thing(header)) no('its header is not a list of named things');
  const whole = (v, most, what) => (Number.isInteger(v) && v >= 0 && v <= most ? v : no(what + ': ' + (Number.isInteger(v) ? v + ', and the most is ' + most : 'not a whole number')));
  const number = (v, least, most, what) => (typeof v === 'number' && v >= least && v <= most ? v : no(what + ' is not a number it could be'));
  const N = whole(header.nodes, L.nodes, 'nodes'), B = whole(header.bones, L.bones, 'bones'), P = whole(header.points, L.points, 'points'), T = whole(header.triangles, L.triangles, 'triangles');

  // The parts: a colour and a count each, which together account for every triangle. A colour is text from elsewhere, so it is
  // turned into numbers here and written out afresh: what a site is handed cannot be anything but '#' and six hex digits.
  if (!Array.isArray(header.parts) || header.parts.length > T) no('its parts are not a list');
  let counted = 0;
  const parts = header.parts.map((part) => {
    if (!thing(part) || typeof part.colour !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(part.colour)) no('a part has no colour that can be read');
    const value = parseInt(part.colour.slice(1), 16), triangles = whole(part.triangles, T, 'the triangles of a part');
    counted += triangles;
    return { colour: '#' + value.toString(16).padStart(6, '0'), rgb: [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255], triangles };
  });
  if (counted !== T) no('its parts have ' + counted + ' triangles between them and it has ' + T);

  // The movements: only the agreed names, and each track says which node it moves, how, and with how many keys.
  if (!thing(header.movements)) no('its movements are not a list of named things');
  const movements = {}, tracks = {}, order = [];
  let keys = 0;
  for (const name of Object.keys(header.movements)) {
    if (!WWWAD_AVATAR_MOVEMENTS.includes(name)) no('a movement has a name that is not one of the agreed ones');
    const m = header.movements[name];
    if (!thing(m) || !Array.isArray(m.tracks) || m.tracks.length > N * 3) no('the movement "' + name + '" cannot be read');
    const seconds = number(m.seconds, 0, L.seconds, 'the length of "' + name + '"');
    const speed = m.speed === null || m.speed === undefined ? null : number(m.speed, 1e-3, 1e3, 'the speed "' + name + '" suits');
    movements[name] = { seconds, speed };
    tracks[name] = m.tracks.map((t) => {
      if (!Array.isArray(t) || t.length !== 4 || !['t', 'r', 's'].includes(t[1]) || (t[3] !== 0 && t[3] !== 1)) no('a track of "' + name + '" cannot be read');
      const node = whole(t[0], N - 1, 'the node of a track'), count = whole(t[2], L.keys, 'the keys of a track');
      if (count < 1) no('a track of "' + name + '" has no keys');
      keys += count;
      return { node, path: 'trs'.indexOf(t[1]), across: t[1] === 'r' ? 4 : 3, count, steps: t[3] === 1, times: null, values: null };
    });
    order.push(name);
  }
  if (keys > L.keys) no('keys: ' + keys + ', and the most is ' + L.keys);
  if (!thing(header.size)) no('it does not say how big it is');
  const size = { wide: number(header.size.wide, 0, 1e6, 'its width'), tall: number(header.size.tall, 0, 1e6, 'its height'), long: number(header.size.long, 0, 1e6, 'its length') };
  const scale = number(header.scale, 1e-6, 1e6, 'its scale'), top = number(header.top, -L.far, L.far, 'how high it stands');
  // Where it sees from. A file need not say, and a plain form made before 30 December 2026 never does: then nine tenths of the
  // way up, over its middle. Whoever made the form, the place is kept inside the box that every figure is in, because a site
  // may put its wearer's view there, and a view from outside the figure could be from the far side of a wall.
  const within = (v, least, most) => Math.min(most, Math.max(least, v));
  // How far it reaches ahead and behind as it stands is said since the same day; before, only its length over every movement was, and half of that is taken.
  const tall = within(top, 0, L.box.tall), half = within(size.long * scale / 2, 0, L.box.long / 2), marked = header.eyes !== undefined && header.eyes !== null;
  const said = header.reach !== undefined && header.reach !== null;
  if (said && !(thing(header.reach) && [header.reach.ahead, header.reach.behind].every((v) => typeof v === 'number' && Number.isFinite(v)))) no('how far it reaches is not two numbers');
  const fore = said ? within(header.reach.ahead, 0, half) : half, aft = said ? within(header.reach.behind, 0, half) : half;
  if (marked && !(Array.isArray(header.eyes) && header.eyes.length === 3 && header.eyes.every((v) => typeof v === 'number' && Number.isFinite(v)))) no('where it sees from is not a place');
  const eyes = marked ? [within(header.eyes[0], -L.box.wide / 2, L.box.wide / 2), within(header.eyes[1], 0, tall), within(header.eyes[2], -aft, fore)] : [0, 0.9 * tall, 0];
  // Its head: the node that tips as the wearer looks up and down. Said since 31 December 2026; a form made before has none.
  let head = header.head === undefined || header.head === null ? -1 : whole(header.head, N - 1, 'its head');

  // The rows of numbers, each starting at a multiple of four bytes. Each is copied out, so that it does not matter where in its
  // buffer the avatar began. (Numbers of more than one byte are read as this machine stores them, which is low byte first on
  // everything a browser runs on, as the form has them.)
  let at = 12 + length;
  const row = (Kind, count) => {
    const size_ = count * Kind.BYTES_PER_ELEMENT;
    if (at + size_ > bytes.length) no('it is shorter than its header says');
    const copy = bytes.slice(at, at + size_);
    at += size_ + ((4 - (size_ % 4)) % 4);
    return new Kind(copy.buffer, 0, count);
  };
  const real = (list, what) => { for (let i = 0; i < list.length; i++) if (!(Math.abs(list[i]) <= L.far)) no(what + ': a number that is not one, or is too far off'); return list; };
  const parents = row(Int16Array, N), rest = real(row(Float32Array, N * 10), 'how a node rests');
  const boneNodes = row(Int16Array, B), boneMatrices = real(row(Float32Array, B * 12), 'the matrix of a bone');
  const points = real(row(Float32Array, P * 3), 'a point'), held = row(Uint8Array, P * 4), shares = real(row(Float32Array, P * 4), 'how much a bone holds a point');
  const triangles = row(Uint16Array, T * 3);
  for (const name of order) for (const t of tracks[name]) { t.times = real(row(Float32Array, t.count), 'the time of a key'); t.values = real(row(Float32Array, t.count * t.across), 'a key'); }
  if (at !== bytes.length) no('it is longer than its header says');

  // A turn is four numbers of length one together, and the sums below take that as given. The server writes them so; one that is
  // not is brought to it here, and one of no length at all is taken as no turn.
  const unit = (list, o) => {
    const l = Math.sqrt(list[o] * list[o] + list[o + 1] * list[o + 1] + list[o + 2] * list[o + 2] + list[o + 3] * list[o + 3]);
    if (l < 1e-6) { list[o] = list[o + 1] = list[o + 2] = 0; list[o + 3] = 1; } else { list[o] /= l; list[o + 1] /= l; list[o + 2] /= l; list[o + 3] /= l; }
  };
  // What the numbers point at. A node's parent comes before it, which also means that no node is inside itself.
  for (let i = 0; i < N; i++) if (parents[i] < -1 || parents[i] >= i) no('a node whose parent does not come before it');
  if (head >= 0 && parents[head] < 0) head = -1;           // the root is nobody's head: tipping it would tip the whole figure over
  for (let i = 0; i < B; i++) if (boneNodes[i] < -1 || boneNodes[i] >= N) no('a bone that names a node the figure has not got');
  if (P > 0 && B === 0) no('points, and no bone to hold them');
  for (let i = 0; i < P; i++) {
    let sum = 0;
    for (let c = 0; c < 4; c++) { const share = shares[i * 4 + c]; if (share < 0) no('a point held by less than nothing'); if (share > 0 && held[i * 4 + c] >= B) no('a point held by a bone the figure has not got'); sum += share; }
    if (Math.abs(sum - 1) > 1e-3) no('a point that is not wholly held');
  }
  for (let i = 0; i < triangles.length; i++) if (triangles[i] >= P) no('a triangle with a corner the figure has not got');
  for (const name of order) for (const t of tracks[name]) {
    if (t.times[0] < 0) no('a key before its movement begins');
    for (let k = 1; k < t.count; k++) if (t.times[k] < t.times[k - 1]) no('keys that do not run forward in time');
    if (t.across === 4) for (let k = 0; k < t.count; k++) unit(t.values, k * 4);
  }
  for (let i = 0; i < N; i++) unit(rest, i * 10 + 3);
  return { points: P, triangles, parts, size, scale, top, eyes, marked, fore, aft, tips: head >= 0, movements,
    inner: { nodes: N, bones: B, parents, rest, boneNodes, boneMatrices, at: points, held, shares, tracks, head } };
}

// Works out where a figure's points are. Kept apart from wwwadAvatarBody because measuring wants it too, at a scale of its own.
function wwwadAvatarPoser(figure, scale) {
  const F = figure.inner, N = F.nodes, B = F.bones, P = figure.points, parents = F.parents, far = WWWAD_AVATAR_LIMITS.far * 100;
  const a = new Float32Array(N * 10), b = new Float32Array(N * 10);      // each node's place (3), turn (4) and size (3): for the movement, and for the one being left
  const held = new Float32Array(N * 10);                   // the same, as the figure stood when hold() was last asked: see there
  const world = new Float64Array(N * 12), local = new Float64Array(12), bone = new Float64Array(B * 12), out = new Float32Array(P * 3);
  const cursors = {};                                      // for each movement, where each of its tracks was last read: time mostly runs forward
  for (const name of Object.keys(F.tracks)) cursors[name] = new Int32Array(F.tracks[name].length);
  // A point held by one bone alone, as most are, is worked out with a third of the sums.
  const alone = new Uint8Array(P); for (let i = 0; i < P; i++) alone[i] = F.shares[i * 4] > 0.9999 ? 1 : 0;

  // What a movement says at a time, written over `into`: where a node has no track, what is there is left.
  function sample(name, time, into) {
    const list = F.tracks[name]; if (!list) return;
    const seconds = figure.movements[name].seconds, when = seconds > 0 ? ((time % seconds) + seconds) % seconds : 0, cursor = cursors[name];
    for (let i = 0; i < list.length; i++) {
      const t = list[i], T = t.times, V = t.values, across = t.across, o = t.node * 10 + (t.path === 0 ? 0 : t.path === 1 ? 3 : 7), last = t.count - 1;
      if (when <= T[0]) { for (let c = 0; c < across; c++) into[o + c] = V[c]; continue; }
      if (when >= T[last]) { for (let c = 0; c < across; c++) into[o + c] = V[last * across + c]; continue; }
      let k = cursor[i];                                   // the key at or before this time: T[k] <= when < T[k + 1]
      if (k > last - 1 || T[k] > when) k = 0;
      while (k < last - 1 && T[k + 1] <= when) k++;
      cursor[i] = k;
      const p = k * across, q = p + across;
      if (t.steps) { for (let c = 0; c < across; c++) into[o + c] = V[p + c]; continue; }
      const f = (when - T[k]) / (T[k + 1] - T[k]);
      if (across === 3) { for (let c = 0; c < 3; c++) into[o + c] = V[p + c] + (V[q + c] - V[p + c]) * f; continue; }
      // A turn: the short way round from one key to the next, at an even rate, and brought back to length one. This is the
      // server's sum exactly (avatar.py, _at), or the page would draw what the server did not measure.
      let dot = V[p] * V[q] + V[p + 1] * V[q + 1] + V[p + 2] * V[q + 2] + V[p + 3] * V[q + 3];
      const sign = dot < 0 ? -1 : 1; dot = Math.abs(dot);
      let wa = 1 - f, wb = f;
      if (dot < 0.9995) { const angle = Math.acos(dot), s = Math.sin(angle); wa = Math.sin((1 - f) * angle) / s; wb = Math.sin(f * angle) / s; }
      const x = V[p] * wa + V[q] * wb * sign, y = V[p + 1] * wa + V[q + 1] * wb * sign, z = V[p + 2] * wa + V[q + 2] * wb * sign, w = V[p + 3] * wa + V[q + 3] * wb * sign;
      const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
      into[o] = x / l; into[o + 1] = y / l; into[o + 2] = z / l; into[o + 3] = w / l;
    }
  }

  // Every node's place, turn and size, written to `a`: movement `now` at time `tNow`, part of the way (`mix`, 1 is all of it) back
  // toward movement `was` at `tWas`. A name the figure has not got is taken as standing as the file has it at rest. For `was`,
  // WWWAD_AVATAR_HELD means how the figure stood when hold() was last asked.
  function blend(now, tNow, was, tWas, mix) {
    a.set(F.rest); sample(now, tNow, a);
    if (was && mix > 0) {
      if (was === WWWAD_AVATAR_HELD) b.set(held); else { b.set(F.rest); sample(was, tWas, b); }
      for (let i = 0; i < N * 10; i += 10) {
        for (let c = 0; c < 3; c++) { a[i + c] += (b[i + c] - a[i + c]) * mix; a[i + 7 + c] += (b[i + 7 + c] - a[i + 7 + c]) * mix; }
        const sign = a[i + 3] * b[i + 3] + a[i + 4] * b[i + 4] + a[i + 5] * b[i + 5] + a[i + 6] * b[i + 6] < 0 ? -1 : 1;
        const x = a[i + 3] + (b[i + 3] * sign - a[i + 3]) * mix, y = a[i + 4] + (b[i + 4] * sign - a[i + 4]) * mix, z = a[i + 5] + (b[i + 5] * sign - a[i + 5]) * mix, w = a[i + 6] + (b[i + 6] * sign - a[i + 6]) * mix;
        const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
        a[i + 3] = x / l; a[i + 4] = y / l; a[i + 5] = z / l; a[i + 6] = w / l;
      }
    }
  }
  // Keeps how the figure stands with these movements at these times, to be moved on from. For a change of movement that comes
  // while the last change is still under way: there are then three movements to pass between and only two can be mixed, so the
  // figure goes on from how it stood at that moment. Without this it would leap.
  function hold(now, tNow, was, tWas, mix) { blend(now, tNow, was, tWas, mix); held.set(a); }

  // The points, for movements mixed as blend() has it, with 'always' at `tAlways` over them. Returns the points, or null if
  // they came to numbers that could not be drawn. `tip` is how far the head is tipped up, in radians, for a figure that has
  // one (F.head): left out, or 0, the head is as the movements have it.
  function pose(now, tNow, was, tWas, mix, tAlways, tip) {
    blend(now, tNow, was, tWas, mix);
    sample('always', tAlways, a);
    // Where each node is: its own place, turn and size made a matrix (three rows of four), after its parent's.
    for (let i = 0; i < N; i++) {
      const o = i * 10, x = a[o + 3], y = a[o + 4], z = a[o + 5], w = a[o + 6], sx = a[o + 7], sy = a[o + 8], sz = a[o + 9];
      const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
      const m = parents[i] < 0 ? world : local, d = parents[i] < 0 ? i * 12 : 0;
      m[d] = (1 - 2 * (yy + zz)) * sx; m[d + 1] = 2 * (xy - wz) * sy; m[d + 2] = 2 * (xz + wy) * sz; m[d + 3] = a[o];
      m[d + 4] = 2 * (xy + wz) * sx; m[d + 5] = (1 - 2 * (xx + zz)) * sy; m[d + 6] = 2 * (yz - wx) * sz; m[d + 7] = a[o + 1];
      m[d + 8] = 2 * (xz - wy) * sx; m[d + 9] = 2 * (yz + wx) * sy; m[d + 10] = (1 - 2 * (xx + yy)) * sz; m[d + 11] = a[o + 2];
      if (parents[i] >= 0) then(world, parents[i] * 12, local, 0, world, i * 12);
      // The head, tipped: a turn about the line from the figure's left to its right, through the head's own joint, made after
      // the movements have had their say. The figure faces +z, so tipping up carries what is ahead of the joint upward. Only
      // the turn is changed and not the place (the fourth number of each row), so the joint stays where it was; and every
      // node below the head comes after it here, and so goes with it.
      if (tip && i === F.head) {
        const d = i * 12, c = Math.cos(tip), s = Math.sin(tip);
        for (let k = 0; k < 3; k++) { const y = world[d + 4 + k], z = world[d + 8 + k]; world[d + 4 + k] = y * c + z * s; world[d + 8 + k] = z * c - y * s; }
      }
    }
    // A bone's matrix: its node's, after the one that takes a point to that node's own space; and the whole brought to scale.
    let sum = 0;
    for (let i = 0; i < B; i++) {
      const node = F.boneNodes[i], o = i * 12;
      if (node < 0) for (let c = 0; c < 12; c++) bone[o + c] = F.boneMatrices[o + c];
      else then(world, node * 12, F.boneMatrices, o, bone, o);
      for (let c = 0; c < 12; c++) { bone[o + c] *= scale; sum += Math.abs(bone[o + c]); }
    }
    if (!(sum <= far * 12 * (B || 1))) return null;        // also when it is not a number at all
    const at = F.at, held = F.held, shares = F.shares;
    for (let i = 0; i < P; i++) {
      const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2];
      if (alone[i]) {
        const m = held[i * 4] * 12;
        out[i * 3] = bone[m] * x + bone[m + 1] * y + bone[m + 2] * z + bone[m + 3];
        out[i * 3 + 1] = bone[m + 4] * x + bone[m + 5] * y + bone[m + 6] * z + bone[m + 7];
        out[i * 3 + 2] = bone[m + 8] * x + bone[m + 9] * y + bone[m + 10] * z + bone[m + 11];
        continue;
      }
      let px = 0, py = 0, pz = 0;
      for (let c = 0; c < 4; c++) {
        const share = shares[i * 4 + c]; if (!share) continue;
        const m = held[i * 4 + c] * 12;
        px += share * (bone[m] * x + bone[m + 1] * y + bone[m + 2] * z + bone[m + 3]);
        py += share * (bone[m + 4] * x + bone[m + 5] * y + bone[m + 6] * z + bone[m + 7]);
        pz += share * (bone[m + 8] * x + bone[m + 9] * y + bone[m + 10] * z + bone[m + 11]);
      }
      out[i * 3] = px; out[i * 3 + 1] = py; out[i * 3 + 2] = pz;
    }
    return out;
  }
  // The matrix that does `q` to a point and then `p`, written to `into` (which may be neither of them).
  function then(p, po, q, qo, into, o) {
    for (let r = 0; r < 12; r += 4) {
      const x = p[po + r], y = p[po + r + 1], z = p[po + r + 2];
      into[o + r] = x * q[qo] + y * q[qo + 4] + z * q[qo + 8];
      into[o + r + 1] = x * q[qo + 1] + y * q[qo + 5] + z * q[qo + 9];
      into[o + r + 2] = x * q[qo + 2] + y * q[qo + 6] + z * q[qo + 10];
      into[o + r + 3] = x * q[qo + 3] + y * q[qo + 7] + z * q[qo + 11] + p[po + r + 3];
    }
  }
  return { pose, hold };
}

// One person's wearing of a figure: which movement they are in, and how far through it.
function wwwadAvatarBody(figure, options) {
  const o = options || {}, paces = Object.assign({}, WWWAD_PACES, o.paces), rates = o.rates || WWWAD_PACE_RATE, has = (name) => !!figure.movements[name];
  const poser = wwwadAvatarPoser(figure, figure.scale);
  // What each movement of this figure suits: what the file says, or the site's own pace for one that does not say, which is
  // then played as made.
  const suits = (names) => { const list = {}; for (const name of names) if (has(name)) list[name] = figure.movements[name].speed || paces[name]; return list; };
  const onFoot = suits(['walk', 'run']), inWater = has('swim') ? suits(['swim']) : onFoot;       // with no swim of its own it moves in water as it does on land
  let was = null, tNow = 0, tWas = 0, rateWas = 1, mix = 0, tAlways = 0;
  const body = {
    figure, movement: 'stand', rate: 1,
    look: 0,                                               // how far up from level the wearer is looking, in radians: set it before a step
    turned: null,                                          // a turn of the whole figure, for the one in the You panel's frame: see the top of this file
    step(speed, dt, swimming) {
      const passed = dt > 0 ? Math.min(dt, 1) : 0;          // time does not run backward, and a page that was away does not leap
      const want = wwwadPace(speed, swimming ? inWater : onFoot, rates);
      if (want.movement !== 'stand' && figure.movements[want.movement].speed === null) want.rate = 1;
      if (want.movement !== body.movement) {
        if (mix > 0) { poser.hold(body.movement, tNow, was, tWas, mix); was = WWWAD_AVATAR_HELD; }       // a change in the middle of a change
        else { was = body.movement; tWas = tNow; rateWas = body.rate; }
        body.movement = want.movement; tNow = 0; mix = 1;
      }
      body.rate = want.rate;
      mix = Math.max(0, mix - passed / WWWAD_AVATAR_FADE);
      tNow += passed * body.rate; tWas += passed * rateWas; tAlways += passed;
      const tip = Math.max(-WWWAD_AVATAR_NECK, Math.min(WWWAD_AVATAR_NECK, body.look || 0));       // as far as a neck goes; and nothing that is not a number
      const at = poser.pose(body.movement, tNow, mix > 0 ? was : null, tWas, mix, tAlways, tip);
      // The whole figure turned, if that was asked and what was given is nine numbers and a height.
      const T = body.turned, m = T && T.by;
      if (at && m && m.length === 9 && Number.isFinite(T.about) && Number.isFinite(m[0] + m[1] + m[2] + m[3] + m[4] + m[5] + m[6] + m[7] + m[8])) {
        const up = T.about;
        for (let i = 0; i < at.length; i += 3) {
          const x = at[i], y = at[i + 1] - up, z = at[i + 2];
          at[i] = m[0] * x + m[1] * y + m[2] * z; at[i + 1] = m[3] * x + m[4] * y + m[5] * z + up; at[i + 2] = m[6] * x + m[7] * y + m[8] * z;
        }
      }
      return at;
    }
  };
  return body;
}

// A corner of its own for every triangle: the colours once, and the points copied out each frame.
function wwwadAvatarCorners(figure) {
  const T = figure.triangles, colours = new Float32Array(T.length * 3);
  let t = 0;
  for (const part of figure.parts) for (let i = 0; i < part.triangles * 3; i++, t++) colours.set(part.rgb, t * 3);
  return { count: T.length, colours,
    lay(at, into) { for (let i = 0, o = 0; i < T.length; i++, o += 3) { const s = T[i] * 3; into[o] = at[s]; into[o + 1] = at[s + 1]; into[o + 2] = at[s + 2]; } return into; } };
}

// How big a figure is over every movement, measured as the server measures it (avatar.py, _measure): at sixteen moments of each
// movement and eight of 'always' for each, about the upright line it stands on. In metres, before any scaling, with how high it
// stands when not moving about. Returns null if it could not be worked out.
function wwwadAvatarMeasure(figure) {
  const poser = wwwadAvatarPoser(figure, 1), always = figure.movements.always, turns = always && always.seconds > 0 ? WWWAD_AVATAR_ALWAYS_MOMENTS : 1;
  const doing = WWWAD_AVATAR_MOVEMENTS.filter((name) => name !== 'always' && figure.movements[name]);
  if (!doing.includes('stand')) doing.push(null);
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  let top = -Infinity;
  for (const name of doing) {
    const m = name ? figure.movements[name] : null, steps = m && m.seconds > 0 ? WWWAD_AVATAR_MOMENTS : 1;
    for (let i = 0; i < steps; i++) for (let j = 0; j < turns; j++) {
      const at = poser.pose(name, m ? m.seconds * i / steps : 0, null, 0, 0, always ? always.seconds * (j + i / steps) / turns : 0);
      if (!at) return null;
      for (let p = 0; p < at.length; p++) { const axis = p % 3; if (at[p] < low[axis]) low[axis] = at[p]; if (at[p] > high[axis]) high[axis] = at[p]; if (axis === 1 && (name === 'stand' || name === null) && at[p] > top) top = at[p]; }
    }
  }
  if (!(high[0] >= low[0])) return null;                   // a figure with no points
  return { wide: 2 * Math.max(Math.abs(low[0]), Math.abs(high[0])), tall: high[1] - Math.min(0, low[1]), long: 2 * Math.max(Math.abs(low[2]), Math.abs(high[2])), top };
}

if (typeof module === 'object' && module.exports) module.exports = { wwwadAvatarRead, wwwadAvatarBody, wwwadAvatarCorners, wwwadAvatarMeasure, wwwadAvatarPoser, wwwadPace, WWWAD_AVATAR_LIMITS, WWWAD_AVATAR_NECK };
