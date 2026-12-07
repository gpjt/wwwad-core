// Start the real Python server for a test, on a free port, and stop it afterwards.
//   const server = await startServer({ place: 'scenes/amagasa/place.json', page: 'scenes/amagasa/dist/index.html' });
//   server.port, server.http ('http://127.0.0.1:PORT/'), server.ws ('ws://127.0.0.1:PORT/ws'), await server.stop()
// Pass { port } to ask for a particular port, for example to bring a server back where one was.
const { spawn } = require('child_process');
const path = require('path');

const REPO = path.resolve(__dirname, '..');

function startServer({ place, page, port = 0, quiet = true } = {}) {
  return new Promise((resolve, reject) => {
    const args = ['run', '--project', path.join(REPO, 'server'), 'wwwad-server', '--place', path.resolve(REPO, place), '--port', String(port)];
    if (page) args.push('--page', path.resolve(REPO, page));
    const child = spawn('uv', args, { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', settled = false;
    const fail = (why) => { if (!settled) { settled = true; child.kill(); reject(new Error('server did not start: ' + why + '\n' + out)); } };
    const timer = setTimeout(() => fail('timed out'), 60000);
    const stop = () => new Promise((done) => { if (child.exitCode !== null || child.signalCode) return done(); child.once('exit', () => done()); child.kill('SIGTERM'); });
    const onData = (chunk) => {
      out += chunk; if (!quiet) process.stderr.write(chunk);
      const m = /listening on (http:\/\/[^\s]+:(\d+)\/)/.exec(out);
      if (m && !settled) { settled = true; clearTimeout(timer); resolve({ port: +m[2], http: m[1], ws: m[1].replace(/^http/, 'ws') + 'ws', stop, log: () => out }); }
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.once('error', (err) => fail(err.message));
    child.once('exit', (code) => fail('exited with code ' + code));
  });
}

module.exports = { startServer, REPO };
