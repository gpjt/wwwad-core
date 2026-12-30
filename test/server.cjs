// Start the real Python server for a test, on a free port, and stop it afterwards.
//   const server = await startServer({ place: 'place.json', page: 'dist/index.html' });
// `place` and `page` are paths, read from the folder the test was started in: a site that uses this from its own repo names its own files.
//   server.port, server.http ('http://127.0.0.1:PORT/'), server.ws ('ws://127.0.0.1:PORT/ws'), await server.stop()
// Pass { port } to ask for a particular port, for example to bring a server back where one was.
//   await server.cookieFor('ada@example.com')   a Cookie header for someone signed in, for a client that is not a browser
//   asUser(browserContext, 'ben@example.com')   who a test browser signs in as
// Pass { bots: { Echo: '<a key of 32 characters or more>' } } for a site that lets those bots in (docs/BOTS.md); a bot connects with
// the header Authorization: 'Bearer ' + its key.
// The static files that the place lists are served, as they are by default. Pass { serveStatic: false } for a server told to leave
// them to a web server in front (WWWAD_SERVE_STATIC=no, docs/STATIC.md): it answers 404 for them.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.resolve(__dirname, '..');

// Signing in. Every test server has sign-in set up exactly as a deployed one would, except that the two addresses it has for Google
// are those of a stand-in (server/tests/mock_google.py), started here beside it. In a test browser, who "signs in" is the email
// address in the cookie `mock_user` (see asUser below); without it, ada@example.com.
const ALLOWED = ['ada@example.com', 'ben@example.com', 'cy@example.com'];
const SESSION_SECRET = 'a secret for the browser tests, long enough';      // the same every time, so that a server brought back on its port still knows its visitors

// Start a child process and wait for the line that says where it is listening.
function listen(command, args, options, pattern, quiet) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, Object.assign({ cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] }, options));
    let out = '', settled = false;
    const fail = (why) => { if (!settled) { settled = true; child.kill(); reject(new Error(command + ' ' + args.join(' ') + ' did not start: ' + why + '\n' + out)); } };
    const timer = setTimeout(() => fail('timed out'), 60000);
    const stop = () => new Promise((done) => { if (child.exitCode !== null || child.signalCode) return done(); child.once('exit', () => done()); child.kill('SIGTERM'); });
    const onData = (chunk) => {
      out += chunk; if (!quiet) process.stderr.write(chunk);
      const m = pattern.exec(out);
      if (m && !settled) { settled = true; clearTimeout(timer); resolve({ match: m, stop, log: () => out }); }
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.once('error', (err) => fail(err.message));
    child.once('exit', (code) => fail('exited with code ' + code));
  });
}

// `blocked`, a list of addresses, makes the site's list one of those kept out: anyone else who signs in may join in.
async function startServer({ place, page, port = 0, quiet = true, allowed = ALLOWED, blocked = null, signIn = true, bots = null, serveStatic = true } = {}) {
  const env = Object.assign({}, process.env);
  for (const name of Object.keys(env)) if (name.startsWith('WWWAD_')) delete env[name];        // whatever keys the developer has set are not for tests
  let google = null, listFile = null;
  if (signIn) {
    google = await listen('uv', ['run', '--project', path.join(REPO, 'server'), 'python', path.join(REPO, 'server/tests/mock_google.py'), '0'], {}, /mock google: listening on (http:\/\/[^\s]+?)\//, quiet);
    listFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-test-')), blocked ? 'blocked.txt' : 'allowed.txt');
    fs.writeFileSync(listFile, (blocked ? '# who may not join in, for a test\n' : '# who may join in, for a test\n') + (blocked || allowed).join('\n') + '\n');
    Object.assign(env, { WWWAD_GOOGLE_CLIENT_ID: 'mock-client-id.apps.googleusercontent.com', WWWAD_GOOGLE_CLIENT_SECRET: 'mock-client-secret', WWWAD_SESSION_SECRET: SESSION_SECRET,
      [blocked ? 'WWWAD_BLOCKED_EMAILS' : 'WWWAD_ALLOWED_EMAILS']: listFile, WWWAD_GOOGLE_AUTH_URL: google.match[1] + '/authorize', WWWAD_GOOGLE_TOKEN_URL: google.match[1] + '/token' });
  }
  if (bots) {                                              // the site's list of bots, as its owner would write it
    const botsFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wwwad-test-')), 'allowed-bots.txt');
    fs.writeFileSync(botsFile, '# the bots that may join in, for a test\n' + Object.entries(bots).map(([name, key]) => name + ': ' + key).join('\n') + '\n');
    env.WWWAD_ALLOWED_BOTS = botsFile;
  }
  if (!serveStatic) env.WWWAD_SERVE_STATIC = 'no';
  const args = ['run', '--project', path.join(REPO, 'server'), 'wwwad-server', '--place', path.resolve(place), '--port', String(port)];
  if (page) args.push('--page', path.resolve(page));
  let server;
  try { server = await listen('uv', args, { env }, /listening on (http:\/\/[^\s]+:(\d+)\/)/, quiet); } catch (err) { if (google) await google.stop(); throw err; }
  const http = server.match[1];
  // Sign in without a browser, as a bot would have to: follow the redirects by hand and keep the cookies. Returns the Cookie header to connect with.
  async function cookieFor(email) {
    const jar = { mock_user: email };
    let url = http + 'auth/google/login';
    for (let hop = 0; hop < 8; hop++) {
      const res = await fetch(url, { redirect: 'manual', headers: { Cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ') } });
      for (const set of res.headers.getSetCookie()) { const [pair] = set.split(';'), i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
      const next = res.headers.get('location');
      if (res.status !== 302 || !next) break;
      url = new URL(next, url).href;
    }
    delete jar.mock_user;
    return Object.entries(jar).filter(([, v]) => v).map(([k, v]) => k + '=' + v).join('; ');
  }
  return { port: +server.match[2], http, ws: http.replace(/^http/, 'ws') + 'ws', log: server.log, cookieFor, listFile,
    async stop() { await server.stop(); if (google) await google.stop(); } };
}

// Make a test browser sign in as this email address when it is sent to the stand-in for Google.
const asUser = (context, email) => context.addCookies([{ name: 'mock_user', value: email, domain: '127.0.0.1', path: '/' }]);

module.exports = { startServer, asUser, ALLOWED, REPO };
