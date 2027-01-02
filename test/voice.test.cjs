// Voice and the sound controls (client/wwwad-voice.js, client/wwwad-sound.js), end to end: the real server, and the Plain
// (test/page/) in two browsers. One has a microphone (a sound file that the browser plays in place of one) and the other only
// listens. What it shows is that the pieces join up: the buttons, the microphone, the gate, the encoder, the server, the
// decoder and the playing; and how the controls behave. It cannot show how any of it sounds: only a person can, on a real
// device. The Plain has no 3D scene, so two browsers at once are cheap. A site's own test need only show that the site has
// wired these in.
//   node test/voice.test.cjs          (npm run test:voice)
const path = require('path');
const { startServer, asUser } = require('./server.cjs');
const { launch, fakeMicrophone, watch, checker } = require('./tools/browser.cjs');
const { buildPage } = require('./page/build.cjs');

const PLACE = path.join(__dirname, 'page', 'place.json');      // its voice carries 12 m
const SHOTS = path.join(__dirname, 'page', 'dist');            // pictures of the controls, to be looked at
// Where the two are put: six metres apart. He looks north (−Z), so she is behind him.
const HER = [0, 0, 8], HIM = [0, 0, 2];
const { check, finish } = checker();

(async () => {
  const server = await startServer({ place: PLACE, page: buildPage(), quiet: true });
  const browsers = [], errs = [];
  const MEDIA = fakeMicrophone();                           // a browser that says yes when asked for the microphone, and plays a sound file as one
  // Stand someone at a spot, facing a way (degrees: 0 is north, 90 west). A watcher may be put anywhere; a denizen is moved
  // by walk(), below, since the server refuses a jump.
  const put = (page, at, yaw) => page.evaluate(([at, yaw]) => { const me = __plain.me; me.x = at[0]; me.y = at[1]; me.z = at[2]; me.yaw = yaw * Math.PI / 180; me.tx = null; }, [at, yaw]);
  const face = (page, yaw) => page.evaluate((yaw) => { __plain.me.yaw = yaw * Math.PI / 180; }, yaw);
  async function visitor(label, email, at, contextOptions) {
    const browser = await launch(MEDIA); browsers.push(browser);
    const context = await browser.newContext(contextOptions), page = await context.newPage();
    await asUser(context, email);
    watch(page, errs, label + ' ');
    await page.goto(server.http);
    await page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
    await page.waitForFunction('document.body.dataset.net === "watch"', null, { timeout: 30000 });
    await put(page, at, 0);
    return page;
  }
  const until = (page, js, ms = 20000) => page.waitForFunction(js, null, { timeout: ms }).then(() => true, () => false);
  const stats = (page) => page.evaluate(() => __plain.voice.stats());
  // The controls as a visitor finds them: the two switches, the arrow, the notice and the menu.
  const ui = (page) => page.evaluate(() => {
    const shown = (el) => !!el && el.getClientRects().length > 0, by = (name) => document.querySelector('.wwwad-' + name);
    return { speaker: shown(by('sound-on')), mic: shown(by('mic')), micOn: by('mic').getAttribute('aria-pressed') === 'true', sound: by('sound-on').getAttribute('aria-pressed') === 'true', more: !by('sound-more').disabled,
      menu: shown(by('sound-menu')), rows: [...document.querySelectorAll('.wwwad-sound-menu [data-key]')].filter(shown).map((el) => el.dataset.key),
      note: shown(by('sound-note')) ? by('sound-note').textContent : '', state: __plain.sound.state() };
  });
  // A control in the menu is moved as a visitor would move it: its value changed and the page told.
  const control = (page, key, value) => page.evaluate(([key, value]) => {
    const input = document.querySelector('.wwwad-sound-menu [data-key="' + key + '"] input');
    if (input.type === 'checkbox') input.checked = value; else input.value = String(value);
    input.dispatchEvent(new Event(input.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
  }, [key, value]);
  // Sign in (to the stand-in for Google and back, which loads the page again) and join in under a name.
  async function join(page, name) {
    await page.evaluate(() => { window.__before = true; });
    const back = page.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 30000 });
    await page.click('#chat .wwwad-join'); await back;
    for (let tries = 0; ; tries++) {
      try { await page.waitForFunction('window.__ready === true && !window.__before', null, { timeout: 30000 }); break; }
      catch (err) { if (tries > 5 || !/context|navigat/i.test(err.message)) throw err; }
    }
    await page.waitForFunction('!document.getElementById("who").hidden', null, { timeout: 30000 });
    await page.fill('#name', name); await page.press('#name', 'Enter');
    return until(page, 'document.body.dataset.net === "on"');
  }
  // How many messages of sound a page is sent in a while.
  async function arriving(page, ms) { const before = (await stats(page)).received; await page.waitForTimeout(ms); return (await stats(page)).received - before; }
  // What goes to each ear, read while something is playing.
  async function earsOf(page) { let ears = [0, 0]; for (let i = 0; i < 80 && Math.max(...ears) < 0.03; i++) { ears = (await stats(page)).ears; if (Math.max(...ears) < 0.03) await page.waitForTimeout(100); } return ears; }
  const TUNING = ['farEar', 'farDelay', 'farDelayMs', 'reverb', 'reverbSeconds', 'reverbBright', 'reverbDelayMs', 'reverbFar', 'resetTuning', 'copy'];

  const ada = await visitor('ada', 'ada@example.com', HER, { viewport: { width: 1024, height: 576 } });
  const ben = await visitor('ben', 'ben@example.com', HIM, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

  console.log('--- a watcher');
  let a = await ui(ada), b = await ui(ben);
  check('a watcher has no loudspeaker, no arrow and no microphone: the Plain makes no sound of its own, and a watcher hears no voices', !a.speaker && !b.speaker && !a.mic && !b.mic && !a.menu, [a, b]);
  await ada.screenshot({ path: path.join(SHOTS, 'sound_desktop_watcher.jpg'), type: 'jpeg', quality: 85 });

  console.log('--- joining in');
  check('both join in', (await join(ada, 'Ada')) && (await join(ben, 'Ben')));
  check('each sees the other', (await until(ada, '__plain.others().length === 1')) && (await until(ben, '__plain.others().length === 1')));
  // Ben is the one who tunes the place. Its owner's controls are shown only at the address that asks for them, and signing in
  // came back to the plain address: so he opens that address now, as an owner does, and walks back to where he stood.
  await ben.goto(server.http + '?sound=tune');
  await ben.waitForFunction('window.__ready === true', null, { timeout: 30000 });
  check('Ben opens the page again at ?sound=tune, and is a denizen without being asked', await until(ben, 'document.body.dataset.net === "on"', 60000));
  await walk(ben, HIM);
  check('and each sees the other still', (await until(ada, '__plain.others().length === 1')) && (await until(ben, '__plain.others().length === 1')));
  a = await ui(ada); b = await ui(ben);
  check('a denizen has a loudspeaker and a microphone, both off, and the arrow cannot be pressed', a.speaker && b.speaker && a.mic && b.mic && !a.sound && !b.sound && !a.micOn && !b.micOn && !a.more && !b.more, [a, b]);
  let sa = await stats(ada), sb = await stats(ben);
  check('with the sound off, neither is listening or connected to anything', !sa.listening && !sa.connected && sa.context === null && !sb.listening && !sb.connected && sb.context === null, [sa, sb]);
  await ben.screenshot({ path: path.join(SHOTS, 'sound_phone_off.jpg'), type: 'jpeg', quality: 85 });
  await ada.click('.wwwad-sound-on');
  check('Ada turns her sound on: she is listening for voices, with nothing more to press', (await until(ada, '__plain.voice.stats().listening && __plain.voice.stats().connected')) && (await ui(ada)).sound && (await ui(ada)).more, await stats(ada));
  check('and the keyboard is back with the view, so that the keys still move her', await ada.evaluate(() => document.activeElement === document.getElementById('view')));
  check('no microphone is open for either', !(await stats(ada)).microphone && !sb.microphone);
  await ada.screenshot({ path: path.join(SHOTS, 'sound_desktop.jpg'), type: 'jpeg', quality: 85 });

  console.log('--- listening');
  await ben.tap('.wwwad-sound-on');
  check('Ben turns his sound on: a voice connection opens', (await until(ben, '__plain.voice.stats().connected')) && (await ui(ben)).sound, await ui(ben));
  check('nobody is speaking, so he is sent nothing', (await arriving(ben, 1500)) === 0);
  sb = await stats(ben);
  check('listening opened no microphone', !sb.sending && sb.microphone === false, sb);

  console.log('--- speaking');
  await ada.click('.wwwad-mic');
  a = await ui(ada);
  check('Ada presses the microphone: it is on, and nothing else changed, since her sound was on already', (await until(ada, '__plain.voice.stats().sending && __plain.voice.stats().microphone')) && (await ui(ada)).micOn && (await ui(ada)).note === '', await ui(ada));
  check('the button glows while her voice is going out', await until(ada, 'document.querySelector(".wwwad-mic").classList.contains("live")', 8000));
  check('Ben is sent her voice and plays it', await until(ben, '__plain.voice.stats().played > 40'), await stats(ben));
  const adaId = await ada.evaluate(() => __plain.net.client.you);
  sb = await stats(ben);
  check('it is marked as hers, and is a little quieter for the six metres between them', sb.speakers.length === 1 && sb.speakers[0].id === adaId && Math.abs(sb.speakers[0].distance - 6) < 0.2 && sb.speakers[0].level > 0.5 && sb.speakers[0].level < 0.65, sb.speakers);
  let loudest = 0;
  for (let i = 0; i < 40 && loudest < 0.02; i++) { loudest = Math.max(loudest, (await stats(ben)).peak); await ben.waitForTimeout(100); }
  check('and what comes out of his page is sound, not silence', loudest >= 0.02, loudest);
  await ada.waitForTimeout(4000);
  sa = await stats(ada);
  check('her page sends while the "microphone" is loud and holds back while it is silent', sa.sent > 60 && sa.heldBack > 60, { sent: sa.sent, heldBack: sa.heldBack, room: sa.room });
  check('at about 24 kbit/s while it sends: under 80 bytes a message', sa.sentBytes / sa.sent > 20 && sa.sentBytes / sa.sent < 80, sa.sentBytes / sa.sent);
  check('she is sent nothing: not her own voice, and Ben is not speaking', sa.received === 0, sa.received);
  sb = await stats(ben);
  check('little of it ran dry or was thrown away', sb.dry <= 3 && sb.thrownAway <= 5, { dry: sb.dry, thrownAway: sb.thrownAway, played: sb.played });
  await ada.screenshot({ path: path.join(SHOTS, 'sound_desktop_speaking.jpg'), type: 'jpeg', quality: 85 });

  console.log('--- which side');
  // Ben turns so that Ada is square on one side of him, then the other. Which side that is is worked out here from the way he
  // faces, not taken from the sum the code does. Measured with no reverb: the echo comes from all round, in both ears alike,
  // and so narrows the difference between them.
  await ben.evaluate(() => __plain.voice.setTune('reverb', 0));
  async function sideAt(at, yaw) {
    await face(ben, yaw);
    await ben.waitForTimeout(600);
    const onRight = await ben.evaluate(([her, at]) => { const y = __plain.me.yaw; return (her[0] - at[0]) * Math.cos(y) - (her[2] - at[2]) * Math.sin(y); }, [HER, at]);
    const ears = await earsOf(ben), s = await stats(ben);
    return { yaw, onRight, ears, side: s.speakers.length ? s.speakers[0].side : 0, distance: s.speakers.length ? s.speakers[0].distance : null, level: s.speakers.length ? s.speakers[0].level : null };
  }
  const one = await sideAt(HIM, 90), other = await sideAt(HIM, 270);
  const louderIn = (r) => (r.ears[1] > r.ears[0] * 2 ? 'right' : r.ears[0] > r.ears[1] * 2 ? 'left' : 'neither');
  check('Ben turns side-on to her: her voice is louder in the ear on her side', Math.abs(one.onRight) > 5 && louderIn(one) === (one.onRight > 0 ? 'right' : 'left'), one);
  check('he turns the other way: it is louder in the other ear', Math.abs(other.onRight) > 5 && Math.sign(other.onRight) === -Math.sign(one.onRight) && louderIn(other) === (other.onRight > 0 ? 'right' : 'left'), other);
  check('and the quieter ear still has some of it', Math.min(...one.ears) > Math.max(...one.ears) * 0.2 && Math.min(...other.ears) > Math.max(...other.ears) * 0.2, [one.ears, other.ears]);
  const ahead = await sideAt(HIM, 0);
  check('with her straight behind, it is the same in both ears', Math.abs(ahead.ears[0] - ahead.ears[1]) < Math.max(...ahead.ears) * 0.2, ahead);

  console.log('--- up and down count');
  // He goes to six metres straight above her. Along the ground they are at one spot; in a straight line they are as far apart
  // as before. (The Plain's speed check leaves height out, so the rise is one move; earshot counts it all the same.)
  async function walk(page, to) {                           // as a click on the map does: at the visitor's own speed, which the server lets pass
    await page.evaluate((to) => { const me = __plain.me; me.y = to[1]; me.tx = to[0]; me.tz = to[2]; }, to);
    await until(page, '__plain.me.tx === null', 30000);
    await face(page, 0);
  }
  const OVER = [HER[0], HER[1] + 6, HER[2]];
  await walk(ben, OVER);
  const above = await sideAt(OVER, 90);
  check('six metres straight above her, he hears her as he did from six metres along: the distance counts height', Math.abs(above.distance - 6) < 0.2 && Math.abs(above.level - ahead.level) < 0.03, above);
  check('and from the middle, though he is turned side-on: she is on neither side of him', Math.abs(above.side) < 0.05 && Math.abs(above.ears[0] - above.ears[1]) < Math.max(...above.ears) * 0.2, above);
  check('her page shows him there', await until(ada, '(() => { const v = __plain.others()[0]; return !!v && Math.abs(v.at[1] - 6) < 0.3 && Math.abs(v.at[2] - 8) < 0.3; })()'), await ada.evaluate(() => __plain.others()));
  await walk(ben, HIM);

  console.log('--- how loud, for how far');
  // What comes out of Ben's page, not what the page means to play: the loudest it gets over one whole stretch of her speech,
  // from six metres and then from ten. (On an iPhone the page once meant to turn a far voice down and did not: see `ease` in
  // wwwad-voice.js. This is Chrome, which always did; the check is that it still does.)
  async function loudestOver(ms) { let most = 0; for (const until = Date.now() + ms; Date.now() < until;) { most = Math.max(most, (await stats(ben)).peak); await ben.waitForTimeout(60); } return most; }
  const near = await loudestOver(4500);
  await walk(ben, [HIM[0], HIM[1], HER[2] - 10]);
  await ben.waitForTimeout(1500);
  const far = await loudestOver(4500), farStats = (await stats(ben)).speakers[0];
  check('Ben walks to ten metres from her: the page means to play her at about a fifth', farStats && Math.abs(farStats.distance - 10) < 0.3 && farStats.level > 0.12 && farStats.level < 0.3, farStats);
  check('and what comes out is that much quieter', near > 0.03 && far < near * 0.6 && far > near * 0.1, { near, far, ratio: far / near });
  await walk(ben, HIM);
  await ben.evaluate(() => __plain.voice.setTune('reverb', 0.25));

  console.log('--- the sound menu');
  await ben.tap('.wwwad-sound-more');
  b = await ui(ben);
  check('the menu has voices and a button to put them back, and no slider for a sound the place does not make', b.menu && b.rows.slice(0, 2).join() === 'voices,reset' && b.state.voices === 100, b.rows);
  check('at ?sound=tune it also has "Tuning": a control for each of the voice code\'s numbers, a button to put them back and one to copy the settings', b.state.tuning && b.rows.join() === ['voices', 'reset'].concat(TUNING).join(), b.rows);
  await ben.screenshot({ path: path.join(SHOTS, 'sound_phone_menu.jpg'), type: 'jpeg', quality: 85 });
  await ada.click('.wwwad-sound-more');
  a = await ui(ada);
  check('Ada, at the place\'s plain address, has the volume and its button and no "Tuning"', !a.state.tuning && a.rows.join() === 'voices,reset' && (await ada.evaluate(() => document.querySelector('.wwwad-sound-menu details').getClientRects().length)) === 0, a.rows);
  await ada.screenshot({ path: path.join(SHOTS, 'sound_desktop_menu.jpg'), type: 'jpeg', quality: 85 });
  await ada.keyboard.press('Escape');
  check('Escape closes it', !(await ui(ada)).menu);
  await ada.click('.wwwad-sound-more');
  await ada.click('h1');
  check('and so does a press anywhere else', !(await ui(ada)).menu);

  await control(ben, 'voices', 150);
  b = await ui(ben);
  check('the voices\' slider at 150%: every voice is played half as loud again, and the browser keeps that and nothing else', (await ben.evaluate(() => __plain.voice.tune.volume)) === 1.5 && JSON.stringify(b.state.kept) === JSON.stringify({ on: true, voices: 150 }), b.state.kept);

  // What is left in Ben's ears once her voice has stopped arriving and what was waiting has been played: nothing, or the echo.
  async function afterSheStops() {
    let last = (await stats(ben)).received, quiet = 0, spoke = false;
    for (let i = 0; i < 200 && !(spoke && quiet >= 3); i++) {
      await ben.waitForTimeout(250);
      const now = (await stats(ben)).received;
      if (now > last) { spoke = true; quiet = 0; } else quiet++;
      last = now;
    }
    return (await stats(ben)).peak;
  }
  await control(ben, 'reverb', 0);
  const bare = await afterSheStops();
  await control(ben, 'reverb', 1.5); await control(ben, 'reverbSeconds', 5);
  const echoing = await afterSheStops();
  check('with no reverb there is silence after her voice; with a long one, the place is still answering', bare < 0.002 && echoing > 0.004 && echoing > bare * 10, { bare, echoing });
  await control(ben, 'reverb', 0);

  await face(ben, 90);
  await control(ben, 'farEar', 0); await ben.waitForTimeout(600);
  const oneEar = await earsOf(ben);
  check('far ear volume at nothing: side-on to her, she is all in one ear', Math.min(...oneEar) < Math.max(...oneEar) * 0.05, oneEar);
  await control(ben, 'farEar', 1); await control(ben, 'farDelay', false); await ben.waitForTimeout(800);
  const level = await earsOf(ben);
  check('at full, with the far ear\'s delay off: as loud in both', Math.min(...level) > Math.max(...level) * 0.7, level);
  b = await ui(ben);
  check('the browser keeps none of the numbers he changed there: they are the site\'s to set, and last for the visit', JSON.stringify(b.state.kept) === JSON.stringify({ on: true, voices: 150 }) && (await ben.evaluate(() => localStorage.getItem('wwwad.sound'))) === JSON.stringify({ on: true, voices: 150 }), b.state.kept);
  const all = JSON.parse(b.state.settings);
  check('the settings as JSON have every number, changed or not', Object.keys(all).join() === 'voicesPercent,farEar,farDelay,farDelayMs,reverb,reverbSeconds,reverbBright,reverbDelayMs,reverbFar' && all.voicesPercent === 150 && all.reverbBright === 4000 && all.farEar === 1, all);
  await ben.tap('.wwwad-sound-menu [data-key="resetTuning"]');
  b = await ui(ben);
  check('"Reset tuning" puts those back to the place\'s own, and leaves the volume alone', JSON.stringify(b.state.kept) === JSON.stringify({ on: true, voices: 150 }) && JSON.parse(b.state.settings).reverb === 0.25 && JSON.parse(b.state.settings).farDelay === true, b.state);

  await control(ben, 'voices', 0);
  check('voices at nothing: he stops listening and the voice connection closes', await until(ben, '!__plain.voice.stats().listening && !__plain.voice.stats().connected'), await stats(ben));
  await ben.tap('.wwwad-sound-menu [data-key="reset"]');
  b = await ui(ben);
  check('"Reset the volume" puts the slider back, and he hears her again', b.state.voices === 100 && JSON.stringify(b.state.kept) === JSON.stringify({ on: true }) && (await until(ben, '(() => { const s = __plain.voice.stats(); window.__m1 = window.__m1 === undefined ? s.played : window.__m1; return s.connected && s.played > window.__m1 + 20; })()', 15000)), b.state);
  await face(ben, 0);

  console.log('--- the microphone turns the sound on');
  await ben.tap('.wwwad-sound-on');
  b = await ui(ben);
  check('Ben turns his sound off: the menu closes, the arrow cannot be pressed and he is no longer listening', !b.sound && !b.menu && !b.more && (await until(ben, '!__plain.voice.stats().listening && !__plain.voice.stats().connected')), b);
  await ben.tap('.wwwad-mic');
  check('he presses the microphone with his sound off: both come on, and he is told why', (await until(ben, '__plain.voice.stats().sending && __plain.voice.stats().listening')) && (await ui(ben)).sound && (await ui(ben)).note === 'Microphone on. Sound turned on too, so you can hear replies.', await ui(ben));
  check('Ada hears him', await until(ada, '__plain.voice.stats().played > 20'), await stats(ada));
  await ben.tap('.wwwad-mic');
  check('he turns it off: the microphone is let go and the notice goes', (await until(ben, '!__plain.voice.stats().microphone')) && (await ui(ben)).note === '' && (await ui(ben)).state.kept.mic === undefined, await ui(ben));
  await ben.tap('.wwwad-sound-more'); await control(ben, 'voices', 0); await ben.tap('.wwwad-sound-more');
  await ben.tap('.wwwad-mic');
  check('with voices at nothing, the microphone turns them up and says so', (await until(ben, '__plain.voice.stats().sending && __plain.voice.stats().listening')) && (await ui(ben)).state.voices === 100 && (await ui(ben)).note === 'Microphone on. Voice chat volume turned up too, so you can hear replies.', await ui(ben));
  await ben.screenshot({ path: path.join(SHOTS, 'sound_phone_notice.jpg'), type: 'jpeg', quality: 85 });
  await ben.tap('.wwwad-mic'); await until(ben, '!__plain.voice.stats().microphone');

  console.log('--- out of earshot and back');
  await ben.evaluate(() => { __plain.goTo(1); });           // the far side, twenty metres from her: a place, which the server lets anyone jump to
  await ben.waitForTimeout(1500);
  check('Ben goes to the far side, out of earshot: no more of her voice is sent to him', (await arriving(ben, 4000)) === 0);
  await ben.evaluate(() => { __plain.goTo(0); });           // back to the middle, eight metres from her
  check('he comes back, and hears her again', await until(ben, `(() => { const s = __plain.voice.stats(); window.__mark = window.__mark === undefined ? s.received : window.__mark; return s.received > window.__mark + 20; })()`, 15000), await stats(ben));

  console.log('--- coming back to the page');
  // Ada's microphone is on. She loads the page again, as someone does who comes back later or through a portal.
  // Her browser is given what one would hold that had changed the voice code's numbers before 2 January 2027, when they were kept.
  await ada.evaluate(() => { const k = JSON.parse(localStorage.getItem('wwwad.sound')); k.tune = { reverb: 1.5, farEar: 1 }; localStorage.setItem('wwwad.sound', JSON.stringify(k)); });
  await ada.reload();
  await ada.waitForFunction('window.__ready === true', null, { timeout: 30000 });
  check('she is a denizen again without being asked', await until(ada, 'document.body.dataset.net === "on"', 60000));
  check('numbers of the voice code that an earlier page kept in her browser are dropped, and the place\'s own are used', await ada.evaluate(() => !('tune' in JSON.parse(localStorage.getItem('wwwad.sound'))) && !('tune' in __plain.sound.state().kept) && __plain.voice.tune.reverb === 0.25 && __plain.voice.tune.farEar === 0.3),
    await ada.evaluate(() => [localStorage.getItem('wwwad.sound'), __plain.voice.tune.reverb, __plain.voice.tune.farEar]));
  // Counted while the notice is looked at, not after: the notice lasts fifteen seconds, and under software rendering the steps
  // between its coming and the press on its button have used nearly all of them.
  const sentMeanwhile = arriving(ben, 2500);
  a = await ui(ada);
  check('her microphone is off, and a notice says so and offers to turn it on', (await until(ada, 'document.querySelector(".wwwad-sound-note").getClientRects().length > 0')) && !(await stats(ada)).microphone && !(await ui(ada)).micOn
    && (await ui(ada)).note === 'Your microphone is off. It was on last time you were here.Turn it on', await ui(ada));
  check('her sound is on, as she left it', (await ui(ada)).sound);
  await ada.screenshot({ path: path.join(SHOTS, 'sound_desktop_notice.jpg'), type: 'jpeg', quality: 85 });
  check('Ben is sent no more of her', (await sentMeanwhile) === 0);
  await ada.click('.wwwad-sound-note button');
  check('she presses "Turn it on": the microphone is on, the notice is gone, and Ben hears her', (await until(ada, '__plain.voice.stats().sending && __plain.voice.stats().microphone')) && (await ui(ada)).note === ''
    && (await until(ben, `(() => { const s = __plain.voice.stats(); window.__m2 = window.__m2 === undefined ? s.received : window.__m2; return s.received > window.__m2 + 20; })()`, 15000)), await ui(ada));

  console.log('--- a change of name: the microphone stays on');
  // The You panel's Change brings the visitor back into the place on a new connection. Until 30 December 2026 that let the
  // microphone go, and whoever put on an avatar had to turn it on again. Now it is kept open across the change: the same
  // microphone, never asked for again, with the button as it was and no notice.
  await ada.evaluate(() => {
    const m = navigator.mediaDevices, ask = m.getUserMedia.bind(m); window.__asked = 0; m.getUserMedia = (...a) => { window.__asked++; return ask(...a); };
    window.__offAt = []; window.__watch = setInterval(() => { const s = __plain.voice.stats(), mic = document.querySelector('.wwwad-mic'); if (!s.microphone || !s.sending || mic.getClientRects().length === 0 || mic.getAttribute('aria-pressed') !== 'true') window.__offAt.push(Date.now()); }, 15);
    window.__youWas = __plain.net.client.you;
  });
  const heardAsNew = ben.evaluate(() => new Promise((done) => { const was = new Set(__plain.voice.stats().speakers.map((s) => s.id)), t0 = Date.now(); const timer = setInterval(() => { const s = __plain.voice.stats().speakers.find((one) => !was.has(one.id) && one.played > 0); if (s || Date.now() - t0 > 20000) { clearInterval(timer); done(!!s); } }, 50); }));
  await ada.click('#chat .wwwad-me'); await ada.fill('#name', 'Ada Lovelace'); await ada.click('#chat .wwwad-go');
  check('Ada changes her name: she is back in the place on a new connection', await until(ada, 'document.body.dataset.net === "on" && __plain.net.client.you !== null && __plain.net.client.you !== window.__youWas'), await ada.evaluate(() => [__plain.net.client.you, window.__youWas]));
  check('and Ben hears her again, as the newcomer she is to his page, without her touching anything', await heardAsNew, await stats(ben));
  const across = await ada.evaluate(() => { clearInterval(window.__watch); return { off: window.__offAt.length, asked: window.__asked }; });
  check('her microphone was never let go, nor asked for again, and its button stayed on throughout', across.off === 0 && across.asked === 0 && (await stats(ada)).microphone && (await stats(ada)).sending, across);
  check('with no notice', (await ui(ada)).note === '' && (await ui(ada)).micOn, await ui(ada));

  console.log('--- turning it off, and leaving');
  await ada.click('.wwwad-mic');
  check('Ada presses the microphone again: it is let go, and she is still listening', (await until(ada, '!__plain.voice.stats().sending && !__plain.voice.stats().microphone')) && !(await ui(ada)).micOn && (await stats(ada)).connected);
  await ben.waitForTimeout(800);
  check('and Ben is sent no more', (await arriving(ben, 2500)) === 0);
  await ada.click('.wwwad-sound-on');
  check('she turns her sound off: with neither on, her voice connection closes', await until(ada, '!__plain.voice.stats().connected'));
  await ada.click('.wwwad-mic');
  await until(ada, '__plain.voice.stats().microphone && __plain.voice.stats().connected');
  await ben.evaluate(() => __plain.net.leave()); await ada.evaluate(() => __plain.net.leave());
  check('a visitor who stops being a denizen loses the loudspeaker, the microphone button and the connection', (await until(ben, '!__plain.voice.stats().connected && !__plain.voice.stats().available')) && (await until(ada, '!__plain.voice.stats().connected')) && !(await ui(ada)).mic && !(await ui(ben)).mic && !(await ui(ada)).speaker && !(await ui(ben)).speaker, [await stats(ben), await stats(ada)]);
  check('and at once the microphone is let go', await until(ada, '!__plain.voice.stats().microphone && !__plain.voice.stats().sending', 2000), await stats(ada));

  console.log('--- a site\'s own mix');
  // A page of a site whose owner has set its mix by ear and given the site what "Copy settings as JSON" copied, whole: to
  // the voice code as `tune` and to the controls as `mix`. The Plain is told to be such a site before it starts.
  async function trial(settings, label) {
    const context = await browsers[0].newContext({ viewport: { width: 1024, height: 576 } }), page = await context.newPage();
    if (label) watch(page, errs, label + ' ');
    await page.addInitScript((settings) => { window.__plainTrial = settings; }, settings);
    return { context, page };
  }
  const COPIED = { backgroundPercent: 50, voicesPercent: 65, farEar: 0.3, farDelay: true, farDelayMs: 1, reverb: 0.4, reverbSeconds: 1.2, reverbBright: 4000, reverbDelayMs: 20, reverbFar: 0.5 };
  const alike = (x, y) => Math.abs(x - y) < 1e-9;
  const heardBy = (page) => page.evaluate(() => ({ told: __plain.told(), volume: __plain.voice.tune.volume, reverb: __plain.voice.tune.reverb, state: __plain.sound.state() }));
  const mixed = await trial({ tune: COPIED, mix: COPIED, background: true }, 'mix');
  await mixed.page.goto(server.http); await mixed.page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
  await mixed.page.click('.wwwad-sound-on');
  let m = await heardBy(mixed.page);
  check('a new visitor to a site with a mix of its own, sliders untouched: the site\'s sound at the site\'s 50%, voices at its 65%, and both sliders read 100%',
    m.told && m.told.play === true && alike(m.told.level, 0.5) && alike(m.volume, 0.65) && m.state.background === 100 && m.state.voices === 100 && JSON.stringify(m.state.kept) === JSON.stringify({ on: true }), m);
  check('the copied settings were given whole, and the voice code took its own numbers from them', m.reverb === 0.4, m.reverb);
  check('what the menu would copy now is what the site was given', JSON.stringify(JSON.parse(m.state.settings)) === JSON.stringify(COPIED), m.state.settings);
  await mixed.page.click('.wwwad-sound-more');
  await control(mixed.page, 'background', 50); await control(mixed.page, 'voices', 150);
  m = await heardBy(mixed.page);
  check('the sliders are percentages of the site\'s mix: 50% and 150% of it', alike(m.told.level, 0.25) && alike(m.volume, 0.975) && m.state.kept.background === 50 && m.state.kept.voices === 150, m);
  check('and what would be copied is what is heard, of full: 25% and 97.5%', JSON.parse(m.state.settings).backgroundPercent === 25 && JSON.parse(m.state.settings).voicesPercent === 97.5, m.state.settings);
  await mixed.page.click('.wwwad-sound-menu [data-key="reset"]');
  m = await heardBy(mixed.page);
  check('"Reset the mix" goes back to the site\'s mix, not to full', alike(m.told.level, 0.5) && alike(m.volume, 0.65) && JSON.stringify(m.state.kept) === JSON.stringify({ on: true }), m);
  await mixed.context.close();
  // A site that wrote a volume into the voice code's `tune`, as the other numbers are written, and gave the controls no mix.
  const tuned = await trial({ tune: { volume: 0.8 } }, 'tuned');
  await tuned.page.goto(server.http); await tuned.page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
  m = await tuned.page.evaluate(() => ({ mix: __plain.sound.state().mix, volume: __plain.voice.tune.volume }));
  check('a volume in the voice code\'s `tune`, with no mix: taken as the site\'s level for voices, where the slider used to replace it', m.mix.voices === 80 && alike(m.volume, 0.8), m);
  await tuned.context.close();
  // A mix that is not a percentage is refused in words: dropped quietly, an owner's mix would be lost without a sign.
  const wrong = await trial({ mix: { voicesPercent: '65' } }), refusals = [];
  wrong.page.on('pageerror', (err) => refusals.push(err.message));
  await wrong.page.goto(server.http); await wrong.page.waitForTimeout(1500);
  check('a mix that is not a percentage stops the page, and says which figure', refusals.some((r) => /wwwadSound: mix\.voicesPercent must be a number from 0 to 200/.test(r)), refusals);
  await wrong.context.close();
  // A number in `tune` that does not fit is not used, and the page says which: a warning, not a stop.
  const unfit = await trial({ tune: { reverb: 0.4, reverbSeconds: 99, farDelay: 'true' } }), warnings = [];
  unfit.page.on('console', (msg) => { if (msg.type() === 'warning') warnings.push(msg.text()); });
  await unfit.page.goto(server.http); await unfit.page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
  m = await unfit.page.evaluate(() => ({ reverb: __plain.voice.tune.reverb, seconds: __plain.voice.tune.reverbSeconds, delay: __plain.voice.tune.farDelay }));
  check('a number in `tune` that does not fit is not used, the ones that fit are, and a warning names each that was not',
    m.reverb === 0.4 && m.seconds !== 99 && m.delay === true && warnings.length === 2 && warnings.some((w) => /wwwadVoice: tune\.reverbSeconds is not used: it must be a number from /.test(w)) && warnings.some((w) => /wwwadVoice: tune\.farDelay is not used: it must be true or false/.test(w)), { m, warnings });
  await unfit.context.close();

  check('no errors or warnings on either page', errs.length === 0, errs);
  for (const browser of browsers) await browser.close();
  await server.stop();
  finish();
})().catch((err) => { console.error(err); process.exit(1); });
