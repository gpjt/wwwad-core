// ===========================================================================
// World-wide WAD sound controls: what a visitor sees and presses for
// everything they hear and for their microphone. Designed with Giles on 20
// December 2026 for Amagasa Street, where it began (that site's
// docs/DESIGN.md, "The sound controls", has the reasons); brought to Nerathis
// as a second site, and here on 21 December 2026. It needs a page (a DOM) and
// nothing else. docs/VOICE.md, "The page's side", is the guide.
//
//   The loudspeaker is a switch. On is the site's own mix: its background
//   sound, if it has one, and, for a denizen where the place has voice, the
//   people nearby. Beside it an arrow opens a menu, only while the sound is
//   on: a slider for the background and one for voices (percentages of the
//   site's mix, up to double), and a button to put those back.
//
//   Tuning is for the site's owner, and is shown only when the page's address
//   asks for it: ?sound=tune. It is a section of the menu, "Tuning", with the
//   numbers of the voice code (how far round a voice is heard, and the
//   place's echo), a button to put those back, one to copy every setting as
//   JSON for whoever writes them into the site, and a line that says what
//   the page is doing with the nearest voice. Those numbers are the site's
//   to set, by ear, and not a visitor's: what is moved there lasts until the
//   page is closed or loaded again, and no browser remembers it. Anyone may
//   open that address; it changes only what they themselves hear. Signing in
//   comes back to the site's plain address, so the owner signs in and joins
//   in first, and then opens the address with ?sound=tune. (Until 2 January
//   2027 the section was called "Advanced", every denizen had it, and a
//   browser kept what was changed in it.)
//
//   A site that makes no sound leaves `background` out. Its loudspeaker is
//   voices alone, and is shown only to someone who can hear them.
//
//   The site's mix is its owner's, set by ear: how loud the site's own sound
//   and people's voices are for a visitor who has touched nothing. The owner
//   moves the sliders until it is right, copies the settings (under
//   "Tuning"), and the site gives them here as `mix`. Both sliders then read 100% at that mix, and
//   the button that puts them back goes back to it. (Until 22 December 2026 a
//   site had no way to say how loud voices were: the Interstice, a quiet
//   place, had to be made louder to meet them.)
//
//   The microphone is a switch, off on every arrival, always. It is there
//   only for a denizen where the place has voice. Turning it on turns the
//   sound on too if it was off, and says so: someone speaking who cannot hear
//   the answer has made a mistake.
//
//   What a visitor changed is remembered by their browser, for this site,
//   and nothing else is: a setting they never touched follows the site when
//   the site changes it. The microphone is never turned on from memory, nor
//   by anything in a link. If it was on last time, a notice says that it is
//   off and offers to turn it on.
//
// This file knows nothing of any place or of how voice works.
//
//   const sound = wwwadSound({
//     buttons: document.getElementById('sound'),      // an empty element in your row of buttons: the loudspeaker, its
//                                                     // arrow and the microphone are put in it, and lie in the row as if
//                                                     // they were the row's own (display: contents)
//     box: document.getElementById('soundBox'),       // an empty element: the notice and the menu are put in it
//     buttonClass: 'chip',                  // optional: your site's class for its buttons
//     voice,                                // from wwwadVoice (wwwad-voice.js), or null where there is no server
//     background: (play, level) => {},      // optional: play the site's own sound or stop it; level is 1 for the site's mix, 0
//                                           // to 2. Left out by a site that makes no sound
//     backgroundLabel: 'Rain',              // what the site's own sound is called beside its slider
//     mix: { backgroundPercent: 100, voicesPercent: 65 },      // optional: the owner's mix, as "Copy settings as JSON" gives
//                                           // it. That JSON can be given whole: only these two are looked at. `level`, above,
//                                           // is then this share of full times the visitor's slider, and so are voices
//     wake: () => {},                       // optional: called at a press or a key while the sound is on, in case the browser
//                                           // held the site's sound back until one
//     closeOthers: () => {},                // optional: close the site's other menus, as this one opens
//     refocus: () => {},                    // optional: give the keyboard back to the view after a press here
//   });
//   sound.voiceChanged(what), sound.note(text)       // for the voice code's `changed` and `notice`
//   sound.closeMenu()                       // for the site, when another of its menus opens
//   sound.on, sound.setOn(on), sound.microphone(on)
//   sound.state()                           // for a test
//
// Looks. The buttons are round, 40 px, each a picture from wwwad-icons.js,
// which this file needs before it in a build (class "wwwad-icon", with
// "wwwad-sound-on", "wwwad-sound-more" and "wwwad-mic"); a picture's parts
// for "on" and "off" follow aria-pressed, and the microphone has the class
// "live" while the visitor's voice is going out. A site's own buttons
// beside them can have pictures to match: wwwadIcon, in that file.
// The box gets the class "wwwad-sound-box" and holds "wwwad-sound-note" and
// "wwwad-sound-menu". Where things sit and what colour they are is written
// with :where(), so any rule of your own wins; the box is put under the top
// right corner unless you say otherwise. Colours come from the variables the
// chat box uses: --wwwad-panel, --wwwad-text, --wwwad-dim, --wwwad-edge and
// --wwwad-accent.
// ===========================================================================

const WWWAD_SOUND_CSS = `
:where(.wwwad-sound) { display: contents; }
:where(.wwwad-sound-box button) { color: inherit; font: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); border-radius: 999px; }
.wwwad-pair { display: inline-flex; }
.wwwad-pair button.wwwad-icon:first-child { border-radius: 999px 0 0 999px; border-right: 0; width: 42px; }
.wwwad-pair button.wwwad-icon:last-child { border-radius: 0 999px 999px 0; width: 36px; }
.wwwad-sound-on[aria-pressed="true"], .wwwad-mic[aria-pressed="true"] { border-color: var(--wwwad-accent, #ffb347); color: var(--wwwad-accent, #ffb347); }
.wwwad-sound-on[aria-pressed="true"] + .wwwad-icon { border-color: var(--wwwad-accent, #ffb347); }
.wwwad-mic.live { box-shadow: 0 0 0 3px color-mix(in srgb, var(--wwwad-accent, #ffb347) 55%, transparent), 0 0 14px color-mix(in srgb, var(--wwwad-accent, #ffb347) 60%, transparent); }
:where(.wwwad-sound-box) { position: fixed; top: 56px; right: 12px; z-index: 2; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; width: min(300px, calc(100% - 24px)); pointer-events: none; color: var(--wwwad-text, #f4f4f4); }
.wwwad-sound-note, .wwwad-sound-menu { pointer-events: auto; box-sizing: border-box; width: 100%; padding: 10px 12px; border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); border-radius: 14px;
  background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); font-size: 14px; line-height: 1.35; }
.wwwad-sound-note[hidden], .wwwad-sound-menu[hidden] { display: none; }
.wwwad-sound-note { border-color: var(--wwwad-accent, #ffb347); }
.wwwad-sound-note button { display: block; margin-top: 8px; }
.wwwad-sound-menu { max-height: calc(100vh - 150px); overflow-y: auto; }
.wwwad-sound-menu .wwwad-sound-row { display: block; margin-bottom: 8px; }
.wwwad-sound-menu .wwwad-sound-row[hidden], .wwwad-sound-menu details[hidden] { display: none; }
.wwwad-sound-menu .wwwad-sound-row b { color: var(--wwwad-accent, #ffb347); }
.wwwad-sound-menu input[type="range"] { display: block; width: 100%; height: 28px; margin: 0; accent-color: var(--wwwad-accent, #ffb347); }
.wwwad-sound-menu input[type="checkbox"] { width: 20px; height: 20px; vertical-align: middle; accent-color: var(--wwwad-accent, #ffb347); }
.wwwad-sound-menu button { margin: 2px 6px 6px 0; padding: 6px 11px; font-size: 13px; }
.wwwad-sound-menu .wwwad-sound-heard { margin: 8px 0 0; color: var(--wwwad-dim, rgba(244, 244, 244, 0.75)); font-size: 12px; }
.wwwad-sound-menu details { border-top: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); padding-top: 8px; }
.wwwad-sound-menu summary { cursor: pointer; font-weight: 700; margin-bottom: 8px; }
.wwwad-sound-menu .wwwad-sound-json { display: block; width: 100%; box-sizing: border-box; font: 11px/1.3 ui-monospace, monospace; color: inherit; background: rgba(0, 0, 0, 0.35);
  border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); border-radius: 8px; -webkit-user-select: text; user-select: text; }
`;

function wwwadSound(o) {
  const voice = o.voice || null;
  const make = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const refocus = () => { if (o.refocus) o.refocus(); };
  if (!document.getElementById('wwwad-sound-css')) { const style = make('style'); style.id = 'wwwad-sound-css'; style.textContent = WWWAD_SOUND_CSS; document.head.append(style); }

  // --- the buttons, the notice and the menu: made here, in the two elements the site gave --------------------------
  // Their pictures and their round look are wwwad-icons.js's, which a site's own buttons can use too.
  if (typeof wwwadIcon !== 'function') throw new Error('wwwadSound needs wwwad-icons.js: put it before wwwad-sound.js in your build');
  const icon = (name, picture) => wwwadIcon(make('button', name + (o.buttonClass ? ' ' + o.buttonClass : '')), picture);
  const el = {
    soundBtn: icon('wwwad-sound-on', 'sound'), moreBtn: icon('wwwad-sound-more', 'more'), micBtn: icon('wwwad-mic', 'microphone'),
    note: make('div', 'wwwad-sound-note'), menu: make('div', 'wwwad-sound-menu'),
  };
  el.menu.id = 'wwwad-sound-menu'; el.menu.hidden = true; el.note.hidden = true; el.note.setAttribute('role', 'status'); el.note.setAttribute('aria-live', 'polite');
  el.moreBtn.setAttribute('aria-label', 'Sound mix'); el.moreBtn.title = 'The sound mix'; el.moreBtn.setAttribute('aria-haspopup', 'true'); el.moreBtn.setAttribute('aria-expanded', 'false'); el.moreBtn.setAttribute('aria-controls', el.menu.id);
  const pair = make('span', 'wwwad-pair'); pair.append(el.soundBtn, el.moreBtn);
  o.buttons.classList.add('wwwad-sound'); o.buttons.append(pair, el.micBtn);
  o.box.classList.add('wwwad-sound-box'); o.box.append(el.note, el.menu);
  // A press on one of the three hands the keyboard back to the view, or its keys would stop moving the visitor until the
  // view was pressed. Not when the button was worked from the keyboard: then the keyboard is where it was put.
  for (const b of [el.soundBtn, el.moreBtn, el.micBtn]) b.addEventListener('click', (e) => { if (e.detail > 0) refocus(); });

  const ownSound = typeof o.background === 'function';     // has the site a sound of its own? If not, there are only voices to hear
  const STORED = 'wwwad.sound';
  const TUNED = voice ? voice.TUNE.filter((d) => d.key !== 'volume') : [];       // the voice code's numbers, but for its volume, which is the Voices slider
  const TUNING = new URLSearchParams(location.search).get('sound') === 'tune';       // the owner's controls are shown only when the page's address asks: ?sound=tune
  const MOST = 200;                                        // sliders go to double the site's mix: "Let people make things sound horrible if they want" (Giles)

  // --- what the browser remembers: only what the visitor changed ----------------------------------------------------
  // { on, mic, background, voices }, each there only if it differs from how a new visitor finds it.
  let kept = {};
  try { const k = JSON.parse(localStorage.getItem(STORED) || '{}'); if (k && typeof k === 'object' && !Array.isArray(k)) kept = k; } catch (err) { /* nothing kept, or not allowed to look */ }
  try { localStorage.removeItem('wwwad.voice.tune'); } catch (err) { /* what the first, ugly panel kept: every number, changed or not */ }
  const keep = () => { try { localStorage.setItem(STORED, JSON.stringify(kept)); } catch (err) { /* not allowed to keep it: it holds until the page is closed */ } };
  // Until 2 January 2027 a browser also kept the voice code's numbers that its visitor had changed (`tune`), and they went before
  // the site's own from then on. They are the site's to set, and the controls for them are now out of sight: what was kept is
  // dropped, or that browser would go on hearing the place differently with nothing on the page to say why.
  if ('tune' in kept) { delete kept.tune; keep(); }
  const remember = (key, value, usual) => { if (value === usual) delete kept[key]; else kept[key] = value; keep(); };
  const percent = (v) => typeof v === 'number' && isFinite(v) && v >= 0 && v <= MOST;

  // --- the site's own mix -----------------------------------------------------------------------------------------------
  // What the owner set by ear, as "Copy settings as JSON" gave it: the two percentages, of full. The visitor's sliders are
  // percentages of these. A figure that is not a percentage stops the page with words, since otherwise the owner's mix
  // would be dropped without a sign. A site that gives no figure for voices here, and gave the voice code a `volume` in
  // its `tune`, meant the same thing by it: that is taken as the site's level (it used to be replaced by the slider).
  function mixed(key, otherwise) {
    const v = o.mix && typeof o.mix === 'object' ? o.mix[key] : undefined;
    if (v === undefined) return otherwise;
    if (!percent(v)) throw new Error('wwwadSound: mix.' + key + ' must be a number from 0 to ' + MOST + ', as "Copy settings as JSON" gives it');
    return v;
  }
  const MIX = { background: mixed('backgroundPercent', 100), voices: mixed('voicesPercent', voice ? Math.min(MOST, Math.round(voice.tune.volume * 100)) : 100) };

  let on = kept.on === true;                               // the loudspeaker. Off for someone who has never been here: a link should not make a noise
  let background = percent(kept.background) ? kept.background : 100, voices = percent(kept.voices) ? kept.voices : 100;
  let started = false;                                     // a browser will not start sound before the visitor has pressed something
  let wasAvailable = false, wasDropped = false;

  // --- making the sound follow the settings ---------------------------------------------------------------------------
  function apply() {
    const play = on && started;
    // Each is the site's mix times the visitor's slider (two percentages, so divided by a hundred twice).
    if (ownSound) o.background(play, MIX.background * background / 10000);
    if (voice) { voice.setTune('volume', MIX.voices * voices / 10000); voice.listen(play && voice.available && voices > 0 && MIX.voices > 0); }
    show();
  }
  // The first press or key anywhere starts the sound, if it is on from last time. Later ones nudge it, in case the browser
  // did not count the first (a key such as Escape does not count).
  const pressed = () => { if (!started) { started = true; apply(); } else if (on && o.wake) o.wake(); };
  for (const type of ['pointerup', 'keydown', 'touchend']) window.addEventListener(type, pressed, true);

  // --- notices: one at a time, under the buttons, gone after a few seconds --------------------------------------------
  let noteTimer = null;
  function note(text, action) {                            // action: { label, run, gone }, a button in the notice and what to do if it is not pressed
    clearTimeout(noteTimer); noteTimer = null; el.note.textContent = '';
    if (!text) { el.note.hidden = true; return; }
    el.note.append(make('span', '', text));                // textContent: some of this is the browser's own wording
    if (action) { const b = make('button', o.buttonClass || '', action.label); b.addEventListener('click', () => { note(''); refocus(); action.run(); }); el.note.append(b); }
    el.note.hidden = false;
    noteTimer = setTimeout(() => { note(''); if (action && action.gone) action.gone(); }, action ? 15000 : 8000);
  }

  // --- the two switches --------------------------------------------------------------------------------------------
  function setOn(now) { on = !!now; remember('on', on, false); if (!on) closeMenu(); apply(); }
  async function microphone(wanted) {
    if (!voice || !voice.available) return;
    if (!wanted) { await voice.speak(false); remember('mic', false, false); note(''); show(); return; }
    const slow = setTimeout(() => note('Waiting for the browser to allow the microphone.'), 600);
    try { await voice.speak(true); } catch (err) { clearTimeout(slow); note(err.message); show(); return; }
    clearTimeout(slow);
    remember('mic', true, false);                          // so that next time a notice can say it was on, and is not now
    if (!on) { setOn(true); note('Microphone on. Sound turned on too, so you can hear replies.'); }
    else if (voices === 0) { voices = 100; remember('voices', voices, 100); apply(); note('Microphone on. Voice chat volume turned up too, so you can hear replies.'); }
    else note('');
    show();
  }
  el.soundBtn.addEventListener('click', () => setOn(!on));
  el.micBtn.addEventListener('click', () => microphone(!voice.sending));

  // The voice code says that something changed: whether there is voice here for this visitor, or the microphone.
  function voiceChanged(what) {
    if (what === 'dropped') wasDropped = true;
    const available = voice.available;
    if (available && !wasAvailable && kept.mic === true && !voice.sending) {
      note(wasDropped ? 'Your microphone is off: the connection was lost and has come back.' : 'Your microphone is off. It was on last time you were here.',
        { label: 'Turn it on', run: () => microphone(true), gone: () => remember('mic', false, false) });
      wasDropped = false;
    }
    wasAvailable = available;
    apply();
  }

  // --- the menu -----------------------------------------------------------------------------------------------------
  const rows = [];                                         // each: a function that shows the row's value as it is now
  function slider(into, label, min, max, step, read, write, shown) {
    const row = make('label', 'wwwad-sound-row'), value = make('b'), input = make('input');
    input.type = 'range'; input.min = min; input.max = max; input.step = step;
    input.addEventListener('input', () => write(Number(input.value)));
    input.addEventListener('change', () => { input.blur(); refocus(); });       // or the arrow keys, which move the visitor, would go on moving it
    row.append(make('span', '', label + ' '), value, input); into.append(row);
    rows.push(() => { input.value = read(); value.textContent = shown(read()); });
    return row;
  }
  function tick(into, label, read, write) {
    const row = make('label', 'wwwad-sound-row'), input = make('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => { write(input.checked); input.blur(); refocus(); });
    row.append(input, make('span', '', ' ' + label)); into.append(row);
    rows.push(() => { input.checked = read(); });
    return row;
  }
  function button(into, label, run) { const b = make('button', o.buttonClass || '', label); b.addEventListener('click', () => { run(); refocus(); }); into.append(b); return b; }
  const asPercent = (v) => v + '%';

  if (ownSound) slider(el.menu, o.backgroundLabel || 'Background', 0, MOST, 5, () => background, (v) => { background = v; remember('background', v, 100); apply(); }, asPercent).dataset.key = 'background';
  const voicesRow = slider(el.menu, 'Voices', 0, MOST, 5, () => voices, (v) => { voices = v; remember('voices', v, 100); apply(); }, asPercent);
  voicesRow.dataset.key = 'voices';
  button(el.menu, ownSound ? 'Reset the mix' : 'Reset the volume', () => { background = 100; voices = 100; remember('background', 100, 100); remember('voices', 100, 100); apply(); }).dataset.key = 'reset';

  // Tuning, for the site's owner: there only when the address asked for it (the top of this file), and for someone who can
  // hear voices. Nothing moved here is remembered.
  const tuning = make('details'), json = make('textarea', 'wwwad-sound-json');
  tuning.append(make('summary', '', 'Tuning')); tuning.open = true;
  const setTuned = (def, value) => { if (voice.setTune(def.key, value)) show(); };
  for (const def of TUNED) {
    const row = typeof def.value === 'boolean' ? tick(tuning, def.label, () => voice.tune[def.key], (v) => setTuned(def, v))
      : slider(tuning, def.label, def.min, def.max, def.step, () => voice.tune[def.key], (v) => setTuned(def, v), String);
    row.dataset.key = def.key;
  }
  button(tuning, 'Reset tuning', () => { for (const def of TUNED) setTuned(def, def.value); }).dataset.key = 'resetTuning';
  // Every setting as it is now, changed or not, for whoever is tuning a site to write into its code. The two percentages
  // are what is heard now, of full: the site's mix and this visitor's sliders together. So, given back to the site as its
  // `mix`, they are what a visitor who has touched nothing will hear. The rest are the voice code's numbers by the names it
  // takes them by, for its `tune`. (No more than double is given: a mix cannot be more.)
  const heardAt = (mix, slider) => Math.min(MOST, Math.round(mix * slider) / 100);
  const settings = () => { const all = ownSound ? { backgroundPercent: heardAt(MIX.background, background), voicesPercent: heardAt(MIX.voices, voices) } : { voicesPercent: heardAt(MIX.voices, voices) }; if (voice) for (const def of TUNED) all[def.key] = voice.tune[def.key]; return JSON.stringify(all); };
  button(tuning, 'Copy settings as JSON', () => {
    const failed = () => { json.focus(); json.select(); note('Could not copy. The settings are selected in the menu: copy them from there.'); };
    try { navigator.clipboard.writeText(json.value).then(() => note('Settings copied.'), failed); } catch (err) { failed(); }
  }).dataset.key = 'copy';
  json.readOnly = true; json.rows = 3; json.setAttribute('aria-label', 'Settings as JSON'); tuning.append(json);
  // What the page is doing with the voices it hears, in words: for setting beside what is actually heard, when the two differ.
  // Where the site says what lies between two people (wwwad-voice.js, `between`), its part is told apart from distance's:
  // "played at 50% for distance × 30% from the site = 15% direct, dulled above 1200 Hz".
  const heard = make('p', 'wwwad-sound-heard'); tuning.append(heard);
  const ofFull = (part) => Math.round(part * 100) + '%';
  function playedAt(v) {
    let how = v.between && v.between.level !== undefined ? ofFull(v.level) + ' set by the site in place of ' + ofFull(v.distanceLevel) + ' for distance' : ofFull(v.level) + ' for distance';
    if (v.gain < 0.995) how += ' × ' + ofFull(v.gain) + ' from the site = ' + ofFull(v.direct) + ' direct';
    if (v.lowpassHz) how += ', dulled above ' + Math.round(v.lowpassHz) + ' Hz';
    if (v.highpassHz) how += ', thinned below ' + Math.round(v.highpassHz) + ' Hz';
    if (v.between && v.between.reverb < 1) how += v.between.reverb > 0 ? ', with ' + ofFull(v.between.reverb) + ' of its echo' : ', with no echo';
    return how;
  }
  if (voice) setInterval(() => {
    if (el.menu.hidden || tuning.hidden || !tuning.open) return;
    const all = voice.hearing().sort((a, b) => a.distance - b.distance);
    heard.textContent = all.length ? 'Hearing ' + all.length + (all.length === 1 ? ' voice: ' : ' voices, the nearest ') + all[0].distance.toFixed(1) + ' m away, played at ' + playedAt(all[0])
      + (Math.abs(all[0].side) > 0.05 ? ', to the ' + (all[0].side > 0 ? 'right' : 'left') : ', in the middle') + '.' : 'Hearing no voices at the moment.';
  }, 400);
  el.menu.append(tuning);

  function closeMenu() { if (el.menu.hidden) return; el.menu.hidden = true; el.moreBtn.setAttribute('aria-expanded', 'false'); }
  el.moreBtn.addEventListener('click', () => {
    if (!el.menu.hidden) { closeMenu(); return; }
    if (o.closeOthers) o.closeOthers();
    el.menu.hidden = false; el.moreBtn.setAttribute('aria-expanded', 'true'); show();
  });
  window.addEventListener('pointerdown', (e) => { if (!el.menu.hidden && !el.menu.contains(e.target) && !el.moreBtn.contains(e.target)) closeMenu(); }, true);
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape') closeMenu(); });

  // --- showing how things stand -------------------------------------------------------------------------------------
  function show() {
    const can = !!voice && voice.available, speaking = can && voice.sending;
    el.soundBtn.setAttribute('aria-pressed', String(on)); el.soundBtn.setAttribute('aria-label', on ? 'Sound: on' : 'Sound: off'); el.soundBtn.title = on ? 'Turn the sound off' : 'Turn the sound on';
    // Where the site makes no sound, the loudspeaker is for voices, and someone who cannot hear any has no use for it.
    el.soundBtn.hidden = el.moreBtn.hidden = !ownSound && !can;
    if (el.soundBtn.hidden) closeMenu();
    el.moreBtn.disabled = !on;
    el.micBtn.hidden = !can; el.micBtn.setAttribute('aria-pressed', String(speaking)); el.micBtn.setAttribute('aria-label', speaking ? 'Microphone: on' : 'Microphone: off');
    el.micBtn.title = speaking ? 'Turn your microphone off' : 'Turn your microphone on, to talk to the people near you';
    voicesRow.hidden = !can; tuning.hidden = !(TUNING && can);
    for (const row of rows) row();
    json.value = settings();
  }
  // The microphone's button glows while the visitor's voice is going out, so that "am I being heard?" has an answer.
  if (voice) setInterval(() => el.micBtn.classList.toggle('live', voice.sending && voice.beingSent), 120);
  show();

  return {
    get on() { return on; }, setOn, microphone, voiceChanged, note, closeMenu,
    state: () => ({ on, started, background, voices, tuning: TUNING, mix: { background: MIX.background, voices: MIX.voices }, kept: JSON.parse(JSON.stringify(kept)), menu: !el.menu.hidden, note: el.note.hidden ? '' : el.note.textContent, settings: settings() }),
  };
}
