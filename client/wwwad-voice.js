// ===========================================================================
// World-wide WAD voice: hearing the people near you, and being heard by them.
//
// The server passes sound between people who are near each other and never
// opens it (docs/PROTOCOL.md, "Voice"). Everything else is here: the
// microphone, deciding when someone is speaking, packing their voice small
// (Opus), and unpacking and playing everyone else's, each at a volume that
// falls away with distance, from the side its speaker is on, with the place
// answering (reverb). docs/VOICE.md, "The page's side", is the guide.
//
// Nothing is sent from the microphone until speak(true) is called, and the
// browser asks the visitor as well. Listening needs no microphone.
//
// This file draws nothing and knows nothing of any place: it is given the
// connection and where people are. The controls a visitor sees are in
// wwwad-sound.js, which a site may use or replace. It needs a browser with
// Web Audio and WebCodecs; where those are missing it says so through
// `notice` and does nothing.
//
// It began in Amagasa Street (19 December 2026), was brought to Nerathis as a
// second site, and came here on 21 December 2026.
//
//   const voice = wwwadVoice({
//     client,                               // from wwwadConnect: tells us of voice in 'welcome', and asks for a voice connection
//     me: () => [x, y, z],                  // where the visitor is. Height counts: a voice fades with distance in a straight
//                                           // line, as the server measures earshot
//     where: (id) => [x, y, z] or null,     // where someone else is (as the site draws them: wwwadVisitors' eased positions do)
//     right: () => [x, y, z],               // optional: the way the visitor's right-hand side points (any length). With it, a
//                                           // voice comes from the side its speaker is on; without it, from the middle
//     fullWithin: 1.5,                      // optional: metres. Nearer than this a voice is at full volume
//     tune: { reverb: 0.15, ... },          // optional: this site's own values for the numbers below (TUNE), by key. This is
//                                           // where a site says how much its place echoes. What "Copy settings as JSON" in the
//                                           // sound menu gives can be given here whole: a key that is not one of TUNE's is not
//                                           // looked at. (How loud voices are is not said here but to the sound controls, as
//                                           // their `mix`, which takes that same JSON.) A value for one of TUNE's keys that
//                                           // does not fit its range is not used, and a console warning names it
//     between: ({ id, me, them, distance, distanceLevel }) => null or { level, gain, lowpassHz, highpassHz, stereo, reverb },
//                                           // optional: what lies between the visitor and someone they hear, by this site's own
//                                           // geometry: a wall, a floor, a shut door, a radio. Asked for every 20 ms of each
//                                           // voice. "What lies between two people", below, has what each number does
//     changed: (what) => {},                // optional: told when `available`, `listening` or `sending` has changed; what is
//                                           // 'dropped' when the microphone was let go because the visitor stopped being a denizen
//     notice: (text) => {},                 // optional: something the visitor should be told (a browser that cannot do it)
//   });
//   voice.available                         // true while the visitor is a denizen and the place has voice (and for the moment it
//                                           // takes someone speaking to come back in under a new name, colour or figure)
//   voice.listen(on), voice.listening       // hear the people nearby, or not. Call it from a press or a key: a browser will not
//                                           // start sound before one
//   voice.speak(on), voice.sending          // open the microphone, or let it go. A promise: it fails with an Error whose message
//                                           // can be shown when the microphone cannot be had
//   voice.beingSent                         // true while the visitor is speaking and it is going out
//   voice.hearing()                         // who is being heard now: [{ distance, level, side, distanceLevel, between, gain,
//                                           // lowpassHz, highpassHz, direct }], the last six for what the site's `between` is doing
//   voice.wake()                            // call at a press or a key while listening: a browser may hold sound back until one
//   voice.TUNE, voice.tune, voice.setTune(key, value)       // the numbers that can be tuned, what they are now, and setting one
//   voice.stats()                           // counts, for a test or for someone looking into a fault
// ===========================================================================

function wwwadVoice(o) {
  const client = o.client;
  const STEP = 0.02;                                       // seconds of sound in one message: an Opus frame of 20 ms
  const FORMAT = 1;                                        // Opus, 48 kHz, one channel, 20 ms a frame: the only format there is so far
  // Playing. Sound is played a little behind its arrival, so that messages which come unevenly still play evenly. Measured on a
  // phone on mobile data (world-wide-wad's VOICE.md): 60 ms behind is too little, 120 covers all but a rare stall. After the
  // sound has run dry it is played further behind for a while, and comes back toward 120 at each new stretch of speech.
  const BEHIND = 0.12, BEHIND_MOST = 0.4, BEHIND_MORE = 0.06, BEHIND_LESS = 0.02;
  const PILE = 0.25;                                       // sound queued more than this far past its place arrived in a pile after a stall, and is thrown away
  const PAUSE_STEPS = 10;                                  // a silence this long (200 ms) or longer starts a new stretch of speech
  const FULL_WITHIN = o.fullWithin > 0 ? o.fullWithin : 1.5;       // metres: nearer than this a voice is at full volume; from here it falls away to nothing at the place's radius
  // Which side a voice comes from. Someone straight to the right is at full volume in the right ear and less in the left (the
  // far ear's share is one of the numbers below). Someone straight ahead, or straight behind, is the same in both: ahead
  // cannot be told from behind. Nobody is made louder by it, only the far ear quieter. Nearer than SIDE_FROM a voice is in the
  // middle, since two people standing on one spot have no side; by SIDE_BY it is fully to its side.
  const SIDE_FROM = 0.4, SIDE_BY = 1.6;

  // --- the numbers that can be tuned ----------------------------------------------------------------------------------
  // Each can be given by the site (`tune`), and tried by its owner in the sound menu's "Tuning" (wwwad-sound.js), which is
  // shown only at the address ?sound=tune and remembers nothing. The far ear's numbers are Giles's, by ear on headphones (20 December 2026), "a starting point"; the
  // reverb's here are guesses, for a site that gives none of its own.
  const TUNE = [
    // Every voice, times this. With the sound controls (wwwad-sound.js) it is the site's own level for voices, which a site
    // gives to them as `mix`, times the visitor's slider: each goes to double, so this goes to four.
    { key: 'volume', label: 'Voice volume', min: 0, max: 4, step: 0.05, value: 1 },
    { key: 'farEar', label: 'Far ear volume', min: 0, max: 1, step: 0.05, value: 0.3 },                   // the far ear's share of someone square to one side: 1 is no stereo, 0 is all in one ear
    { key: 'farDelay', label: 'Far ear delay', value: true },                                             // the far ear also hears them a moment later, as ears do
    { key: 'farDelayMs', label: 'Far ear delay, ms', min: 0.1, max: 1.5, step: 0.1, value: 1 },           // how much later, for someone square to one side
    // Reverb: the place answering a voice. Made in the page, from noise that dies away (no recording of a real room).
    { key: 'reverb', label: 'Reverb amount', min: 0, max: 1.5, step: 0.05, value: 0.25 },                 // how loud the echo is beside the voice itself; 0 is none, and costs nothing
    { key: 'reverbSeconds', label: 'Reverb length, seconds', min: 0.2, max: 5, step: 0.1, value: 1.2 },   // how long it takes to die away
    { key: 'reverbBright', label: 'Reverb brightness, Hz', min: 500, max: 12000, step: 100, value: 4000 },       // what is above this is dulled: stone is bright, cloth and rain are not
    { key: 'reverbDelayMs', label: 'Reverb starts after, ms', min: 0, max: 100, step: 5, value: 20 },     // a gap before the echo begins, which keeps words clear
    // Far-off voices are more echo and less voice, as in a real place: the echo fades with distance more slowly than the voice,
    // and both are gone at the edge of earshot. 1 is "as the voice does"; lower carries the echo further.
    { key: 'reverbFar', label: 'Reverb fades with distance (1 as the voice, less carries)', min: 0.2, max: 1, step: 0.05, value: 0.5 },
  ];
  const tune = {};
  const fits = (def, value) => (typeof def.value === 'boolean' ? typeof value === 'boolean' : typeof value === 'number' && isFinite(value) && value >= def.min && value <= def.max);
  // A site's own value for one of these that does not fit is not used, and the page says so: dropped in silence, an owner's
  // number would be lost without a sign (settings copied under an older range, say, on a site that has moved its pin). A
  // warning and not a stop, since the place still sounds as the shared code makes it; the tests count a warning as a failure.
  for (const def of TUNE) {
    const given = o.tune ? o.tune[def.key] : undefined;
    if (given !== undefined) {
      if (fits(def, given)) def.value = given;
      else console.warn('wwwadVoice: tune.' + def.key + ' is not used: it must be ' + (typeof def.value === 'boolean' ? 'true or false' : 'a number from ' + def.min + ' to ' + def.max) + '. The shared value, ' + def.value + ', is kept');
    }
    tune[def.key] = def.value;
  }
  function setTune(key, value) {
    const def = TUNE.find((d) => d.key === key);
    if (!def || !fits(def, value)) return false;
    tune[key] = value; retune();
    return true;
  }
  // Sending. The gate decides whether the visitor is speaking, from how loud each 20 ms is against the room's own noise, which it
  // follows: a phone turns a quiet room up a long way, so no fixed level would do (measured, the same note).
  const GATE_ABOVE = 3.2;                                  // speaking is this many times the room's level (10 dB)
  const GATE_LEAST = 0.004;                                // and never less than this (-48 dB), however quiet the room
  const GATE_HOLD = 25;                                    // messages (half a second) sent on after the last loud one, so the end of a word is not cut
  const GATE_BEFORE = 3;                                   // messages from just before the first loud one that are sent too, so the start is not cut

  // --- what lies between two people ------------------------------------------------------------------------------------
  // A site may say, for each voice, what its own geometry puts between the visitor and the speaker: `between`, which is given
  // { id, me, them, distance, distanceLevel } and returns nothing (a clear path: the voice is played as it always was) or some
  // of these. docs/VOICE.md, "What lies between two people", is the guide.
  //   gain        0 to 1. Multiplies the voice and what it sends to the echo alike. A wall, a floor; 0 is a shut door
  //   lowpassHz   200 to 20000. What is above this is dulled, by 12 dB an octave, in the voice and in its echo alike
  //   level       0 to 1. Takes the place of what distance would make it (distanceLevel). `gain` still multiplies it
  //   highpassHz  20 to 5000. What is below this is thinned, likewise: with lowpassHz, the narrow band of a radio
  //   stereo      0 to 1. Multiplies how far to one side the voice is put. 0 is the middle of the head, with no far-ear delay
  //   reverb      0 to 1. Multiplies what this voice sends to the echo, after `gain`. 0 is a dry voice
  // me and them are what the site's own `me` and `where` gave a moment before; distance is the straight line between them;
  // distanceLevel is how loud distance alone would make this voice, 0 to 1; id is the speaker's, for a site that keeps what it
  // worked out for them. It is not asked about someone whose place is not known, nor about someone beyond the radius: they
  // are played at nothing. Without `between`, none of this is in the page's sound at all.
  const between = typeof o.between === 'function' ? o.between : null;
  const BETWEEN = { level: [0, 1], gain: [0, 1], lowpassHz: [200, 20000], highpassHz: [20, 5000], stereo: [0, 1], reverb: [0, 1] };
  const SOON = 0.04;                                       // seconds: sound that will be playing this soon is counted as playing (volume, below)
  // A function that throws, or returns what it may not, is told of once for each kind of fault, and that voice is played as
  // if it had returned nothing: a site's mistake should not take voice away. The tests count a warning as a failure.
  const complained = new Set();
  function complain(kind, text) {
    if (complained.has(kind)) return;
    complained.add(kind); console.warn('wwwadVoice: between ' + text + '. That voice is played as if it had returned nothing');
  }
  // Ask the site about one voice. Gives null for a clear path, or every number with what was left out filled in (but for
  // `level`, which stays undefined: left out, distance decides).
  function ask(s, a, b, d, distanceLevel) {
    let said;
    try { said = between({ id: s.id, me: a, them: b, distance: d, distanceLevel }); }
    catch (err) { complain('threw', 'threw an error (' + (err && err.message) + ')'); return null; }
    if (said === null || said === undefined) return null;
    if (typeof said !== 'object') { complain('shape', 'returned a ' + typeof said + ', where it must return nothing or an object'); return null; }
    for (const key of Object.keys(said)) {
      const range = BETWEEN[key], value = said[key];
      if (!range) { complain('key ' + key, 'returned "' + key + '", which is not one of ' + Object.keys(BETWEEN).join(', ')); return null; }
      if (value === undefined || value === null) continue;
      if (typeof value !== 'number' || !isFinite(value) || value < range[0] || value > range[1]) { complain('value ' + key, 'returned ' + key + ': ' + String(value) + ', which must be a number from ' + range[0] + ' to ' + range[1]); return null; }
    }
    const or = (value, otherwise) => (value === undefined || value === null ? otherwise : value);
    return { level: or(said.level, undefined), gain: or(said.gain, 1), lowpassHz: or(said.lowpassHz, Infinity), highpassHz: or(said.highpassHz, 0), stereo: or(said.stereo, 1), reverb: or(said.reverb, 1) };
  }

  let settings = null;                                     // the place's voice settings while we are a denizen where there is voice, else null
  let listening = false, sending = false;                  // what has been asked for: to hear, and to be heard
  let socket = null, asked = false, retryTimer = null, retries = 0;
  let ctx = null, out = null, meter = null, ears = null;   // one AudioContext for voice, apart from any sound of the site's own
  let reverb = null;                                       // { into, wait, room, tone, wet, seconds, joined }: one echo, shared by every voice
  let mic = null;                                          // { stream, source, node, silent, encoder } while the microphone is open
  const speakers = new Map();                              // id -> what is needed to play one person's voice
  const count = { sent: 0, sentBytes: 0, heldBack: 0, received: 0, played: 0, dry: 0, thrownAway: 0, opened: 0 };

  const changed = (what) => { if (o.changed) o.changed(what); };
  const say = (text) => { if (o.notice) o.notice(text); };

  // --- the voice connection ---------------------------------------------------------------------------------
  // It is wanted while the visitor is listening or speaking. The server gives an address to open, good once: when the connection drops we ask again.
  const wanted = () => !!settings && (listening || sending);
  function connect() {
    clearTimeout(retryTimer);
    if (!wanted() || socket || asked) return;
    asked = client.askForVoice();                          // the answer comes as a 'voice' event
    if (asked) retryTimer = setTimeout(() => { asked = false; connect(); }, 5000);       // no answer: ask again
  }
  function opened(url) {
    asked = false; clearTimeout(retryTimer);
    if (!wanted() || socket) return;
    let s; try { s = new WebSocket(url); } catch (err) { later(); return; }
    s.binaryType = 'arraybuffer'; socket = s;
    s.onopen = () => { if (s === socket) { retries = 0; count.opened++; } };
    s.onmessage = (event) => { if (s === socket && event.data instanceof ArrayBuffer) arrived(event.data); };
    s.onclose = () => { if (s === socket) { socket = null; later(); } };
    s.onerror = () => {};                                  // a close always follows
  }
  function later() {                                       // try again, a little later each time, for as long as it is wanted
    clearTimeout(retryTimer);
    if (!wanted()) return;
    retries++;
    retryTimer = setTimeout(connect, Math.min(30000, 1000 * Math.pow(2, Math.min(retries, 5))) * (0.75 + Math.random() * 0.5));
  }
  function disconnect() {
    clearTimeout(retryTimer); asked = false;
    const s = socket; socket = null;
    if (s) { s.onopen = s.onmessage = s.onclose = s.onerror = null; try { s.close(); } catch (err) { /* already closed */ } }
    forgetSpeakers();
  }
  const settle = (what) => { if (wanted()) connect(); else disconnect(); changed(what); };

  client.on('welcome', ({ voice }) => { notHolding(); settings = voice || null; if (!settings) dropped(); else settle(); });
  // The moment someone stops being a denizen (they left, or the server went away, if only to restart) the microphone is let
  // go: nobody should find their microphone open again later without having asked. Coming back, they ask again. Listening
  // is only a wish, and takes up again by itself when they are a denizen once more.
  //
  // One case apart: a change the visitor has just made themselves, of name, colour or figure. The client comes back into the
  // place on a new connection to make it (client.changing), and is back within a second. The microphone is kept open across
  // that, for HOLD_MS at the most: they turned it on in this visit, have not turned it off, and never left. Nothing is sent
  // meanwhile, there being nowhere to send it. If they are not back in time, or the connection fails, it is let go as above.
  // (Until 30 December 2026 it was let go here too, and whoever put on a figure had to turn their microphone on again.)
  const HOLD_MS = 8000;
  let holding = null;
  function notHolding() { clearTimeout(holding); holding = null; }
  client.on('status', ({ state }) => {
    if (state === 'present') return;
    settings = null;
    if (client.changing && sending) {
      if (!holding) { holding = setTimeout(() => { holding = null; if (!settings) dropped(); }, HOLD_MS); disconnect(); changed(); }
      return;
    }
    notHolding(); dropped();
  });
  function dropped() { const was = sending; stopSending(was ? 'dropped' : undefined); }
  client.on('voice', ({ url }) => opened(url));
  client.on('leave', (person) => forgetSpeaker(person.id));

  // --- sound, shared by both directions ---------------------------------------------------------------------
  function audio() {                                       // made at the first press of a button: a browser will not start sound before one
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC({ sampleRate: 48000, latencyHint: 'interactive' });
      out = ctx.createGain(); meter = ctx.createAnalyser(); meter.fftSize = 2048;
      out.connect(ctx.destination); out.connect(meter);     // voices are played as loud as they arrive (Giles, having heard it: "about right as it was")
      // For a test, or someone looking into a fault: what goes to each ear.
      out.channelCount = 2; out.channelCountMode = 'explicit';
      const split = ctx.createChannelSplitter(2); out.connect(split);
      ears = [0, 1].map((ear) => { const a = ctx.createAnalyser(); a.fftSize = 2048; split.connect(a, ear); return a; });
      // The echo: every voice is sent into `into`, waits a moment, is answered by the room, dulled, and joins the voices.
      reverb = { into: ctx.createGain(), wait: ctx.createDelay(0.2), room: null, tone: ctx.createBiquadFilter(), wet: ctx.createGain(), seconds: 0, joined: false };
      reverb.tone.type = 'lowpass'; reverb.tone.connect(reverb.wet); reverb.wet.connect(out);
      retune();
    }
    if (ctx.state !== 'running') { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); }
    return ctx;
  }

  // Put the numbers into the sound. Called when the sound is first made and whenever a number changes.
  function retune() {
    if (!ctx) return;
    const now = ctx.currentTime;
    // Set outright, as every volume here is: see `ease`, below, for why nothing is asked to glide.
    out.gain.value = tune.volume;
    reverb.wet.gain.value = tune.reverb; reverb.tone.frequency.value = tune.reverbBright; reverb.wait.delayTime.value = tune.reverbDelayMs / 1000;
    if (reverb.seconds !== tune.reverbSeconds) {             // a room of another length is another room
      if (reverb.room) { reverb.wait.disconnect(); reverb.room.disconnect(); }
      reverb.room = ctx.createConvolver(); reverb.room.normalize = false; reverb.room.buffer = roomSound(tune.reverbSeconds); reverb.seconds = tune.reverbSeconds;
      reverb.wait.connect(reverb.room); reverb.room.connect(reverb.tone);
    }
    // With no echo asked for, nothing is sent to the room at all, so it costs nothing.
    if ((tune.reverb > 0) !== reverb.joined) { if (reverb.joined) reverb.into.disconnect(); else reverb.into.connect(reverb.wait); reverb.joined = !reverb.joined; }
    for (const s of speakers.values()) { s.set = undefined; volume(s, now); }       // a number was changed: its effect is wanted now, not glided to
  }
  // What a room of this length answers to a single clap: noise in each ear, different in each, dying away to a thousandth by
  // the end. Scaled so that a room of any length is as loud as any other, and REVERB AMOUNT means the same for all.
  function roomSound(seconds) {
    const n = Math.max(1, Math.round(seconds * ctx.sampleRate)), sound = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ear = 0; ear < 2; ear++) {
      const d = sound.getChannelData(ear); let energy = 0;
      for (let i = 0; i < n; i++) { d[i] = (Math.random() * 2 - 1) * Math.exp(-6.9 * i / n); energy += d[i] * d[i]; }
      const scale = 1 / Math.sqrt(energy); for (let i = 0; i < n; i++) d[i] *= scale;
    }
    return sound;
  }

  // --- listening --------------------------------------------------------------------------------------------
  // A message: four bytes for who is speaking (the server's), then what their page sent: one byte for the format, two that
  // count 20 ms steps since they began to send, and one Opus frame.
  function arrived(data) {
    if (data.byteLength < 8) return;
    const view = new DataView(data), id = view.getUint32(0), format = view.getUint8(4), step = view.getUint16(5);
    count.received++;
    if (!listening || format !== FORMAT || !('AudioDecoder' in window)) return;
    let s = speakers.get(id);
    if (!s) {
      // Their sound goes through one volume for distance, then one for each ear (and a delay for each, for the far ear), and the
      // two ears are joined into one stereo sound. Beside that it is sent to the echo, at a volume of its own.
      s = { id, decoder: null, input: ctx.createGain(), gain: ctx.createGain(), send: ctx.createGain(), left: ctx.createGain(), right: ctx.createGain(),
        leftLate: ctx.createDelay(0.01), rightLate: ctx.createDelay(0.01), both: ctx.createChannelMerger(2), steps: [], last: null, step: 0, next: 0, behind: BEHIND, played: 0 };
      s.gain.gain.value = 0; s.send.gain.value = 0;        // until their first sound says where they are (volume, below)
      s.input.connect(s.gain); s.gain.connect(s.left); s.gain.connect(s.right); s.left.connect(s.leftLate); s.right.connect(s.rightLate);
      s.leftLate.connect(s.both, 0, 0); s.rightLate.connect(s.both, 0, 1); s.both.connect(out);
      s.input.connect(s.send); s.send.connect(reverb.into);
      s.head = s.input;                                     // where their sound goes in
      if (between) {
        // What lies between: their sound is thinned, dulled and turned down before anything else is done to it, so that the
        // echo is sent what the ear is. A high-pass at nothing and a low-pass at half the sample rate let everything through.
        s.band = ctx.createBiquadFilter(); s.band.type = 'highpass'; s.band.Q.value = -3; s.band.frequency.value = 0;
        s.dull = ctx.createBiquadFilter(); s.dull.type = 'lowpass'; s.dull.Q.value = -3; s.dull.frequency.value = ctx.sampleRate / 2;
        s.wall = ctx.createGain();
        s.band.connect(s.dull); s.dull.connect(s.wall); s.wall.connect(s.input);
        s.head = s.band; s.queue = [];                      // queue: what the site said of each piece of their sound still to be played
      }
      try {
        s.decoder = new AudioDecoder({ output: (sound) => play(s, sound), error: () => forgetSpeaker(id) });
        s.decoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 });
      } catch (err) { say('This browser cannot play voice chat.'); return; }
      speakers.set(id, s);
    }
    // The count goes round after 65,535. Unwound here into one that only rises, so a pause can be told from the next message.
    // It also begins again at nothing when they turn their microphone off and on, and unwound that looks like a pause of up
    // to twenty-two minutes: play(), below, is where such a "pause" is not left.
    s.step = s.last === null ? 0 : s.step + (((step - s.last) & 0xffff) || 1);
    s.last = step;
    s.steps.push(s.step);                                  // the decoder gives its sound back in the order it was given the frames
    try { s.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: s.step * 20000, data: new Uint8Array(data, 7) })); }
    catch (err) { s.steps.pop(); }
  }
  function play(s, sound) {
    const frames = sound.numberOfFrames, rate = sound.sampleRate, samples = new Float32Array(frames);
    try { sound.copyTo(samples, { planeIndex: 0, format: 'f32-planar' }); } catch (err) { sound.close(); return; }
    sound.close();
    const step = s.steps.length ? s.steps.shift() : (s.playedStep || 0) + 1, gap = s.playedStep === undefined ? PAUSE_STEPS : step - s.playedStep;
    s.playedStep = step;
    if (!speakers.has(s.id) || !listening) return;
    const now = ctx.currentTime;
    // They paused: leave the same pause. But not one that would put this sound further ahead than sound is ever kept (the
    // test for a pile, below). That is no pause. Their count began again, because they turned the microphone off and on; or
    // it went round more than once while they were out of earshot; or this is a pile after a stall with a pause inside it.
    // Left as a pause, it had everything they said thrown away until the clock caught up with it, which after a microphone
    // was turned off and on was most of twenty-two minutes (found on 23 December 2026 by test/voices.test.cjs).
    if (gap > 1 && s.next + (gap - 1) * STEP <= now + s.behind + PILE) s.next += (gap - 1) * STEP;
    if (s.next < now + 0.005) {                            // nothing is waiting to be played
      if (gap === 1) { count.dry++; s.behind = Math.min(BEHIND_MOST, s.behind + BEHIND_MORE); }       // in the middle of speech: it ran dry, so play further behind for a while
      else if (gap >= PAUSE_STEPS) s.behind = Math.max(BEHIND, s.behind - BEHIND_LESS);                // a new stretch of speech: come back toward the usual
      s.next = now + s.behind;
    } else if (s.next > now + s.behind + PILE) { count.thrownAway++; return; }       // a pile arrived at once after a stall: sound that late is worth nothing
    volume(s, now, frames / rate);
    const buffer = ctx.createBuffer(1, frames, rate); buffer.copyToChannel(samples, 0);
    const source = ctx.createBufferSource(); source.buffer = buffer; source.connect(s.head); source.start(s.next);
    s.next += frames / rate; s.played++; count.played++;
    if (between && !again) again = setInterval(askAgain, STEP * 1000);
  }
  // A site that says what lies between two people is asked again every 20 ms for as long as any of a voice is still waiting
  // to be played, even when no more of it arrives: a door may shut on the last words of a sentence. (A browser slows a
  // page's timers when the page is not being looked at, to one a second: there, those last words may be shut out late.)
  let again = null;
  function askAgain() {
    const now = ctx ? ctx.currentTime : 0; let waiting = false;
    for (const s of speakers.values()) {
      if (s.next <= now) continue;
      waiting = true;
      if (performance.now() - s.asked >= STEP * 900) volume(s, now);       // not if their own sound has just asked
    }
    if (!waiting) { clearInterval(again); again = null; }
  }
  // How loud someone is: full when close, falling away evenly to nothing at the place's radius, which is where the server stops
  // sending them. Measured in a straight line, height included, as the server measures it in every place.
  // And which side they are on: -1 is straight to the visitor's left, 1 straight to the right, 0 ahead, behind, above or below.
  //
  // `queuing` is given when this is called for a piece of their sound about to be queued: how many seconds of it there are.
  function volume(s, now, queuing) {
    const a = o.me(), b = o.where(s.id);
    let level = 0, side = 0, d = null, distanceLevel = 0, said = null;
    if (a && b) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      d = Math.hypot(dx, dy, dz);
      if (settings) distanceLevel = Math.max(0, Math.min(1, (settings.radius - d) / Math.max(0.1, settings.radius - FULL_WITHIN)));
      // What the site says lies between them, if it says anything (ask, above). Its own level takes the place of distance's.
      if (between && settings && d <= settings.radius) said = ask(s, a, b, d, distanceLevel);
      level = said && said.level !== undefined ? said.level : distanceLevel;
      if (settings && d > SIDE_FROM) {
        // How much of the way to them is to the right: read off the visitor's right-hand side.
        let across = 0;
        if (o.right) { const r = o.right(), long = Math.hypot(r[0], r[1], r[2]); if (long > 0.001) across = (dx * r[0] + dy * r[1] + dz * r[2]) / long; }
        side = Math.max(-1, Math.min(1, across / d)) * Math.min(1, (d - SIDE_FROM) / (SIDE_BY - SIDE_FROM));
        if (said) side *= said.stereo;
      }
    }
    s.level = level; s.side = side; s.distance = d; s.distanceLevel = distanceLevel; s.between = said;
    s.me = a || null; s.them = b || null;                  // for stats(), so that a test can see where the page took the two to be
    let first = s.set === undefined;                       // their first sound: nothing to glide from
    if (first) s.set = {};
    let share = 1 / 3;                                     // how much of the way each number goes this time: see `ease`
    if (between) {
      // Here this is called by the clock as well as by their sound, so the share is worked out from how long it is since
      // the last time: a third for 20 ms, as it is when their sound alone calls it, and a change takes as long either way.
      const clock = performance.now();
      if (s.asked !== undefined) share = 1 - Math.pow(2 / 3, Math.min(10, (clock - s.asked) / (STEP * 1000)));
      s.asked = clock;
      // The site's gain and low-pass are what stand for a wall or a door, and for those a piece of sound is heard only as
      // far as the path allowed both when it arrived and while it is played: the lower of the two answers. So a door that
      // shuts cuts off words already waiting to be played, and a door that opens lets through nothing that arrived while it
      // was shut: the voice comes up only when what is playing is sound that arrived after. Each piece's answer is kept
      // until it has been played. (The other numbers follow the answer of the moment, as distance does.)
      let gain = said ? said.gain : 1, lowpassHz = said ? said.lowpassHz : Infinity, sounding = false, counted = 0;
      if (queuing) s.queue.push({ at: s.next, end: s.next + queuing, gain, lowpassHz });
      while (s.queue.length && s.queue[0].end <= now) s.queue.shift();
      for (const piece of s.queue) {                       // in the order they play: what is playing, what will be within SOON, or failing those the next
        if (counted && piece.at > now + SOON) break;
        if (piece.at <= now) sounding = true;
        gain = Math.min(gain, piece.gain); lowpassHz = Math.min(lowpassHz, piece.lowpassHz); counted++;
      }
      // With nothing of theirs sounding at this moment there is nothing to click, so nothing glides: every number is set
      // outright. That is the start of each stretch of speech. Someone who was moved by a Places menu while they were
      // silent, or who turned their microphone off and on behind a wall, is heard as they should be from their first word.
      if (!sounding) first = true;
      // The same goes for every number but the gain while that gain is at nothing and is to stay there: nothing of theirs can
      // be heard, in the voice or in the echo. So someone speaking all the while, who comes back into hearing through a
      // door or from another room, comes back as they should be: the rest was put right while they could not be heard.
      const unheard = s.set.wall === 0 && gain === 0;
      ease(s, 'wall', s.wall.gain, gain, first, share);
      if (unheard) first = true;
      easeHz(s, 'dull', s.dull.frequency, Math.min(lowpassHz, ctx.sampleRate / 2), first, share);
      easeHz(s, 'band', s.band.frequency, said ? said.highpassHz : 0, first, share);
    }
    ease(s, 'gain', s.gain.gain, level, first, share);
    const late = tune.farDelay ? tune.farDelayMs / 1000 : 0;
    ease(s, 'left', s.left.gain, 1 - (1 - tune.farEar) * Math.max(0, side), first, share);
    ease(s, 'right', s.right.gain, 1 - (1 - tune.farEar) * Math.max(0, -side), first, share);
    ease(s, 'leftLate', s.leftLate.delayTime, late * Math.max(0, side), first, share);
    ease(s, 'rightLate', s.rightLate.delayTime, late * Math.max(0, -side), first, share);
    ease(s, 'send', s.send.gain, (level > 0 ? Math.pow(level, tune.reverbFar) : 0) * (said ? said.reverb : 1), first, share);
  }
  // Move one of a speaker's volumes (or delays) a third of the way to where it should be, and set it outright. This is called
  // for every 20 ms of their sound, so a change is spread over a tenth of a second or so and nothing clicks. (`share` is
  // that third. Where a site says what lies between people it is called by the clock as well, and `share` is then what
  // makes a change take as long: volume, above.)
  //
  // It used to be left to the browser, by asking each time for a glide to the new value (setTargetAtTime). Chrome did as
  // asked. On an iPhone, in Safari, a voice stayed as loud as it first was however far its speaker walked, until the server
  // stopped sending it (Giles and a second person, 20 December 2026). Asking for a new glide fifty times a second is the
  // likely cause: WebKit has a report of it behaving unpredictably. Setting a value outright is the plainest thing a page can
  // ask for, and the number is kept here, not read back, since a browser need not report a value it is gliding.
  function ease(s, name, param, target, outright, share) {
    const from = s.set[name];
    const next = outright || from === undefined || Math.abs(target - from) < 1e-4 ? target : from + (target - from) * share;
    if (next !== from) { s.set[name] = next; param.value = next; }
  }
  // The same for where a filter begins, by ratio and not by hertz: from 4000 Hz to 1000 is as far, to an ear, as from 1000
  // to 250. Below 20 Hz there is nothing to hear, so a high-pass on its way to nothing is set to nothing once it is there.
  function easeHz(s, name, param, target, outright, share) {
    const from = s.set[name];
    let next = target;
    if (!outright && from !== undefined) {
      const a = Math.log(Math.max(20, from)), b = Math.log(Math.max(20, target));
      if (Math.abs(b - a) > 0.02) next = Math.exp(a + (b - a) * share);
    }
    if (next !== from) { s.set[name] = next; param.value = next; }
  }
  function forgetSpeaker(id) {
    const s = speakers.get(id);
    if (!s) return;
    speakers.delete(id);
    try { s.decoder.close(); } catch (err) { /* closed already */ }
    for (const node of [s.band, s.dull, s.wall, s.input, s.gain, s.send, s.left, s.right, s.leftLate, s.rightLate, s.both]) if (node) node.disconnect();
  }
  function forgetSpeakers() { for (const id of [...speakers.keys()]) forgetSpeaker(id); }

  // --- sending ----------------------------------------------------------------------------------------------
  // A small program that runs beside the sound and hands this page the microphone in pieces of 20 ms, each with how loud it was.
  const CHOP = `
class Chop extends AudioWorkletProcessor {
  constructor(options) { super(); this.size = options.processorOptions.size; this.piece = new Float32Array(this.size); this.n = 0; }
  process(inputs) {
    const channel = inputs[0][0];
    if (channel) for (let i = 0; i < channel.length;) {
      const take = Math.min(channel.length - i, this.size - this.n);
      this.piece.set(channel.subarray(i, i + take), this.n); this.n += take; i += take;
      if (this.n === this.size) { this.port.postMessage(this.piece.slice()); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('wwwad-voice-chop', Chop);`;
  let chopReady = null;

  async function openMicrophone() {
    if (!('AudioEncoder' in window) || !window.AudioWorkletNode) throw new Error('This browser cannot send voice chat.');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This page cannot ask for a microphone.');
    const context = audio();
    // The browser's own echo cancelling, noise suppression and levelling, all on: measured, with them a page's own sound does not
    // come back through the microphone.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false });
    const size = Math.round(context.sampleRate * STEP);
    const config = { codec: 'opus', sampleRate: context.sampleRate, numberOfChannels: 1, bitrate: 24000, opus: { frameDuration: 20000, application: 'voip' } };
    const plain = { codec: 'opus', sampleRate: context.sampleRate, numberOfChannels: 1, bitrate: 24000 };
    let use = null;
    for (const each of [config, plain]) { try { if ((await AudioEncoder.isConfigSupported(each)).supported) { use = each; break; } } catch (err) { /* try the next */ } }
    if (!use) { stream.getTracks().forEach((t) => t.stop()); throw new Error('This browser cannot send voice chat.'); }
    chopReady = chopReady || context.audioWorklet.addModule(URL.createObjectURL(new Blob([CHOP], { type: 'text/javascript' })));
    await chopReady;

    const m = { stream, step: 0, openUntil: -1, held: [], room: 0.01 };
    m.encoder = new AudioEncoder({ output: (chunk) => packed(m, chunk), error: (err) => { say('The microphone was turned off: the browser could not pack your voice (' + err.message + ').'); stopSending('dropped'); } });
    m.encoder.configure(use);
    m.source = context.createMediaStreamSource(stream);
    m.node = new AudioWorkletNode(context, 'wwwad-voice-chop', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', processorOptions: { size } });
    m.silent = context.createGain(); m.silent.gain.value = 0;
    m.source.connect(m.node); m.node.connect(m.silent); m.silent.connect(context.destination);       // it must lead somewhere to be run; what it leads to is silence
    m.node.port.onmessage = (event) => {
      if (m !== mic || m.encoder.state !== 'configured') return;
      const piece = event.data, step = m.step++;
      gate(m, step, piece);
      m.encoder.encode(new AudioData({ format: 'f32', sampleRate: context.sampleRate, numberOfFrames: piece.length, numberOfChannels: 1, timestamp: step * 20000, data: piece }));
    };
    return m;
  }
  // Is this 20 ms speech? Louder than the room by a margin. The room's level is followed: down at once, up slowly, and more
  // slowly still while the gate is open, so that a long sentence does not come to count as the room.
  function gate(m, step, piece) {
    let sum = 0; for (let i = 0; i < piece.length; i++) sum += piece[i] * piece[i];
    const loud = Math.sqrt(sum / piece.length), open = step <= m.openUntil;
    m.room = loud < m.room ? loud : m.room + (loud - m.room) * (open ? 0.0007 : 0.01);
    m.loud = loud;
    if (loud > Math.max(GATE_LEAST, m.room * GATE_ABOVE)) {
      if (!open) { for (const packet of m.held) post(packet); m.held.length = 0; }       // the gate opens: what was held from just before goes first
      m.openUntil = step + GATE_HOLD;
    }
  }
  // One frame from the encoder, with its three bytes in front. Sent if the gate is open for it; otherwise kept a moment in case
  // the gate opens just after.
  function packed(m, chunk) {
    if (m !== mic) return;
    const step = Math.round(chunk.timestamp / 20000), packet = new Uint8Array(3 + chunk.byteLength);
    packet[0] = FORMAT; packet[1] = (step >> 8) & 0xff; packet[2] = step & 0xff;
    chunk.copyTo(packet.subarray(3));
    if (step <= m.openUntil) post(packet);
    else { count.heldBack++; m.held.push(packet); if (m.held.length > GATE_BEFORE) m.held.shift(); }
  }
  function post(packet) {
    if (!socket || socket.readyState !== 1 || !settings || packet.length > settings.messageBytes) return;
    socket.send(packet); count.sent++; count.sentBytes += packet.length;
  }
  function stopSending(what) {
    notHolding();
    const m = mic; mic = null; sending = false;
    if (m) {
      m.node.port.onmessage = null;
      try { m.source.disconnect(); m.node.disconnect(); m.silent.disconnect(); } catch (err) { /* gone already */ }
      try { m.encoder.close(); } catch (err) { /* closed already */ }
      m.stream.getTracks().forEach((t) => t.stop());        // lets go of the microphone: the browser's own sign that it is in use goes out
    }
    settle(what);
  }

  // Open the microphone, or let it go. Opening makes the browser ask the visitor, the first time at least.
  let opening = null;
  function speak(on) {
    if (!on) { stopSending(); return Promise.resolve(); }
    if (sending) return Promise.resolve();
    if (!settings) return Promise.reject(new Error('There is no voice chat here.'));
    if (!opening) opening = openMicrophone().then((m) => {
      opening = null;
      if (!settings) { m.stream.getTracks().forEach((t) => t.stop()); throw new Error('The connection was lost.'); }       // they stopped being a denizen while the browser was asking
      mic = m; sending = true; settle();
    }, (err) => {
      opening = null;
      const refused = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      throw new Error(refused ? 'The browser would not allow the microphone. Check what this site is permitted, in the browser and on the device.' : err && err.name === 'Error' ? err.message : 'The microphone could not be opened (' + (err && (err.name + ': ' + err.message)) + ').');
    });
    return opening;
  }
  function listen(on) {
    on = !!on;
    if (on === listening) return;
    listening = on;
    if (listening) { audio(); if (!('AudioDecoder' in window)) say('This browser cannot play voice chat.'); } else forgetSpeakers();
    settle();
  }

  // What the page is doing with one voice, in numbers. level is how loud it is before the site's gain: what distance makes
  // it (distanceLevel), unless the site gave a level of its own. between is what the site last answered, with what it left
  // out filled in, or null. gain, lowpassHz and highpassHz are what is in use at this moment, which for the first two may
  // be lower than the last answer (volume, above); a filter that is letting everything through is null. direct is how loud
  // the voice itself is played, before which ear and the visitor's own volume: level times gain.
  function heard(s) {
    const set = s.set || {}, gain = set.wall === undefined ? 1 : set.wall, said = s.between;
    return { distance: s.distance, level: s.level, side: s.side, distanceLevel: s.distanceLevel,
      between: said ? { level: said.level, gain: said.gain, lowpassHz: isFinite(said.lowpassHz) ? said.lowpassHz : null, highpassHz: said.highpassHz || null, stereo: said.stereo, reverb: said.reverb } : null,
      gain, lowpassHz: set.dull !== undefined && set.dull < ctx.sampleRate / 2 ? set.dull : null, highpassHz: set.band || null, direct: s.level * gain };
  }

  return {
    get available() { return !!settings || !!holding; }, get listening() { return listening; }, get sending() { return sending; }, listen, speak,
    get beingSent() { return !!mic && mic.step - 1 <= mic.openUntil; },
    // Whoever is being heard at this moment: how far off each is, and how loud they are being played (0 to 1). For the sound
    // menu to show, so that what the page means to do can be set beside what is heard.
    hearing() { const now = ctx ? ctx.currentTime : 0; return [...speakers.values()].filter((s) => s.next > now - 0.5 && s.distance !== null && s.distance !== undefined).map(heard); },
    wake() { if (ctx && ctx.state !== 'running') { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); } },       // at a press or a key, in case the browser held the sound back until one
    TUNE: TUNE.map((d) => Object.assign({}, d)), get tune() { return Object.assign({}, tune); }, setTune,
    stats() {
      let peak = 0;
      if (meter) { const wave = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(wave); for (const v of wave) peak = Math.max(peak, Math.abs(v)); }
      const loudest = (a) => { const wave = new Float32Array(a.fftSize); let most = 0; a.getFloatTimeDomainData(wave); for (const v of wave) most = Math.max(most, Math.abs(v)); return most; };
      const now = ctx ? ctx.currentTime : 0;
      return Object.assign({ ears: ears ? ears.map(loudest) : null, available: !!settings || !!holding, listening, sending, microphone: !!mic && mic.stream.getTracks().some((t) => t.readyState === 'live'), connected: !!socket && socket.readyState === 1, peak, context: ctx ? ctx.state : null,
        gateOpen: !!mic && mic.step - 1 <= mic.openUntil, room: mic ? mic.room : null, loud: mic ? mic.loud : null,
        // For each voice: what hearing() gives, and what is set on its sound (`set`), how far behind it is played and how much
        // of it is waiting to be played, in seconds.
        // `me` and `them` are where the site last said the visitor and the speaker were.
        speakers: [...speakers.values()].map((s) => Object.assign(heard(s), { id: s.id, played: s.played, set: Object.assign({}, s.set), behind: s.behind, queued: Math.max(0, s.next - now), me: s.me || null, them: s.them || null })) }, count);
    },
  };
}
