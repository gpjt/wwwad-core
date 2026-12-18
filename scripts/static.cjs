// A site's static files (its pictures, models and sounds), for everything in a site's repository that is not the server:
// its build, its tests and whoever deploys it. The server's own account of them is server/wwwad_server/static.py, and
// docs/STATIC.md says how it all goes together.
//
// From a site's folder, on the command line:
//   node node_modules/wwwad-core/scripts/static.cjs              what place.json lists, and where each folder really is
//   node node_modules/wwwad-core/scripts/static.cjs nginx        the same as `location` blocks for the site's nginx file
//   node node_modules/wwwad-core/scripts/static.cjs check https://example.org
//                                                                ask a deployed site for one file from each set
// In a site's build:
//   const { source } = require('wwwad-core/scripts/static.cjs');
//   code = source('place.json') + ...        // client/wwwad-static.js and the names it needs: put it before the site's own code
// In test tools (test/tools/browser.cjs uses these): readStatic(placeFile), findFile(mappings, path), contentType(file).
//
// readStatic, findFile and contentType are copies of load_static, find_file and content_type in the server, kept the same by
// tests on both sides (test/static-cases.json). The server's are the ones that matter: these stand in for them where a test
// runs a page with no server.
const fs = require('fs');
const path = require('path');

const RESERVED = ['ws', 'auth', 'index.html'];                       // addresses that are the server's own
const NAME = /^[A-Za-z0-9_-]+$/, URL_PART = /^[A-Za-z0-9_-][A-Za-z0-9._~-]*$/;

// The static files a place file lists: [{ name, url, dir }], dir as a full path. An empty list if it lists none.
function readStatic(placeFile) {
  const described = JSON.parse(fs.readFileSync(placeFile, 'utf8'));
  const where = placeFile + ': "static"';
  const listed = described && typeof described === 'object' && !Array.isArray(described) ? (described.static === undefined ? [] : described.static) : null;
  if (!Array.isArray(listed)) throw new Error(where + ' must be a list');
  const folder = path.dirname(path.resolve(placeFile)), mappings = [];
  for (const entry of listed) {
    if (!entry || typeof entry !== 'object' || !['name', 'url', 'dir'].every((key) => typeof entry[key] === 'string')) {
      throw new Error(where + ': each entry needs "name", "url" and "dir", all of them text: ' + JSON.stringify(entry));
    }
    const { name, url, dir } = entry, parts = url.split('/');
    if (!NAME.test(name)) throw new Error(where + ': the name ' + JSON.stringify(name) + ' must be letters, digits, - and _ only');
    if (parts.length < 3 || parts[0] !== '' || parts[parts.length - 1] !== '' || !parts.slice(1, -1).every((part) => URL_PART.test(part))) {
      throw new Error(where + ': the address ' + JSON.stringify(url) + ' must start and end with "/", like "/static/pictures/", and each part of it be letters, digits and . _ ~ - only, not starting with a dot');
    }
    if (RESERVED.includes(parts[1])) throw new Error(where + ': the address ' + JSON.stringify(url) + ' is under /' + parts[1] + ", which is the server's own");
    if (!dir) throw new Error(where + ': ' + JSON.stringify(name) + ' has no folder');
    if (inside(real(folder), real(path.resolve(folder, dir)))) {
      throw new Error(where + ': the folder ' + JSON.stringify(dir) + " is the site's own folder, or one above it, and all of that would be served to anyone. List a folder that holds only what is to be published");
    }
    for (const other of mappings) {
      if (other.name === name) throw new Error(where + ': the name ' + JSON.stringify(name) + ' is used twice');
      if (other.url.startsWith(url) || url.startsWith(other.url)) throw new Error(where + ': the addresses ' + JSON.stringify(other.url) + ' and ' + JSON.stringify(url) + ' overlap');
    }
    mappings.push({ name, url, dir: path.resolve(folder, dir) });
  }
  return mappings;
}

// Is `file` the folder `folder`, or somewhere under it? Both are real paths. Not done by looking at how the text starts.
function inside(file, folder) { const rel = path.relative(folder, file); return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel); }
// A path with every link followed, as far as it exists.
function real(p) { try { return fs.realpathSync(p); } catch (e) { return path.resolve(p); } }

// The full path of the file a request asks for, or null. rawPath is the path as a server receives it: still escaped, and
// without the query. The steps, and their order, are find_file's in the server: read the reasons there.
function findFile(mappings, rawPath) {
  if (/%(?![0-9A-Fa-f]{2})/.test(rawPath)) return null;
  let decoded;
  try { decoded = decodeURIComponent(rawPath); } catch (e) { return null; }                    // not UTF-8
  if (/[\\\u0000-\u001f\u007f]/.test(decoded)) return null;
  const mapping = mappings.find((m) => decoded.startsWith(m.url));
  if (!mapping) return null;
  const parts = decoded.slice(mapping.url.length).split('/');
  if (parts.some((part) => part === '' || part.startsWith('.'))) return null;
  try {
    const folder = fs.realpathSync(mapping.dir), found = fs.realpathSync(path.join(folder, ...parts));
    if (!inside(found, folder)) return null;                                                                  // a link led out of the folder
    if (path.relative(folder, found).split(path.sep).some((part) => part.startsWith('.'))) return null;
    return fs.statSync(found).isFile() ? found : null;
  } catch (e) { return null; }
}

// The type a file is sent as, from its ending: the server's list.
const TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.obj': 'model/obj', '.mtl': 'model/mtl', '.stl': 'model/stl',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml', '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.pdf': 'application/pdf',
};
const OTHER_TYPE = 'application/octet-stream';
const contentType = (file) => TYPES[path.extname(file).toLowerCase()] || OTHER_TYPE;

// For a site's build: client/wwwad-static.js, and the line that gives it the names place.json lists. The addresses are made
// relative to the page ("static/pictures/"), so that the page and its files can sit under any folder of a web server.
function source(placeFile) {
  const table = Object.fromEntries(readStatic(placeFile).map((m) => [m.name, m.url.slice(1)]));
  return fs.readFileSync(path.join(__dirname, '..', 'client', 'wwwad-static.js'), 'utf8') + '\nWWWAD_STATIC = ' + JSON.stringify(table) + ';\n';
}

// For whoever sets up nginx: one `location` for each set of files, to go in the site's `server` block beside `location /`.
// What each line is for is in docs/STATIC.md, which also says that these lines have not been tried. The inner location is the
// server's rule that nothing starting with a dot is sent.
function nginx(mappings) {
  return mappings.map((m) => [
    'location ' + m.url + ' {',
    '    alias ' + m.dir + '/;',
    '    include mime.types;',
    '    default_type application/octet-stream;',
    '    add_header Cache-Control no-cache;',
    '    add_header X-Content-Type-Options nosniff;',
    '    location ~ /\\. { return 404; }',
    '}',
  ].join('\n')).join('\n');
}

// The first ordinary file in a folder that would be served, as a path from that folder: something to ask a deployed site for.
function firstFile(dir, under = '') {
  let names;
  try { names = fs.readdirSync(path.join(dir, under)).filter((name) => !name.startsWith('.')).sort(); } catch (e) { return null; }
  for (const name of names) {
    const rel = under ? under + '/' + name : name;
    let info; try { info = fs.statSync(path.join(dir, rel)); } catch (e) { continue; }
    if (info.isFile()) return rel;
    if (info.isDirectory()) { const deeper = firstFile(dir, rel); if (deeper) return deeper; }
  }
  return null;
}

// Ask a deployed site for one file from each set, and say what came back. Exits 1 if any did not come as it is here.
async function check(mappings, base) {
  let bad = 0;
  for (const m of mappings) {
    const rel = firstFile(m.dir);
    if (!rel) { console.log(m.url + '   nothing in ' + m.dir + ' to ask for'); continue; }
    const url = new URL(m.url.slice(1) + rel.split('/').map(encodeURIComponent).join('/'), base.endsWith('/') ? base : base + '/').href;
    const here = fs.readFileSync(path.join(m.dir, rel));
    try {
      const res = await fetch(url, { redirect: 'manual' }), got = Buffer.from(await res.arrayBuffer());
      const same = res.status === 200 && got.equals(here), type = res.headers.get('content-type');
      const again = same && res.headers.get('etag') ? (await fetch(url, { redirect: 'manual', headers: { 'If-None-Match': res.headers.get('etag') } })).status : null;
      if (!same) bad++;
      console.log((same ? 'ok    ' : 'WRONG ') + url + '\n      ' + res.status + ', ' + type + ', ' + got.length + ' bytes' + (same ? ', the same as the file here' : res.status === 200 ? ', NOT the same as ' + path.join(m.dir, rel) + ' (' + here.length + ' bytes)' : '')
        + (again === null ? '' : '; asked again with its label: ' + again + (again === 304 ? ' (not sent twice)' : ' (sent again in full)'))
        + '\n      the reply is signed: ' + (res.headers.get('server') || 'by nobody') + '; ' + inParts(res.headers.get('accept-ranges')));
    } catch (e) { bad++; console.log('WRONG ' + url + '\n      no answer: ' + ((e.cause && e.cause.message) || e.message) + proxyHint()); }
  }
  return bad;
}

// Whether whoever sent a file will send part of one, from the reply's Accept-Ranges header. The site's own server never does,
// and says so; a web server reading the file itself does. That tells the two apart where the Server header cannot: a web server
// in front puts its own name on a reply it only passed on, and where there are two in front the name is the outer one's. So the
// name is given as a signature and no more, and this line says who read the file.
function inParts(header) {
  const said = (header || '').trim().toLowerCase();
  return said === 'bytes' ? 'part of it can be asked for, as from a web server that read the file itself'
    : said === 'none' ? "it is sent whole or not at all, as the site's own server sends files" : 'whether part of it can be asked for is not said';
}

// What to add when a request had no answer on a machine that reaches the web through a proxy (some hosts' consoles do): that
// may be why. curl, npm and git use a proxy named in the environment unasked; Node's own fetch goes straight out, past it,
// unless NODE_USE_ENV_PROXY=1 was set when Node started. Node 22.21 acts on that setting, and so do 24 and later (nodejs.org,
// "Enterprise network configuration"); others take no notice of it. Nothing is added when the proxy was used: then it was not
// for want of it. Only the setting's name is shown, never its value, which can hold a password.
function proxyHint() {
  const named = ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY'].find((key) => process.env[key]);
  if (!named) return '';
  const can = usesProxyWhenTold(process.versions.node);
  if (can && process.env.NODE_USE_ENV_PROXY === '1') return '';
  return '\n      This machine names a proxy for the web (' + named + '), and Node goes past it unless told otherwise. '
    + (can ? 'Put NODE_USE_ENV_PROXY=1 in front of the command.' : 'This Node (' + process.version + ') cannot be told: 22.21 can, and 24 and later.')
    + '\n      curl uses the proxy unasked: docs/STATIC.md, "Checking", has the same check by curl.';
}
function usesProxyWhenTold(version) { const [major, minor] = version.split('.').map(Number); return major >= 24 || (major === 22 && minor >= 21); }

module.exports = { readStatic, findFile, contentType, source, nginx, firstFile, check, usesProxyWhenTold, inParts, TYPES, OTHER_TYPE, RESERVED };

if (require.main === module) {
  (async () => {
    const [what, arg] = process.argv.slice(2), placeFile = path.join(process.cwd(), 'place.json');
    if (!fs.existsSync(placeFile)) { console.error('no place.json in ' + process.cwd() + ': run this from a site\'s folder'); process.exit(1); }
    let mappings;
    try { mappings = readStatic(placeFile); } catch (e) { console.error(e.message); process.exit(1); }
    if (!mappings.length) { console.log('place.json lists no static files'); return; }
    if (what === 'nginx') return console.log(nginx(mappings));
    if (what === 'check') {
      if (!/^https?:\/\//.test(arg || '')) { console.error('give the site\'s address:   node ' + path.relative(process.cwd(), __filename) + ' check https://example.org'); process.exit(1); }
      process.exit(await check(mappings, arg) ? 1 : 0);
    }
    for (const m of mappings) console.log(m.name.padEnd(12) + ' ' + m.url.padEnd(24) + ' ' + m.dir + (fs.existsSync(m.dir) ? '' : '   (not there)'));
  })();
}
