// ===========================================================================
// World-wide WAD pictures for buttons: the round buttons at the top of a
// site, each a small picture and no words. They began in Amagasa Street on 20
// December 2026 ("as standard as possible": these are things everyone has
// seen drawn before) and came here on 22 December, so that the look is
// written once. It needs a page (a DOM) and nothing else.
//
//   wwwadIcon(button, name)       // turn a button into a round button with the picture called `name`; gives the button back
//
// The pictures:
//   'places'       a map pin: the menu of places to jump to
//   'fullscreen'   four corners, pointing out; pointing in while the button's aria-pressed is "true"
//   'sound'        a loudspeaker: with waves while aria-pressed is "true", struck through while it is not
//   'more'         an arrow pointing down: a menu opens here
//   'microphone'   a microphone, struck through unless aria-pressed is "true"
// The last three are what the sound controls use (wwwad-sound.js, which needs
// this file before it). The first two are for a site's own buttons.
//
// This file draws a button and does nothing else: what a press does is the
// business of whoever owns the button. For Places and Full screen that is
// the walking library, in a site that uses it.
//
//   <button id="fsBtn" class="chip" type="button">Full screen</button>
//   wwwadIcon(document.getElementById('fsBtn'), 'fullscreen');
//
// A picture says nothing to a screen reader, so the button must have a name.
// If it has no aria-label, the words in it become its aria-label, and its
// title (shown on hover) if it has none; then the picture takes their place.
// So a button of words, as above, can be handed over as it is. Code that
// later changes what such a button says must set aria-label, not the
// button's text, or it will wipe the picture.
//
// Looks. The button gets the class "wwwad-icon": round, 40 px across, the
// picture drawn in the button's own text colour. Its background and border
// are written with :where(), so your own class for buttons wins; without
// one they come from the variables the chat box uses (--wwwad-panel,
// --wwwad-edge). A picture's parts for "on" and "off" have the classes
// "wwwad-on" and "wwwad-off" and follow aria-pressed. Nothing here lights a
// pressed button: that is the page's choice, or the sound controls' for
// theirs.
// ===========================================================================

const WWWAD_ICONS_CSS = `
:where(.wwwad-icon) { color: inherit; font: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); border-radius: 999px; }
button.wwwad-icon { width: 40px; height: 40px; padding: 0; display: inline-grid; place-items: center; }
button.wwwad-icon[hidden] { display: none; }
.wwwad-icon svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.wwwad-icon .wwwad-on, .wwwad-icon[aria-pressed="true"] .wwwad-off { display: none; }
.wwwad-icon[aria-pressed="true"] .wwwad-on { display: inline; }
button.wwwad-icon:disabled { cursor: default; }
.wwwad-icon:disabled svg { opacity: 0.35; }
`;

// A picture is a few strokes on a 24 by 24 square. Each part is [tag, its attributes, and "wwwad-on" or "wwwad-off" where
// it is shown only for one state of its button]. Nothing here comes from anyone but this file.
const WWWAD_ICONS = (() => {
  const slash = ['path', { d: 'M4 3.5l16 17' }, 'wwwad-off'];
  return {
    places: [['path', { d: 'M12 21.5s-6.5-6.4-6.5-11.3a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11.3-6.5 11.3z' }], ['circle', { cx: 12, cy: 10, r: 2.4 }]],
    fullscreen: [['path', { d: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5' }, 'wwwad-off'], ['path', { d: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5' }, 'wwwad-on']],
    sound: [['path', { d: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4z' }], ['path', { d: 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11' }, 'wwwad-on'], slash],
    more: [['path', { d: 'M7 10l5 5 5-5' }]],
    microphone: [['rect', { x: 9, y: 2.8, width: 6, height: 11.2, rx: 3 }], ['path', { d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7' }], slash],
  };
})();

function wwwadIcon(button, name) {
  if (!Object.prototype.hasOwnProperty.call(WWWAD_ICONS, name)) throw new Error('wwwadIcon: there is no picture called "' + name + '". There are: ' + Object.keys(WWWAD_ICONS).join(', '));
  if (!document.getElementById('wwwad-icons-css')) { const style = document.createElement('style'); style.id = 'wwwad-icons-css'; style.textContent = WWWAD_ICONS_CSS; document.head.append(style); }
  // The button's words, if it has any, become its name: a picture has none of its own.
  const words = button.textContent.trim();
  if (words && !button.getAttribute('aria-label')) button.setAttribute('aria-label', words);
  if (words && !button.title) button.title = words;
  const SVG = 'http://www.w3.org/2000/svg', svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attributes, when] of WWWAD_ICONS[name]) {
    const part = document.createElementNS(SVG, tag);
    for (const key in attributes) part.setAttribute(key, attributes[key]);
    if (when) part.setAttribute('class', when);
    svg.append(part);
  }
  button.replaceChildren(svg);
  button.classList.add('wwwad-icon');
  return button;
}
