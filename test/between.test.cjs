// What lies between two people (client/wwwad-voice.js, `between`), end to end: the real server, and the Plain (test/page/) in
// four browsers. The Plain is asked for its wall and its patch of radio (plain.js, "What lies between two people"). Ben
// speaks, at a pitch chosen so that a filter shows; Ada listens on a page that says what lies between them; Dee listens on a
// page that says nothing of the kind, always four metres from Ben at first, so that what reaches Ada's ears can be set
// beside what reaches Dee's at the same moment. Cy speaks at the end, beside Ada.
// It shows what each number does to the sound that comes out, when the site is asked, and what happens to words that are
// waiting to be played when a door shuts or opens. It cannot show how a wall or a radio sounds: only people can.
//   node test/between.test.cjs        (npm run test:between)
const path = require('path');
const { startServer, asUser } = require('./server.cjs');
const { launch, fakeMicrophone, watch, checker } = require('./tools/browser.cjs');
const { buildPage } = require('./page/build.cjs');

const PLACE = path.join(__dirname, 'page', 'place.json');      // its voice carries 12 m
const RADIUS = 12, FULL_WITHIN = 1.5;
// The Plain's wall runs north to south at x = 3, from z = -10 to z = 2; its patch with no air is x 8 to 20, z 6 to 20.
const SPOT = [6, 0, -4];                                       // where Ben stands, east of the wall
const CLEAR = [6, 0, -8], BLOCKED = [2, 0, -4], BESIDE = [6, 0, 0];      // each four metres from him: north of him, through the wall, and south of him
const ON_RADIO = [14, 0, 7];                                   // Ben in the patch with no air
const PEOPLE = [
  { name: 'Ada', at: CLEAR, hz: 180, between: true, tunes: true },      // she reads the owner's line about the nearest voice, so she opens the place at ?sound=tune
  { name: 'Ben', at: SPOT, hz: 600, between: true, phone: true, speaks: true },      // partials at 600, 1200 and 3000 Hz
  { name: 'Cy', at: [-2, 0, 0], hz: 180, between: true },
  { name: 'Dee', at: BESIDE, hz: 180, between: false },
];
const { check, finish } = checker();
const levelAt = (d) => Math.max(0, Math.min(1, (RADIUS - d) / (RADIUS - FULL_WITHIN)));       // how loud distance alone makes a voice from d metres
const near = (x, y, by = 0.03) => typeof x === 'number' && Math.abs(x - y) <= by;

(async () => {
  const server = await startServer({ place: PLACE, page: buildPage(), quiet: true, allowed: PEOPLE.map((p) => p.name.toLowerCase() + '@example.com') });
  const browsers = [], errs = [];
  const until = (page, js, ms = 20000) => page.waitForFunction(js, null, { timeout: ms }).then(() => true, () => false);
  const stats = (page) => page.evaluate(() => __plain.voice.stats());
  const press = (who, selector) => (who.phone ? who.page.tap(selector) : who.page.click(selector));
  async function visitor(who) {
    // Ben's "microphone" speaks for three seconds in every 3.3: the gate holds through so short a rest, so his voice never stops arriving.
    const browser = await launch(fakeMicrophone({ speaks: 3, rests: 0.3, hz: who.hz })); browsers.push(browser);
    const context = await browser.newContext(who.phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { viewport: { width: 1024, height: 576 } });
    const page = await context.newPage();
    await asUser(context, who.name.toLowerCase() + '@example.com');
    watch(page, errs, who.name + ' ');
    if (who.between) await page.addInitScript(() => { window.__plainTrial = { between: true }; });
    await page.goto(server.http);
    await page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
    await page.waitForFunction('document.body.dataset.net === "watch"', null, { timeout: 30000 });
    await page.evaluate((at) => { const me = __plain.me; me.x = at[0]; me.y = at[1]; me.z = at[2]; me.yaw = 0; me.tx = null; }, who.at);       // a watcher may be put anywhere
    who.page = page;
  }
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
    let on = await until(page, 'document.body.dataset.net === "on"');
    if (who.tunes) {
      // The owner's controls are shown only at the address that asks for them, and signing in came back to the plain one: so
      // she opens that address now, is a denizen again without being asked, and walks back to where she stood.
      const at = who.at;
      await page.goto(server.http + '?sound=tune'); await page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
      on = await until(page, 'document.body.dataset.net === "on"', 60000);
      await walk(who, at);
    }
    who.id = await page.evaluate(() => __plain.net.client.you);
    return on;
  }
  // As a click on the map does: at the visitor's own speed, which the server lets pass. Then facing a way (0 north, 90 west).
  async function walk(who, to, yaw = 0) {
    await who.page.evaluate((to) => { const me = __plain.me; me.tx = to[0]; me.tz = to[2]; }, to);
    await until(who.page, '__plain.me.tx === null', 30000);
    await who.page.evaluate((yaw) => { __plain.me.yaw = yaw * Math.PI / 180; }, yaw);
    who.at = to;
    await who.page.waitForTimeout(1200);                    // while the others' pages ease them to where they now are
  }
  const face = (who, yaw) => who.page.evaluate((yaw) => { __plain.me.yaw = yaw * Math.PI / 180; }, yaw).then(() => who.page.waitForTimeout(500));
  const [ada, ben, cy, dee] = PEOPLE;
  // What one page is doing with one person's voice.
  const of = async (who, speaker) => (await stats(who.page)).speakers.find((s) => s.id === speaker.id) || null;
  const playedOf = async (who, speaker) => { const s = await of(who, speaker); return s ? s.played : 0; };
  async function hearsMore(who, speaker, more = 30, ms = 15000) {
    const had = await playedOf(who, speaker);
    return until(who.page, `(__plain.voice.stats().speakers.find((s) => s.id === ${speaker.id}) || { played: 0 }).played >= ${had + more}`, ms);
  }
  // The loudest that goes to either ear of a page over a while.
  async function loudest(who, ms) {
    const most = { left: 0, right: 0 };
    for (const end = Date.now() + ms; Date.now() < end;) {
      const s = await stats(who.page);
      most.left = Math.max(most.left, s.ears[0]); most.right = Math.max(most.right, s.ears[1]);
      await who.page.waitForTimeout(40);
    }
    return most;
  }
  // The same for Ada and for Dee over the same stretch of Ben's speech: how much of what Dee gets, Ada gets.
  async function beside(ms = 3600) {
    const [a, d] = await Promise.all([loudest(ada, ms), loudest(dee, ms)]);
    const mine = Math.max(a.left, a.right), hers = Math.max(d.left, d.right);
    return { ada: mine, dee: hers, ratio: hers > 0 ? mine / hers : null, ears: a };
  }
  // Have Ada's page answer this for every voice, whatever its geometry; and stop.
  const force = (answer) => ada.page.evaluate((answer) => { __plain.lies.forced = answer; }, answer).then(() => ada.page.waitForTimeout(500));
  const unforce = () => ada.page.evaluate(() => { __plain.lies.forced = undefined; }).then(() => ada.page.waitForTimeout(500));
  const door = (open) => ada.page.evaluate((open) => { __plain.WALL.open = open; }, open);
  const through = (answer) => ada.page.evaluate((answer) => { __plain.WALL.through = answer; }, answer);

  for (const who of PEOPLE) await visitor(who);

  console.log('--- joining in');
  let joined = true; for (const who of PEOPLE) joined = (await join(who)) && joined;
  check('all four join in', joined && new Set(PEOPLE.map((p) => p.id)).size === 4, PEOPLE.map((p) => p.id));
  await press(ada, '.wwwad-sound-on'); await press(dee, '.wwwad-sound-on');
  await press(ben, '.wwwad-mic');
  check('Ben\'s microphone is on, and Ada and Dee are listening', (await until(ben.page, '__plain.voice.stats().sending && __plain.voice.stats().microphone')) && (await until(ada.page, '__plain.voice.stats().connected')) && (await until(dee.page, '__plain.voice.stats().connected')));
  // Measured with no reverb, but where the echo is what is looked at: it is in both ears alike, and lasts.
  for (const who of [ada, dee]) await who.page.evaluate(() => __plain.voice.setTune('reverb', 0));
  check('both hear him', (await hearsMore(ada, ben, 40)) && (await hearsMore(dee, ben, 40)));

  console.log('--- a clear path');
  let a = await of(ada, ben), d = await of(dee, ben);
  check('four metres from him with nothing in the way, Ada\'s page is told nothing by the site, and plays him as distance makes him', a && a.between === null && a.gain === 1 && a.lowpassHz === null && a.highpassHz === null && near(a.distance, 4, 0.2) && near(a.level, levelAt(4)) && near(a.direct, a.level, 1e-9) && near(a.distanceLevel, a.level, 1e-9), a);
  check('its filters let everything through, and its gain is one', a && a.set.wall === 1 && a.set.band === 0 && a.set.dull === 24000, a && a.set);
  check('Dee\'s page, which has no `between`, has none of those in its sound at all', d && d.between === null && d.gain === 1 && d.set.wall === undefined && d.set.dull === undefined && d.set.band === undefined && near(d.level, levelAt(4)), d);
  const asked0 = await ada.page.evaluate(() => __plain.lies.asked), played0 = await playedOf(ada, ben);
  let r = await beside();
  check('and the same comes out of both pages', r.dee > 0.02 && r.ratio > 0.8 && r.ratio < 1.25, r);
  const asked = (await ada.page.evaluate(() => __plain.lies.asked)) - asked0, played = (await playedOf(ada, ben)) - played0;
  check('the site is asked once for each 20 ms of his voice, and no more than twice as often', played > 120 && asked >= played && asked <= played * 2.2 + 10, { asked, played });

  console.log('--- through the wall');
  await walk(ada, BLOCKED, 270);                            // facing east, at him, so that he is on neither side
  a = await of(ada, ben);
  check('Ada walks round to the other side of the wall, still four metres from him: the site says a gain of 0.3 and a low-pass at 800 Hz', a && a.between && a.between.gain === 0.3 && a.between.lowpassHz === 800 && a.between.level === undefined && a.between.stereo === 1 && a.between.reverb === 1, a);
  check('and the page is using them: as loud as before for distance, times 0.3', a && near(a.distance, 4, 0.2) && near(a.level, levelAt(4)) && near(a.gain, 0.3, 0.005) && near(a.lowpassHz, 800, 5) && near(a.direct, levelAt(4) * 0.3, 0.02), a);
  r = await beside();
  check('what comes out is much quieter than what Dee gets from the same four metres', r.ratio > 0.04 && r.ratio < 0.45, r);
  await door(true); await ada.page.waitForTimeout(1500);    // his voice comes up once what arrived through the wall has been played
  a = await of(ada, ben); r = await beside();
  check('the door in the wall is opened: the site says nothing, and he is as loud as he is to Dee', a && a.between === null && near(a.gain, 1, 0.001) && a.lowpassHz === null && r.ratio > 0.8 && r.ratio < 1.25, { a, r });
  await door(false);
  await walk(ada, CLEAR, 0);

  console.log('--- each number');
  await force({ gain: 0.3 }); r = await beside();
  check('gain 0.3 alone: about three tenths of what Dee gets', r.ratio > 0.2 && r.ratio < 0.42, r);
  await force({ lowpassHz: 200 }); r = await beside(); a = await of(ada, ben);
  check('a low-pass at 200 Hz: little of a voice pitched at 600 Hz is left', near(a.lowpassHz, 200, 2) && a.gain === 1 && r.ratio < 0.3 && r.ratio > 0.005, { r, a });
  await force({ highpassHz: 3000 }); r = await beside(); a = await of(ada, ben);
  check('a high-pass at 3000 Hz: likewise', near(a.highpassHz, 3000, 30) && a.lowpassHz === null && r.ratio < 0.5 && r.ratio > 0.005, { r, a });
  await force({ lowpassHz: 8000, highpassHz: 100 }); r = await beside();
  check('a low-pass at 8000 Hz and a high-pass at 100: both well clear of it, and it is as loud as it was', r.ratio > 0.75 && r.ratio < 1.25, r);
  await force({ level: 0.3 }); r = await beside(); a = await of(ada, ben);
  check('level 0.3: in place of what distance makes it', near(a.level, 0.3, 1e-9) && near(a.distanceLevel, levelAt(4)) && near(a.direct, 0.3, 0.005) && r.ratio > 0.25 && r.ratio < 0.55, { r, a });
  await force({ level: 0.6, gain: 0.3 }); a = await of(ada, ben);
  check('level 0.6 and gain 0.3: the gain multiplies the level', near(a.level, 0.6, 1e-9) && near(a.direct, 0.18, 0.005), a);
  await unforce();
  await face(ada, 90);                                      // facing west: he is to the south of her, on her left
  a = await of(ada, ben); let ears = await loudest(ada, 3600);
  check('Ada turns side-on: he is on her left, and louder in that ear', a.side < -0.9 && ears.left > ears.right * 2, { side: a.side, ears });
  await force({ stereo: 0 }); a = await of(ada, ben); ears = await loudest(ada, 3600);
  check('stereo 0: he is in the middle, the same in both ears, though she has not turned', a.side === 0 && a.set.left === 1 && a.set.right === 1 && a.set.leftLate === 0 && a.set.rightLate === 0 && Math.abs(ears.left - ears.right) < Math.max(ears.left, ears.right) * 0.2, { a, ears });
  await force({ stereo: 0.5 }); a = await of(ada, ben);
  check('stereo 0.5: half as far to the side', near(a.side, -0.5, 0.05), a.side);
  await unforce(); await face(ada, 0);
  // The echo. Ada's is turned well up; Dee's stays off, so that Dee still gets his voice alone.
  await ada.page.evaluate(() => { __plain.voice.setTune('reverb', 1.5); __plain.voice.setTune('reverbSeconds', 2); });
  await ada.page.waitForTimeout(2500);
  const echoing = await beside();
  await force({ reverb: 0 }); await ada.page.waitForTimeout(2500);
  a = await of(ada, ben); const dry = await beside();
  check('with the echo turned well up there is more than his voice; reverb 0 sends none of him to it, and it is his voice alone again', a.set.send === 0 && echoing.ratio > dry.ratio * 1.25 && dry.ratio > 0.75 && dry.ratio < 1.3, { echoing, dry, send: a.set.send });
  const mark = await playedOf(ada, ben);
  await force({ gain: 0 }); await ada.page.waitForTimeout(3000);
  a = await of(ada, ben); ears = await loudest(ada, 3000);
  check('gain 0 with the echo still turned well up: nothing of him comes out at all, voice or echo, though his voice is still arriving', a.set.wall === 0 && a.direct === 0 && Math.max(ears.left, ears.right) < 0.003 && (await playedOf(ada, ben)) > mark + 200, { ears, a });
  await unforce();
  await ada.page.evaluate(() => { __plain.voice.setTune('reverb', 0); __plain.voice.setTune('reverbSeconds', 1.2); });

  console.log('--- the radio');
  await walk(ben, ON_RADIO); await walk(dee, [10, 0, 7]);    // Dee four metres from him still. Her page knows nothing of radio
  await walk(ada, [14, 0, 11], 90);                         // four metres south of him and turned west, so that he is on her right
  a = await of(ada, ben);
  check('both in the patch with no air: the site says radio, and the page plays him at its level, in the middle, dry, in a narrow band', a && a.between && a.between.level === 0.6 && near(a.level, 0.6, 1e-9) && near(a.distanceLevel, levelAt(4)) && a.side === 0 && a.set.send === 0 && near(a.lowpassHz, 3400, 40) && near(a.highpassHz, 300, 4), a);
  const at4 = await beside();
  check('the same in both ears, though he is on her right', Math.abs(at4.ears.left - at4.ears.right) < Math.max(at4.ears.left, at4.ears.right) * 0.2 && at4.ratio > 0.4 && at4.ratio < 1.1, at4);
  await walk(ada, [14, 0, 17], 90);
  a = await of(ada, ben); const at10 = await beside();
  check('at ten metres he is as loud as at four, where distance alone would make him a quarter of that', near(a.distance, 10, 0.2) && near(a.level, 0.6, 1e-9) && a.distanceLevel < 0.25 && at10.ratio > at4.ratio * 0.7 && at10.ratio < at4.ratio * 1.4, { at4, at10, a });
  await walk(ada, [14, 0, 18.9], 90);
  a = await of(ada, ben); ears = await loudest(ada, 3600);
  check('and at 11.9 metres still', near(a.distance, 11.9, 0.05) && near(a.level, 0.6, 1e-9) && Math.max(ears.left, ears.right) > at4.ada * 0.5, { a, ears });
  await walk(ada, [14, 0, 19.1], 90);
  const before = await playedOf(ada, ben);
  a = await of(ada, ben); ears = await loudest(ada, 3000);
  check('at 12.1 metres, past the radius, he is played at nothing and the site is not asked, though the server has not yet stopped sending him', near(a.distance, 12.1, 0.05) && a.level === 0 && a.between === null && Math.max(ears.left, ears.right) < 0.003 && (await playedOf(ada, ben)) > before + 60, { a, ears });
  await walk(ada, [14, 0, 3], 0);                           // out of the patch to the north: four metres from him, with air round her and none round him
  const outside = await playedOf(ada, ben);
  a = await of(ada, ben); ears = await loudest(ada, 3000);
  check('Ada steps out of the patch, four metres from him: nothing passes between air and no air, though he is still sent to her', a && a.between && a.between.gain === 0 && a.set.wall === 0 && a.direct === 0 && Math.max(ears.left, ears.right) < 0.003 && (await playedOf(ada, ben)) > outside + 60, { a, ears });

  console.log('--- a door that opens and shuts');
  // The wall's door is made one that lets nothing through when shut. Ben stands where he began; Ada goes to the Middle, a
  // place, which the server lets anyone jump to: the wall is between them, 7.2 metres apart.
  await walk(ben, SPOT);
  await through({ gain: 0 });
  await ada.page.evaluate(() => __plain.goTo(0));
  await hearsMore(ada, ben, 60);
  a = await of(ada, ben);
  check('with the door shut, nothing of him is played', a && a.set.wall === 0 && near(a.distance, Math.hypot(6, 4), 0.2), a);
  // Opening. What is waiting to be played arrived while the door was shut, and must stay shut out: the voice may come up
  // only once that has all been played.
  let opening = null;
  for (let tries = 0; tries < 4 && !(opening && opening.queued >= 0.05); tries++) {
    await door(false); await ada.page.waitForTimeout(1200);
    opening = await ada.page.evaluate(async (id) => {
      const his = () => __plain.voice.stats().speakers.find((s) => s.id === id);
      const start = his(), t0 = performance.now(), rows = [];
      __plain.WALL.open = true;
      while (performance.now() - t0 < 1200) { rows.push([(performance.now() - t0) / 1000, his().set.wall]); await new Promise((done) => setTimeout(done, 4)); }
      const rose = rows.find((row) => row[1] > 0.001);
      return { queued: start.queued, was: start.set.wall, rose: rose ? rose[0] : null, last: rows[rows.length - 1][1] };
    }, ben.id);
  }
  check('the door opens in the middle of his speech: the words that were waiting to be played stay shut out, and his voice comes up only after them', opening.queued >= 0.05 && opening.was === 0 && opening.rose !== null && opening.rose >= opening.queued - 0.03 && opening.last > 0.9, opening);
  // Shutting cuts off what is waiting, at once.
  await ada.page.waitForTimeout(800);
  const shutting = await ada.page.evaluate(async (id) => {
    const his = () => __plain.voice.stats().speakers.find((s) => s.id === id);
    const start = his(), t0 = performance.now(), rows = [];
    __plain.WALL.open = false;
    while (performance.now() - t0 < 600) { rows.push([(performance.now() - t0) / 1000, his().set.wall]); await new Promise((done) => setTimeout(done, 4)); }
    const low = rows.find((row) => row[1] < 0.2);
    return { was: start.set.wall, queued: start.queued, low: low ? low[0] : null, last: rows[rows.length - 1][1] };
  }, ben.id);
  ears = await loudest(ada, 2000);
  check('the door shuts in the middle of his speech: he is under a fifth within a fifth of a second, and then silent', shutting.was === 1 && shutting.low !== null && shutting.low < 0.2 && shutting.last < 0.01 && Math.max(ears.left, ears.right) < 0.003, { shutting, ears });
  // Shutting on his last words, with no more of his voice arriving to make the page ask: the page asks all the same.
  let last = null;
  for (let tries = 0; tries < 5 && !(last && last.queued >= 0.05 && last.arrived === 0); tries++) {
    if (!(await stats(ben.page)).sending) await press(ben, '.wwwad-mic');
    await door(true);
    await hearsMore(ada, ben, 60); await until(ada.page, `__plain.voice.stats().speakers.find((s) => s.id === ${ben.id}).set.wall === 1`);
    await ben.page.evaluate(() => document.querySelector('.wwwad-mic').click());       // his microphone off, there and then
    last = await ada.page.evaluate(async (id) => {
      const his = () => __plain.voice.stats().speakers.find((s) => s.id === id);
      const start = his();
      __plain.WALL.open = false;
      await new Promise((done) => setTimeout(done, 70));
      const end = his();
      return { queued: start.queued, was: start.set.wall, arrived: end.played - start.played, wall: end.set.wall };
    }, ben.id);
  }
  check('he stops, and the door shuts on his last words while they wait to be played: they are shut out, though no more of his voice arrived to ask about', last.queued >= 0.05 && last.arrived === 0 && last.was === 1 && last.wall < 0.6, last);

  console.log('--- right from the first word');
  // The wall is a wall again. Ben speaks while Ada is at the far side, with nothing between them: her page has him at full.
  // He stops; she goes behind the wall while he is silent, so that nothing has told her page of it; he starts again.
  await through({ gain: 0.3, lowpassHz: 800 });
  await ada.page.evaluate(() => __plain.goTo(1));
  await press(ben, '.wwwad-mic'); await until(ben.page, '__plain.voice.stats().sending');
  await hearsMore(ada, ben, 60); await until(ada.page, `__plain.voice.stats().speakers.find((s) => s.id === ${ben.id}).set.wall === 1`);
  await ben.page.evaluate(() => document.querySelector('.wwwad-mic').click());
  await until(ada.page, `__plain.voice.stats().speakers.find((s) => s.id === ${ben.id}).queued === 0`); await ada.page.waitForTimeout(1500);
  await ada.page.evaluate(() => __plain.goTo(0));
  await ada.page.waitForTimeout(500);
  const restart = ada.page.evaluate(async (id) => {
    const his = () => __plain.voice.stats().speakers.find((s) => s.id === id);
    const start = his(), t0 = performance.now(), rows = [];
    while (performance.now() - t0 < 12000) { const s = his(); rows.push([s.played - start.played, s.set.wall, s.set.dull]); if (s.played - start.played > 40) break; await new Promise((done) => setTimeout(done, 4)); }
    const since = rows.filter((row) => row[0] > 0);
    return { stale: start.set.wall, pieces: since.length ? since[since.length - 1][0] : 0, wall: Math.max(...since.map((row) => row[1])), dull: Math.max(...since.map((row) => row[2])) };
  }, ben.id);
  await press(ben, '.wwwad-mic');
  const first = await restart;
  check('he turns his microphone off, she goes behind the wall while he is silent, and he turns it on: from his first word he is as the wall makes him, with no moment of clear speech', first.stale === 1 && first.pieces > 40 && first.wall === 0.3 && first.dull === 800, first);
  // A jump in the middle of his speech glides, as a change of distance does.
  await ada.page.evaluate(() => __plain.goTo(1));
  await until(ada.page, `__plain.voice.stats().speakers.find((s) => s.id === ${ben.id}).set.wall === 1`); await ada.page.waitForTimeout(500);
  const jump = await ada.page.evaluate(async (id) => {
    const his = () => __plain.voice.stats().speakers.find((s) => s.id === id);
    const start = his(), t0 = performance.now(), rows = [];
    __plain.goTo(0);
    while (performance.now() - t0 < 700) { const s = his(); rows.push([(performance.now() - t0) / 1000, s.set.wall, s.set.dull]); await new Promise((done) => setTimeout(done, 4)); }
    const there = rows.find((row) => row[1] < 0.32);
    return { was: start.set.wall, between: rows.some((row) => row[1] > 0.35 && row[1] < 0.95), there: there ? there[0] : null, wall: rows[rows.length - 1][1], dull: rows[rows.length - 1][2] };
  }, ben.id);
  check('she jumps behind the wall while he is speaking: he glides to what the wall makes him, in under half a second', jump.was === 1 && jump.there !== null && jump.there < 0.5 && near(jump.wall, 0.3, 0.005) && near(jump.dull, 800, 10), jump);
  // Someone who speaks all the while and cannot be heard (a shut door): when the answer changes, every number but the gain is
  // put right at once, there being nothing of him to click, so that when he is heard again he is as he should be. It is
  // done inside one stretch of his speech (his sound file rests every three seconds, and nothing of him arrives while it
  // does), so that it is this rule that is seen and not the start of a stretch.
  const back = await ada.page.evaluate(async (id) => {
    const his = () => __plain.voice.stats().speakers.find((s) => s.id === id);
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms)), limit = performance.now() + 12000;
    while (his().queued > 0 && performance.now() < limit) await sleep(4);        // his rest
    while (his().queued === 0 && performance.now() < limit) await sleep(4);      // and his next word
    await sleep(300);
    __plain.lies.forced = { gain: 0 };
    while (his().set.wall !== 0 && performance.now() < limit) await sleep(4);
    __plain.lies.forced = { level: 0.6, lowpassHz: 3400, highpassHz: 300, stereo: 0, reverb: 0 };
    const t0 = performance.now(), rows = [];
    while (performance.now() - t0 < 1000) { const s = his(); rows.push([s.set.wall, s.set.dull, s.set.band, s.set.gain, s.set.send, (performance.now() - t0) / 1000, s.queued]); await sleep(4); }
    const right = (row) => row[1] === 3400 && row[2] === 300 && row[3] === 0.6 && row[4] === 0;
    const heard = rows.filter((row) => row[0] > 0), there = rows.find(right);
    return { there: there ? there[5] : null, heardFrom: heard.length ? heard[0][5] : null, wall: rows[rows.length - 1][0], first: heard[0], wrong: heard.filter((row) => !right(row)).length, rested: rows.some((row) => row[6] === 0) };
  }, ben.id);
  // (Left to glide, the filter would take a quarter of a second to get there and the level longer: no faster than he comes back.)
  check('he speaks all the while behind a shut door, and the answer becomes a radio\'s: at once, while nothing of him can be heard, he is put in the radio\'s band, at its level and dry, and so he is from the first of him that is heard again', !back.rested && back.there !== null && back.there < 0.12 && back.heardFrom !== null && back.there < back.heardFrom && back.wrong === 0 && back.wall > 0.9, back);
  await unforce();

  console.log('--- someone else speaking');
  await through({ gain: 0 });
  await press(cy, '.wwwad-mic');
  check('Cy, two metres from Ada on her side of the wall, turns his microphone on, and she hears him', (await until(cy.page, '__plain.voice.stats().sending')) && (await hearsMore(ada, cy, 60)));
  const others = await ada.page.evaluate(async ([benId, cyId]) => {
    const one = (id) => __plain.voice.stats().speakers.find((s) => s.id === id);
    const start = one(cyId), t0 = performance.now(); let least = 1, most = 0, flips = 0;
    while (performance.now() - t0 < 3000) {
      const open = Math.floor((performance.now() - t0) / 500) % 2 === 1;
      if (open !== __plain.WALL.open) { __plain.WALL.open = open; flips++; }
      least = Math.min(least, one(cyId).set.wall); most = Math.max(most, one(benId).set.wall);
      await new Promise((done) => setTimeout(done, 4));
    }
    __plain.WALL.open = false;
    return { flips, least, most, played: one(cyId).played - start.played, cy: one(cyId).between };
  }, [ben.id, cy.id]);
  ears = await loudest(ada, 2500);
  check('the door between her and Ben opens and shuts five times in three seconds: Ben comes and goes, and Cy is played throughout, untouched', others.flips >= 5 && others.most > 0.5 && others.least === 1 && others.cy === null && others.played > 100 && Math.max(ears.left, ears.right) > 0.02, { others, ears });
  await press(cy, '.wwwad-mic'); await until(cy.page, '!__plain.voice.stats().sending');

  console.log('--- the sound menu');
  await through({ gain: 0.3, lowpassHz: 800 });
  await ada.page.click('.wwwad-sound-more');
  const said = /^Hearing 1 voice: 7\.2 m away, played at 4[56]% for distance × 30% from the site = 14% direct, dulled above 800 Hz, to the right\.$/;
  await until(ada.page, `${said}.test(document.querySelector('.wwwad-sound-heard').textContent)`, 8000);
  const line = await ada.page.evaluate(() => document.querySelector('.wwwad-sound-heard').textContent);
  check('under "Tuning", the menu tells the site\'s part from distance\'s', said.test(line), line);
  await ada.page.evaluate(() => document.querySelector('.wwwad-sound-heard').scrollIntoView({ block: 'end' }));
  await ada.page.screenshot({ path: path.join(__dirname, 'page', 'dist', 'between_desktop.jpg'), type: 'jpeg', quality: 85 });
  await force({ level: 0.6, stereo: 0, reverb: 0, highpassHz: 300, lowpassHz: 3400 });
  const radio = /^Hearing 1 voice: 7\.2 m away, played at 60% set by the site in place of 4[56]% for distance, dulled above 3400 Hz, thinned below 300 Hz, with no echo, in the middle\.$/;
  await until(ada.page, `${radio}.test(document.querySelector('.wwwad-sound-heard').textContent)`, 8000);
  const line2 = await ada.page.evaluate(() => document.querySelector('.wwwad-sound-heard').textContent);
  check('and says when the site has set the level itself', radio.test(line2), line2);
  await unforce();
  await ada.page.click('.wwwad-sound-more');

  console.log('--- a function that is wrong');
  const complaints = () => errs.filter((e) => /wwwadVoice: between /.test(e));
  check('so far the page has complained of nothing', complaints().length === 0, complaints());
  for (const wrong of ['throw', { gain: 2 }, { lowpass: 1200 }, 'loud']) { await force(wrong); await ada.page.waitForTimeout(700); }
  a = await of(ada, ben);
  const heardStill = await hearsMore(ada, ben, 40);
  await unforce();
  const told = complaints();
  check('a function that throws, gives a number out of range, a key that is not one of the six, or not an object: each is said once in the console, however often it happens',
    told.length === 4 && told.some((t) => /between threw an error \(made to fail\)/.test(t)) && told.some((t) => /between returned gain: 2, which must be a number from 0 to 1/.test(t)) && told.some((t) => /between returned "lowpass", which is not one of level, gain, lowpassHz, highpassHz, stereo, reverb/.test(t)) && told.some((t) => /between returned a string/.test(t)), told);
  check('and his voice is played all the while as if the site had said nothing', a && a.between === null && near(a.gain, 1, 0.001) && heardStill, a);

  const other = errs.filter((e) => !/wwwadVoice: between /.test(e));
  check('no other errors or warnings on any page', other.length === 0, other);
  for (const browser of browsers) await browser.close();
  await server.stop();
  finish();
})().catch((err) => { console.error(err); process.exit(1); });
