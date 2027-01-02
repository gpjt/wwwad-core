// One site's browser tests at a time (test/tools/browser.cjs, "One site's browser tests at a time"). No browser is started
// here: each child process only asks for its turn, as the first browser a test starts would, says so, and ends when told to.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const TOOLS = path.join(__dirname, 'tools', 'browser.cjs');
// A port nobody is using, found by asking the system for one and giving it back.
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
// A test that fails leaves its processes running, and one that has the turn would keep this file from ever ending: stop them.
const started = [];
afterEach(() => { for (const child of started.splice(0)) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
// A process that asks for its turn, prints "turn" when it has it, and ends when its input is closed.
function asker(lock) {
  const child = spawn(process.execPath, ['-e', `require(${JSON.stringify(TOOLS)}).myTurn().then(() => { console.log('turn'); process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); });`],
    { env: { ...process.env, WWWAD_TEST_LOCK: String(lock) }, stdio: ['pipe', 'pipe', 'inherit'] });
  const c = { child, out: '', at: null };
  started.push(child);
  child.stdout.on('data', (d) => { c.out += d; if (c.at === null && /^turn$/m.test(c.out)) c.at = Date.now(); });
  c.has = () => new Promise((resolve) => { const look = () => (c.at !== null ? resolve() : setTimeout(look, 20)); look(); });
  c.end = () => new Promise((resolve) => { child.on('exit', resolve); child.stdin.end(); });
  return c;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a second test process waits until the first has ended, and says whose tests it is waiting for', async () => {
  const port = await freePort(), first = asker(port);
  await first.has();
  const second = asker(port);
  await pause(2500);
  assert.equal(second.at, null, 'the second has no turn while the first is running');
  assert.match(second.out, /waiting for another site's browser tests: .+ \(process \d+\)/);
  const ended = Date.now(); await first.end();
  await second.has();
  assert.ok(second.at >= ended, 'its turn came after the first ended');
  assert.match(second.out, /they have finished/);
  await second.end();
});

test('a test process that is killed leaves nothing behind', async () => {
  const port = await freePort(), first = asker(port);
  await first.has();
  await new Promise((resolve) => { first.child.on('exit', resolve); first.child.kill('SIGKILL'); });
  const second = asker(port);
  await second.has();
  assert.doesNotMatch(second.out, /waiting/);
  await second.end();
});

// The queue (2 January 2027). Each of these failed, or passed only by luck, when a waiting process asked again every two seconds.
test('turns go to whoever has waited longest', async () => {
  const port = await freePort(), first = asker(port);
  await first.has();
  const b = asker(port); await pause(400);
  const c = asker(port); await pause(400);
  const d = asker(port); await pause(600);
  assert.match(b.out, /this one is next/);
  assert.match(d.out, /and 2 more ahead of this one/);
  await first.end(); await b.has(); await pause(1200);       // long enough for the others to have tried, had they been going to
  assert.equal(c.at, null, 'the second to wait has no turn while the first to wait has it'); assert.equal(d.at, null);
  await b.end(); await c.has(); await pause(1200);
  assert.equal(d.at, null, 'the last to wait is still waiting');
  await c.end(); await d.has();
  assert.ok(b.at <= c.at && c.at <= d.at);
  await d.end();
});

test('a site cannot keep the turn by starting its next command as the last one ends', async () => {
  const port = await freePort(), first = asker(port);
  await first.has();
  const waiting = asker(port); await pause(700);
  const ending = first.end(), next = asker(port);            // as `npm test` does: the next command of the same suite, at once
  await ending; await waiting.has(); await pause(1500);
  assert.equal(next.at, null, 'the one that was waiting went first');
  assert.match(next.out, /waiting for another site's browser tests/);
  await waiting.end(); await next.has(); await next.end();
});

test('a waiting process that is killed holds up nobody behind it', async () => {
  const port = await freePort(), first = asker(port);
  await first.has();
  const b = asker(port); await pause(400);
  const c = asker(port); await pause(600);
  await new Promise((resolve) => { b.child.on('exit', resolve); b.child.kill('SIGKILL'); });
  const ended = Date.now(); await first.end(); await c.has();
  assert.ok(c.at - ended < 1000, 'it went at once, being next now: ' + (c.at - ended) + ' ms');
  await c.end();
});

// A copy of the tools from before the queue, as the one with the turn and as one waiting: turns are still taken, in no order.
test('a copy from before the queue still takes turns with this one', async () => {
  const old = net.createServer((s) => { s.on('error', () => {}); s.resume(); s.end('wwwad-tests: an-older-site (process 1)\n'); });      // resume: so that this stand-in sees the asker go, and can be closed below
  await new Promise((resolve) => old.listen(0, '127.0.0.1', resolve));
  const port = old.address().port, c = asker(port);
  await pause(2500);
  assert.equal(c.at, null, 'it waits for the older copy');
  assert.match(c.out, /waiting for another site's browser tests: an-older-site \(process 1\)/);
  await new Promise((resolve) => old.close(resolve));
  await c.has();
  // And an older copy asking this one: it connects, says nothing, and waits to be told who has the turn and hung up on.
  const heard = await new Promise((resolve) => { let all = ''; const s = net.connect({ port, host: '127.0.0.1' }); s.on('data', (d) => { all += d; }); s.on('close', () => resolve(all)); s.on('error', () => resolve(all)); });
  assert.match(heard, /^wwwad-tests: .+ \(process \d+\)\n$/);
  await c.end();
});

test('what is not a waiting test is not listened to', async () => {
  const port = await freePort(), first = asker(port);
  await first.has();
  const closed = await new Promise((resolve) => { const s = net.connect({ port, host: '127.0.0.1' }, () => s.write('x'.repeat(5000))); s.on('data', () => {}); s.on('close', () => resolve(true)); s.on('error', () => resolve(true)); });
  assert.ok(closed);
  const second = asker(port); await pause(600);
  assert.match(second.out, /this one is next/, 'and a real one is still answered');
  await first.end(); await second.has(); await second.end();
});

test('WWWAD_TEST_LOCK=off does not wait', async () => {
  const one = asker('off'), two = asker('off');
  await one.has(); await two.has();
  await one.end(); await two.end();
});

test('a port held by something that is not a test is said, and does not stop the tests', async () => {
  const other = net.createServer((s) => s.end('hello\n'));
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
  const c = asker(other.address().port);
  await c.has();
  assert.match(c.out, /held by something that is not a test: going on without waiting/);
  await c.end(); other.close();
});
