// One site's browser tests at a time (test/tools/browser.cjs, "One site's browser tests at a time"). No browser is started
// here: each child process only asks for its turn, as the first browser a test starts would, says so, and ends when told to.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const TOOLS = path.join(__dirname, 'tools', 'browser.cjs');
// A port nobody is using, found by asking the system for one and giving it back.
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
// A process that asks for its turn, prints "turn" when it has it, and ends when its input is closed.
function asker(lock) {
  const child = spawn(process.execPath, ['-e', `require(${JSON.stringify(TOOLS)}).myTurn().then(() => { console.log('turn'); process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); });`],
    { env: { ...process.env, WWWAD_TEST_LOCK: String(lock) }, stdio: ['pipe', 'pipe', 'inherit'] });
  const c = { child, out: '', at: null };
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
