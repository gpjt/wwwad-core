// ===========================================================================
// World-wide WAD: the addresses of a site's static files: its pictures,
// models and sounds, whatever it keeps beside its page.
//
//   const picture = wwwadStatic('pictures', 'amagasa-street.jpg');     // 'static/pictures/amagasa-street.jpg'
//
// A site lists its static files in its place.json, each set with a name:
//   "static": [{ "name": "pictures", "url": "/static/pictures/", "dir": "static/pictures" }]
// and its page's code asks for a file by that name, so that the address is
// written down in one place only.
//
// The names and their addresses reach the page when it is built. (A page must
// work with nothing answering but the web server that sent it, so it cannot
// ask for the list.) The site's build puts in what scripts/static.cjs gives:
//   require('wwwad-core/scripts/static.cjs').source('place.json')
// which is this file followed by one line that sets WWWAD_STATIC.
//
// The address that comes back is relative to the page, so a page and its
// files can be put under any folder of any web server. Who serves the files
// is the site owner's choice: docs/STATIC.md.
// ===========================================================================

let WWWAD_STATIC = null;       // { name: address }, set by the line the build adds after this file

function wwwadStatic(name, file) {
  if (!WWWAD_STATIC) throw new Error('wwwadStatic: this page was built without its list of static files (wwwad-core, docs/STATIC.md)');
  if (!Object.prototype.hasOwnProperty.call(WWWAD_STATIC, name)) {
    throw new Error('wwwadStatic: place.json lists no static files called "' + name + '". It lists: ' + (Object.keys(WWWAD_STATIC).join(', ') || 'none'));
  }
  // Refused here because the server would refuse it: better a clear error while building the site than a picture that never comes.
  const parts = String(file).split('/');
  if (parts.some((part) => part === '' || part.startsWith('.') || /[\\\u0000-\u001f\u007f]/.test(part))) {
    throw new Error('wwwadStatic: "' + file + '" is not a file a server would send: no part of its path may be empty or start with a dot');
  }
  return WWWAD_STATIC[name] + parts.map(encodeURIComponent).join('/');
}

if (typeof module === 'object' && module.exports) module.exports = { wwwadStatic, wwwadStaticUse(table) { WWWAD_STATIC = table; } };
