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
//   net.on('watching', ({ people, account, signIn }) => ...);   // connected, as a watcher: see below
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

function wwwadConnect(options) {
  const url = options.url;
  const WS = options.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
  const sendEveryMs = options.sendEveryMs || 100;
  const firstTries = options.firstTries === undefined ? 3 : options.firstTries;      // tries before deciding there is no server here
  const retryBaseMs = options.retryBaseMs || 1000, retryMaxMs = options.retryMaxMs || 30000;

  const listeners = {};
  const people = new Map();                                // id -> person, everyone else who is present
  let socket = null, state = 'closed', you = null, me = null;
  let account = null, signIn = false;                      // who the server says we are signed in as, and whether this site has sign-in
  let voice = null;                                        // the place's settings for voice, as "welcome" gave them, or null: no voice here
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
  // The address of a voice connection as the server gave it, made whole against this connection's own, or null if it is not one
  // to open: only ws: and wss: are, whatever a server says.
  function voiceAddress(given) {
    if (typeof given !== 'string' || !given) return null;
    let whole; try { whole = new URL(given, url); } catch (err) { return null; }
    return whole.protocol === 'ws:' || whole.protocol === 'wss:' ? whole.href : null;
  }

  function forgetEveryone() {
    clearing = true;
    for (const person of people.values()) emit('leave', person);
    clearing = false;
    people.clear(); you = null; me = null; sent = null; voice = null;
    if (watchers) { watchers = 0; emit('watchers', { n: 0 }); }
  }
  function hello() {
    send({ type: 'hello', v: WWWAD_PROTOCOL, appearance: wanted.appearance, at: latest || wanted.at });
  }

  function receive(event) {
    let m; try { m = JSON.parse(event.data); } catch (err) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.type === 'welcome' && isId(m.you)) {
      forgetEveryone();
      you = m.you; me = { id: you, appearance: wanted ? wanted.appearance : {} }; voice = asVoice(m.voice);
      for (const each of Array.isArray(m.people) ? m.people : []) { const person = asPerson(each); if (person && person.id !== you) people.set(person.id, person); }
      setState('present');
      emit('welcome', { you, p: isPosition(m.p) ? m.p : null, yaw: isNumber(m.yaw) ? m.yaw : 0, pitch: isNumber(m.pitch) ? m.pitch : 0, people: [...people.values()], voice });
      for (const person of people.values()) emit('join', person);
      if (isNumber(m.watchers)) { watchers = m.watchers; emit('watchers', { n: watchers }); }
    } else if (m.type === 'watching') {                    // who is here, as a watcher is shown them
      if (you !== null) return;
      forgetEveryone();
      for (const each of Array.isArray(m.people) ? m.people : []) { const person = asPerson(each); if (person) people.set(person.id, person); }
      account = m.account && typeof m.account === 'object' ? { name: typeof m.account.name === 'string' ? m.account.name : '' } : null;
      signIn = m.sign_in === true;
      emit('watching', { people: [...people.values()], account, signIn });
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
      const address = you !== null && voice ? voiceAddress(m.url) : null;
      if (address) emit('voice', { url: address });
    } else if (m.type === 'error') {
      if (m.code === 'not_signed_in') wanted = null;       // do not ask again on every reconnect
      emit('error', { code: String(m.code), message: String(m.message) });
    }                                                      // anything else is from a newer server: ignore it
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
    setState('closed');                                    // status first, so a site can tell "everyone left" from "we lost the server"
    forgetEveryone();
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
    get clearing() { return clearing; },                   // true inside a 'leave' event that is the list being emptied (we left, joined, or lost the server)
    enter(appearance, at) {
      wanted = { appearance: appearance || {}, at: at || null }; latest = at || null; sent = null;
      if (you !== null) { drop(); forgetEveryone(); failures = 0; open(); }      // already present under another name: start again
      else if (socket && socket.readyState === 1) hello();
      else if (!socket) { failures = 0; open(); }
    },
    move(p, yaw, pitch) { latest = { p: [+p[0].toFixed(2), +p[1].toFixed(2), +p[2].toFixed(2)], yaw: +yaw.toFixed(1), pitch: +(pitch || 0).toFixed(1) }; },
    say(text) { if (you !== null) send({ type: 'say', text: String(text) }); return you !== null; },
    askForVoice() { const can = you !== null && voice !== null; if (can) send({ type: 'voice' }); return can; },
    leave() {
      wanted = null; latest = null;
      if (you === null) return;
      drop(); setState('closed'); forgetEveryone(); failures = 0; open();
    },
    close() { finished = true; clearTimeout(retryTimer); clearInterval(sendTimer); drop(); setState('closed'); forgetEveryone(); },
  };
}

if (typeof module === 'object' && module.exports) module.exports = { wwwadConnect, wwwadCleanText, wwwadCleanName, wwwadCleanColour, WWWAD_PROTOCOL, WWWAD_NAME_LENGTH, WWWAD_SAY_LENGTH };
