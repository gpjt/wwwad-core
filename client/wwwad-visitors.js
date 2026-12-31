// ===========================================================================
// World-wide WAD visitors: everything about the other people in a place except
// how they look. It connects to the site's server (wwwad.js), keeps the list
// of who is here, eases each of them toward where they were last seen, puts a
// name and what they last said over each head, and runs the shared chat box
// (wwwad-chat.js).
//
// A visitor starts as a watcher: they see figures move, each called "Denizen
// 21" or the like, and that things are being said but not what. To become a
// denizen, seen by the others and able to hear and speak, they sign in to the
// site and then choose a name and a colour. The button beside the chat does
// whichever comes next: "Sign in with Google" sends the browser to the site's
// server (and so to Google, and back to this page, where they are put where
// they stood); "Join in" opens the panel that asks for a name and a colour.
// After a sign-in the panel opens by itself. Someone who has joined in here
// before, and is still signed in, becomes a denizen as soon as the page
// connects, under the name and colour the browser remembers. A denizen has a
// "You" button beside Chat, which opens the panel again to change either, or
// to sign out and go back to watching. Where the site has a page that says
// what it does with a visitor's data, a "Privacy" link to it ends that row of
// buttons, for a watcher and for someone who has joined in alike: before
// anything about them has reached the server, and after, in the same place.
//
// The site draws the people. Each frame it is handed the list and draws a
// figure of its own for each: that is all it has to supply, with where the
// visitor themselves is.
//
// Nothing here assumes that people walk. A position is whatever point of a
// visitor the site sends: the feet of someone on foot, the middle of someone
// who swims. People are eased toward where they were last seen in all three
// directions, and each carries how fast they are going along the ground and
// how fast they are rising, for a site that wants to tilt a figure or beat
// its tail. `bob` is there for sites whose figures step.
//
//   const net = wwwadVisitors({
//     url: wwwadServerUrl(),                // ws(s)://.../ws, or null to be here alone
//     camera, view: canvas,                 // a three.js camera (see below), and the element the scene is drawn in
//     me: () => [x, y, z, yawRadians, pitchRadians],   // where the visitor is, and the way they face; the pitch (up from level) may be left out
//     draw: (list, dt) => howManyWereDrawn, // draw these people; called with [] when there is no one. dt is the seconds since the last frame
//     headHeight: 2.36,                     // metres from a figure's position up to where its name goes, for a figure of scale 1
//     dress(v, n) { v.coat = ... },         // optional: add what your figure needs to a new visitor; n is a number that is theirs for as long as they stay (see "Who is who" below)
//     figures: { paces: { walk: 2.7, run: 5.6, swim: 2.7 } },   // optional: passed to wwwadAvatarBody for each figure of a visitor's own (wwwad-avatar.js)
//     self: true,                           // optional: while the You panel is open (or the box for joining in, which is the same panel), draw is also handed the visitor's own figure, marked v.self (see "Seeing yourself" below)
//     selfAt(box) { return [x, y, z]; },    // optional, with self: where that figure stands, for a page whose camera is not a three.js perspective camera
//     worn(figure, drawn) { ... },          // optional: the visitor has come in wearing this figure of their own, or (null) the site's own, drawn so: see "Seeing from its eyes" below
//     labels, who, nameBox, swatchRow, chat,                    // elements of the page: see "The page" below
//     joinLabel: 'Join in', signInLabel: 'Sign in with Google',    // optional: the words on the button
//     privacy: 'https://example.org/privacy.html',              // optional: the address of the site's privacy page, for a "Privacy" link at the end of the row of buttons. Left out, there is no link
//     signInPath: '/auth/google/login', signOutPath: '/auth/signout',    // optional: where on the site's server signing in starts, and signing out
//     chatOptions: { buttonClass, onOpen, onClose },            // passed to wwwadChat
//     onStatus(state) { ... },              // optional: the client's state changed
//     onJoin() { ... },                     // optional: they are about to become a denizen where they stand (step aside from anyone there)
//   });
//   net.bind();                             // fill in the name box and colours, and connect
//   net.arrive(wwwadArrival(...));          // optional: who they were at the site they walked here from; a denizen there is one here
//   net.enter(); net.leave();               // on arriving in the place and on leaving it; enter() does nothing until they have joined in
//   net.frame(dt);                          // every frame while in the place
//   net.identity()                          // { name, colour } to hand on through a portal, or {} for a watcher
//   net.returning                           // [x, y, z, yawRadians] where they stood before leaving to sign in, or null: put them back there
//   net.account, net.signIn                 // who the server says they are ({ name } or null), and whether the site has sign-in
//   net.joined, net.present, net.name, net.colour, net.chat, net.client, net.visitors (a Map), net.drawn
//   net.showPosition(true); net.positionShown   // the readout of where they stand: see "Where am I" below
//   net.figure                              // the figure of their own that the visitor has chosen here: { name, hash, triangles, file, from }, or null
//   net.self                                // the visitor's own figure as it was last handed to draw for the You panel's frame (v.self), or null while it is not shown
//   net.worn, net.drawnAs                   // the figure the others see them in, as wwwad-avatar.js reads one, or null for the site's own; and how the site's own is drawn for them, { s, tall, colour }, or null before they are in: what `worn` was last told
//
// One visitor in the list: { id, name, colour, x, y, z, yaw (radians, the way
// their camera looks), pitch (radians up from level; 0 from a site that
// does not send it), speed (metres a second along the ground), rise (metres
// a second upward; negative going down), ph (a phase that advances as they
// move, for a stride or a tail), bob (metres, as they step), s and tall (so
// that not everyone is the same size: draw the figure scaled s wide and
// s * tall high), bot (true for a program the site's owner has let in, false
// for a person), avatar (null, or the figure of their own they wear: below) }.
//
// A figure of their own (docs/AVATARS.md), in a site whose place file says
// "avatars": true and whose page has wwwad-avatar.js. When v.avatar is not
// null the visitor is wearing a figure from a file, and the site should draw
// that in place of its own:
//     const at = v.avatar.step(v.speed, dt);      // x y z for each point, or null: then draw your own figure
// with v.avatar.figure for the triangles and colours (wwwad-avatar.js has it
// in full). Put it at v.x, v.y, v.z, turned to v.yaw, and do not scale it by
// s and tall: it is already the size it is allowed. Their name goes over the
// figure's own top, not at headHeight. Everything else is done here. Who
// wears what comes from the server; the figure is fetched from it, checked,
// and put on the visitor when it has come, so v.avatar is null for the first
// moments and stays null if the figure cannot be had or read. And the
// visitor's own: the You panel has a row, where the site takes avatars, to
// choose a file or give an address, see what is worn and take it off. The
// file is sent to the server at once, which checks it; it is worn when the
// panel's Change is pressed (the client reconnects, as for a change of
// name). It is kept in this browser, for this site, and sent again by itself
// whenever the server no longer has it. The box for joining in is the same
// panel, row and all (decision 34): the server says that a site takes avatars
// as soon as a page connects, and takes a file from anyone signed in.
//
// Seeing from its eyes. Someone drawn as a cat who still sees from a
// person's height looks down on everyone, and everyone sees a cat staring at
// their knees. `worn` tells the site what its own visitor is seen as: it is
// called with the figure when they have come in wearing one of their own and
// it has been fetched and read (figure.eyes is where it sees from, and
// figure.fore and figure.aft how far it reaches ahead and behind:
// wwwad-avatar.js), and
// with null when they come in wearing none. Not while a figure is only
// chosen in the panel: it is what the others see that counts.
// The site's own figures are not all of a height either: each visitor's is
// drawn a little larger or smaller than the next one's (v.s and v.tall,
// below), and someone drawn short who sees from a tall figure's eyes has the
// same fault. So `worn` is handed a second thing, each time they come in:
// how the site's own figure is drawn for this visitor, as everyone else's
// page draws it: { s, tall, colour }, after the site's dress() has had its
// say, which is called for the visitor's own figure as for anyone's (with
// v.self true, and no v.el or v.person). It is handed whatever they wear,
// and `worn` is called again when either thing has changed: a change of
// name or colour is a new stay, and a new size. Where the view
// is put is the site's: one that walks with wwwad-walk, and whose own
// figure's eyes are 1.6 m up at scale 1, has
//     worn: (figure, drawn) => walker.setBody(figure ? { eye: figure.eyes, fore: figure.fore, aft: figure.aft } : { eye: 1.6 * drawn.s * drawn.tall }),
// and nothing here knows of walking. A site whose figures differ in some
// other way (a build for each colour) works the height out from
// drawn.colour.
//
// Seeing yourself. A site is seen through the visitor's own eyes, so they
// cannot tell how they look. With `self: true`, while the You panel is open
// (before joining in as well as after)
// the list handed to draw has one more in it: the visitor's own figure, as
// the panel now has it (the colour picked, the avatar chosen, before Change
// is pressed), standing in front of them, turning, and standing, walking and
// running by turns. It is marked v.self, has the id 'wwwad-self', and is in
// every other way as the others are, so a site's drawing draws it with no
// more code. Once they are in it is the size the others see them, and was
// handed to dress() with the n of their stay. It is not in net.visitors and nobody else is told of it. Where
// it stands is worked out from the screen and not from the place: in the
// middle of the part of the view that the panel leaves free, far enough off
// to fit, so its feet may be off the ground; a frame is drawn round it
// here, with a few words, so that it is plain what it is. The frame is an
// element with the class `wwwad-self`, and a site may dress it in its own
// style sheet, with a border as wide as it likes: the figure is fitted to
// what the border leaves. v.square is that square's four corners in the
// place (top left, top right, bottom right, bottom left; null with selfAt),
// for a site that draws something behind its figure there: the site
// template washes the scene out with a pale sheet. Nothing here knows
// where a wall is, so a wall nearer than the figure hides it unless the
// site draws v.self over everything (the site template does, for a figure
// from a file). The place is worked out from `camera`, which for this must
// be a perspective camera with a matrixWorld, as three.js's is. A page with
// another kind of view gives selfAt(box): box is { left, top, size }, a
// square of the view in CSS pixels, and it answers [x, y, z] for the
// figure's feet, or null for no figure. While it is shown, what draw
// returns, and so net.drawn, counts it.
//
// Bots: the BOT mark beside a bot's name is made here, and a site need do
// nothing. It may do more: give every bot a figure of its own, say, by looking
// at v.bot in dress() or draw(). What it should not do is look for one
// particular bot, by name, colour or position: docs/BOTS.md, "What visitors see".
//
// Who is who: an id is a visitor's for one stay. They are given a new one each
// time they join in, which coming back does, and so does changing their name
// or colour (the client reconnects to do it). The n handed to dress() is made
// from the id, so it suits what may differ from one stay to the next (how tall
// they are, when they blink) and not what should mark a person out: for that
// there is only their name and colour. A watcher is told neither. The server
// gives each person a number for a name ("Denizen 12") and a colour picked at
// random, afresh at every join, so to someone watching, a figure changes
// colour whenever its owner changes anything. To see people as they are, look
// from a browser that has joined in.
//
// The camera is used only to place the names. Nothing here loads three.js: any
// object with updateMatrixWorld(), position, matrixWorldInverse.elements and
// projectionMatrix.elements will do.
//
// The page: `labels` is an empty element for the names; it gets the class
// "wwwad-labels". `who` is a hidden element that asks for a name: it holds a
// label, `nameBox` (a text input) and `swatchRow` (an empty element that is
// filled with one button per colour). It is moved into the chat box, given the
// class "wwwad-who" and two buttons, and shown when "Join in" is pressed.
// `chat` is the chat box's container. document.body.dataset.net is "on" for a
// denizen, "watch" for a watcher, and "off" when there is no server.
//
// Where am I: a small line of numbers at the top of the page, "12.3, 0, -8.1 yaw 270": where the visitor is, as
// me() gives it, in the place's metres, and the way they face in the protocol's degrees (0 looks along -Z, positive
// turns left). It is for someone building the site, or placing a bot in it, and is off unless asked for. A denizen
// turns it on with "Show my position" in the You panel. Anyone, joined in or not, server or none, can add
// position=on to the page's address after the # (https://example.org/#position=on) and position=off to be rid of
// it; the line has Copy and Hide buttons of its own. The choice is remembered in this browser, for this site.
//
// Everything said, and every name, is untrusted: it may come from a hostile
// visitor, a hostile server, or a hostile link. All of it is cleaned
// (wwwadCleanName, wwwadCleanText) and put on the page with textContent only.
// Nothing in this file uses innerHTML, and a colour reaches a style only after
// wwwadCleanColour.
//
// Looks: the defaults are written with :where(), so any rule of your own wins.
//   --wwwad-panel        background of a name, and of the panel that asks for one
//   --wwwad-edge         border of a name whose owner has no colour
//   --wwwad-bubble       background of what someone said
//   --wwwad-bubble-text  its text
// ===========================================================================

// The mark that says a visitor is a bot, for beside its name wherever that is shown. Text in a box, not a picture or an emoji,
// so that it needs no font that a device might lack. The chat box makes the same mark beside what a bot says (wwwad-chat.js).
// Its colours: --wwwad-text behind, --wwwad-bot-text for the letters.
function wwwadBotMark() { const mark = document.createElement('span'); mark.className = 'wwwad-bot'; mark.textContent = 'BOT'; return mark; }

// An address a link may hold, or '' if what was given is not the address of a web page. It is the site's own option that
// comes here, and a slip in it must still not put anything but http or https in a link: "javascript:" is an address too.
function wwwadWebAddress(text) {
  if (typeof text !== 'string' || !text) return '';
  try { const u = new URL(text, location.href); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch (err) { return ''; }
}

const WWWAD_SWATCHES = ['#2ee6ff', '#ff2e88', '#b06bff', '#3dff8e', '#ffb02e', '#f5f0e4'];

const WWWAD_VISITORS_CSS = `
:where(.wwwad-labels) { position: fixed; inset: 0; overflow: hidden; pointer-events: none; }
:where(.wwwad-tag) { position: absolute; left: 0; top: 0; display: grid; justify-items: center; gap: 3px; white-space: nowrap; will-change: transform; transform-origin: 50% 100%; }
:where(.wwwad-tag) .wwwad-name { font-size: 12.5px; font-weight: 600; line-height: 1.5; padding: 0 8px; border-radius: 999px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); border: 1px solid var(--c, var(--wwwad-edge, rgba(244, 244, 244, 0.25))); }
:where(.wwwad-bot) { display: inline-block; margin-left: 0.5em; padding: 0 0.4em; border-radius: 4px; font-size: 0.72em; font-weight: 700; letter-spacing: 0.06em; line-height: 1.5; vertical-align: 0.08em;
  background: var(--wwwad-text, #f4f4f4); color: var(--wwwad-bot-text, #16161a); }
:where(.wwwad-tag) .wwwad-said { max-width: 15rem; white-space: normal; text-align: center; font-size: 13px; line-height: 1.35; padding: 4px 10px; border-radius: 12px; background: var(--wwwad-bubble, rgba(244, 244, 244, 0.94)); color: var(--wwwad-bubble-text, #16161a);
  overflow-wrap: anywhere; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; }
:where(.wwwad-tag) .wwwad-said:empty { display: none; }
:where(.wwwad-who) { box-sizing: border-box; max-width: 100%; pointer-events: auto; padding: 12px 14px; border-radius: 14px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); }
:where(.wwwad-who) .wwwad-who-buttons { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
:where(.wwwad-chat.open) .wwwad-me { display: none; }
/* The link to the site's privacy page: quiet, and last in the row of buttons. No display is set here, so that the hidden attribute still hides it. Like the buttons, it makes way for the box that chat is typed in. */
:where(.wwwad-chat.open) .wwwad-privacy { display: none; }
:where(.wwwad-chat) .wwwad-privacy { pointer-events: auto; font-size: 12.5px; padding: 6px 10px; border-radius: 999px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); color: var(--wwwad-dim, rgba(244, 244, 244, 0.75)); text-decoration: underline; }
:where(.wwwad-who) .wwwad-who-where { display: flex; align-items: center; gap: 0.5em; margin: 8px 0 6px; font-size: 13px; color: var(--wwwad-dim, rgba(244, 244, 244, 0.75)); cursor: pointer; }
:where(.wwwad-who) .wwwad-who-where[hidden] { display: none; }
/* The chat is not shown while there is no connection. With the panel open it is, so that the panel does not blink out and back when a phone lets go of the connection for a moment. */
.wwwad-chat.wwwad-who-open { display: flex; }
:where(.wwwad-who) .wwwad-who-figure { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0; font-size: 13px; }
:where(.wwwad-who) .wwwad-who-figure[hidden], :where(.wwwad-who) .wwwad-who-figure [hidden] { display: none; }
:where(.wwwad-who) .wwwad-who-figure span { flex: 1 1 100%; overflow-wrap: anywhere; color: var(--wwwad-dim, rgba(244, 244, 244, 0.75)); }
:where(.wwwad-who) .wwwad-who-figure span:empty { display: none; }
:where(.wwwad-who) .wwwad-figure-from { flex: 1 1 100%; display: flex; gap: 6px; align-items: center; }
:where(.wwwad-who) .wwwad-figure-url { flex: 1 1 auto; min-width: 0; box-sizing: border-box; font: inherit; color: var(--wwwad-text, #f4f4f4); background: var(--wwwad-field, rgba(0, 0, 0, 0.35));
  border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); border-radius: 999px; padding: 7px 12px; outline: none; -webkit-user-select: text; user-select: text; }
:where(.wwwad-self) { position: absolute; box-sizing: border-box; border: 3px solid var(--wwwad-frame, rgba(244, 244, 244, 0.85)); border-radius: 12px; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5), inset 0 0 0 1px rgba(0, 0, 0, 0.5); pointer-events: none; }
:where(.wwwad-self[hidden]) { display: none; }
:where(.wwwad-self) span { position: absolute; left: 10px; top: 8px; padding: 2px 8px; border-radius: 999px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); color: var(--wwwad-text, #f4f4f4); font: 12px system-ui, sans-serif; white-space: nowrap; }
:where(.wwwad-where) { position: fixed; top: 56px; left: 50%; transform: translateX(-50%); z-index: 1; display: flex; align-items: center; gap: 8px; max-width: calc(100% - 24px); box-sizing: border-box; padding: 4px 6px 4px 12px;
  border-radius: 999px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); color: var(--wwwad-text, #f4f4f4); font: 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: nowrap; }
:where(.wwwad-where[hidden]) { display: none; }
:where(.wwwad-where) span { -webkit-user-select: text; user-select: text; }
:where(.wwwad-where) button { font: 600 12px system-ui, sans-serif; color: inherit; cursor: pointer; padding: 3px 9px; border-radius: 999px; background: none; border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); }
`;

// The address of this site's server, from <meta name="wwwad-server" content="/ws">: ws(s)://this-host/ws. Null means there is none
// (no tag, or the page was opened from a file), and the place is walked alone.
function wwwadServerUrl() {
  const m = document.querySelector('meta[name="wwwad-server"]');
  if (!m || !m.content || !/^https?:$/.test(location.protocol)) return null;
  const u = new URL(m.content, location.href); u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.href;
}

function wwwadVisitors(o) {
  const TAG_METRES = o.tagMetres || 0.13, TAG_PX = 12.5;   // a name is lettered 13 cm high in the place, which makes a short one about as wide as its owner's shoulders; 12.5 px is its size in the CSS
  const SEEN_TO = 45;                                      // metres: further off than this, no name is shown
  const NAME_OVER = 0.13;                                  // metres between the top of a figure of a visitor's own and their name
  const swatches = o.swatches || WWWAD_SWATCHES;
  const visitors = new Map();                              // id -> what is drawn for one other person
  const net = { client: null, chat: null, state: 'closed', present: false, account: null, signIn: false, returning: null, joined: false, wantIn: false, name: '', colour: swatches[0], drawn: 0, visitors, url: o.url || null };
  const now = () => performance.now() / 1000, clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const remember = (key, value) => { try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch (err) { /* private mode: nothing is kept */ } return null; };
  const typedName = () => wwwadCleanText(o.nameBox.value, WWWAD_NAME_LENGTH);

  if (!document.getElementById('wwwad-visitors-css')) { const style = document.createElement('style'); style.id = 'wwwad-visitors-css'; style.textContent = WWWAD_VISITORS_CSS; document.head.appendChild(style); }
  o.labels.classList.add('wwwad-labels');

  // --- where am I: the visitor's own position, in numbers, for someone building the site or placing a bot ----------
  const where = { el: null, text: null, tick: null, last: -1 };
  const whereNow = () => {                                 // "12.3, 0, -8.1 yaw 270": metres, and the protocol's degrees
    const m = o.me(), n = (v) => String(+(+v).toFixed(1) || 0), yaw = Math.round(((m[3] * 180 / Math.PI) % 360 + 360) % 360) % 360;
    return n(m[0]) + ', ' + n(m[1]) + ', ' + n(m[2]) + ' yaw ' + yaw;
  };
  net.positionShown = false;
  net.showPosition = (on) => {
    net.positionShown = !!on; remember('wwwad.where', on ? '1' : '');
    if (on && !where.el) {
      const el = where.el = document.createElement('div'); el.className = 'wwwad-where'; el.setAttribute('aria-label', 'Your position');
      where.text = document.createElement('span'); el.appendChild(where.text);
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'wwwad-where-copy'; copy.textContent = 'Copy'; el.appendChild(copy);
      const hide = document.createElement('button'); hide.type = 'button'; hide.className = 'wwwad-where-hide'; hide.textContent = 'Hide'; el.appendChild(hide);
      copy.addEventListener('click', () => {               // where copying is not allowed the numbers can still be selected by hand
        const done = (word) => { copy.textContent = word; setTimeout(() => { copy.textContent = 'Copy'; }, 1200); };
        try { navigator.clipboard.writeText(where.text.textContent).then(() => done('Copied'), () => done('Select it')); } catch (err) { done('Select it'); }
      });
      hide.addEventListener('click', () => net.showPosition(false));
      document.body.appendChild(el);
    }
    if (where.el) where.el.hidden = !on;
    if (where.tick) where.tick.checked = !!on;
    if (on) { where.last = -1; where.text.textContent = whereNow(); }
  };

  // --- figures of a visitor's own: fetched from the server by their hash, checked, and put on whoever wears them -------
  const figures = new Map();                               // hash -> a promise of the figure, or of null if it could not be had or read
  function figureOf(hash) {
    if (!figures.has(hash)) figures.set(hash, Promise.resolve(wwwadAvatarAddress(net.url, hash)).then((address) => { if (!address) throw new Error('no address'); return fetch(address); }).then((reply) => { if (!reply.ok) throw new Error('not there'); return reply.arrayBuffer(); }).then(wwwadAvatarRead).catch(() => null));
    return figures.get(hash);
  }
  // What differs from one stay to the next: a number made from the visitor's id, and from it how much larger or smaller
  // than the next one's their figure is drawn. Every page makes the same of the same id, the visitor's own page too.
  const numberOf = (id) => (typeof id === 'number' ? Math.abs(id | 0) : [...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7));
  const sizeOf = (n) => ({ s: 0.95 + (n * 7 % 9) / 100, tall: 0.96 + (n * 5 % 10) / 100 });
  // The visitor's own figure as a site draws it: what the others have of them, but for where they are. `n` is the number
  // of their stay, or null before they are in, when it is of the middle size.
  function ownFigure(n) {
    const v = { id: 'wwwad-self', self: true, person: null, name: '', colour: net.colour, bot: false, ...(n === null ? { s: 1, tall: 1 } : sizeOf(n)), x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, rise: 0, bob: 0, ph: 0, avatar: null, wears: null };
    if (o.dress) o.dress(v, n === null ? 7 : n);
    return v;
  }

  // What the visitor themselves is seen as by the others: the site is told, so that it can put their view at the figure's
  // eyes. `hash` is what they came in wearing, or null, and `drawn` how the site's own figure is drawn for them. The site
  // hears nothing until the figure is fetched and read, and hears null if it cannot be. It hears again only when
  // something has changed, and never what belonged to an earlier coming in.
  let stays = 0;
  net.worn = null; net.drawnAs = null; net.self = null;
  function seenAs(hash, drawn) {
    const stay = ++stays;
    const tell = (figure) => {
      const was = net.drawnAs;
      if (stay !== stays || (figure === net.worn && was && was.s === drawn.s && was.tall === drawn.tall && was.colour === drawn.colour)) return;
      net.worn = figure; net.drawnAs = drawn; if (o.worn) o.worn(figure, drawn);
    };
    if (hash) figureOf(hash).then(tell); else tell(null);
  }
  function dressInOwn(v) {                                  // only where the page has the code that reads a figure; a hash is untrusted text, and wwwadAvatarHash is what makes it safe in an address
    v.wears = typeof wwwadAvatarRead === 'function' ? wwwadAvatarHash(v.person.appearance.avatar) : null;
    if (v.wears) figureOf(v.wears).then((figure) => { if (figure && visitors.get(v.id) === v) v.avatar = wwwadAvatarBody(figure, o.figures); });
  }

  // --- people coming and going -------------------------------------------------------
  function join(person) {
    if (visitors.has(person.id)) return;
    const n = numberOf(person.id);
    const name = wwwadCleanName(person.appearance.name), colour = wwwadCleanColour(person.appearance.colour);
    const el = document.createElement('div'), say = document.createElement('span'), nm = document.createElement('span');
    el.className = 'wwwad-tag'; el.style.setProperty('--c', colour); el.style.display = 'none'; say.className = 'wwwad-said'; nm.className = 'wwwad-name'; nm.textContent = name;
    if (person.bot) nm.appendChild(wwwadBotMark());         // "BOT" beside the name of a program: an element of its own, so that no name can imitate it
    el.append(say, nm); o.labels.appendChild(el);
    const v = { id: person.id, person, name, colour, bot: person.bot === true, ...sizeOf(n),
      x: person.p[0], y: person.p[1], z: person.p[2], yaw: person.yaw * Math.PI / 180, pitch: (person.pitch || 0) * Math.PI / 180, speed: 0, rise: 0, bob: 0, ph: 0, avatar: null, wears: null, el, say, sayUntil: 0 };
    if (o.dress) o.dress(v, n);
    visitors.set(person.id, v);
    dressInOwn(v);
  }
  function leave(person) {
    const v = visitors.get(person.id); if (!v) return;
    v.el.remove(); visitors.delete(person.id);
    if (v.wears && ![...visitors.values()].some((other) => other.wears === v.wears)) figures.delete(v.wears);      // the browser keeps its copy; this is only what was read from it
    if (!visitors.size) net.drawn = o.draw([]);
  }
  function says({ person, text, mine }) {                  // the chat box logs it; here it also goes over the speaker's head for a while
    const v = mine ? null : visitors.get(person.id);
    if (v) { v.say.textContent = wwwadCleanText(text, WWWAD_SAY_LENGTH); v.sayUntil = now() + 7; }
  }

  // --- seeing yourself: the visitor's own figure, in front of them, while the You panel is open ----------------------
  const SELF_METRES = 2.3;                                 // the frame is this many metres across where the figure stands: a figure from a file is at most 2 m tall and 2 m long
  const SELF_SECONDS = 3.5, SELF_TURN = 0.7;               // it stands, walks and runs for this long each, and turns at this many radians a second
  const own = { v: null, n: null, el: null, t: 0, wears: undefined, drawn: false };       // n: the number of their stay, once they are in
  // The square of the view that the panel leaves free, in CSS pixels from the view's corner: above the panel, or beside it,
  // whichever is the larger. Under the top of the view is left alone, for a site's own buttons. Null if there is no room.
  function selfBox() {
    const view = o.view.getBoundingClientRect(), panel = o.who.getBoundingClientRect(), w = view.width, vv = window.visualViewport;
    // A phone's keyboard covers the foot of the view without making it any shorter: only what can be seen counts, so that
    // the frame sits above the keyboard, as the panel does, or is left out where that leaves no room.
    const h = vv ? Math.min(view.height, vv.offsetTop + vv.height - view.top) : view.height;
    const top = clamp(view.height * 0.12, 56, 110), edge = 12, l = panel.left - view.left, r = panel.right - view.left, t = panel.top - view.top, b = panel.bottom - view.top;
    const inTheWay = panel.width > 0 && l < w && r > 0 && t < h && b > 0;
    const free = inTheWay ? [[edge, top, w - edge, t - edge], [r + edge, top, w - edge, h - edge], [edge, top, l - edge, h - edge]] : [[edge, top, w - edge, h - edge]];
    let best = null;
    for (const [x0, y0, x1, y1] of free) { const size = Math.min(x1 - x0, y1 - y0, 520); if (size >= 110 && (!best || size > best.size)) best = { left: (x0 + x1 - size) / 2, top: (y0 + y1 - size) / 2, size }; }
    return best;
  }
  // Where the figure's feet go for its middle to be in the middle of that square, and the square to be `across` metres
  // across there. `tall` is how high the figure stands, in metres.
  function selfFromCamera(box, tall, across) {
    const Pr = o.camera.projectionMatrix.elements, M = o.camera.matrixWorld && o.camera.matrixWorld.elements, w = o.view.clientWidth, h = o.view.clientHeight;
    if (!M || Pr[11] !== -1 || !(w > 0 && h > 0)) return null;      // not a camera with perspective: the page must say where, with selfAt
    const d = clamp(Pr[5] * h / 2 * across / box.size, 1.5, 15);
    const there = (px, py, down) => {                      // where in the place a point of the view is, that far off; `down` metres lower
      const x = (px / w * 2 - 1) * d / Pr[0], y = (1 - py / h * 2) * d / Pr[5], z = -d;       // in the camera's own space
      return [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13] - down, M[2] * x + M[6] * y + M[10] * z + M[14]];
    };
    // The feet, and the square's own corners there, for a site that draws something behind its figure: top left, top right, bottom right, bottom left.
    return { at: there(box.left + box.size / 2, box.top + box.size / 2, tall / 2), square: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => there(box.left + i * box.size, box.top + j * box.size, 0)) };
  }
  // The turn that shows that figure level. It is stood along the line the visitor is looking, so with the view tipped up it
  // is above them, and standing upright there it would show them its underside (Giles, wearing a cat and looking up at
  // someone, opened the panel to the cat's belly: 31 December 2026). So it is turned, about its middle, to stand square to
  // the line from the visitor's eye to that middle, its top toward the top of the view: what they then see is what they
  // would see from level with it. `at` is its feet, `tall` its height, `yaw` the way it is turned. The answer is for
  // body.turned (wwwad-avatar.js): a turn in the figure's own space, which the site then turns by yaw and half a turn.
  // Null where there is no such turn to be had, and the figure then stands upright as before.
  function selfLevel(at, tall, yaw) {
    const M = o.camera.matrixWorld.elements, x = at[0] - M[12], y = at[1] + tall / 2 - M[13], z = at[2] - M[14];
    const flat = Math.hypot(x, z), far = Math.hypot(flat, y);
    if (!(flat > 1e-6)) return null;                       // straight overhead or underfoot: there is no level way to face it
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const level = [x / flat, 0, z / flat], line = [x / far, y / far, z / far];       // toward it along the ground, and toward it
    // Up as the view has it, made square to that line.
    const lean = M[4] * line[0] + M[5] * line[1] + M[6] * line[2]; let top = [M[4] - lean * line[0], M[5] - lean * line[1], M[6] - lean * line[2]];
    const length = Math.hypot(top[0], top[1], top[2]); if (!(length > 1e-6)) return null;
    top = [top[0] / length, top[1] / length, top[2] / length];
    // The turn Q that takes `level` to `line` and straight up to `top` (and so what is square to the first two to what is
    // square to the second two); then that turn as the figure's own space has it, R'QR, R being the site's turn by yaw and
    // half a turn about the upright.
    const side0 = cross(level, [0, 1, 0]), side1 = cross(line, top);
    const Q = (r, c) => line[r] * level[c] + (c === 1 ? top[r] : 0) + side1[r] * side0[c];
    const t = yaw + Math.PI, cos = Math.cos(t), sin = Math.sin(t), R = [[cos, 0, sin], [0, 1, 0], [-sin, 0, cos]], by = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { let sum = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) sum += R[i][r] * Q(i, j) * R[j][c]; by.push(sum); }
    return { by, about: tall / 2 };
  }
  // The entry for the list, or null when it is not to be drawn. Called every frame.
  function selfNow(dt) {
    const box = o.self && figureRow.open && !o.who.hidden ? selfBox() : null;
    // How high it stands: a figure from a file says, and the site's own is taken to reach to where its name goes. A small
    // figure is put in the middle of the frame, and not at the foot of it. A site's own may be taller than a figure from
    // a file can be (someone under a parasol), and the frame then takes in more, so that all of it is inside.
    const tall = own.v && own.v.avatar ? clamp(own.v.avatar.figure.top, 0.3, 2) : clamp(o.headHeight || 1.8, 0.3, 4);
    if (!box) { if (own.el) own.el.hidden = true; return null; }
    if (!own.v) own.v = ownFigure(own.n);
    if (!own.el) {
      own.el = document.createElement('div'); own.el.className = 'wwwad-self'; const words = document.createElement('span'); words.textContent = 'You, as others see you'; own.el.appendChild(words); o.labels.appendChild(own.el);
    }
    const v = own.v, m = o.me(), view = o.view.getBoundingClientRect(), f = shownFigure();
    // The frame is put round the square, and the figure inside the frame: a site may give `.wwwad-self` a border of its
    // own, as wide as it likes (a carved one, a gilt one), and what that border leaves is where the figure stands.
    own.el.hidden = false; own.el.style.left = (view.left + box.left).toFixed(1) + 'px'; own.el.style.top = (view.top + box.top).toFixed(1) + 'px'; own.el.style.width = own.el.style.height = box.size.toFixed(1) + 'px';
    const inside = { left: box.left + own.el.clientLeft, top: box.top + own.el.clientTop, size: Math.min(own.el.clientWidth, own.el.clientHeight) };
    const placed = inside.size < 60 ? null : o.selfAt ? { at: o.selfAt(inside), square: null } : selfFromCamera(inside, tall, Math.max(SELF_METRES, tall + 0.3)), at = placed && placed.at;
    if (!(at && at.length === 3 && at.every(Number.isFinite))) { own.el.hidden = true; return null; }
    // What they would wear: the avatar the row shows, where the site takes them and the page can read one; else the site's own figure.
    const hash = f && takesAvatars() && typeof wwwadAvatarRead === 'function' ? f.hash : null;
    if (hash !== own.wears) {
      own.wears = v.wears = hash; v.avatar = null;
      if (hash) figureOf(hash).then((figure) => {
        if (own.wears !== hash) return;
        if (figure) v.avatar = wwwadAvatarBody(figure, o.figures);
        else if (![...visitors.values()].some((other) => other.wears === hash)) figures.delete(hash);      // not to be had just now: asked for again when the panel is next opened
      });
    }
    own.t += dt > 0 ? Math.min(dt, 1) : 0;
    // Standing, walking and running by turns, each at the speed that plays it as it was made.
    const paces = Object.assign({ walk: 2.7, run: 5.6 }, typeof WWWAD_PACES === 'object' ? WWWAD_PACES : null, o.figures && o.figures.paces), moves = v.avatar ? v.avatar.figure.movements : null;
    const suits = (name) => (moves ? (moves[name] ? moves[name].speed || paces[name] : 0) : paces[name]);
    v.speed = [0, suits('walk'), suits('run')][Math.floor(own.t / SELF_SECONDS) % 3];
    v.name = typedName(); v.colour = net.colour;
    v.x = at[0]; v.y = at[1]; v.z = at[2]; v.yaw = m[3] + Math.PI + own.t * SELF_TURN;       // facing the visitor to begin with
    v.square = placed.square;                              // the frame's four corners in the place, or null where the page said where with selfAt
    if (v.avatar) v.avatar.turned = placed.square ? selfLevel(at, tall, v.yaw) : null;       // a figure of their own is shown level; the site's own figure is not yet
    v.ph += v.speed * (dt > 0 ? dt : 0) * 3.4; v.bob = Math.abs(Math.sin(v.ph)) * 0.02 * Math.min(1, v.speed / 1.2);
    return v;
  }

  // Called every frame while in the place: tell the server where we are, ease everyone else toward where they were last seen, and place their names.
  net.frame = (dt) => {
    if (net.positionShown && now() - where.last > 0.15) { where.last = now(); const text = whereNow(); if (text !== where.text.textContent) where.text.textContent = text; }
    if (!net.client) return;
    if (net.present) { const m = o.me(); net.client.move([m[0], m[1], m[2]], m[3] * 180 / Math.PI, (m[4] || 0) * 180 / Math.PI); }
    const mine = net.self = selfNow(dt);
    if (!visitors.size && !mine) { if (own.drawn) { own.drawn = false; net.drawn = o.draw([]); } return; }
    const k = dt > 0 ? 1 - Math.exp(-dt * 10) : 1, w = o.view.clientWidth, h = o.view.clientHeight, list = [], t = now();
    o.camera.updateMatrixWorld();
    const V = o.camera.matrixWorldInverse.elements, Pr = o.camera.projectionMatrix.elements, eye = o.camera.position;       // both matrices are stored a column at a time
    for (const v of visitors.values()) {
      const to = v.person.p, dx = to[0] - v.x, dy = to[1] - v.y, dz = to[2] - v.z, d = Math.hypot(dx, dz), far = Math.hypot(d, dy) > 6;     // further than that is a jump to another place, not a move
      const e = far ? 1 : k;
      v.x += dx * e; v.z += dz * e; v.y += dy * e;
      let turn = v.person.yaw * Math.PI / 180 - v.yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); v.yaw += turn * e; v.pitch += ((v.person.pitch || 0) * Math.PI / 180 - v.pitch) * e;
      if (v.avatar) v.avatar.look = v.pitch;               // a figure of their own tips its head as they look up and down, if it has one to tip
      const speed = far || dt <= 0 ? 0 : Math.min(6, d * k / dt), rise = far || dt <= 0 ? 0 : Math.max(-8, Math.min(8, dy * k / dt));
      v.speed += (speed - v.speed) * e; v.rise += (rise - v.rise) * e;     // smoothed again, since positions arrive in steps
      v.ph += Math.hypot(speed, rise) * dt * 3.4; v.bob = Math.abs(Math.sin(v.ph)) * 0.02 * Math.min(1, speed / 1.2);
      list.push(v);
      if (v.sayUntil && t > v.sayUntil) { v.say.textContent = ''; v.sayUntil = 0; }
      const dist = Math.hypot(v.x - eye.x, v.y + o.headHeight * 0.7 - eye.y, v.z - eye.z);
      // where the top of their head is on the screen: into the camera's own space, then through its projection
      const hx = v.x, hy = v.y + (v.avatar ? v.avatar.figure.top + NAME_OVER : o.headHeight * v.s * v.tall), hz = v.z;       // a figure of their own says how high it stands
      const ex = V[0] * hx + V[4] * hy + V[8] * hz + V[12], ey = V[1] * hx + V[5] * hy + V[9] * hz + V[13], ez = V[2] * hx + V[6] * hy + V[10] * hz + V[14];
      const cw = Pr[3] * ex + Pr[7] * ey + Pr[11] * ez + Pr[15];
      const sx = (Pr[0] * ex + Pr[4] * ey + Pr[8] * ez + Pr[12]) / cw, sy = (Pr[1] * ex + Pr[5] * ey + Pr[9] * ez + Pr[13]) / cw, sz = (Pr[2] * ex + Pr[6] * ey + Pr[10] * ez + Pr[14]) / cw;
      const pxPerMetre = Pr[5] * h / 2 / Math.max(-ez, 0.1);
      const size = clamp(TAG_METRES * pxPerMetre / TAG_PX, 0.8, 2.6);                              // to scale with the figure, but never too small to read nor so big it fills the view
      const shown = dist < SEEN_TO && sz < 1 && Math.abs(sx) < 1.15 && Math.abs(sy) < 1.3;
      v.el.style.display = shown ? '' : 'none';
      if (shown) { v.el.style.opacity = clamp((SEEN_TO - dist) / 20, 0, 1).toFixed(2); v.el.style.transform = `translate(${((sx + 1) * w / 2).toFixed(1)}px, ${((1 - sy) * h / 2).toFixed(1)}px) translate(-50%, -100%) scale(${size.toFixed(3)})`; }
    }
    if (mine) list.push(mine);
    own.drawn = !!mine;
    net.drawn = o.draw(list, dt);
  };

  // --- the visitor's own figure: the file they chose, kept in this browser for this site -------------------------------
  // Kept as { name, hash, triangles, file, from }: the file's name, its hash as the server gave it, how heavy the server found it,
  // the file itself as text (base 64), to send again when the server no longer has it, and the address it was read from if it
  // was read from one. What is kept may have been tampered
  // with, like anything in a browser: the hash is used only if it is written as one, and the file is checked by the server.
  const toText = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(s); };
  const fromText = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  function keptFigure() {
    try {
      const k = JSON.parse(remember('wwwad.avatar') || 'null');
      if (k && wwwadAvatarHash(k.hash) && typeof k.file === 'string' && k.file) {
        const figure = { name: wwwadCleanText(k.name, 60) || 'a file', hash: k.hash, triangles: typeof k.triangles === 'number' && isFinite(k.triangles) ? k.triangles : 0, file: k.file };
        try { if (typeof k.from === 'string' && new URL(k.from).protocol === 'https:') figure.from = new URL(k.from).href; } catch (err) { /* not an address: it is a file with no address */ }
        return figure;
      }
    } catch (err) { /* nothing was kept, or not as this keeps it */ }
    return null;
  }
  let entered = null;                                      // the name and colour they are present under, for coming back in as they were
  let justSent = false;                                    // the file was sent and taken, and they are coming back in to wear it
  // The row in the You panel; made in bind(). Like the name and the colour beside it, what is chosen there is put on when the
  // panel's Change is pressed, and forgotten if the panel is closed another way. `chosen` is what is waiting for that: undefined
  // for nothing, null for taking the figure off, or a figure as net.figure holds one. `opened` counts the panel's openings and
  // closings, so that an answer which comes after the panel has closed is known to be late.
  // `open` is whether the panel is; `busy` is what the row is waiting for, in words ("Sending walker.glb").
  const figureRow = { el: null, is: null, note: null, off: null, busy: false, waiting: null, said: '', chosen: undefined, opened: 0, open: false };
  const FIGURE_WAIT_MS = 30000;                            // how long a file chosen while the connection is down waits for it to come back
  const shownFigure = () => (figureRow.chosen !== undefined ? figureRow.chosen : net.figure);      // what the row says they wear: what is chosen, if anything is, and else what they do wear
  net.figure = keptFigure();
  // Does the site take avatars? The server says as soon as a page connects, and again when it lets someone in (net.took is
  // what it last said). With the connection down that still holds, so that the row stays as it was: without it the address
  // box shut whenever a phone let go of the connection.
  const takesAvatars = () => !!net.took;
  function avatarsSaid(avatars) {                           // on 'watching' and on 'welcome'
    net.took = !!avatars;
    if (avatars && figureRow.waiting) figureRow.waiting();  // a file chosen while the connection was down
  }
  function showFigure() {
    const row = figureRow, f = shownFigure(); if (!row.el) return;
    // The same row for someone about to join in as for someone already in (decision 34): the panel is one panel.
    row.el.hidden = !(row.busy || takesAvatars());
    row.is.textContent = row.busy ? row.busy + '…' : f ? 'Your avatar: ' + f.name + (f.triangles ? ', ' + f.triangles + ' triangles' : '') : 'Your avatar: site default';
    row.note.textContent = row.said; row.off.hidden = !f;
  }
  const comeBackIn = () => { if (net.wantIn) { net.wantIn = false; net.enter(true); } };
  function sendFigure(name, bytes, then) {                  // send a file to be checked; if it is taken, then(hash, report)
    figureRow.busy = 'Sending ' + name; figureRow.said = ''; showFigure();
    const fail = (err) => { figureRow.busy = false; figureRow.said = 'Not taken: ' + wwwadCleanText(err.message, 200); showFigure(); };      // the reason may quote the file: cleaned, and shown with textContent
    const go = () => net.client.sendAvatar(bytes).then(({ avatar, report }) => { figureRow.busy = false; then(avatar, report); showFigure(); }, fail);
    // The connection may be down at this moment, and back in a second: a phone can let go of it while its file chooser is in
    // front, or while the visitor is in another app copying an address. Then the file waits for the server to be there again.
    if (net.client.avatars) { go(); return; }
    const timer = setTimeout(() => { figureRow.waiting = null; fail(new Error('the server could not be reached')); }, FIGURE_WAIT_MS);
    figureRow.waiting = () => { clearTimeout(timer); figureRow.waiting = null; go(); };
  }
  // A file is sent as soon as it is chosen, so that the row can say at once how heavy it is or why it was not taken. It is
  // not worn until Change is pressed.
  function chooseFigure(file) {
    const name = wwwadCleanText(file.name, 60) || 'a file', opened = figureRow.opened;
    file.arrayBuffer().then((buffer) => sendFigure(name, buffer, (hash, report) => {
      if (figureRow.opened !== opened) return;             // the panel was closed while the file was on its way: nothing was chosen
      figureRow.chosen = { name, hash, triangles: typeof report.triangles === 'number' ? report.triangles : 0, file: toText(new Uint8Array(buffer)) };
    }), () => { figureRow.said = 'That file could not be read.'; showFigure(); });
  }
  function takeOffFigure() { figureRow.chosen = null; figureRow.said = ''; showFigure(); }
  // A figure from an address: this page reads the file from where its wearer keeps it, and from there on it is as a file from
  // the device is. Only https, and only from a host that lets other sites' pages read from it, which is the browser's rule and
  // not ours. The host is sent no cookies and is not told which page asks; it learns that someone asked, and when. The address
  // is kept in this browser beside the file and goes nowhere else. It is read when Fetch is pressed and at no other time.
  const FETCH_MS = 30000;
  function fetchFigure(text) {
    const opened = figureRow.opened, told = (words) => Object.assign(new Error(words), { told: true });
    const fail = (why) => { figureRow.busy = false; if (figureRow.opened === opened) figureRow.said = 'Not taken: ' + why; showFigure(); };
    let url = null; try { url = new URL(String(text).trim()); } catch (err) { /* not an address */ }
    if (!url) return fail('that is not an address');
    if (url.protocol !== 'https:') return fail('the address must begin with https://');
    if (/(^|\.)github\.com$/.test(url.hostname) && url.pathname.includes('/blob/')) return fail('that is the file\'s page on GitHub and not the file: use the address its Raw button gives');
    let last = url.pathname.split('/').filter(Boolean).pop() || ''; try { last = decodeURIComponent(last); } catch (err) { /* shown as it is written */ }
    const name = wwwadCleanText(last, 60) || wwwadCleanText(url.hostname, 60) || 'a file', max = net.client.avatars.maxBytes;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), FETCH_MS);
    figureRow.busy = 'Fetching ' + name; figureRow.said = ''; showFigure();
    fetch(url.href, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: stop.signal }).then(async (reply) => {
      if (!reply.ok) throw told('the host answered ' + reply.status + ', and nothing was read');
      const length = Number(reply.headers.get('content-length'));
      if (length > max) throw told('file: ' + length + ' bytes, limit ' + max);
      // Read no more than a file may be, whatever the host says of its length.
      const reader = reply.body.getReader(), parts = []; let size = 0;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.length; if (size > max) { reader.cancel().catch(() => {}); throw told('file: more than ' + max + ' bytes, limit ' + max); }
        parts.push(value);
      }
      const bytes = new Uint8Array(size); let at = 0; for (const part of parts) { bytes.set(part, at); at += part.length; }
      return bytes;
    }).then((bytes) => {
      clearTimeout(timer);
      sendFigure(name, bytes, (hash, report) => {
        if (figureRow.opened !== opened) return;
        figureRow.chosen = { name, hash, triangles: typeof report.triangles === 'number' ? report.triangles : 0, file: toText(bytes), from: url.href };
      });
    }, (err) => {
      clearTimeout(timer);                                  // a browser does not say why a read from another host failed: one message for all of it
      fail(err && err.told ? err.message : stop.signal.aborted ? 'the host did not answer in time' : 'it could not be read: check the address, and that its host lets other sites read it');
    });
  }
  // Change was pressed: what was chosen in the row, if anything, is what they wear from now, and is kept in this browser.
  function wearChosen() {
    const chosen = figureRow.chosen; if (chosen === undefined) return;
    net.figure = chosen;
    const text = chosen ? JSON.stringify(chosen) : '';
    remember('wwwad.avatar', text);
    // Where the browser keeps nothing (a private window, or no room left), it is worn until the page is closed: say so.
    if (chosen && remember('wwwad.avatar') !== text && net.chat) net.chat.line('This browser will not keep your avatar: you will have to choose it again next time.', 60000);
  }
  // On becoming a denizen: if they have a figure and the server does not hold it (their first time in it here, or the server was
  // restarted), send the file. Once only: if the server took it and still does not hold it, say so and leave it.
  function figureOnWelcome(avatars) {
    avatarsSaid(avatars);                                   // (a file that was waiting marks the row busy, so nothing below sends another)
    const sent = justSent; justSent = false;
    if (avatars && net.figure && !avatars.held && !figureRow.busy) {
      if (sent) figureRow.said = 'The server took the file and then did not have it. Choose it again in a while.';
      else { let bytes = null; try { bytes = fromText(net.figure.file); } catch (err) { /* not base 64: tampered with */ } if (bytes) sendFigure(net.figure.name, bytes, () => { justSent = true; comeBackIn(); }); }
    }
    showFigure();
  }
  // As the box for joining in opens: if this browser remembers a figure and the server no longer holds it (it was restarted,
  // or the figure went to make room), the file is sent now. So they are shown the figure before they join in, and the others
  // see them in it from the moment they do. Whether it is held is found by asking for it, as for anyone's.
  function holdRemembered() {
    const f = net.figure, opened = figureRow.opened;
    if (!f || !takesAvatars() || figureRow.busy || typeof wwwadAvatarRead !== 'function') return;
    figureOf(f.hash).then((figure) => {
      if (figure || figureRow.opened !== opened || figureRow.busy || net.figure !== f) return;
      let bytes = null; try { bytes = fromText(f.file); } catch (err) { /* not base 64: tampered with */ }
      if (!bytes) return;
      figures.delete(f.hash);                               // it was not to be had: asked for again once the server has taken it
      sendFigure(f.name, bytes, () => {
        own.wears = undefined;                              // their own figure, in its frame, is fetched again
        // They pressed Join in while it was on its way, and came in without it: come in again, as on any welcome that says it is not held.
        if (net.present && net.client.avatars && !net.client.avatars.held && net.figure === f) { justSent = true; comeBackIn(); }
      });
    });
  }

  // --- arriving and leaving ourselves ------------------------------------------------
  // Who the visitor is, to hand on to the next site through a portal. A watcher is nobody, and arrives at the next site as a watcher.
  net.identity = () => (net.joined ? { name: net.name || typedName(), colour: net.colour } : {});
  // Who they were at the site they walked here from (already cleaned by wwwadArrival). Someone who comes with a name was a denizen there, and is one here.
  net.arrive = (arrival) => {
    // These stay up for a minute, not the usual 20 seconds: the page is still fading in when they are written, and a watcher cannot open the chat to read back.
    if (net.chat && arrival.signin === 'refused') net.chat.line('That Google account may not join in here, so you are still watching.', 60000);
    if (net.chat && arrival.signin === 'failed') net.chat.line('Signing in did not work, so you are still watching.', 60000);
    if (arrival.name) { o.nameBox.value = arrival.name; net.joined = true; }
    if (arrival.colour) { net.colour = arrival.colour; for (const b of o.swatchRow.children) b.setAttribute('aria-checked', String(b.dataset.colour === arrival.colour)); }
  };
  net.enter = (asBefore) => {                              // asBefore: under the name and colour they are present under, whatever the panel now shows (for coming back in once the server has their figure again)
    if (!net.client || net.wantIn || !net.joined) return;
    net.wantIn = true;
    if (!(asBefore && entered)) {
      net.name = typedName() || 'Guest ' + (100 + Math.floor(Math.random() * 900));
      remember('wwwad.name', typedName()); remember('wwwad.colour', net.colour);
      entered = { name: net.name, colour: net.colour };
    }
    const m = o.me();
    net.client.enter(Object.assign({}, entered, net.figure ? { avatar: net.figure.hash } : {}), { p: [+m[0].toFixed(2), +m[1].toFixed(2), +m[2].toFixed(2)], yaw: +(m[3] * 180 / Math.PI).toFixed(1), pitch: +((m[4] || 0) * 180 / Math.PI).toFixed(1) });
  };
  net.leave = () => {
    if (!net.client || !net.wantIn) return;
    net.wantIn = false;
    net.client.leave();
  };

  net.bind = () => {
    // the name box and the colours, in the panel that Join in opens
    const box = o.nameBox, row = o.swatchRow;
    box.value = wwwadCleanText(remember('wwwad.name') || '', WWWAD_NAME_LENGTH);
    const kept = remember('wwwad.colour'); net.colour = wwwadCleanColour(kept, 'none') !== 'none' ? wwwadCleanColour(kept) : swatches[Math.floor(Math.random() * swatches.length)];
    swatches.forEach((c, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', 'Colour ' + (i + 1)); b.style.setProperty('--c', c); b.dataset.colour = c;
      b.setAttribute('aria-checked', String(c === net.colour));
      b.addEventListener('click', () => { net.colour = c; for (const other of row.children) other.setAttribute('aria-checked', String(other === b)); });
      row.appendChild(b);
    });

    // The readout of where they stand: the page's address can ask for it or send it away; otherwise as it was left last time.
    const asked = new URLSearchParams(location.hash.replace(/^#/, '')).get('position');
    if (asked === 'on' || asked === 'off') net.showPosition(asked === 'on'); else if (remember('wwwad.where') === '1') net.showPosition(true);

    if (!net.url) return;
    net.client = wwwadConnect({ url: net.url });
    const chatOptions = o.chatOptions || {};
    net.chat = wwwadChat(Object.assign({ client: net.client, container: o.chat }, chatOptions));

    // Joining in: a button beside the chat, and the panel it opens, which asks for a name and a colour.
    const button = (text, parent) => { const b = document.createElement('button'); b.type = 'button'; b.className = chatOptions.buttonClass || 'wwwad-plain'; b.textContent = text; parent.appendChild(b); return b; };
    const JOIN = o.joinLabel || 'Join in', SIGN_IN = o.signInLabel || 'Sign in with Google';
    const who = o.who, joinBtn = button(SIGN_IN, net.chat.foot);
    joinBtn.classList.add('wwwad-join'); who.classList.add('wwwad-who'); who.hidden = true; o.chat.appendChild(who);
    // The site's privacy page, if it gave its address: a link that ends the row of buttons. It opens in a tab of its own, so
    // that the visitor does not lose their place, and the page it opens is told nothing of this one.
    const privacyAt = wwwadWebAddress(o.privacy), privacyLink = privacyAt ? document.createElement('a') : null;
    if (privacyLink) { privacyLink.className = 'wwwad-privacy'; privacyLink.textContent = 'Privacy'; privacyLink.href = privacyAt; privacyLink.target = '_blank'; privacyLink.rel = 'noopener noreferrer'; privacyLink.hidden = true; }
    const whereRow = document.createElement('label'); whereRow.className = 'wwwad-who-where'; who.appendChild(whereRow);      // in the panel before joining in as well as after: it is one panel (decision 34)
    where.tick = document.createElement('input'); where.tick.type = 'checkbox'; where.tick.checked = net.positionShown; whereRow.appendChild(where.tick); whereRow.appendChild(document.createTextNode('Show my position'));
    where.tick.addEventListener('change', () => net.showPosition(where.tick.checked));
    // A figure of their own, only where the site takes them: what is worn, buttons to choose a file or give an address, and one to take it off.
    const fig = figureRow; fig.el = document.createElement('div'); fig.el.className = 'wwwad-who-figure'; fig.el.hidden = true; who.appendChild(fig.el);
    fig.is = document.createElement('span'); fig.is.className = 'wwwad-figure-is'; fig.el.appendChild(fig.is);
    const picker = document.createElement('input'); picker.type = 'file'; picker.accept = '.glb,model/gltf-binary'; picker.hidden = true; picker.className = 'wwwad-figure-file'; fig.el.appendChild(picker);
    const chooseBtn = button('Choose a file', fig.el); chooseBtn.classList.add('wwwad-figure-choose');
    const fromBtn = button('From an address', fig.el); fromBtn.classList.add('wwwad-figure-address');
    fig.off = button('Take it off', fig.el); fig.off.classList.add('wwwad-figure-off');
    const from = document.createElement('div'); from.className = 'wwwad-figure-from'; from.hidden = true; fig.el.appendChild(from);
    const urlBox = document.createElement('input'); urlBox.type = 'url'; urlBox.className = 'wwwad-figure-url'; urlBox.placeholder = 'https://…'; urlBox.setAttribute('aria-label', 'The address of an avatar\'s file'); urlBox.autocapitalize = 'off'; urlBox.spellcheck = false; from.appendChild(urlBox);
    const fetchBtn = button('Fetch', from); fetchBtn.classList.add('wwwad-figure-fetch');
    const fetchIt = () => { if (!fig.busy && urlBox.value.trim()) fetchFigure(urlBox.value); };
    fromBtn.addEventListener('click', () => { from.hidden = !from.hidden; if (!from.hidden) { const f = shownFigure(); urlBox.value = (f && f.from) || ''; urlBox.focus({ preventScroll: true }); } });
    fetchBtn.addEventListener('click', fetchIt);
    urlBox.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); fetchIt(); } else if (e.key === 'Escape') { e.preventDefault(); from.hidden = true; } });      // what is typed here is not for the page's own keys
    urlBox.addEventListener('keyup', (e) => e.stopPropagation());
    fig.note = document.createElement('span'); fig.note.className = 'wwwad-figure-note'; fig.note.setAttribute('role', 'status'); fig.el.appendChild(fig.note);
    chooseBtn.addEventListener('click', () => picker.click());
    picker.addEventListener('change', () => { const file = picker.files && picker.files[0]; picker.value = ''; if (file && !fig.busy) chooseFigure(file); });
    fig.off.addEventListener('click', () => { if (!fig.busy) takeOffFigure(); });
    const buttons = document.createElement('div'); buttons.className = 'wwwad-who-buttons'; who.appendChild(buttons);
    const goBtn = button(JOIN, buttons), cancelBtn = button('Cancel', buttons), outBtn = button('Sign out', buttons), meBtn = button('You', net.chat.foot);
    goBtn.classList.add('wwwad-go'); outBtn.classList.add('wwwad-out'); meBtn.classList.add('wwwad-me'); meBtn.setAttribute('aria-label', 'Your name and colour');
    if (privacyLink) net.chat.foot.appendChild(privacyLink);       // after every button, so that it is last in the row whoever is looking
    const offer = () => {                                  // the buttons: for a watcher, whichever step comes next; for a denizen, a way back to the panel
      joinBtn.textContent = net.account ? JOIN : SIGN_IN;
      joinBtn.hidden = !(net.state === 'open' && !net.wantIn && who.hidden && (net.account || net.signIn));
      meBtn.hidden = !(net.present && who.hidden);
      // The link is there for a watcher who could sign in and for anyone who has joined in, and, like the buttons, not while the
      // panel is open. It does not wait on the button: between pressing "Join in" and being let in there is no button, and the
      // link should not blink.
      if (privacyLink) privacyLink.hidden = !(who.hidden && (net.present || (net.state === 'open' && (net.account || net.signIn))));
    };
    const openJoin = () => {
      if (chatOptions.onOpen) chatOptions.onOpen();
      if (!box.value && net.account) box.value = wwwadCleanText(net.account.name, WWWAD_NAME_LENGTH);
      // One panel, for someone about to join in and for someone already in (decision 34, Giles: "as close to identical as
      // possible"). Its main button says which it is, and nothing else differs.
      goBtn.textContent = net.present ? 'Change' : JOIN; outBtn.hidden = !net.account;
      fig.opened++; fig.open = true; fig.chosen = undefined; from.hidden = true; own.t = 0; own.wears = undefined; showFigure();
      who.hidden = false; o.chat.classList.add('wwwad-who-open'); offer();
      if (!net.present) holdRemembered();
      // Someone who has never said who they are here is about to: the name box takes the keyboard. Anyone else may have
      // come for their colour or their avatar, and on a phone the keyboard would cover half the screen and their own
      // figure with it: the main button is given the keys instead, so that Enter and Escape still do their work.
      if (remember('wwwad.name')) goBtn.focus({ preventScroll: true }); else { box.focus({ preventScroll: true }); box.select(); }
    };
    // Signing in leaves this page for the site's server, then Google, then back here. Remember where they stood, for when the page loads again.
    const leaveFor = (path) => {
      const m = o.me(), spot = new URLSearchParams(location.hash.replace(/^#/, '')).get('arrive'), to = new URL(path, net.url.replace(/^ws/, 'http'));
      if (spot) to.searchParams.set('arrive', wwwadSlug(spot));
      try { sessionStorage.setItem('wwwad.signin', JSON.stringify({ at: [m[0], m[1], m[2], m[3]], t: Date.now() })); } catch (err) { /* they will land at the usual place */ }
      location.assign(to.href);
    };
    const signIn = () => leaveFor(o.signInPath || '/auth/google/login');
    // Signing out also leaves the page, and brings them back a watcher. Forget that they joined in here, or the next sign-in would not ask who they want to be.
    const signOut = () => { remember('wwwad.joined', ''); leaveFor(o.signOutPath || '/auth/signout'); };
    const closeJoin = (byUser) => { if (who.hidden) return; who.hidden = true; o.chat.classList.remove('wwwad-who-open'); fig.opened++; fig.open = false; fig.chosen = undefined; fig.said = ''; offer(); if (document.activeElement === box) box.blur(); if (chatOptions.onClose) chatOptions.onClose(!!byUser); };
    // The panel's main button: become a denizen, or, for one already, come back under the new name, colour and figure (the client reconnects to do it).
    const joinIn = () => { const fresh = !net.present; net.joined = true; remember('wwwad.joined', '1'); wearChosen(); closeJoin(true); if (fresh && o.onJoin) o.onJoin(); net.wantIn = false; net.enter(); offer(); };
    meBtn.addEventListener('click', openJoin); outBtn.addEventListener('click', signOut);
    joinBtn.addEventListener('click', () => (net.account ? openJoin() : signIn())); goBtn.addEventListener('click', joinIn); cancelBtn.addEventListener('click', () => closeJoin(true));
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); joinIn(); } else if (e.key === 'Escape') { e.preventDefault(); closeJoin(true); } });      // what is typed here is not for the page's own keys
    box.addEventListener('keyup', (e) => e.stopPropagation());
    // And with a button of the panel holding the keys: they are not for the page's own keys either, and Escape shuts the panel.
    who.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeJoin(true); } });
    who.addEventListener('keyup', (e) => e.stopPropagation());
    offer();

    net.client.on('status', ({ state }) => {
      net.state = state; net.present = state === 'present';
      document.body.dataset.net = net.present ? 'on' : state === 'open' ? 'watch' : 'off';
      // A lost connection empties the place and leaves the panel as it is: the page asks again by itself, and whatever the
      // visitor was doing there (a name half typed, a file being chosen) is still to be done. It used to shut the panel,
      // and a file being chosen was then forgotten. On a phone the panel was found shut on coming back from the file
      // chooser (29 December 2026), which a connection lost while the chooser was in front would explain.
      if (state === 'closed') net.drawn = o.draw([]);
      offer(); showFigure();
      if (o.onStatus) o.onStatus(state);
    });
    let back = false;                                      // have they just come back from signing in?
    try {
      const left = JSON.parse(sessionStorage.getItem('wwwad.signin') || 'null'); sessionStorage.removeItem('wwwad.signin');
      if (left && Date.now() - left.t < 15 * 60000 && Array.isArray(left.at) && left.at.length === 4 && left.at.every((n) => typeof n === 'number' && isFinite(n))) { net.returning = left.at; back = true; }
    } catch (err) { /* nothing was kept */ }
    net.client.on('watching', ({ account, signIn, avatars }) => {
      net.account = account; net.signIn = signIn; avatarsSaid(avatars); offer(); showFigure();
      if (account && !net.joined) {
        if (remember('wwwad.joined') === '1') { net.joined = true; if (o.onJoin) o.onJoin(); net.enter(); offer(); }       // they have joined in here before: no need to ask again
        else if (back) openJoin();                         // just signed in for the first time: straight on to the name and colour
      }
      back = false;
    });
    net.client.on('error', ({ code }) => {                  // told to be a denizen (by a portal link, say) without having signed in at this site
      if (code !== 'not_signed_in') return;
      net.joined = false; net.wantIn = false; offer();
    });
    net.client.on('welcome', ({ you, avatars }) => {
      figureOnWelcome(avatars);
      // Their own figure for this stay, made as every other page makes it from the id they have been given: the frame
      // shows that one from here on, and the site is told its size.
      own.n = numberOf(you); own.v = ownFigure(own.n); own.wears = undefined;
      const colour = wwwadCleanColour(entered && entered.colour ? entered.colour : net.colour);       // the colour they came in with, which the panel may since have moved from
      // They are seen in their figure if the server holds it. (If it does not, the file has just been sent, and they come in again.)
      seenAs(avatars && avatars.held && net.figure && typeof wwwadAvatarRead === 'function' ? wwwadAvatarHash(net.figure.hash) : null,
        { s: own.v.s, tall: own.v.tall, colour });
    });
    net.client.on('join', join);
    net.client.on('leave', leave);
    net.client.on('say', says);
  };

  return net;
}
