// ===========================================================================
// World-wide WAD portals: the links between sites. A portal is a place in a
// scene bound to a URL, and going into it (on foot, or however one moves
// there) navigates the browser to it, as clicking a link would. Needs wwwad.js (for the text cleaning) and a page.
//
// What a portal link carries is in the URL's fragment, which never reaches a
// server:
//
//   https://palazzo.example/#arrive=quay&from=amagasa.example&name=Ada&colour=%23ff2e88
//
//   arrive   the arrival point to appear at: the name of one of the site's
//            places in lower case with hyphens ("fountain-garden"). Missing or
//            unknown means the site's default. A link with only this is a way
//            to share a spot.
//   from     the host the visitor walked from. Its presence is what says "this
//            visitor came through a portal".
//   name, colour   who they were at the last site, so they need not say again.
//
// All of it is untrusted: anyone can type a link. wwwadArrival() cleans every
// field, and the name is still only ever shown with textContent.
//
//   const url = wwwadPortalUrl(':8766/', { arrive: 'quay', name, colour });   // null if this page cannot link there
//   const arrival = wwwadArrival();   // { arrive, from, name, colour, signin } with null for whatever is missing
//
// What a site does with its portals, apart from how they look, is the same
// everywhere, and is here too:
//
//   const ways = wwwadPortals({
//     sign: document.getElementById('door'),      // an element for "To Hainmoor · hainmoor.example"; it gets the class "on" while it has something to say
//     identity: () => ({ name, colour }),         // who the visitor is, to hand on to the next site
//     onStep(portal, url) { ... },                // optional: the visitor walked in. Return false to stay (a test may)
//     onLeave(portal) { ... },                    // about to go: fade the page out, leave the server
//     onReturn(portal) { ... },                   // the Back button brought this page back as it was left: undo that, and stand the visitor outside the portal
//   });
//   ways.frame(near, through);                    // every frame while walking: the portal the visitor is coming up to, and the one they have walked into (or null)
//   ways.leaving                                  // the portal being left through, or null
//
// A portal is { key, label, href, arrive }: a name of its own, what to call
// the place it leads to, the link, and the arrival point to ask for there.
// The site decides what "near" and "walked into" mean, since only it knows the
// shape of its doorways.
// ===========================================================================

function wwwadSlug(name) { return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }

// The full URL for a portal. href is an ordinary URL, or ":8766/" meaning "this host, that port": two sites served from one
// machine while they are being built, which works the same from a phone on the local network as from the machine itself.
function wwwadPortalUrl(href, carry) {
  if (!/^https?:$/.test(location.protocol) || !location.hostname) return null;      // a page opened from a file has nowhere to be "from"
  let url;
  try { url = href[0] === ':' ? new URL(location.protocol + '//' + location.hostname + href) : new URL(href, location.href); } catch (err) { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const q = new URLSearchParams(), c = carry || {};
  if (c.arrive) q.set('arrive', wwwadSlug(c.arrive));
  q.set('from', location.host);
  if (c.name) q.set('name', wwwadCleanText(c.name, WWWAD_NAME_LENGTH));
  if (c.colour) q.set('colour', wwwadCleanColour(c.colour));
  url.hash = q.toString();
  return url;
}

// What this page's own link says about how the visitor got here. Afterwards the address bar keeps only the arrival point,
// so that reloading or sharing the page does not replay the walk through the portal.
function wwwadArrival() {
  const q = new URLSearchParams(location.hash.replace(/^#/, ''));
  const text = (key, max) => wwwadCleanText(q.get(key), max) || null;
  const arrival = { arrive: q.has('arrive') ? wwwadSlug(q.get('arrive')).slice(0, 64) || null : null, from: text('from', 80), name: text('name', WWWAD_NAME_LENGTH),
    colour: q.has('colour') ? wwwadCleanColour(q.get('colour'), 'none') : null,
    signin: ['ok', 'refused', 'failed'].includes(q.get('signin')) ? q.get('signin') : null };       // how signing in went, if the site's server has just sent them back from it
  if (arrival.colour === 'none') arrival.colour = null;
  if (q.has('from') || q.has('name') || q.has('colour') || q.has('signin')) { try { history.replaceState(null, '', location.pathname + location.search + (arrival.arrive ? '#arrive=' + arrival.arrive : '')); } catch (err) { /* not allowed here: leave it */ } }
  return arrival;
}

function wwwadPortals(o) {
  const ways = { leaving: null }, urls = {}, sign = o.sign;
  const LEAVE_MS = o.leaveMs === undefined ? 280 : o.leaveMs;       // time for the page to fade before the browser goes
  ways.frame = (near, through) => {
    if (ways.leaving) return;
    const shown = sign.classList.contains('on') ? sign.dataset.to : '';
    if ((near ? near.key : '') !== shown) {
      if (near) {
        if (urls[near.key] === undefined) urls[near.key] = wwwadPortalUrl(near.href, {});
        const url = urls[near.key];
        sign.textContent = url ? 'To ' + near.label + ' \u00b7 ' + url.host : 'The way to ' + near.label + ' is closed';       // as a browser shows where a link goes
        sign.dataset.to = near.key;
      }
      sign.classList.toggle('on', !!near);
    }
    if (through) ways.step(through);
  };
  ways.step = (portal) => {
    const who = o.identity(), url = wwwadPortalUrl(portal.href, { arrive: portal.arrive, name: who.name, colour: who.colour });
    if (!url) return;                                       // this page was opened from a file: there is no other site to go to
    ways.leaving = portal;
    if (o.onStep && o.onStep(portal, url) === false) return;
    if (o.onLeave) o.onLeave(portal);
    setTimeout(() => location.assign(url.href), LEAVE_MS);
  };
  // Coming back with the browser's Back button can bring a page back exactly as it was left: faded out, in the portal.
  addEventListener('pageshow', (e) => { if (e.persisted && ways.leaving) { const portal = ways.leaving; ways.leaving = null; if (o.onReturn) o.onReturn(portal); } });
  return ways;
}

if (typeof module === 'object' && module.exports) module.exports = { wwwadSlug, wwwadPortalUrl, wwwadArrival, wwwadPortals };
