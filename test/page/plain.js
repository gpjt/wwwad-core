// ===========================================================================
// The Plain: the least a site can be. A flat square seen from above, drawn on
// a 2D canvas, with visitors as discs. It exists so that the chat box, the
// visitors code, the portal links and voice can be tested here, in a browser,
// with no 3D scene and no three.js (test/page.test.cjs, test/voice.test.cjs). It is also the shortest
// example of how a site uses them: everything a site must supply is in this
// file. `npm run plain` serves it.
//
// Move with the arrow keys or W A S D, or click or tap where to go. The ring
// in the south-west is a portal. By default it leads back to this page's own
// "Far side"; a test points it at a second server. The compass in the
// north-east is a picture: the Plain's one static file.
//
// With ?between in the address (or when a test asks) the Plain also has a wall
// and a patch with no air, to show how a site says what lies between two
// people who hear each other: "What lies between two people", below.
// ===========================================================================

const TEST = window.__PLAIN_TEST__ || {};                  // { portal: ':8770/' } points the portal at another site; { privacy: 'https://…' } gives the Plain a privacy page
const trial = window.__plainTrial || {};                   // what a test of voice asks of the page: see "voice, and the buttons for it", below
const $ = (id) => document.getElementById(id);
const HALF = 20, SPEED = 4;                                // the place is 40 m square (place.json's bounds); the visitor moves at 4 m/s, under the place's max_speed
const PLACES = [['Middle', 0, 0, 0, 0], ['Far side', 12, 0, -8, 90]];      // name, x, y, z, heading in degrees: the same spots as place.json's arrivals
const PORTAL = { key: 'door', label: 'the other side', href: TEST.portal || location.pathname, arrive: 'Far side', x: -12, z: 8, near: 4, inside: 1 };

const me = { x: 0, y: 0, z: 0, yaw: 0, tx: null, tz: null };      // where the visitor is, and where a click has sent them
const keys = new Set();
let others = [];                                           // the list the visitors code last asked to have drawn

// --- the view: a map, north (−Z) up. Height lifts a thing up the screen a little, so that a name sits over its disc. -----
const canvas = $('view'), g = canvas.getContext('2d');
let scale = 10;                                            // CSS pixels to a metre
// The visitors code wants a camera to place names by. It needs these four things and not three.js: this one looks straight down.
const camera = {
  position: { x: 0, y: 0, z: 0 },
  matrixWorldInverse: { elements: [1, 0, 0, 0,  0, 1, 0, 0,  0, -1, 0, 0,  0, 0, -1, 1] },       // a column at a time: across is x, up the screen is y − z, and everything is one metre "in front"
  projectionMatrix: { elements: [1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 0, 0,  0, 0, 0, 1] },           // no perspective; resize() sets the two scales
  updateMatrixWorld() {},
};
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  scale = Math.min(w, h) / (2 * HALF + 6);
  camera.projectionMatrix.elements[0] = 2 * scale / w; camera.projectionMatrix.elements[5] = 2 * scale / h;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const sx = (x) => canvas.clientWidth / 2 + x * scale, sy = (y, z) => canvas.clientHeight / 2 + (z - y) * scale;

function disc(x, y, z, yaw, colour, ring) {
  const r = 0.45 * scale;
  g.beginPath(); g.arc(sx(x), sy(y, z), r, 0, Math.PI * 2);
  if (ring) { g.strokeStyle = colour; g.lineWidth = 2; g.stroke(); } else { g.fillStyle = colour; g.fill(); }
  g.beginPath(); g.moveTo(sx(x), sy(y, z)); g.lineTo(sx(x) - Math.sin(yaw) * r * 1.7, sy(y, z) - Math.cos(yaw) * r * 1.7);      // a line the way they face: yaw 0 looks along −Z
  g.strokeStyle = ring ? colour : '#14161a'; g.lineWidth = 2; g.stroke();
}
// A picture kept beside the page, not in it. place.json lists the folder under the name "pictures", and the build wrote that
// name's address into this page, so here the file is asked for by name (docs/STATIC.md). It arrives when it arrives: the Plain is
// drawn without it until then, and for good if it never comes.
const compass = new Image(); let picture = 'asked for';
compass.onload = () => { picture = 'here'; }; compass.onerror = () => { picture = 'missing'; };
compass.src = wwwadStatic('pictures', 'compass.svg');

// --- what lies between two people ----------------------------------------------------------------------------------------
// The voice code plays each voice by distance and by side, and knows nothing of what is in the way. A site that does know
// gives it a function, `between`, which is asked about each voice fifty times a second or more and answers with a few numbers
// (wwwad-voice.js has them; docs/VOICE.md, "What lies between two people", is the guide). The Plain's are these:
//   - a wall running north to south, with a door in it that is the whole wall: shut, a voice through it is quieter and
//     duller; open, it is as if there were no wall;
//   - a patch in the south-east with no air. Two people in it hear each other by radio: as loud at twelve metres as at one,
//     in the middle of the head, with no echo, in a narrow band. Someone in it and someone out of it hear nothing of each
//     other at all.
// This changes what a page plays and nothing else. The server still sends the voice, so none of it keeps anything private.
const WALLED = !!trial.between || /[?&]between\b/.test(location.search);
const WALL = { x: 3, z0: -10, z1: 2, open: false, through: { gain: 0.3, lowpassHz: 800 } };
const RADIO = { x0: 8, x1: 20, z0: 6, z1: 20, on: { level: 0.6, stereo: 0, reverb: 0, highpassHz: 300, lowpassHz: 3400 } };
const onRadio = (p) => p[0] >= RADIO.x0 && p[0] <= RADIO.x1 && p[2] >= RADIO.z0 && p[2] <= RADIO.z1;
function throughWall(a, b) {                                // does the straight line from a to b cross the wall?
  if ((a[0] - WALL.x) * (b[0] - WALL.x) >= 0) return false; // both on one side of it
  const z = a[2] + (b[2] - a[2]) * (WALL.x - a[0]) / (b[0] - a[0]);
  return z >= WALL.z0 && z <= WALL.z1;
}
const lies = { asked: 0, forced: undefined };              // for a test: how often the voice code has asked, and an answer to give whatever the geometry
function between({ me, them }) {                           // where the listener is and where the speaker is, as this page gave them to the voice code
  lies.asked++;
  if (lies.forced !== undefined) { if (lies.forced === 'throw') throw new Error('made to fail'); return lies.forced; }
  if (onRadio(me) !== onRadio(them)) return { gain: 0 };   // one has air round them and the other has none: nothing passes
  if (onRadio(me)) return RADIO.on;
  if (!WALL.open && throughWall(me, them)) return WALL.through;
  return null;                                             // nothing in the way: the voice is played as it always was
}

function paint() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  g.clearRect(0, 0, w, h);
  if (WALLED) {
    g.fillStyle = 'rgba(120, 160, 255, 0.10)'; g.fillRect(sx(RADIO.x0), sy(0, RADIO.z0), (RADIO.x1 - RADIO.x0) * scale, (RADIO.z1 - RADIO.z0) * scale);
    g.fillStyle = 'rgba(244, 244, 244, 0.5)'; g.font = '12px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('No air: radio', sx((RADIO.x0 + RADIO.x1) / 2), sy(0, RADIO.z1) - 8);
    g.beginPath(); g.moveTo(sx(WALL.x), sy(0, WALL.z0)); g.lineTo(sx(WALL.x), sy(0, WALL.z1));
    g.strokeStyle = '#f4f4f4'; g.lineWidth = 4; g.setLineDash(WALL.open ? [4, 8] : []); g.stroke(); g.setLineDash([]);
  }
  if (picture === 'here') g.drawImage(compass, sx(HALF - 5), sy(0, -HALF + 1), 4 * scale, 4 * scale);
  g.strokeStyle = 'rgba(244, 244, 244, 0.08)'; g.lineWidth = 1;
  for (let i = -HALF; i <= HALF; i += 5) { g.beginPath(); g.moveTo(sx(i), sy(0, -HALF)); g.lineTo(sx(i), sy(0, HALF)); g.moveTo(sx(-HALF), sy(0, i)); g.lineTo(sx(HALF), sy(0, i)); g.stroke(); }
  g.strokeStyle = 'rgba(244, 244, 244, 0.35)'; g.strokeRect(sx(-HALF), sy(0, -HALF), 2 * HALF * scale, 2 * HALF * scale);
  g.fillStyle = 'rgba(244, 244, 244, 0.5)'; g.font = '12px system-ui, sans-serif'; g.textAlign = 'center';
  for (const [name, x, , z] of PLACES) { g.fillRect(sx(x) - 3, sy(0, z) - 1, 6, 2); g.fillRect(sx(x) - 1, sy(0, z) - 3, 2, 6); g.fillText(name, sx(x), sy(0, z) + 18); }
  g.beginPath(); g.arc(sx(PORTAL.x), sy(0, PORTAL.z), PORTAL.inside * scale, 0, Math.PI * 2); g.strokeStyle = '#ffb347'; g.lineWidth = 3; g.stroke();
  for (const v of others) {
    if (!v.worn) { disc(v.x, v.y, v.z, v.yaw, v.colour, false); continue; }      // v.colour has been through wwwadCleanColour, and a canvas takes it as a colour and nothing else
    // A figure of their own, seen from above like everything here: its triangles, each in its part's colour, turned the way
    // they face. The figure faces +Z and yaw 0 looks along −Z, hence the half turn. A site in 3D hands the same numbers to a mesh.
    const figure = v.avatar.figure, at = v.worn, c = Math.cos(v.yaw + Math.PI), s = Math.sin(v.yaw + Math.PI);
    const px = (i) => sx(v.x + at[i * 3] * c + at[i * 3 + 2] * s), py = (i) => sy(v.y + at[i * 3 + 1], v.z - at[i * 3] * s + at[i * 3 + 2] * c);
    let t = 0;
    for (const part of figure.parts) {
      g.fillStyle = part.colour; g.beginPath();              // "#rrggbb" and nothing else: wwwadAvatarRead made it from numbers
      for (const end = t + part.triangles; t < end; t++) { const a = figure.triangles[t * 3], b = figure.triangles[t * 3 + 1], d = figure.triangles[t * 3 + 2]; g.moveTo(px(a), py(a)); g.lineTo(px(b), py(b)); g.lineTo(px(d), py(d)); g.closePath(); }
      g.fill();
    }
  }
  disc(me.x, me.y, me.z, me.yaw, '#f4f4f4', true);
}

// --- other people, signing in, joining in and chat: all from the shared code ---------------------------------------------
// What `worn` has said: wornTold has each figure it named that was not the one before (null to begin with), as the test
// reads it, and drawnTold how the Plain's own figure is drawn for the visitor, from every call.
const wornTold = [], drawnTold = []; let wornLast = null;
const net = wwwadVisitors({
  url: wwwadServerUrl(), camera, view: canvas,
  me: () => [me.x, me.y, me.z, me.yaw],
  // The list of who to draw, and the seconds since the last frame. Someone wearing a figure of their own (v.avatar: a draft,
  // docs/AVATARS.md) has it moved on here, at the speed they are going; if it cannot be worked out they are drawn as anyone.
  draw: (list, dt) => { others = list; for (const v of list) v.worn = v.avatar ? v.avatar.step(v.speed, dt) : null; return list.length; },
  headHeight: 0.8,
  // Seeing yourself: while the You panel is open the list has the visitor's own figure in it too, marked v.self, and it is
  // drawn above like anyone. The shared code can work out where to stand it from a camera that sees in perspective; this
  // map has none, so the Plain says where: the spot on the map that is under the middle of the square it is given.
  self: !TEST.noSelf,
  // What the visitor themselves is seen as: a site that walks puts their view at the figure's eyes. The Plain is a map seen
  // from above and has no such view, so it only keeps what it was told, for the test.
  worn: (figure, drawn) => {
    if (figure !== wornLast) wornTold.push(figure && { eyes: figure.eyes, marked: figure.marked, fore: figure.fore, aft: figure.aft, top: figure.top });
    wornLast = figure; drawnTold.push({ ...drawn, figure: !!figure });
  },
  dress: TEST.oneSize ? (v) => { v.s = v.tall = 1; } : undefined,       // a site that draws everyone the same size
  selfAt: (box) => [(box.left + box.size / 2 - canvas.clientWidth / 2) / scale, 0, (box.top + box.size / 2 - canvas.clientHeight / 2) / scale],
  labels: $('labels'), who: $('who'), nameBox: $('name'), swatchRow: $('swatches'), chat: $('chat'),
  privacy: TEST.privacy,                                   // the address of a privacy page, where a test gives one
  chatOptions: { onOpen() { keys.clear(); }, onClose(byUser) { if (byUser) canvas.focus({ preventScroll: true }); } },      // typing is not walking
});

// --- the portal ----------------------------------------------------------------------------------------------------------
const fade = $('fade');
const ways = wwwadPortals({
  sign: $('door'),
  identity: () => net.identity(),
  onLeave() { fade.classList.add('on'); net.leave(); },
  onReturn() { fade.classList.remove('on'); me.x = PORTAL.x + 3; me.tx = null; keys.clear(); net.enter(); },       // back by the Back button: stand outside the ring
});
addEventListener('hashchange', () => location.reload());   // the portal's default target is this same page, which a browser would not load again by itself

// --- moving --------------------------------------------------------------------------------------------------------------
function goTo(i) { const p = PLACES[i]; me.x = p[1]; me.y = p[2]; me.z = p[3]; me.yaw = p[4] * Math.PI / 180; me.tx = null; }
function step(dt) {
  let dx = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0);
  let dz = (keys.has('ArrowDown') || keys.has('s') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') ? 1 : 0);
  if (dx || dz) me.tx = null;
  else if (me.tx !== null) { dx = me.tx - me.x; dz = me.tz - me.z; if (Math.hypot(dx, dz) < SPEED * dt) { me.x = me.tx; me.z = me.tz; me.tx = null; dx = dz = 0; } }
  const d = Math.hypot(dx, dz);
  if (d > 0) {
    me.x = Math.max(-HALF, Math.min(HALF, me.x + dx / d * SPEED * dt)); me.z = Math.max(-HALF, Math.min(HALF, me.z + dz / d * SPEED * dt));
    me.yaw = Math.atan2(-dx, -dz);
  }
  const far = Math.hypot(me.x - PORTAL.x, me.z - PORTAL.z);
  ways.frame(far < PORTAL.near ? PORTAL : null, far < PORTAL.inside ? PORTAL : null);
}
addEventListener('keydown', (e) => {
  if (e.target !== canvas && e.target !== document.body) return;
  if (e.key === 'Enter' && net.chat) { e.preventDefault(); net.chat.open(); return; }
  keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
});
addEventListener('keyup', (e) => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
for (const type of ['blur', 'pagehide', 'pageshow']) addEventListener(type, () => keys.clear());      // a key held as the page is left would otherwise still be held when Back brings it back
canvas.addEventListener('pointerdown', (e) => {
  canvas.focus({ preventScroll: true });
  me.tx = Math.max(-HALF, Math.min(HALF, (e.clientX - canvas.clientWidth / 2) / scale)); me.tz = Math.max(-HALF, Math.min(HALF, (e.clientY - canvas.clientHeight / 2) / scale));
});
PLACES.forEach((p, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = p[0]; b.addEventListener('click', () => { goTo(i); canvas.focus({ preventScroll: true }); }); $('places').appendChild(b); });

// --- start-up ------------------------------------------------------------------------------------------------------------
addEventListener('resize', resize); resize();
net.bind();

// --- voice, and the buttons for it: both from the shared code ------------------------------------------------------------
// With no server there is no voice, and then the sound controls show nothing: the Plain makes no sound of its own. A site
// that does passes `background` to wwwadSound. The visitor's right-hand side is worked out from the way they face (yaw 0
// looks along −Z, so their right is +X); a site with a 3D camera takes the camera's.
// A test may set `window.__plainTrial` before the page starts (voice.test.cjs): `tune` and `mix`, as a site would give them,
// `background: true` for a stand-in for a site's own sound, which makes none and only remembers what it was last told, and
// `between: true` for the wall and the radio (between.test.cjs).
let sound = null, told = null;
const voice = net.client ? wwwadVoice({
  client: net.client,
  me: () => [me.x, me.y, me.z],
  where: (id) => { const v = net.visitors.get(id); return v ? [v.x, v.y, v.z] : null; },
  right: () => [Math.cos(me.yaw), 0, -Math.sin(me.yaw)],
  tune: trial.tune,
  between: WALLED ? between : undefined,                    // what lies between two people, for a site that knows: above
  changed: (what) => { if (sound) sound.voiceChanged(what); }, notice: (text) => { if (sound) sound.note(text); },
}) : null;
sound = wwwadSound({ buttons: $('sound'), box: $('soundBox'), voice, mix: trial.mix, background: trial.background ? (play, level) => { told = { play, level }; } : undefined, wake: () => { if (voice) voice.wake(); }, refocus: () => canvas.focus({ preventScroll: true }) });

const arrival = wwwadArrival();                            // what the link that brought them says: where to appear, and who they were at the last site
net.arrive(arrival);
goTo(Math.max(0, PLACES.findIndex((p) => wwwadSlug(p[0]) === arrival.arrive)));       // an unknown place, or none, means the first
if (net.returning) { [me.x, me.y, me.z, me.yaw] = net.returning; }                    // back from signing in: where they stood
net.enter();                                               // does nothing unless they came as a denizen; otherwise they watch until they join in

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  if (!ways.leaving) step(dt);
  net.frame(dt);
  paint();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For the tests, and for poking at from the console.
window.__plain = { me, net, wornTold, drawnTold, ways, keys, goTo, PLACES, PORTAL, WALL, RADIO, lies, voice, sound, told: () => told, picture: () => [picture, compass.naturalWidth, compass.src], self: () => { const v = others.find((one) => one.self); return v ? { id: v.id, name: v.name, colour: v.colour, at: [v.x, v.y, v.z], yaw: v.yaw, speed: v.speed, s: v.s, tall: v.tall, wears: v.wears, worn: !!v.worn, movement: v.avatar ? v.avatar.movement : null } : null; }, others: () => others.filter((v) => !v.self).map((v) => ({ id: v.id, name: v.name, colour: v.colour, at: [v.x, v.y, v.z], yaw: v.yaw, wears: !!v.worn })) };
window.__ready = true;
