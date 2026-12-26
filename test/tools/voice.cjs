// Voice chat in a site, end to end: wwwad-core's real server, and two real pages of the site in two browsers. One has a
// "microphone" (a sound file that the browser plays in place of one) and speaks; the other listens. It shows that the site
// has joined the shared code up: the buttons are there for a denizen, a voice gets from one page to the other and is played,
// and it comes from the side its speaker is on. It cannot show how any of it sounds: only a person can, on a real device.
// How the controls behave in every case is tested once, in wwwad-core (test/voice.test.cjs), not here.
//   node node_modules/wwwad-core/test/tools/voice.cjs       (from a site's folder, after building it)
//
// The site says where the two stand, as `voice` in its test/site.cjs. Each entry is a shot for the page's own __dbg.view,
// so it is written as the site writes its other shots:
//   speaker    where the one who speaks stands
//   listener   where the one who listens stands: a few metres off and well within the radius in place.json
//   onRight    the listener at that same spot, turned so that the speaker is square on their right
//   onLeft     and turned the other way, so that the speaker is square on their left
//   ownSound   only for a site with a sound of its own, which it gives to the sound controls as `background`: an expression,
//              run in the page, that gives how loud that sound is being played now, as a number, and 0 when it is not played.
//              With it, this test also shows that the loudspeaker and the menu's slider work the site's sound. For example
//              '__dbg.wind().playing ? __dbg.wind().level : 0', where the page's own hook says what its sound is doing.
//              What is wanted is the level set on the sound as a whole (its master gain, say), not whether something in it
//              happens to be sounding at that instant: a place that is mostly silent still has one.
//              A sound that fades in and out may give its loudness as it is at that moment: the test waits for it to settle,
//              and counts under a hundredth of full as not played. If your site makes no sound under test unless a test
//              asks for it (as the site template's notes recommend), ask for it in `cfg`, below, or this fails at the press.
//   between    only for a site that gives wwwadVoice a `between` function, to say what lies between two people
//              (docs/VOICE.md, "What lies between two people"): a list of cases, each a pair of spots and what the listener's
//              page should make of the voice there.
//                { name: 'through the side wall', speaker: { walk: [3, -12] }, listener: { walk: [0, -12] }, metres: 3, hears: 'less' }
//              speaker and listener are shots, as above; without `speaker`, the speaker stays where the case before left
//              them. metres, if given, is how far apart the two should be found to be, within half a metre: it shows that
//              both got somewhere like it. speakerAt and listenerAt, if given, are where the listener's page should take
//              each to be, [x, y, z] as the site's own `where` and `me` give it, within a quarter of a metre: give them
//              where it matters which of two spots someone is at (two floors, the two sides of a door), since a distance
//              cannot tell. hears is one of
//                'as usual'   the site says nothing of this voice: it is played as distance makes it
//                'less'       the site makes it quieter than distance alone would, or duller, or thinner, and it is still heard
//                'nothing'    the site's function makes it silent, though the server is still sending it. (Not for a voice
//                             past the radius, of which the site is not asked: use { direct: 0 } there.)
//                { ... }      numbers the page should report for this voice, each to within a twentieth, and a filter to within
//                             a fiftieth of itself: any of distance, level, distanceLevel, gain, direct, side, lowpassHz,
//                             highpassHz (null for a filter that lets everything through), stereo and reverb. A radio might be
//                             { level: 0.6, side: 0, reverb: 0 }
//                             They are what voice.stats() gives for her (docs/VOICE.md, "Finding out what it is doing"), but
//                             for stereo and reverb, which are the site's last answer (1 where it gave none). side is after
//                             the site's stereo. The numbers are read once both have stood for a second and a half, and
//                             through the four and a half seconds after: settled, with no glide in them.
//              'as usual' wants the site's function to have answered nothing (an object that changes nothing does not
//              pass). 'as usual' and 'less' also want sound at his ears, and 'nothing' wants none; numbers are checked as
//              numbers and nothing else.
//              The two are moved from case to case by a jump, six seconds after their last move: the server lets someone
//              who has stood that long go nine times the place's max_speed, and two metres, in one move. That is for each
//              of the two, measured as the place's speed check measures (along the ground, unless its file counts height).
//              Keep the spots of one case that near those of the last, and those of the first that near `speaker` and
//              `listener`, which is where the two are when the cases begin. These cases are run with the listener's reverb at nothing, as the
//              sides are measured: what the site says of the echo is in the numbers and not in the sound. No test can say
//              how any of it sounds.
//   phoneDensity   optional: the phone's pixel density (1 for a heavy scene)
//   cfg        optional: test settings that thin the scene out for this test
// For a site that uses wwwad-walk, with the speaker due north of the listener (further along -Z):
//   voice: { speaker: { walk: [0, 2] }, listener: { walk: [0, 7] }, onRight: { walk: [0, 7], yaw: 90 }, onLeft: { walk: [0, 7], yaw: 270 } },
// (heading 0 looks north and 90 west: someone facing west has the north on their right.)
//
// The page must have, under test: __dbg.view (as for shot.cjs), __dbg.voice (what wwwadVoice returned) and __dbg.sound (what
// wwwadSound returned, whatever your code calls it: a hook of your own by that name, for your own sound, must take another).
// docs/TESTING.md, "What a page must provide".
const path = require('path');
const { startServer, asUser } = require('../server.cjs');
const { site, launch, fakeMicrophone, serveLibrary, watch, checker, GL } = require('./browser.cjs');

const SITE = site(), AT = SITE.voice;
if (!AT || !AT.speaker || !AT.listener || !AT.onRight || !AT.onLeft) { console.error('test/site.cjs needs a "voice" entry with speaker, listener, onRight and onLeft: the top of ' + __filename + ' says what they are'); process.exit(1); }
const HEARS = ['as usual', 'less', 'nothing'], NUMBERS = ['distance', 'level', 'distanceLevel', 'gain', 'direct', 'side', 'lowpassHz', 'highpassHz', 'stereo', 'reverb'];
if (AT.between !== undefined && !(Array.isArray(AT.between) && AT.between.every((c) => c && typeof c.name === 'string' && c.listener && (HEARS.includes(c.hears) || (c.hears && typeof c.hears === 'object' && Object.keys(c.hears).every((key) => NUMBERS.includes(key))))))) {
  console.error('test/site.cjs: "between" under "voice" must be a list of cases, each with a name, a listener and what it hears (' + HEARS.map((h) => '\'' + h + '\'').join(', ') + ', or some of the numbers ' + NUMBERS.join(', ') + '): the top of ' + __filename + ' says what they are'); process.exit(1);
}
const { check, fails } = checker();

(async () => {
  const server = await startServer({ place: SITE.place, page: SITE.page });
  const browsers = [], errs = [], MEDIA = GL.concat(fakeMicrophone());
  // One browser each, as two people would have.
  async function visitor(label, email, shot, contextOptions) {
    const browser = await launch(MEDIA); browsers.push(browser);
    const context = await browser.newContext(contextOptions), page = await context.newPage();
    await asUser(context, email);                           // who this browser will be when it is sent to sign in
    watch(page, errs, label + ' ');
    await serveLibrary(page);
    await page.addInitScript(([flag, cfg]) => { window[flag] = cfg; }, [SITE.flag, Object.assign({ manual: false }, AT.cfg)]);
    await page.goto(server.http);
    await page.waitForFunction('window.__ready === true', null, { timeout: 120000 });
    await page.waitForFunction('document.body.dataset.net === "watch"', null, { timeout: 60000 });
    await page.evaluate((shot) => { __dbg.view(shot); }, shot);       // a watcher may be put anywhere; they are still there after signing in
    return page;
  }
  const until = (page, js, ms = 20000) => page.waitForFunction(js, null, { timeout: ms }).then(() => true, () => false);
  const stats = (page) => page.evaluate(() => __dbg.voice.stats());
  // The controls as a visitor finds them.
  const ui = (page) => page.evaluate(() => {
    const shown = (el) => !!el && el.getClientRects().length > 0, by = (name) => document.querySelector('.wwwad-' + name);
    return { speaker: shown(by('sound-on')), mic: shown(by('mic')), micOn: !!by('mic') && by('mic').getAttribute('aria-pressed') === 'true', sound: !!by('sound-on') && by('sound-on').getAttribute('aria-pressed') === 'true',
      menu: shown(by('sound-menu')), rows: [...document.querySelectorAll('.wwwad-sound-menu [data-key]')].filter(shown).map((el) => el.dataset.key), note: shown(by('sound-note')) ? by('sound-note').textContent : '' };
  });
  // Sign in (to the stand-in for Google and back, which loads the page again) and join in under a name.
  async function join(page, name) {
    await page.evaluate(() => { window.__before = true; });
    // Leaving a heavy scene for the sign-in page can take a browser that draws in software a good while, with two of them
    // at it: the press is given as long as the page is given to come back.
    const back = page.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 120000 });
    await page.click('#chat .wwwad-join', { timeout: 120000 }); await back;
    for (let tries = 0; ; tries++) {
      try { await page.waitForFunction('window.__ready === true && !window.__before', null, { timeout: 120000 }); break; }
      catch (err) { if (tries > 5 || !/context|navigat/i.test(err.message)) throw err; }
    }
    await page.waitForFunction('!document.getElementById("who").hidden', null, { timeout: 30000 });
    await page.fill('#name', name); await page.press('#name', 'Enter');
    return until(page, 'document.body.dataset.net === "on"');
  }
  // A control in the menu is moved as a visitor would move it: its value changed and the page told.
  const control = (page, key, value) => page.evaluate(([key, value]) => {
    const input = document.querySelector('.wwwad-sound-menu [data-key="' + key + '"] input');
    input.value = String(value); input.dispatchEvent(new Event('input', { bubbles: true }));
  }, [key, value]);
  // How loud the site's own sound is being played, by the site's own account (`ownSound` in test/site.cjs).
  const own = (page) => page.evaluate(AT.ownSound).then((v) => Number(v) || 0);
  async function ownSettles(page, test, ms = 8000) { let v = 0; for (const until = Date.now() + ms; Date.now() < until;) { v = await own(page); if (test(v)) break; await page.waitForTimeout(150); } return v; }
  // Its loudness once it has stopped changing: a sound that fades in reads part of full on the way there. Two readings a
  // moment apart that agree, and are of a sound that is playing.
  async function ownAtRest(page, ms = 15000) { let was = -1, v = 0; for (const until = Date.now() + ms; Date.now() < until;) { v = await own(page); if (v > 0 && Math.abs(v - was) <= v * 0.01) break; was = v; await page.waitForTimeout(400); } return v; }
  // How many messages of sound a page is sent in a while.
  async function arriving(page, ms) { const before = (await stats(page)).received; await page.waitForTimeout(ms); return (await stats(page)).received - before; }
  // What goes to each ear, read while something is playing.
  async function earsOf(page) { let ears = [0, 0]; for (let i = 0; i < 80 && Math.max(...ears) < 0.03; i++) { ears = (await stats(page)).ears || [0, 0]; if (Math.max(...ears) < 0.03) await page.waitForTimeout(100); } return ears; }

  const ada = await visitor('ada', 'ada@example.com', AT.speaker, { viewport: { width: 1024, height: 576 } });
  const ben = await visitor('ben', 'ben@example.com', AT.listener, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: AT.phoneDensity || 1 });

  console.log('--- before joining in');
  const hooks = await ada.evaluate(() => ({ voice: !!__dbg.voice && typeof __dbg.voice.stats === 'function', sound: !!__dbg.sound && typeof __dbg.sound.state === 'function' && typeof __dbg.sound.voiceChanged === 'function' }));
  check('the page has the hooks this test needs: __dbg.voice is what wwwadVoice returned, and __dbg.sound what wwwadSound returned', hooks.voice && hooks.sound, hooks);
  if (!hooks.voice || !hooks.sound) {
    console.log('  The rest cannot be run without them. If your site already had a hook called "sound", for its own sound, give that one another name: __dbg.sound must be the shared controls. If the hooks are made before wwwadVoice and wwwadSound are called, write them as getters (docs/TESTING.md).');
    for (const browser of browsers) await browser.close();
    await server.stop(); process.exit(1);
  }
  let a = await ui(ada), b = await ui(ben);
  check('a watcher has no microphone', !a.mic && !b.mic, [a, b]);
  check('and no microphone is open', !(await stats(ada)).microphone && !(await stats(ben)).microphone);

  if (AT.ownSound) {
    console.log('--- the site\'s own sound');
    // Before anyone has joined in: the site's sound is for every visitor, a watcher too.
    check('a watcher has a loudspeaker, since the site has a sound of its own, and it is off: a link should not make a noise', a.speaker && !a.sound && b.speaker && !b.sound, [a, b]);
    check('and the site is playing nothing', (await own(ada)) === 0 && (await own(ben)) === 0, [await own(ada), await own(ben)]);
    await ada.click('.wwwad-sound-on');
    const full = await ownAtRest(ada);
    check('she presses the loudspeaker: it is on, and the site\'s own sound plays', (await ui(ada)).sound && full > 0, { ui: await ui(ada), playing: full });
    if ((await ui(ada)).sound && !(full > 0)) console.log('  The loudspeaker is on and "ownSound" gives nothing. If your site makes no sound under test unless a test asks for it, ask for it in "cfg" under "voice" in test/site.cjs. Otherwise look at what your `background` function does when it is called with (true, 1).');
    await ada.click('.wwwad-sound-more');
    a = await ui(ada);
    check('the menu has a slider for the site\'s sound, and none for voices: a watcher hears none', a.menu && a.rows.includes('background') && !a.rows.includes('voices'), a);
    await control(ada, 'background', 50);
    const half = await ownSettles(ada, (v) => Math.abs(v - full / 2) < full * 0.05);
    check('she moves it to 50%: the site plays its sound at half', Math.abs(half - full / 2) < full * 0.05, { full, half });
    await ada.click('.wwwad-sound-menu [data-key="reset"]');
    const again = await ownSettles(ada, (v) => Math.abs(v - full) < full * 0.05);
    check('the reset button puts it back', Math.abs(again - full) < full * 0.05, { full, again });
    await ada.click('.wwwad-sound-more');
    await ada.click('.wwwad-sound-on');
    check('she presses the loudspeaker again: it is off, and the site plays nothing (under a hundredth of what it was)', (await ownSettles(ada, (v) => v < full * 0.01, 15000)) < full * 0.01 && !(await ui(ada)).sound, { full, now: await own(ada) });
  }

  console.log('--- joining in');
  check('both join in', (await join(ada, 'Ada')) && (await join(ben, 'Ben')));
  check('voice is on in this place: the server told both pages so (place.json has a "voice" entry)', (await until(ada, '__dbg.voice.stats().available')) && (await until(ben, '__dbg.voice.stats().available')), await stats(ada));
  a = await ui(ada); b = await ui(ben);
  check('a denizen has a loudspeaker and a microphone, and the microphone is off', a.speaker && b.speaker && a.mic && b.mic && !a.micOn && !b.micOn, [a, b]);
  check('nothing is going out, and no microphone is open, before anyone presses anything', !(await stats(ada)).sending && !(await stats(ada)).microphone && !(await stats(ben)).sending && !(await stats(ben)).microphone);

  console.log('--- speaking and listening');
  if (!b.sound) await ben.tap('.wwwad-sound-on');
  check('Ben turns his sound on: he is listening, and no microphone is open for it', (await until(ben, '__dbg.voice.stats().listening && __dbg.voice.stats().connected')) && !(await stats(ben)).microphone, await stats(ben));
  await ada.click('.wwwad-mic');
  check('Ada presses the microphone: it is on, and her sound with it', (await until(ada, '__dbg.voice.stats().sending && __dbg.voice.stats().microphone')) && (await ui(ada)).micOn && (await ui(ada)).sound, await ui(ada));
  check('the button glows while her voice is going out', await until(ada, 'document.querySelector(".wwwad-mic").classList.contains("live")', 8000));
  check('Ben is sent her voice and plays it', await until(ben, '__dbg.voice.stats().played > 40'), await stats(ben));
  const heard = (await stats(ben)).speakers;
  check('his page knows where she is: one voice, some metres off, played at some part of full', heard.length === 1 && heard[0].distance > 0.5 && heard[0].level > 0 && heard[0].level <= 1, heard);
  check('and something comes out of his page', await until(ben, '__dbg.voice.stats().peak > 0.01', 8000), (await stats(ben)).peak);
  await ben.screenshot({ path: path.join(SITE.shots, 'voice_phone.jpg'), type: 'jpeg', quality: 85 });

  console.log('--- which side');
  // Measured with no reverb: the echo comes from all round, in both ears alike, and so narrows the difference between them.
  await ben.evaluate(() => __dbg.voice.setTune('reverb', 0));
  async function turned(shot) { await ben.evaluate((shot) => { __dbg.view(shot); }, shot); await ben.waitForTimeout(600); const ears = await earsOf(ben), s = (await stats(ben)).speakers[0]; return { ears, side: s ? s.side : null }; }
  const right = await turned(AT.onRight), left = await turned(AT.onLeft);
  check('with her on his right (the shot "onRight"), her voice is louder in his right ear', right.ears[1] > right.ears[0] * 1.5, right);
  check('with her on his left (the shot "onLeft"), it is louder in his left ear', left.ears[0] > left.ears[1] * 1.5, left);
  await ben.evaluate((shot) => { __dbg.view(shot); }, AT.listener);

  if (AT.between) {
    console.log('--- what lies between them');
    // Someone who has stood for six seconds may be moved a long way in one go (the top of this file).
    async function move(speaker, listener) {
      await ben.waitForTimeout(6000);
      if (speaker) await ada.evaluate((shot) => { __dbg.view(shot); }, speaker);
      await ben.evaluate((shot) => { __dbg.view(shot); }, listener);
      await ben.waitForTimeout(1500);                       // while his page eases her to where she now is, and the numbers glide
    }
    // What his page makes of her voice over one whole stretch of her speech: the numbers as they were while her sound was
    // last waiting to be played, the loudest that reached either ear, and how many messages of sound arrived.
    async function listened(ms = 4500) {
      const start = (await stats(ben)).received; let numbers = null, loudest = 0, arrived = 0;
      for (const end = Date.now() + ms; Date.now() < end;) {
        const s = await stats(ben), her = s.speakers[0];
        if (her && her.queued > 0) numbers = her;
        loudest = Math.max(loudest, ...(s.ears || [0, 0])); arrived = s.received - start;
        await ben.waitForTimeout(100);
      }
      return { numbers, loudest, arrived };
    }
    const about = (found, wanted, key) => (wanted === null ? found === null : typeof found === 'number' && Math.abs(found - wanted) <= (/Hz$/.test(key) ? wanted / 50 : 0.05));
    for (const c of AT.between) {
      await move(c.speaker, c.listener);
      const got = await listened(), n = got.numbers;
      const where = '"' + c.name + '": ';
      if (!n) { check(where + 'her voice reaches his page there', false, { arrived: got.arrived, hint: 'nothing of her voice was waiting to be played. Are the two within the radius in place.json of each other, and within reach of the case before (the top of this tool)?' }); continue; }
      if (c.metres !== undefined) check(where + 'they are ' + c.metres + ' metres apart, as the case says', Math.abs(n.distance - c.metres) <= 0.5, { found: n.distance });
      for (const [key, who, found] of [['speakerAt', 'she', n.them], ['listenerAt', 'he', n.me]]) {
        if (c[key] !== undefined) check(where + who + ' is at ' + JSON.stringify(c[key]) + ', by his page\'s account', Array.isArray(found) && Array.isArray(c[key]) && c[key].length === 3 && Math.hypot(found[0] - c[key][0], found[1] - c[key][1], found[2] - c[key][2]) <= 0.25, { found });
      }
      const said = { me: n.me, them: n.them, distance: n.distance, distanceLevel: n.distanceLevel, level: n.level, between: n.between, gain: n.gain, lowpassHz: n.lowpassHz, highpassHz: n.highpassHz, direct: n.direct, side: n.side, loudest: got.loudest, arrived: got.arrived };
      if (c.hears === 'as usual') check(where + 'the site says nothing of her voice, and it is played as distance makes it', n.between === null && Math.abs(n.direct - n.distanceLevel) < 0.02 && got.loudest > 0.0003, said);
      else if (c.hears === 'less') check(where + 'the site makes her quieter than distance alone would, or duller, or thinner, and she is still heard', n.between !== null && (n.direct < n.distanceLevel - 0.02 || n.lowpassHz !== null || n.highpassHz !== null) && got.loudest > 0.0003, said);
      else if (c.hears === 'nothing') check(where + 'the site makes her silent, though her voice is still being sent', n.between !== null && n.direct < 0.001 && got.loudest < 0.002 && got.arrived > 20, said);
      else {
        const found = Object.assign({}, n, { stereo: n.between ? n.between.stereo : 1, reverb: n.between ? n.between.reverb : 1 });
        const off = Object.keys(c.hears).filter((key) => !about(found[key], c.hears[key], key));
        check(where + 'his page reports ' + JSON.stringify(c.hears) + ' for her voice', off.length === 0, Object.assign({ wrong: off }, said, { stereo: found.stereo, reverb: found.reverb }));
      }
      if (n.between === null && c.hears !== 'as usual' && !(await ben.evaluate(() => __dbg.voice.stats().speakers.some((s) => s.set && s.set.wall !== undefined)))) console.log('  This page gives wwwadVoice no `between` function, or it is not the page that was built: nothing here can pass without one.');
    }
    await move(AT.speaker, AT.listener);
  }

  console.log('--- the menu');
  await ada.click('.wwwad-sound-more');
  a = await ui(ada);
  check('the arrow opens the sound menu, with a slider for voices', a.menu && a.rows.includes('voices'), a);
  if (a.rows.includes('background') && !AT.ownSound) console.log('  note: this site gives the sound controls a sound of its own, and "voice" in test/site.cjs has no "ownSound": that sound is not checked here');
  await ada.screenshot({ path: path.join(SITE.shots, 'voice_desktop_menu.jpg'), type: 'jpeg', quality: 85 });
  await ada.click('.wwwad-sound-more');
  // How loud voices are for Ben, who has moved no slider: the site's own level for them, if its owner has set one (`mix`).
  const level = await ben.evaluate(() => ({ volume: __dbg.voice.tune.volume, mix: __dbg.sound.state().mix, slider: __dbg.sound.state().voices, ownSlider: __dbg.sound.state().background }));
  check('voices are played at the site\'s own level for them, ' + level.mix.voices + '% of full, to a visitor who has moved no slider', level.slider === 100 && Math.abs(level.volume - level.mix.voices / 100) < 1e-9, level);
  // The site's own sound's share of the mix is only said here, for the builder to see that it is the owner's figure: what the
  // site's code does with it is the site's own, and the checks of `ownSound` above measure against the first reading.
  if (a.rows.includes('background')) check('and the site\'s own sound at ' + level.mix.background + '% of what its code makes', level.ownSlider === 100, level);
  // The phone with its menu open: it opens just under the row of buttons, where a title may have been moved to.
  await ben.tap('.wwwad-sound-more');
  check('the menu opens on the phone too', (await ui(ben)).menu, await ui(ben));
  await ben.screenshot({ path: path.join(SITE.shots, 'voice_phone_menu.jpg'), type: 'jpeg', quality: 85 });
  await ben.tap('.wwwad-sound-more');

  console.log('--- turning it off');
  await ada.click('.wwwad-mic');
  check('Ada presses the microphone again: it is let go', (await until(ada, '!__dbg.voice.stats().sending && !__dbg.voice.stats().microphone')) && !(await ui(ada)).micOn, await stats(ada));
  await ben.waitForTimeout(800);
  check('and Ben is sent no more of her', (await arriving(ben, 2500)) === 0);

  check('no errors or warnings in either page', errs.length === 0, errs);
  for (const browser of browsers) await browser.close();
  await server.stop();
  console.log('pictures in ' + SITE.shots + ': voice_desktop_menu.jpg, voice_phone.jpg, voice_phone_menu.jpg. Look at them.');
  if (fails.length) { console.log(fails.length + ' check(s) FAILED: ' + fails.join('; ')); process.exit(1); }
  console.log('all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
