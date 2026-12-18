// Run a site on this machine: this repository's server, serving the site's built page and its WebSocket.
// Run it from the site's folder, which must hold place.json and dist/index.html; give the port, and anything else for the server:
//   node node_modules/wwwad-core/scripts/serve.cjs --port 8766
//   node node_modules/wwwad-core/scripts/serve.cjs --port 8766 --host 0.0.0.0     to try it from a phone on the same network
// A site usually has this as `npm run serve`, and then:   npm run serve -- --host 0.0.0.0
// For another port this once, when the site's own is taken:   npm run serve -- --port 8790     (the last --port given is the one used)
// Sign-in settings are read from ~/.config/wwwad/dev.env if it exists (or the file named by WWWAD_ENV_FILE): NAME=value lines,
// as docs/SIGN-IN-SETUP.md describes. Anything already set in the environment wins. Without them the site has no sign-in and
// everyone is a watcher. The server needs `uv`.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SITE = process.cwd();
const CORE = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
if (!args.includes('--port')) { console.error('give the port:   node ' + path.relative(SITE, __filename) + ' --port 8765'); process.exit(1); }
for (const f of ['place.json', path.join('dist', 'index.html')]) if (!fs.existsSync(path.join(SITE, f))) { console.error('no ' + f + ' in ' + SITE + ': run this from a site\'s folder, after building it'); process.exit(1); }

const env = Object.assign({}, process.env);
const envFile = process.env.WWWAD_ENV_FILE || path.join(os.homedir(), '.config', 'wwwad', 'dev.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && !(m[1] in process.env)) env[m[1]] = m[2]; }
  console.log('sign-in settings read from ' + envFile);
} else {
  console.log('no sign-in settings at ' + envFile + ': everyone will be a watcher, and the page will show no sign-in button (docs/SIGN-IN-SETUP.md)');
}
console.log("to see where you are standing as you walk (for placing things), add #position=on to the page's address");
const child = spawn('uv', ['run', '--project', path.join(CORE, 'server'), 'wwwad-server', '--place', path.join(SITE, 'place.json'), '--page', path.join(SITE, 'dist', 'index.html'), ...args], { cwd: SITE, env, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code === null ? 1 : code));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
