// Several people speaking at once (client/wwwad-voice.js, server/wwwad_server/voice.py), end to end: the real server, and
// the Plain (test/page/) in four browsers, each with a "microphone" of its own (a sound file that the browser plays in
// place of one, at its own pitch) and each listening. test/voice.test.cjs has one speaker and one listener, and is where
// the controls are tested; this shows what that cannot: that a page plays three voices at the same moment, each at its own
// distance and on its own side, while its own goes out; that nobody is sent their own; and that the others carry on when
// one of them turns a microphone off and on, walks out of earshot, leaves, or loads the page again. And that voices carry on
// while the server checks the file of someone's figure (docs/AVATARS.md), which is seconds of work for it.
// It cannot show how any of it sounds, nor what four real connections and four real devices do: only people can.
//   node test/voices.test.cjs         (npm run test:voices)
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { wwwadConnect } = require('../client/wwwad.js');
const { startServer, asUser } = require('./server.cjs');
const { launch, fakeMicrophone, watch, checker } = require('./tools/browser.cjs');
const { buildPage } = require('./page/build.cjs');

const PLACE = path.join(__dirname, 'page', 'place.json');      // its voice carries 12 m, and a listener is sent four voices at most
const RADIUS = 12, FULL_WITHIN = 1.5;                          // the place's, and the voice code's: a voice is at full within a metre and a half
// Where the four stand. Ada looks north (-Z), so Ben is on her left, Cy on her right and Dee behind her. Everyone is within
// earshot of everyone. Each speaks for three seconds in every 3.6, so that most of the time all of them are speaking.
const PEOPLE = [
  { name: 'Ada', at: [0, 0, 0], hz: 140, phone: false },
  { name: 'Ben', at: [-3, 0, 0], hz: 180, phone: true },
  { name: 'Cy', at: [4, 0, 0], hz: 230, phone: false },
  { name: 'Dee', at: [0, 0, 9], hz: 290, phone: true },
];
const { check, finish } = checker();
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const levelAt = (d) => Math.max(0, Math.min(1, (RADIUS - d) / (RADIUS - FULL_WITHIN)));       // how loud the page means to play a voice from d metres

(async () => {
  const server = await startServer({ place: PLACE, page: buildPage(), quiet: true, allowed: PEOPLE.map((p) => p.name.toLowerCase() + '@example.com').concat('eve@example.com') });
  const browsers = [], errs = [];
  const until = (page, js, ms = 20000) => page.waitForFunction(js, null, { timeout: ms }).then(() => true, () => false);
  const stats = (page) => page.evaluate(() => __plain.voice.stats());
  const press = (who, selector) => (who.phone ? who.page.tap(selector) : who.page.click(selector));
  // One browser each, as four people would have, and each browser with its own sound file for a microphone.
  async function visitor(who) {
    const browser = await launch(fakeMicrophone({ speaks: 3, rests: 0.6, hz: who.hz })); browsers.push(browser);
    const context = await browser.newContext(who.phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { viewport: { width: 1024, height: 576 } });
    const page = await context.newPage();
    await asUser(context, who.name.toLowerCase() + '@example.com');
    watch(page, errs, who.name + ' ');
    await page.goto(server.http);
    await page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
    await page.waitForFunction('document.body.dataset.net === "watch"', null, { timeout: 30000 });
    // A watcher may be put anywhere, and is still there after signing in.
    await page.evaluate((at) => { const me = __plain.me; me.x = at[0]; me.y = at[1]; me.z = at[2]; me.yaw = 0; me.tx = null; }, who.at);
    who.page = page;
  }
  // Sign in (to the stand-in for Google and back, which loads the page again) and join in under a name.
  async function join(who) {
    const page = who.page;
    await page.evaluate(() => { window.__before = true; });
    const back = page.waitForResponse((r) => r.url().includes('/auth/google/callback'), { timeout: 30000 });
    await page.click('#chat .wwwad-join'); await back;
    for (let tries = 0; ; tries++) {
      try { await page.waitForFunction('window.__ready === true && !window.__before', null, { timeout: 30000 }); break; }
      catch (err) { if (tries > 5 || !/context|navigat/i.test(err.message)) throw err; }
    }
    await page.waitForFunction('!document.getElementById("who").hidden', null, { timeout: 30000 });
    await page.fill('#name', who.name); await page.press('#name', 'Enter');
    const on = await until(page, 'document.body.dataset.net === "on"');
    who.id = await page.evaluate(() => __plain.net.client.you);
    return on;
  }
  // As a click on the map does: at the visitor's own speed, which the server lets pass.
  async function walk(who, to) {
    await who.page.evaluate((to) => { const me = __plain.me; me.tx = to[0]; me.tz = to[2]; }, to);
    await until(who.page, '__plain.me.tx === null', 30000);
    await who.page.evaluate(() => { __plain.me.yaw = 0; });
    who.at = to;
  }
  // How much of each other person's voice a page has played so far, by their id; and how much more of each it plays in a while.
  const played = async (who) => Object.fromEntries((await stats(who.page)).speakers.map((s) => [s.id, s.played]));
  async function plays(listeners, ms) {
    const before = await Promise.all(listeners.map(played));
    await listeners[0].page.waitForTimeout(ms);
    const after = await Promise.all(listeners.map(played));
    return listeners.map((who, i) => ({ who, of: (speaker) => (after[i][speaker.id] || 0) - (before[i][speaker.id] || 0), all: { before: before[i], after: after[i] } }));
  }
  // Waits until a page has played this much more of someone than it had when asked.
  async function hearsAgain(listener, speaker, more = 20, ms = 15000) {
    const had = (await played(listener))[speaker.id] || 0;
    return until(listener.page, `(__plain.voice.stats().speakers.find((s) => s.id === ${speaker.id}) || { played: 0 }).played >= ${had + more}`, ms);
  }
  // The loudest that goes to each ear of a page, and that comes out of it in all, over a while.
  async function loudest(who, ms) {
    const most = { left: 0, right: 0, out: 0 };
    for (const end = Date.now() + ms; Date.now() < end;) {
      const s = await stats(who.page);
      most.left = Math.max(most.left, s.ears[0]); most.right = Math.max(most.right, s.ears[1]); most.out = Math.max(most.out, s.peak);
      await who.page.waitForTimeout(50);
    }
    return most;
  }
  const others = (who, among = PEOPLE) => among.filter((p) => p !== who);
  const [ada, ben, cy, dee] = PEOPLE;

  for (const who of PEOPLE) await visitor(who);

  console.log('--- four join in, and each turns the microphone on');
  let joined = true; for (const who of PEOPLE) joined = (await join(who)) && joined;
  check('all four join in', joined && new Set(PEOPLE.map((p) => p.id)).size === 4, PEOPLE.map((p) => p.id));
  check('each sees the other three', (await Promise.all(PEOPLE.map((who) => until(who.page, '__plain.others().length === 3')))).every(Boolean));
  for (const who of PEOPLE) await press(who, '.wwwad-mic');      // the microphone brings the sound on with it
  check('every microphone is on, and everyone is listening', (await Promise.all(PEOPLE.map((who) => until(who.page, '(() => { const s = __plain.voice.stats(); return s.sending && s.microphone && s.listening && s.connected; })()')))).every(Boolean), await Promise.all(PEOPLE.map((who) => stats(who.page))));

  console.log('--- all four speaking at once');
  const allAtOnce = await Promise.all(PEOPLE.map((who) => until(who.page, '__plain.voice.hearing().length === 3 && __plain.voice.stats().speakers.every((s) => s.played > 40)', 30000)));
  check('each page is playing the other three at the same moment', allAtOnce.every(Boolean), await Promise.all(PEOPLE.map((who) => who.page.evaluate(() => __plain.voice.hearing()))));
  let heard = await Promise.all(PEOPLE.map((who) => stats(who.page)));
  check('each is sent the other three and nobody their own voice', PEOPLE.every((who, i) => heard[i].speakers.map((s) => s.id).sort().join() === others(who).map((p) => p.id).sort().join()), heard.map((s) => s.speakers.map((x) => x.id)));
  // Twelve voices in all, each from a speaker to a listener: every one at the distance between those two, and as loud as
  // that distance makes it.
  const wrong = [];
  PEOPLE.forEach((who, i) => { for (const speaker of others(who)) {
    const s = heard[i].speakers.find((x) => x.id === speaker.id), d = apart(who.at, speaker.at);
    if (!s || Math.abs(s.distance - d) > 0.3 || Math.abs(s.level - levelAt(d)) > 0.04) wrong.push({ listener: who.name, speaker: speaker.name, metres: d, level: levelAt(d), found: s });
  } });
  check('each of the twelve voices is played from its own distance, and as loud as that distance makes it', wrong.length === 0, wrong);
  const sides = Object.fromEntries(others(ada).map((p) => [p.name, heard[0].speakers.find((s) => s.id === p.id)]));
  check('for Ada, Ben is on the left, Cy on the right and Dee, behind her, on neither side', sides.Ben && sides.Cy && sides.Dee && sides.Ben.side < -0.9 && sides.Cy.side > 0.9 && Math.abs(sides.Dee.side) < 0.05, sides);
  const marks = await Promise.all(PEOPLE.map((who) => stats(who.page)));
  const six = await plays(PEOPLE, 6000);
  const thin = [];
  for (const row of six) for (const speaker of others(row.who)) if (row.of(speaker) < 150) thin.push({ listener: row.who.name, speaker: speaker.name, played: row.of(speaker) });
  check('over six seconds, every page plays at least three seconds of each of the others', thin.length === 0, thin);
  heard = await Promise.all(PEOPLE.map((who) => stats(who.page)));
  const lost = PEOPLE.map((who, i) => ({ who: who.name, played: heard[i].played - marks[i].played, dry: heard[i].dry - marks[i].dry, thrownAway: heard[i].thrownAway - marks[i].thrownAway }));
  check('and little of it runs dry or is thrown away: under one message in fifty', lost.every((l) => l.played > 450 && l.dry + l.thrownAway < l.played / 50), lost);
  check('each page is sending its own voice all the while', PEOPLE.every((who, i) => heard[i].sent - marks[i].sent > 150 && heard[i].sentBytes / heard[i].sent < 80), heard.map((s, i) => ({ sent: s.sent - marks[i].sent, bytes: s.sentBytes / s.sent })));

  // The same six seconds again, while the server checks figures (decision 33 asked for this to be run). Eve, who has no voice
  // and stands far off, sends two files made to take as long as a file can (server/tests/glb.py), one after the other. Each is
  // read on a thread of the server until it is taken or, at six seconds, given up on.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-slow-'));
  const slow = [1, 2].map((seed) => { const out = path.join(folder, 'slow' + seed + '.glb'); execFileSync('uv', ['run', '--project', path.join(__dirname, '..', 'server'), 'python', path.join(__dirname, '..', 'server', 'tests', 'glb.py'), out, String(seed)], { stdio: 'pipe' }); return fs.readFileSync(out); });
  const eve = wwwadConnect({ url: server.ws, headers: { Cookie: await server.cookieFor('eve@example.com') } });
  await new Promise((done) => { eve.on('welcome', done); eve.enter({ name: 'Eve' }, { p: [18, 0, 18], yaw: 0 }); });
  const marksBusy = await Promise.all(PEOPLE.map((who) => stats(who.page))), began = Date.now();
  const outcome = (bytes) => eve.sendAvatar(bytes).then(() => 'taken', (err) => err.message);
  const checking = outcome(slow[0]).then(async (first) => [first, await outcome(slow[1]), Date.now() - began]);
  const busy = await plays(PEOPLE, 6000);
  const heardBusy = await Promise.all(PEOPLE.map((who) => stats(who.page)));
  const [first, second, spent] = await checking;
  eve.close();
  console.log('  two figures made to be slow: ' + first + '; ' + second + '; ' + (spent / 1000).toFixed(1) + ' s in all');
  check('for most of another six seconds the server is checking figures, and takes each or gives up on it in its time', spent > 4000 && [first, second].every((o) => o === 'taken' || /took too long/.test(o)), [first, second, spent]);
  const thinBusy = [];
  for (const row of busy) for (const speaker of others(row.who)) if (row.of(speaker) < 150) thinBusy.push({ listener: row.who.name, speaker: speaker.name, played: row.of(speaker) });
  check('meanwhile every page still plays at least three seconds of each of the others', thinBusy.length === 0, thinBusy);
  const lostBusy = PEOPLE.map((who, i) => ({ who: who.name, played: heardBusy[i].played - marksBusy[i].played, dry: heardBusy[i].dry - marksBusy[i].dry, thrownAway: heardBusy[i].thrownAway - marksBusy[i].thrownAway }));
  console.log('  lost while checking: ' + JSON.stringify(lostBusy) + '; and before: ' + JSON.stringify(lost));
  check('and still under one message in fifty runs dry or is thrown away', lostBusy.every((l) => l.played > 450 && l.dry + l.thrownAway < l.played / 50), lostBusy);
  heard = heardBusy;

  // How loud three voices are together: Ben at three metres, Cy at four and Dee at nine. Said, not checked: nothing in the
  // page holds the sum of several voices down, and how loud real microphones make it is for people to find.
  const together = await loudest(ada, 4000);
  console.log('  note: with three speaking at once, the loudest that went to either of Ada\'s ears was ' + Math.max(together.left, together.right).toFixed(2) + ' of full. Above 1, a sound is clipped.');
  await ada.page.screenshot({ path: path.join(__dirname, 'page', 'dist', 'voices_desktop.jpg'), type: 'jpeg', quality: 85 });

  console.log('--- one stops, and starts again');
  // Measured with no reverb, as the other test measures sides: the echo is in both ears alike.
  await ada.page.evaluate(() => __plain.voice.setTune('reverb', 0));
  await press(cy, '.wwwad-mic');
  check('Cy turns his microphone off: it is let go', await until(cy.page, '!__plain.voice.stats().sending && !__plain.voice.stats().microphone'));
  await ada.page.waitForTimeout(1000);
  let rows = await plays([ada, ben, dee], 2500);
  check('the others are sent no more of him, and go on hearing each other', rows.every((r) => r.of(cy) === 0 && others(r.who, [ada, ben, dee]).every((p) => r.of(p) > 50)), rows.map((r) => r.all));
  const leftward = await loudest(ada, 4000);
  check('with Ben on her left and Dee behind, more goes to Ada\'s left ear than to her right', leftward.left > leftward.right * 1.3 && leftward.right > 0.005, leftward);
  await press(cy, '.wwwad-mic');
  check('Cy turns it on again', await until(cy.page, '__plain.voice.stats().sending && __plain.voice.stats().microphone'));
  const back = await Promise.all([ada, ben, dee].map((who) => hearsAgain(who, cy)));
  check('and all three hear him again, though each had heard him before', back.every(Boolean), await Promise.all([ada, ben, dee].map(played)));
  await press(ben, '.wwwad-mic');
  await until(ben.page, '!__plain.voice.stats().microphone');
  await ada.page.waitForTimeout(1000);
  const rightward = await loudest(ada, 4000);
  check('with Ben silent and Cy on her right, more goes to her right ear', rightward.right > rightward.left * 1.3 && rightward.left > 0.005, rightward);
  await press(ben, '.wwwad-mic');
  check('Ben turns his on again, and the other three hear him', (await until(ben.page, '__plain.voice.stats().sending')) && (await Promise.all([ada, cy, dee].map((who) => hearsAgain(who, ben)))).every(Boolean), await Promise.all([ada, cy, dee].map(played)));
  await ada.page.evaluate(() => __plain.voice.setTune('reverb', 0.25));

  console.log('--- one walks out of earshot of two of them, and back');
  await walk(ada, [-11, 0, 0]);                             // eight metres from Ben; fifteen from Cy and fourteen from Dee, who are past where a voice is lost
  await ada.page.waitForTimeout(1500);
  rows = await plays(PEOPLE, 3000);
  const from = (who) => rows.find((r) => r.who === who);
  check('Ada walks west: she still hears Ben, and no more of Cy or Dee', from(ada).of(ben) > 60 && from(ada).of(cy) === 0 && from(ada).of(dee) === 0, from(ada).all);
  check('Ben still hears her, and Cy and Dee do not', from(ben).of(ada) > 60 && from(cy).of(ada) === 0 && from(dee).of(ada) === 0, [from(ben).all, from(cy).all, from(dee).all]);
  check('and Ben, Cy and Dee hear each other as before', [ben, cy, dee].every((who) => others(who, [ben, cy, dee]).every((p) => from(who).of(p) > 60)), rows.map((r) => r.all));
  await walk(ada, [0, 0, 0]);
  check('she walks back: she hears all three again, and all three hear her', (await Promise.all([ben, cy, dee].map((p) => hearsAgain(ada, p)))).every(Boolean) && (await Promise.all([ben, cy, dee].map((p) => hearsAgain(p, ada)))).every(Boolean), [await played(ada), await played(ben)]);

  console.log('--- one leaves, and one loads the page again');
  await dee.page.evaluate(() => __plain.net.leave());
  check('Dee leaves: her microphone is let go at once', await until(dee.page, '!__plain.voice.stats().microphone && !__plain.voice.stats().sending && !__plain.voice.stats().connected', 3000), await stats(dee.page));
  check('the other three forget her voice', (await Promise.all([ada, ben, cy].map((who) => until(who.page, `!__plain.voice.stats().speakers.some((s) => s.id === ${dee.id})`)))).every(Boolean));
  rows = await plays([ada, ben, cy], 3000);
  check('and go on hearing each other', rows.every((r) => others(r.who, [ada, ben, cy]).every((p) => r.of(p) > 60)), rows.map((r) => r.all));
  const was = cy.id;
  await cy.page.reload();
  await cy.page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
  check('Cy loads the page again: he is a denizen again, with his microphone off', (await until(cy.page, 'document.body.dataset.net === "on"', 60000)) && !(await stats(cy.page)).microphone);
  cy.id = await cy.page.evaluate(() => __plain.net.client.you);
  check('Ada and Ben have forgotten the voice he had', cy.id !== was && (await Promise.all([ada, ben].map((who) => until(who.page, `!__plain.voice.stats().speakers.some((s) => s.id === ${was})`)))).every(Boolean));
  // The notice that offers his microphone back lasts fifteen seconds. Pressing its button is his first press on this page,
  // and a browser plays nothing before one: so it is also when he begins to hear.
  await until(cy.page, 'document.querySelector(".wwwad-sound-note").getClientRects().length > 0');
  await cy.page.click('.wwwad-sound-note button');
  check('he presses "Turn it on": Ada and Ben hear him', (await until(cy.page, '__plain.voice.stats().sending && __plain.voice.stats().microphone')) && (await hearsAgain(ada, cy)) && (await hearsAgain(ben, cy)), [await played(ada), await played(ben)]);
  check('and he hears them, his sound being on as he left it', (await until(cy.page, '__plain.voice.stats().listening')) && (await hearsAgain(cy, ada)) && (await hearsAgain(cy, ben)), await stats(cy.page));

  check('no errors or warnings on any page', errs.length === 0, errs);
  for (const browser of browsers) await browser.close();
  // The server's own count of each voice connection, written to its log as each closes: nothing of what was said.
  await new Promise((done) => setTimeout(done, 500));
  const counts = [...server.log().matchAll(/the voice connection of id (\d+) closed: (\d+) messages passed on, (\d+) dropped/g)].map((m) => ({ id: +m[1], passedOn: +m[2], dropped: +m[3] }));
  check('the server dropped nothing of anyone\'s as over a limit', counts.length >= 4 && counts.every((c) => c.dropped === 0), counts);
  await server.stop();
  finish();
})().catch((err) => { console.error(err); process.exit(1); });
