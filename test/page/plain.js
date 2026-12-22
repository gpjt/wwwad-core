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
// ===========================================================================

const TEST = window.__PLAIN_TEST__ || {};                  // { portal: ':8770/' } points the portal at another site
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

function paint() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  g.clearRect(0, 0, w, h);
  if (picture === 'here') g.drawImage(compass, sx(HALF - 5), sy(0, -HALF + 1), 4 * scale, 4 * scale);
  g.strokeStyle = 'rgba(244, 244, 244, 0.08)'; g.lineWidth = 1;
  for (let i = -HALF; i <= HALF; i += 5) { g.beginPath(); g.moveTo(sx(i), sy(0, -HALF)); g.lineTo(sx(i), sy(0, HALF)); g.moveTo(sx(-HALF), sy(0, i)); g.lineTo(sx(HALF), sy(0, i)); g.stroke(); }
  g.strokeStyle = 'rgba(244, 244, 244, 0.35)'; g.strokeRect(sx(-HALF), sy(0, -HALF), 2 * HALF * scale, 2 * HALF * scale);
  g.fillStyle = 'rgba(244, 244, 244, 0.5)'; g.font = '12px system-ui, sans-serif'; g.textAlign = 'center';
  for (const [name, x, , z] of PLACES) { g.fillRect(sx(x) - 3, sy(0, z) - 1, 6, 2); g.fillRect(sx(x) - 1, sy(0, z) - 3, 2, 6); g.fillText(name, sx(x), sy(0, z) + 18); }
  g.beginPath(); g.arc(sx(PORTAL.x), sy(0, PORTAL.z), PORTAL.inside * scale, 0, Math.PI * 2); g.strokeStyle = '#ffb347'; g.lineWidth = 3; g.stroke();
  for (const v of others) disc(v.x, v.y, v.z, v.yaw, v.colour, false);      // v.colour has been through wwwadCleanColour, and a canvas takes it as a colour and nothing else
  disc(me.x, me.y, me.z, me.yaw, '#f4f4f4', true);
}

// --- other people, signing in, joining in and chat: all from the shared code ---------------------------------------------
const net = wwwadVisitors({
  url: wwwadServerUrl(), camera, view: canvas,
  me: () => [me.x, me.y, me.z, me.yaw],
  draw: (list) => { others = list; return list.length; },
  headHeight: 0.8,
  labels: $('labels'), who: $('who'), nameBox: $('name'), swatchRow: $('swatches'), chat: $('chat'),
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
// A test may set `window.__plainTrial` before the page starts (voice.test.cjs): `tune` and `mix`, as a site would give them, and
// `background: true` for a stand-in for a site's own sound, which makes none and only remembers what it was last told.
const trial = window.__plainTrial || {};
let sound = null, told = null;
const voice = net.client ? wwwadVoice({
  client: net.client,
  me: () => [me.x, me.y, me.z],
  where: (id) => { const v = net.visitors.get(id); return v ? [v.x, v.y, v.z] : null; },
  right: () => [Math.cos(me.yaw), 0, -Math.sin(me.yaw)],
  tune: trial.tune,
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
window.__plain = { me, net, ways, keys, goTo, PLACES, PORTAL, voice, sound, told: () => told, picture: () => [picture, compass.naturalWidth, compass.src], others: () => others.map((v) => ({ id: v.id, name: v.name, colour: v.colour, at: [v.x, v.y, v.z], yaw: v.yaw })) };
window.__ready = true;
