// ===========================================================================
// World-wide WAD client: presence and chat for one place. No rendering in here
// and no dependencies; a site turns the events into figures and a chat box
// however it likes. It runs in a browser, and in Node 22+ for bots.
//
//   const net = wwwadConnect({ url: 'wss://example.org/ws' });
//   net.on('status', ({ state }) => ...);   // 'connecting' | 'open' (a watcher) | 'present' (a denizen) | 'closed'
//   net.on('join',  (person) => ...);       // someone is here: { id, appearance: { name, colour }, p: [x, y, z], yaw, pitch, bot }
//                                           // bot is true for a program the site's owner has let in, false for a person
//   net.on('move',  (person) => ...);       // the same object, with p, yaw and pitch updated
//   net.on('leave', (person) => ...);
//   net.on('say',   ({ person, text, t, mine }) => ...);
//   net.on('error', ({ code, message }) => ...);
//   net.on('watchers', ({ n }) => ...);     // how many are watching, told only to those who are present
//   net.on('watching', ({ people, account, signIn, avatars }) => ...);   // connected, as a watcher: see below
//
//   net.enter({ name, colour }, { p: [x, y, z], yaw, pitch });   // become visible; safe to call before the socket is open. pitch may be left out
//   net.move([x, y, z], yaw, pitch);                      // call as often as you like; at most ten a second are sent. pitch (degrees up from level) may be left out
//   net.say('hello');
//   net.leave();                                          // stop being visible but keep watching for the server
//   net.close();                                          // finished for good
//
// Positions are in metres, +Y up: the feet of a visitor on foot, or whatever point of them a site whose visitors do not walk
// has chosen. Yaw is in degrees.
//
// The socket is opened straight away, before enter(). Until enter() the
// visitor is a watcher: the server tells them where people are, so the same
// 'join', 'move' and 'leave' events arrive, but not who anyone is or what is
// said. Each person is named "Denizen 21" or the like, in a colour the server
// chose, and every 'say' has the text "…". Nobody is told about a watcher.
// After enter() the visitor is a denizen: everyone "leaves" and "joins" again
// as they really are. If the server cannot be reached the status is 'closed'
// and nothing else happens: the site carries on alone.
//
// Only someone who has signed in to the site may enter(). Signing in is the
// site's business and happens in the browser, outside this file: the server
// knows who a connection is from the cookie sent when the socket opens. The
// 'watching' event says how things stand: account is { name } (a first name,
// to suggest as a display name) or null, and signIn is whether the site has a
// way to sign in at all. enter() without an account gets the error
// 'not_signed_in'. Outside a browser, pass the cookie yourself:
//   wwwadConnect({ url, headers: { Cookie: '...' } })      // Node only
//
// A bot does not sign in. The site's owner gives it a key, and it sends that
// when it connects; then it may enter(), under the name the owner gave it:
//   wwwadConnect({ url, headers: { Authorization: 'Bearer ' + key } })      // Node only
// docs/BOTS.md has the rest, and gpjt/wwwad-bot-template is a small one to copy.
//
// Voice. A place may have voice (docs/PROTOCOL.md, "Voice"): a denizen is sent
// the sound of the people speaking near them, over a second WebSocket. This
// file does the asking and nothing else. It does not open that connection,
// and knows nothing of microphones or of sound: that is the page's.
//   net.on('welcome', ({ voice }) => ...);  // the place's settings, or null where there is no voice:
//                                           // { radius (metres), voices, bytesPerSecond, messageBytes }
//   net.voice                               // the same, while present; null otherwise
//   net.askForVoice();                      // true if it was asked; false where there is no voice, or we are not present
//   net.on('voice', ({ url }) => ...);      // the answer: a whole ws: or wss: address to open, once and within half a minute
// The server may send a relative address, as core's does, or a whole one on
// another host; either way `url` here is whole, resolved against this
// connection's own. When that second connection drops, ask again.
//
// Avatars. A place may take figures of a visitor's own (docs/AVATARS.md): a
// denizen is drawn as a figure from a file they brought. A figure is known by
// its hash, 64 hex characters, and a wearer names theirs in what they enter()
// as: net.enter({ name, colour, avatar: hash }, at). The others see it as
// person.appearance.avatar, and only where the server holds that figure. This
// file does the asking and the sending, and draws nothing.
//   net.on('watching', ({ avatars }) => ...); // null where the place takes none; otherwise { maxBytes, held: false }
//   net.on('welcome', ({ avatars }) => ...);  // the same, with held: whether the server holds the figure we entered in
//   net.avatars                               // the latest of those, while connected; null otherwise
//   net.sendAvatar(bytes)                     // send a figure's file (an ArrayBuffer or a typed array): anyone signed in
//                                             // may, before entering as well as after. A promise of
//                                             // { avatar: its hash, report: what the server's reader found }, or
//                                             // rejected with an Error whose message says why, for whoever chose the file
//   wwwadAvatarHash(value)                    // the value if it is a hash as one must be written, or null: use no other
//   wwwadAvatarAddress(url, hash)             // where the plain form of that figure is fetched from, by http(s), or null
// When `held` is false and there is a figure to wear, send its file, and when
// it is taken call enter() again as before: the client reconnects, and this
// time the others are told. One file is sent at a time. A message from the
// server may quote a name from the file: show it as text.
//
// Everything that arrives is untrusted, including names and chat. This file
// checks shapes and types; it does not escape anything. Put text on the page
// with textContent or canvas fillText, never innerHTML. Before that, pass a
// name through wwwadCleanName and a colour through wwwadCleanColour (below):
// this site's server cleans them too, but another site's server may not.
// ===========================================================================

const WWWAD_PROTOCOL = 1;
const WWWAD_NAME_LENGTH = 24, WWWAD_SAY_LENGTH = 280;       // the same limits as the server's

// One line of ordinary characters: no control characters, no invisible ones, none that reverse the direction of the text around them.
// White space becomes spaces first (a line break is in the range removed next, and words either side of one must not be joined);
// runs of spaces are closed up last, since taking a character out can leave a space on each side of where it was.
function wwwadCleanText(text, maxLength) {
  return (typeof text === 'string' ? text : '').replace(/\s/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/ +/g, ' ').trim().slice(0, maxLength).trim();
}
function wwwadCleanName(name) { return wwwadCleanText(name, WWWAD_NAME_LENGTH) || 'Visitor'; }
function wwwadCleanColour(colour, otherwise) {              // '#rrggbb' in lower case, or the fallback: safe to put in a style
  return typeof colour === 'string' && /^#[0-9a-f]{6}$/i.test(colour) ? colour.toLowerCase() : (otherwise || '#f5f0e4');
}

// A figure's hash as it must be written, the SHA-256 of its file in lower-case hex, or null for anything else at all.
function wwwadAvatarHash(value) { return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? value : null; }
// Where the plain form of a figure is fetched from: "avatar/<hash>" beside the server's WebSocket address `url`, by http or https.
function wwwadAvatarAddress(url, hash) {
  if (!wwwadAvatarHash(hash)) return null;
  let whole; try { whole = new URL('avatar/' + hash, url); } catch (err) { return null; }
  if (whole.protocol !== 'ws:' && whole.protocol !== 'wss:') return null;
  whole.protocol = whole.protocol === 'wss:' ? 'https:' : 'http:';
  return whole.href;
}

function wwwadConnect(options) {
  const url = options.url;
  const WS = options.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
  const sendEveryMs = options.sendEveryMs || 100;
  const firstTries = options.firstTries === undefined ? 3 : options.firstTries;      // tries before deciding there is no server here
  const retryBaseMs = options.retryBaseMs || 1000, retryMaxMs = options.retryMaxMs || 30000;
  const sendAvatarMs = options.sendAvatarMs || 90000;      // how long sending a figure's file may take, from the asking to the answer

  const listeners = {};
  const people = new Map();                                // id -> person, everyone else who is present
  let socket = null, state = 'closed', you = null, me = null;
  let account = null, signIn = false;                      // who the server says we are signed in as, and whether this site has sign-in
  let voice = null;                                        // the place's settings for voice, as "welcome" gave them, or null: no voice here
  let avatars = null;                                      // what "welcome" said of avatars, or null: this place takes none
  let changing = false;                                    // true from enter() by someone already present (a new name, colour or figure) until they are back in, or the connection fails
  let sending = null;                                      // a figure's file on its way: { bytes, resolve, reject, timer, socket (once its connection is asked for and given) }
  let watchers = 0, clearing = false;                      // how many are watching; and whether the 'leave' events now being sent are a clear-out and not people leaving
  let wanted = null;                                       // what enter() asked for, kept so a reconnect can ask again
  let latest = null, sent = null;                          // newest position from move(), and the last one sent
  let everOpened = false, failures = 0, retryTimer = null, sendTimer = null, finished = false;

  const emit = (type, data) => { for (const fn of listeners[type] || []) { try { fn(data); } catch (err) { console.error(err); } } };
  const setState = (s) => { if (s !== state) { state = s; emit('status', { state }); } };
  const send = (message) => { if (socket && socket.readyState === 1) socket.send(JSON.stringify(message)); };

  const isNumber = (n) => typeof n === 'number' && isFinite(n);
  const isPosition = (p) => Array.isArray(p) && p.length === 3 && p.every(isNumber);
  const isId = (id) => typeof id === 'number' || typeof id === 'string';
  function asPerson(m) {                                   // a person as the server describes them, or null if it makes no sense
    if (!m || !isId(m.id) || !isPosition(m.p)) return null;
    const a = m.appearance && typeof m.appearance === 'object' ? m.appearance : {};
    return { id: m.id, appearance: a, p: m.p.slice(), yaw: isNumber(m.yaw) ? m.yaw : 0, pitch: isNumber(m.pitch) ? m.pitch : 0,      // a server that knows nothing of pitch sends none: level
      bot: m.bot === true };                               // only the server can say this: it is beside the appearance, not in it, and a person's hello cannot set it
  }

  // What "welcome" says of voice, or null if it says nothing or says nonsense. A page offers voice only where this is not null.
  function asVoice(v) {
    if (!v || typeof v !== 'object' || !isNumber(v.radius) || v.radius <= 0) return null;
    const positive = (n, otherwise) => (isNumber(n) && n > 0 ? n : otherwise);
    return { radius: v.radius, voices: Math.max(1, Math.floor(positive(v.voices, 4))), bytesPerSecond: positive(v.bytes_per_second, 6000), messageBytes: positive(v.message_bytes, 1200) };
  }
  // What "watching" and "welcome" say of avatars, or null if they say nothing or say nonsense. A page offers them only where
  // this is not null. Only "welcome" says whether a figure is held: until then it is taken not to be.
  function asAvatars(a) {
    if (!a || typeof a !== 'object' || !isNumber(a.max_bytes) || a.max_bytes <= 0) return null;
    return { maxBytes: a.max_bytes, held: a.held === true };
  }
  // The address of a second connection (for voice, or to send a figure) as the server gave it, made whole against this
  // connection's own, or null if it is not one to open: only ws: and wss: are, whatever a server says.
  function socketAddress(given) {
    if (typeof given !== 'string' || !given) return null;
    let whole; try { whole = new URL(given, url); } catch (err) { return null; }
    return whole.protocol === 'ws:' || whole.protocol === 'wss:' ? whole.href : null;
  }

  function forgetEveryone() {
    clearing = true;
    for (const person of people.values()) emit('leave', person);
    clearing = false;
    people.clear(); you = null; me = null; sent = null; voice = null; avatars = null;
    if (watchers) { watchers = 0; emit('watchers', { n: 0 }); }
  }
  // The connection has gone, or we are letting go of it: a file whose own connection was asked for on it, and not yet given,
  // will never be answered. (Not done on "welcome", which comes on the same connection: someone signed in may ask before it.)
  function sendingLost() { if (sending && !sending.socket) sendingOver('reject', new Error('the connection to the server was lost')); }
  function hello() {
    send({ type: 'hello', v: WWWAD_PROTOCOL, appearance: wanted.appearance, at: latest || wanted.at });
  }

  function receive(event) {
    let m; try { m = JSON.parse(event.data); } catch (err) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.type === 'welcome' && isId(m.you)) {
      forgetEveryone();
      you = m.you; me = { id: you, appearance: wanted ? wanted.appearance : {} }; voice = asVoice(m.voice); avatars = asAvatars(m.avatars);
      for (const each of Array.isArray(m.people) ? m.people : []) { const person = asPerson(each); if (person && person.id !== you) people.set(person.id, person); }
      changing = false;
      setState('present');
      emit('welcome', { you, p: isPosition(m.p) ? m.p : null, yaw: isNumber(m.yaw) ? m.yaw : 0, pitch: isNumber(m.pitch) ? m.pitch : 0, people: [...people.values()], voice, avatars });
      for (const person of people.values()) emit('join', person);
      if (isNumber(m.watchers)) { watchers = m.watchers; emit('watchers', { n: watchers }); }
    } else if (m.type === 'watching') {                    // who is here, as a watcher is shown them
      if (you !== null) return;
      forgetEveryone();
      for (const each of Array.isArray(m.people) ? m.people : []) { const person = asPerson(each); if (person) people.set(person.id, person); }
      account = m.account && typeof m.account === 'object' ? { name: typeof m.account.name === 'string' ? m.account.name : '' } : null;
      signIn = m.sign_in === true;
      avatars = asAvatars(m.avatars);                      // the site takes avatars: said to everyone, so that one can be chosen and looked at before joining in
      emit('watching', { people: [...people.values()], account, signIn, avatars });
      for (const person of people.values()) emit('join', person);
    } else if (m.type === 'watchers') {
      if (isNumber(m.n)) { watchers = m.n; emit('watchers', { n: watchers }); }
    } else if (m.type === 'join') {
      const person = asPerson(m);
      if (person && person.id !== you && !people.has(person.id)) { people.set(person.id, person); emit('join', person); }
    } else if (m.type === 'move') {
      const person = people.get(m.id);
      if (person && isPosition(m.p)) { person.p = m.p.slice(); if (isNumber(m.yaw)) person.yaw = m.yaw; if (isNumber(m.pitch)) person.pitch = m.pitch; emit('move', person); }
    } else if (m.type === 'say') {
      const person = m.id === you ? me : people.get(m.id);
      if (person && typeof m.text === 'string') emit('say', { person, text: m.text, t: isNumber(m.t) ? m.t : Date.now(), mine: m.id === you });
    } else if (m.type === 'leave') {
      const person = people.get(m.id);
      if (person) { people.delete(m.id); emit('leave', person); }
    } else if (m.type === 'voice') {                       // the answer to askForVoice()
      const address = you !== null && voice ? socketAddress(m.url) : null;
      if (address) emit('voice', { url: address });
    } else if (m.type === 'avatar') {                      // the answer to the asking in sendAvatar(): where to send the file
      const address = sending && !sending.socket ? socketAddress(m.url) : null;
      if (address) sendFile(address);
    } else if (m.type === 'error') {
      if (m.code === 'not_signed_in') wanted = null;       // do not ask again on every reconnect
      // An error does not say what it answers. While a file waits to be sent, one of these is taken to be about that (the
      // first is also what chatting too fast gets, in the moment between asking and being answered: then the file is to be sent again).
      if (sending && !sending.socket && ['slow_down', 'no_avatars', 'not_here', 'not_signed_in'].includes(m.code)) sendingOver('reject', new Error(String(m.message)));
      emit('error', { code: String(m.code), message: String(m.message) });
    }                                                      // anything else is from a newer server: ignore it
  }

  // --- sending a figure's file: asked for on this connection, sent on one of its own, which the server closes after answering ---
  function sendingOver(how, value) {                       // 'resolve' or 'reject' the promise sendAvatar() gave, and let go of everything
    const was = sending; if (!was) return;
    sending = null; clearTimeout(was.timer);
    if (was.socket) { was.socket.onopen = was.socket.onmessage = was.socket.onclose = was.socket.onerror = null; try { was.socket.close(); } catch (err) { /* already closed */ } }
    was[how](value);
  }
  function sendFile(address) {
    let s; try { s = new WS(address); } catch (err) { sendingOver('reject', new Error('the file could not be sent')); return; }
    sending.socket = s;
    s.onopen = () => { try { s.send(sending.bytes); } catch (err) { sendingOver('reject', new Error('the file could not be sent')); } };
    s.onmessage = (event) => {
      let m; try { m = JSON.parse(event.data); } catch (err) { m = null; }
      if (m && m.type === 'taken' && wwwadAvatarHash(m.avatar)) sendingOver('resolve', { avatar: m.avatar, report: m.report && typeof m.report === 'object' ? m.report : {} });
      else sendingOver('reject', new Error(m && m.type === 'refused' && typeof m.reason === 'string' ? m.reason : 'the server gave an answer that makes no sense'));
    };
    s.onclose = () => { if (sending && sending.socket === s) sendingOver('reject', new Error('the server closed the connection without an answer')); };
    s.onerror = () => {};                                  // a close always follows
  }
  function sendAvatar(bytes) {
    return new Promise((resolve, reject) => {
      const size = bytes && typeof bytes.byteLength === 'number' ? bytes.byteLength : -1;
      if (!avatars) reject(new Error('this place takes no avatars'));
      else if (you === null && !account) reject(new Error('sign in first'));       // the server takes a file from anyone signed in, in the place yet or not
      else if (size < 0) reject(new Error('that is not a file'));
      else if (size > avatars.maxBytes) reject(new Error('file: ' + size + ' bytes, limit ' + avatars.maxBytes));       // worded as the server's reader words it; it would close the connection on one this big
      else if (sending) reject(new Error('another file is still being sent'));
      else {
        sending = { bytes, resolve, reject, socket: null, timer: setTimeout(() => sendingOver('reject', new Error('the server did not answer in time')), sendAvatarMs) };
        send({ type: 'avatar' });
      }
    });
  }

  function open() {
    if (finished || !url || !WS) return;
    clearTimeout(retryTimer);
    setState('connecting');
    let s;
    try { s = options.headers ? new WS(url, { headers: options.headers }) : new WS(url); } catch (err) { closed(null); return; }
    socket = s;
    s.onopen = () => { if (s !== socket) return; everOpened = true; failures = 0; setState('open'); if (wanted) hello(); };
    s.onmessage = (event) => { if (s === socket) receive(event); };
    s.onclose = () => closed(s);
    s.onerror = () => {};                                  // a close always follows
  }
  function closed(s) {
    if (s !== socket && s !== null) return;                // an old socket we already let go of
    socket = null;
    changing = false;                                      // if they were on their way back in, they are not now: this is a connection lost
    setState('closed');                                    // status first, so a site can tell "everyone left" from "we lost the server"
    forgetEveryone(); sendingLost();
    if (finished) return;
    failures++;
    if (!everOpened && failures >= firstTries) return;     // there is no server here; stop asking
    const wait = Math.min(retryMaxMs, retryBaseMs * Math.pow(2, failures - 1)) * (0.75 + Math.random() * 0.5);
    retryTimer = setTimeout(open, wait);
  }
  function drop() {                                        // let go of the current socket without waiting for its close event
    const s = socket; socket = null;
    if (s) { s.onopen = s.onmessage = s.onclose = s.onerror = null; try { s.close(); } catch (err) { /* already closed */ } }
  }

  sendTimer = setInterval(() => {
    if (you === null || !latest) return;
    if (sent && Math.abs(latest.p[0] - sent.p[0]) < 0.01 && Math.abs(latest.p[1] - sent.p[1]) < 0.01 && Math.abs(latest.p[2] - sent.p[2]) < 0.01 && Math.abs(latest.yaw - sent.yaw) < 0.5 && Math.abs((latest.pitch || 0) - (sent.pitch || 0)) < 0.5) return;
    sent = latest;
    send({ type: 'move', p: sent.p, yaw: sent.yaw, pitch: sent.pitch || 0 });
  }, sendEveryMs);
  if (sendTimer && sendTimer.unref) sendTimer.unref();     // in Node, do not keep the process alive for this

  open();

  return {
    on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); return this; },
    get state() { return state; },
    get you() { return you; },
    get people() { return [...people.values()]; },
    get watchers() { return watchers; },
    get account() { return account; },
    get signIn() { return signIn; },
    get voice() { return voice; },
    get avatars() { return avatars; },
    get changing() { return changing; },                   // on the way back in after enter() by someone already present: for the voice code, which keeps a microphone open across it
    sendAvatar,
    get clearing() { return clearing; },                   // true inside a 'leave' event that is the list being emptied (we left, joined, or lost the server)
    enter(appearance, at) {
      wanted = { appearance: appearance || {}, at: at || null }; latest = at || null; sent = null;
      if (you !== null) { changing = true; drop(); forgetEveryone(); sendingLost(); failures = 0; open(); }      // already present under another name: start again
      else if (socket && socket.readyState === 1) hello();
      else if (!socket) { failures = 0; open(); }
    },
    move(p, yaw, pitch) { latest = { p: [+p[0].toFixed(2), +p[1].toFixed(2), +p[2].toFixed(2)], yaw: +yaw.toFixed(1), pitch: +(pitch || 0).toFixed(1) }; },
    say(text) { if (you !== null) send({ type: 'say', text: String(text) }); return you !== null; },
    askForVoice() { const can = you !== null && voice !== null; if (can) send({ type: 'voice' }); return can; },
    leave() {
      wanted = null; latest = null; changing = false;
      if (you === null) return;
      drop(); setState('closed'); forgetEveryone(); sendingLost(); failures = 0; open();
    },
    close() { finished = true; changing = false; clearTimeout(retryTimer); clearInterval(sendTimer); drop(); setState('closed'); forgetEveryone(); sendingOver('reject', new Error('the connection was closed')); },
  };
}

if (typeof module === 'object' && module.exports) module.exports = { wwwadConnect, wwwadCleanText, wwwadCleanName, wwwadCleanColour, wwwadAvatarHash, wwwadAvatarAddress, WWWAD_PROTOCOL, WWWAD_NAME_LENGTH, WWWAD_SAY_LENGTH };
