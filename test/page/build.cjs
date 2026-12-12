// Join the four client files and plain.js into one page, as a site's own build does.
//   node test/page/build.cjs          writes test/page/dist/index.html
//   require('./page/build.cjs').buildPage()    the same, and returns the file's path
const fs = require('fs');
const path = require('path');

const HERE = __dirname, CLIENT = path.resolve(HERE, '..', '..', 'client');

function buildPage(out = path.join(HERE, 'dist', 'index.html')) {
  const code = ['wwwad.js', 'wwwad-chat.js', 'wwwad-visitors.js', 'wwwad-links.js'].map((f) => fs.readFileSync(path.join(CLIENT, f), 'utf8')).concat(fs.readFileSync(path.join(HERE, 'plain.js'), 'utf8')).join('\n');
  const page = fs.readFileSync(path.join(HERE, 'page.html'), 'utf8');
  if (!page.includes('/*__CODE__*/')) throw new Error('page.html has lost its placeholder');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page.replace('/*__CODE__*/', () => code));
  return out;
}

if (require.main === module) console.log('built ' + path.relative(process.cwd(), buildPage()));
module.exports = { buildPage };
