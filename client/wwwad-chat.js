// ===========================================================================
// World-wide WAD chat box: the last few things said, a Chat button, and a text
// box that opens to say something. It needs a page (a DOM) and a client from
// wwwad.js, and nothing else: no 3D scene, so a plain web page can use it too.
//
//   const chat = wwwadChat({
//     client: net,                          // from wwwadConnect()
//     container: document.getElementById('chat'),
//     buttonClass: 'chip',                  // optional: your site's class for its buttons
//     onOpen() { ... },                     // optional: the text box is about to take the keyboard (stop walking, free the mouse)
//     onClose(byUser) { ... },              // optional: it has closed; byUser is true after Send or Escape (give the keys back to the view)
//   });
//   chat.open(); chat.close(); chat.isOpen; chat.line('a line from the site itself');
//   chat.line('something that matters', 60000);    // shown for that long, not the usual 20 seconds
//
// It reports arrivals, departures and what is said, by itself. While the
// client is 'present' (a denizen) there is a Chat button, and beside it the
// number of watchers when there are any. While it is only 'open' (a watcher)
// the lines still show, as the server gives them to a watcher ("Denizen 21 …"),
// and there is nothing to type into. chat.foot is the row the Chat button is
// in, for a site to add a button of its own to.
//
// Everything said, and every name, is untrusted: it may come from a hostile
// visitor, or from a hostile server. All of it is cleaned (wwwadCleanText) and
// then put on the page with textContent only. Nothing in this file uses
// innerHTML, and a colour reaches a style only after matching #rrggbb.
//
// Looks: the container gets the class "wwwad-chat". The defaults put it at the
// bottom left of the window; they are written with :where(), so any rule of
// your own wins. Colours and the like come from these CSS variables:
//   --wwwad-panel   background of a line and of the text box
//   --wwwad-text    text
//   --wwwad-dim     text of a line from the place itself ("Ada arrived")
//   --wwwad-edge    border of the text box and buttons
//   --wwwad-accent  border of the text box while typing
// ===========================================================================

const WWWAD_CHAT_CSS = `
:where(.wwwad-chat) { position: fixed; left: 12px; bottom: calc(12px + var(--wwwad-keyboard, 0px)); width: min(26rem, calc(100% - 24px)); z-index: 1;
  display: none; flex-direction: column; align-items: flex-start; gap: 6px; pointer-events: none; color: var(--wwwad-text, #f4f4f4); }
:where(.wwwad-chat.present, .wwwad-chat.watching) { display: flex; }
:where(.wwwad-chat) .wwwad-foot { display: flex; align-items: center; gap: 10px; }
:where(.wwwad-chat:not(.present)) .wwwad-button, :where(.wwwad-chat:not(.present)) .wwwad-watchers, :where(.wwwad-chat.open) .wwwad-watchers, :where(.wwwad-chat) .wwwad-watchers:empty { display: none; }
:where(.wwwad-chat) .wwwad-watchers { font-size: 12.5px; padding: 3px 10px; border-radius: 999px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); color: var(--wwwad-dim, rgba(244, 244, 244, 0.75)); }
:where(.wwwad-chat) .wwwad-log { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; max-height: min(40vh, 15rem); overflow: hidden; }
:where(.wwwad-chat.open) .wwwad-log { overflow-y: auto; pointer-events: auto; }
:where(.wwwad-chat) .wwwad-line { flex: none; max-width: 100%; box-sizing: border-box; padding: 4px 10px; border-radius: 12px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72));
  font-size: 14px; line-height: 1.35; overflow-wrap: anywhere; -webkit-user-select: text; user-select: text; }
:where(.wwwad-chat) .wwwad-line b { font-weight: 700; margin-right: 0.45em; }
:where(.wwwad-chat) .wwwad-line .wwwad-bot { margin: 0 0.5em 0 -0.1em; padding: 0 0.4em; border-radius: 4px; font-size: 0.72em; font-weight: 700; letter-spacing: 0.06em; vertical-align: 0.08em;
  background: var(--wwwad-text, #f4f4f4); color: var(--wwwad-bot-text, #16161a); }
:where(.wwwad-chat) .wwwad-line.sys { color: var(--wwwad-dim, rgba(244, 244, 244, 0.75)); font-size: 12.5px; }
:where(.wwwad-chat:not(.open)) .wwwad-line.old { display: none; }
:where(.wwwad-chat) .wwwad-form { display: none; gap: 6px; width: 100%; margin: 0; pointer-events: auto; }
:where(.wwwad-chat.open) .wwwad-form { display: flex; }
:where(.wwwad-chat.open) .wwwad-button { display: none; }
:where(.wwwad-chat) .wwwad-input { flex: 1; min-width: 0; font: inherit; font-size: 16px; color: inherit; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72));
  border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); border-radius: 999px; padding: 9px 14px; outline: none; -webkit-user-select: text; user-select: text; }
:where(.wwwad-chat) .wwwad-input:focus-visible { border-color: var(--wwwad-accent, #ffb347); }
:where(.wwwad-chat) button { pointer-events: auto; font: inherit; color: inherit; cursor: pointer; }
:where(.wwwad-chat) button:where(.wwwad-plain) { font-size: 14px; font-weight: 700; padding: 8px 13px; border-radius: 999px; background: var(--wwwad-panel, rgba(20, 20, 24, 0.72)); border: 1px solid var(--wwwad-edge, rgba(244, 244, 244, 0.25)); }
`;

function wwwadChat(options) {
  const client = options.client, root = options.container;
  const onOpen = options.onOpen || (() => {}), onClose = options.onClose || (() => {});
  const KEEP_LINES = 40, FRESH_MS = 20000;                 // closed, the box shows only what was said in the last 20 seconds
  const make = (tag, className, parent) => { const el = document.createElement(tag); el.className = className; if (parent) parent.appendChild(el); return el; };

  if (!document.getElementById('wwwad-chat-css')) { const style = make('style', '', document.head); style.id = 'wwwad-chat-css'; style.textContent = WWWAD_CHAT_CSS; }
  root.classList.add('wwwad-chat');
  const log = make('div', 'wwwad-log', root); log.setAttribute('role', 'log'); log.setAttribute('aria-label', 'Chat');
  const form = make('form', 'wwwad-form', root); form.autocomplete = 'off';
  const input = make('input', 'wwwad-input', form); input.type = 'text'; input.maxLength = WWWAD_SAY_LENGTH; input.placeholder = 'Say something'; input.setAttribute('aria-label', 'Say something');
  input.setAttribute('enterkeyhint', 'send'); input.setAttribute('autocapitalize', 'sentences');
  const buttonClass = options.buttonClass || 'wwwad-plain';
  const send = make('button', 'wwwad-send ' + buttonClass, form); send.type = 'submit'; send.textContent = 'Send';
  const foot = make('div', 'wwwad-foot', root);
  const button = make('button', 'wwwad-button ' + buttonClass, foot); button.type = 'button'; button.textContent = 'Chat';
  const watchers = make('span', 'wwwad-watchers', foot);

  let present = client.state === 'present', quiet = false;
  root.classList.toggle('present', present); root.classList.toggle('watching', client.state === 'open');
  const hush = () => { quiet = true; setTimeout(() => { quiet = false; }, 0); };      // the people already here are not "arriving"

  // One line in the log. who is a person from the client, or null for a line from the place itself.
  function line(who, text, freshMs) {
    const el = make('div', who ? 'wwwad-line' : 'wwwad-line sys');
    if (who) {
      const name = make('b', '', el); name.textContent = wwwadCleanName(who.appearance && who.appearance.name); name.style.color = wwwadCleanColour(who.appearance && who.appearance.colour);
      if (who.bot) { const mark = make('span', 'wwwad-bot', el); mark.textContent = 'BOT'; }      // what a program says is marked as such: an element of its own, so that no name can imitate it
      el.appendChild(document.createTextNode(wwwadCleanText(text, WWWAD_SAY_LENGTH)));
    } else el.textContent = text;
    log.appendChild(el);
    while (log.children.length > KEEP_LINES) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    setTimeout(() => el.classList.add('old'), freshMs || FRESH_MS);
  }

  function open() {
    if (!present || root.classList.contains('open')) return;
    onOpen();
    root.classList.add('open');
    input.focus({ preventScroll: true });
    log.scrollTop = log.scrollHeight;
  }
  function close(byUser) {
    if (!root.classList.contains('open')) return;
    root.classList.remove('open');
    if (document.activeElement === input) input.blur();
    onClose(!!byUser);
  }

  button.addEventListener('click', open);
  send.addEventListener('pointerdown', (e) => e.preventDefault());        // keep the text box focused, so that tapping Send does not close it first
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text) client.say(text);
    input.value = ''; close(true);
  });
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); close(true); } });       // what is typed here is not for the page's own keys
  input.addEventListener('keyup', (e) => e.stopPropagation());
  input.addEventListener('blur', () => close(false));
  if (window.visualViewport) {                             // keep the box above a phone's on-screen keyboard
    const vv = window.visualViewport, lift = () => root.style.setProperty('--wwwad-keyboard', Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 'px');
    vv.addEventListener('resize', lift); vv.addEventListener('scroll', lift);
  }

  client.on('status', ({ state }) => {
    present = state === 'present';
    root.classList.toggle('present', present); root.classList.toggle('watching', state === 'open');
    if (!present) close(false);
  });
  client.on('watching', hush);
  client.on('watchers', ({ n }) => { watchers.textContent = n > 0 ? (n === 1 ? '1 watcher' : Math.floor(n) + ' watchers') : ''; });
  client.on('welcome', ({ people }) => {
    hush();
    line(null, people.length === 0 ? 'Nobody else is here yet.' : people.length === 1 ? 'One other person is here.' : people.length + ' other people are here.');
  });
  client.on('join', (person) => { if (!quiet) line(null, wwwadCleanName(person.appearance.name) + ' arrived'); });
  client.on('leave', (person) => { if (!client.clearing) line(null, wwwadCleanName(person.appearance.name) + ' left'); });       // when we leave, join in, or lose the server, everyone "leaves" at once: say nothing
  client.on('say', ({ person, text }) => line(person, text));
  client.on('error', ({ code }) => {
    if (code === 'slow_down') line(null, 'That was not sent: you are talking too fast. Wait a moment.');
    else if (code === 'full') line(null, 'This place is full at the moment.');
  });

  return { open, close: () => close(false), get isOpen() { return root.classList.contains('open'); }, line: (text, freshMs) => line(null, String(text), freshMs), input, foot };
}

if (typeof module === 'object' && module.exports) module.exports = { wwwadChat };
