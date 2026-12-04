const app = document.querySelector('#app');
const route = location.pathname.match(/^\/(guest|manage|view)\/([a-f0-9]{32})$/);
const [, role, id] = route ?? [];
const token = location.hash.slice(1);
const endpoint = '/api/cards/' + id + '/' + role;
const tokenPattern = /^[a-f0-9]{48}$/;
const displayLocale = 'en-US';
const yearMs = 366 * 86400000;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => motion.matches;
const coarse = () => matchMedia('(pointer: coarse)').matches;
const wait = ms => new Promise(resolve => setTimeout(resolve, calm() ? 0 : ms));
let disposers = [];
let firstRender = true;
let openAttempts = 0;

document.documentElement.classList.add('js');

/* ---------- tiny DOM helpers ---------- */
function h(tag, props, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') element.className = value;
    else if (key === 'text') element.textContent = value;
    else if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return element;
}

const icons = {
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  share: '<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  stack: '<rect x="5" y="7" width="14" height="13" rx="2"/><path d="M8 4h8"/>',
  pen: '<path d="M4 20l4-1 10.5-10.5a2.1 2.1 0 0 0-3-3L5 16l-1 4z"/>',
};
function icon(name) {
  const span = document.createElement('span');
  span.innerHTML = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
  return span.firstChild;
}

function plural(count, one, many = one + 's') {
  return count + ' ' + (count === 1 ? one : many);
}

function later(dispose) { disposers.push(dispose); }
function every(fn, ms) { const timer = setInterval(fn, ms); later(() => clearInterval(timer)); }
function after(fn, ms) { const timer = setTimeout(fn, ms); later(() => clearTimeout(timer)); }
function listen(target, type, fn, options) {
  target.addEventListener(type, fn, options);
  later(() => target.removeEventListener(type, fn, options));
}

function title(text) { return h('h1', { class: 'title', text, tabindex: '-1' }); }
function eyebrow(text) { return h('p', { class: 'eyebrow' }, h('span', { class: 'dot' }), text); }

function mount(view, pageTitle, { theme = '', dock = false } = {}) {
  disposers.splice(0).forEach(dispose => dispose());
  document.body.dataset.theme = theme;
  document.body.classList.toggle('has-dock', dock);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'night' ? '#0f231a' : '#f6f1e7');
  [...view.children].forEach((child, index) => child.style.setProperty('--i', index));
  app.replaceChildren(view);
  app.removeAttribute('aria-busy');
  document.title = pageTitle + ' · Parting Notes';
  if (!firstRender) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    view.querySelector('.title')?.focus({ preventScroll: true });
  }
  firstRender = false;
  return view;
}

function buzz(pattern = 12) {
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

let toastTimer;
function toast(message) {
  const element = document.querySelector('#toast');
  if (!element) return;
  element.replaceChildren(icon('check'), message);
  element.classList.remove('show');
  void element.offsetWidth;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 2400);
}

function confetti({ count = 140, y = .32 } = {}) {
  if (calm()) return;
  const canvas = h('canvas', { class: 'confetti', 'aria-hidden': 'true' });
  document.body.append(canvas);
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const width = innerWidth;
  const height = innerHeight;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const context = canvas.getContext('2d');
  context.scale(ratio, ratio);
  const colors = ['#1f4535', '#a8432c', '#d0a457', '#dfe9d6', '#f3d9c4', '#6f9a7d', '#fffbf3'];
  const pieces = Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.3;
    const speed = 7 + Math.random() * 10;
    return {
      x: width / 2 + (Math.random() - .5) * 60, y: height * y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      size: 6 + Math.random() * 7, spin: Math.random() * 6, turn: (Math.random() - .5) * .35,
      color: colors[index % colors.length], round: Math.random() < .3,
    };
  });
  const start = performance.now();
  const life = 2800;
  const frame = now => {
    const elapsed = now - start;
    context.clearRect(0, 0, width, height);
    for (const piece of pieces) {
      piece.vx *= .985;
      piece.vy = piece.vy * .985 + .32;
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.spin += piece.turn;
      context.save();
      context.translate(piece.x, piece.y);
      context.rotate(piece.spin);
      context.globalAlpha = Math.max(0, 1 - elapsed / life);
      context.fillStyle = piece.color;
      if (piece.round) {
        context.beginPath();
        context.arc(0, 0, piece.size / 3, 0, Math.PI * 2);
        context.fill();
      } else {
        context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2 * Math.abs(Math.cos(piece.spin * 2)) + 1);
      }
      context.restore();
    }
    if (elapsed < life) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

function countUp(element, to, from = 0) {
  if (calm() || to === from) {
    element.textContent = String(to);
    return;
  }
  const start = performance.now();
  const step = now => {
    const progress = Math.min(1, (now - start) / 800);
    element.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - progress, 3))));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function restart(element, className) {
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

/* ---------- data helpers ---------- */
class RequestError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(url, method = 'GET', body) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(route ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout?.(20000),
    });
  } catch {
    throw new RequestError('We couldn’t reach Parting Notes. Check your connection and try again.', 0);
  }
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new RequestError(result?.error || (response.status >= 500
      ? 'Something went wrong on our side. Please try again.'
      : 'That didn’t work. Please try again.'), response.status);
  }
  if (!result) throw new RequestError('We got an unexpected response. Please try again.', response.status);
  return result;
}

function busy(element, label) {
  const original = [...element.childNodes].map(child => child.cloneNode(true));
  element.disabled = true;
  element.classList.add('is-busy');
  element.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), label);
  return () => {
    element.disabled = false;
    element.classList.remove('is-busy');
    element.replaceChildren(...original);
  };
}

function dateLabel(timestamp) {
  return new Intl.DateTimeFormat(displayLocale, { dateStyle: 'full', timeStyle: 'short' }).format(timestamp);
}

function shortDate(timestamp) {
  return new Intl.DateTimeFormat(displayLocale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(timestamp);
}

function relative(timestamp) {
  const diff = timestamp - Date.now();
  const size = Math.abs(diff);
  const format = new Intl.RelativeTimeFormat(displayLocale, { numeric: 'auto' });
  if (size < 3600000) return format.format(Math.round(diff / 60000), 'minute');
  if (size < 2 * 86400000) return format.format(Math.round(diff / 3600000), 'hour');
  return format.format(Math.round(diff / 86400000), 'day');
}

function timeLeft(timestamp) {
  const minutes = Math.max(0, Math.ceil((timestamp - Date.now()) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  if (days) return days + 'd ' + hours + 'h';
  if (hours) return hours + 'h ' + (minutes % 60) + 'm';
  return minutes + 'm';
}

function cardLink(cardId, kind, key) {
  return location.origin + '/' + kind + '/' + cardId + '#' + key;
}

function storage(action, key, value) {
  try {
    if (action === 'get') return JSON.parse(sessionStorage.getItem(key));
    if (action === 'set') sessionStorage.setItem(key, JSON.stringify(value));
    if (action === 'remove') sessionStorage.removeItem(key);
  } catch {
    return null;
  }
  return null;
}

async function copyText(text, input) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!input) return false;
    input.focus();
    input.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

async function shareOrCopy({ url, text, label }) {
  if (navigator.share && coarse()) {
    try {
      await navigator.share({ title: 'Parting Notes', text, url });
      return;
    } catch (cause) {
      if (cause?.name === 'AbortError') return;
    }
  }
  if (await copyText(url)) {
    buzz();
    toast(label + ' copied');
  } else {
    toast('Couldn’t copy. Select the link and copy it.');
  }
}

function envelope(letter, className = '') {
  return h('div', { class: 'env ' + className, 'aria-hidden': 'true' },
    h('div', { class: 'env-back' }),
    h('div', { class: 'env-letter' }, ...letter),
    h('div', { class: 'env-front' }),
    h('div', { class: 'env-flap' }),
    h('span', { class: 'env-wax', text: '✳' }));
}

function confirmSheet({ heading, body, confirm, cancel = 'Cancel' }) {
  return new Promise(resolve => {
    const dialog = h('dialog', { class: 'sheet' },
      h('form', { method: 'dialog' },
        h('h2', { text: heading }),
        h('p', { text: body }),
        h('div', { class: 'sheet-actions' },
          h('button', { class: 'button ghost', value: 'cancel', text: cancel }),
          h('button', { class: 'button danger', value: 'confirm', text: confirm }))));
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'confirm');
      dialog.remove();
    }, { once: true });
    dialog.showModal();
  });
}

/* ---------- organizer ---------- */
function linkCard({ tone, label, note, url, shareText, open }) {
  const fieldId = 'link-' + tone;
  const input = h('input', { id: fieldId, class: 'link-input', readonly: true, spellcheck: 'false', 'aria-describedby': fieldId + '-note' });
  input.value = url;
  input.addEventListener('focus', () => input.select());
  const copy = h('button', { type: 'button', class: 'copy-btn', 'aria-label': 'Copy ' + label.toLowerCase() }, icon('copy'), h('span', { text: 'Copy' }));
  let reset;
  copy.addEventListener('click', async () => {
    clearTimeout(reset);
    if (await copyText(url, input)) {
      buzz();
      copy.classList.add('done');
      copy.replaceChildren(icon('check'), h('span', { text: 'Copied' }));
      toast(label + ' copied');
      reset = setTimeout(() => {
        copy.classList.remove('done');
        copy.replaceChildren(icon('copy'), h('span', { text: 'Copy' }));
      }, 2200);
    } else {
      toast('Select the link and copy it.');
    }
  });
  const actions = h('div', { class: 'link-actions' });
  if (shareText && navigator.share) {
    actions.append(h('button', {
      type: 'button', class: 'text-link',
      onclick: () => shareOrCopy({ url, text: shareText, label }),
    }, icon('share'), 'Share…'));
  }
  if (open) actions.append(h('a', { class: 'text-link', href: url, target: '_blank', rel: 'noopener' }, icon('external'), open));
  return h('div', { class: 'link-card tone-' + tone },
    h('label', { class: 'link-title', for: fieldId, text: label }),
    h('p', { class: 'hint', id: fieldId + '-note', text: note }),
    h('div', { class: 'link-field' }, input, copy),
    actions.childElementCount ? actions : null);
}

function manage({ card, tokens }) {
  const fresh = storage('get', 'pn-created') === id;
  if (fresh) storage('remove', 'pn-created');
  const urls = { guest: cardLink(id, 'guest', tokens.guest), view: cardLink(id, 'view', tokens.view), manage: cardLink(id, 'manage', tokens.manage) };
  const inviteText = 'Help write a farewell card for ' + card.recipient + '. It takes a minute and stays secret until the reveal.';
  let total = card.noteCount;

  const count = h('strong', { class: 'stat-value', text: '0' });
  const countLabel = h('span', { class: 'stat-label' });
  const setCount = (next, from) => {
    countLabel.textContent = (next === 1 ? 'note' : 'notes') + ' collected';
    countUp(count, next, from);
  };
  const problem = h('p', { class: 'error', role: 'alert' });
  const refresh = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Refresh note count' }, icon('refresh'));
  const countStat = h('div', { class: 'stat' }, h('div', { class: 'stat-row' }, count, refresh), countLabel);
  const pull = async quiet => {
    if (refresh.disabled) return;
    refresh.disabled = true;
    refresh.classList.add('spin');
    try {
      const next = (await request(endpoint)).card.noteCount;
      if (next !== total) {
        setCount(next, total);
        restart(countStat, 'bump');
        if (next > total) toast(plural(next - total, 'new note') + ' just arrived');
        total = next;
      } else if (!quiet) {
        toast('Up to date');
      }
    } catch (cause) {
      if (!quiet) problem.textContent = cause.message;
    } finally {
      refresh.disabled = false;
      refresh.classList.remove('spin');
    }
  };
  refresh.addEventListener('click', () => pull(false));
  listen(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') void pull(true);
  });

  const left = h('strong', { class: 'stat-value', text: timeLeft(card.revealAt) });
  const remove = h('button', { type: 'button', class: 'text-link danger', text: 'Delete card' });
  remove.addEventListener('click', async () => {
    const confirmed = await confirmSheet({
      heading: 'Delete this card?',
      body: 'The card for ' + card.recipient + ' and ' + plural(total, 'note') + ' will be permanently deleted. Every link stops working.',
      confirm: 'Delete forever', cancel: 'Keep card',
    });
    if (!confirmed) return;
    problem.textContent = '';
    const restore = busy(remove, 'Deleting…');
    try {
      await request(endpoint, 'DELETE');
      mount(h('section', { class: 'view center' },
        h('div', { class: 'torn' }),
        eyebrow('Card deleted'),
        title('This card is gone.'),
        h('p', { class: 'description', text: 'The invitation and recipient links are now closed.' }),
        h('a', { class: 'button primary', href: '/' }, 'Back to Parting Notes')), 'Card deleted');
    } catch (cause) {
      problem.textContent = cause.message + ' The card was not deleted.';
      restore();
    }
  });

  const view = h('section', { class: 'view manage' },
    fresh ? h('div', { class: 'ready-banner' },
      h('span', { class: 'ready-check' }, icon('check')),
      h('div', {}, h('strong', { text: 'Your card is ready.' }),
        h('p', { text: 'Bookmark this page or save your private link below. It’s the only way back here.' }))) : null,
    eyebrow('Card management'),
    title('Your card for ' + card.recipient),
    h('p', { class: 'status-pill ' + (card.locked ? 'is-live' : 'is-done') }, h('span', { class: 'pulse' }),
      card.locked ? 'Collecting notes' : 'Opened ' + relative(card.revealAt)),
    h('p', { class: 'description', text: (card.locked ? 'Opens ' : 'Opened ') + dateLabel(card.revealAt) + '.' }),
    h('div', { class: 'stats' }, countStat,
      card.locked ? h('div', { class: 'stat' }, left, h('span', { class: 'stat-label', text: 'until the reveal' }))
        : h('div', { class: 'stat' }, h('strong', { class: 'stat-value', text: '✳' }), h('span', { class: 'stat-label', text: 'the card is open' }))),
    h('h2', { class: 'section-title', text: 'Who gets which link' }),
    h('ol', { class: 'timeline' },
      h('li', {}, h('span', { class: 'tl-num', text: '1' }), h('div', { class: 'tl-body' },
        h('h3', { text: 'Invite the team' }),
        linkCard({
          tone: 'invite', label: 'Team invitation link', url: urls.guest, shareText: inviteText,
          note: card.locked ? 'Drop it in the team chat. Anyone with it can add a note until the card opens.'
            : 'The card has opened, so this link no longer takes notes.',
        }))),
      card.locked ? h('li', {}, h('span', { class: 'tl-num', text: '2' }), h('div', { class: 'tl-body' },
        h('h3', { text: 'Add your own note' }),
        h('p', { class: 'hint', text: 'Organizers write too. Your note stays sealed with everyone else’s.' }),
        h('div', {}, h('a', { class: 'button ghost', href: urls.guest, target: '_blank', rel: 'noopener' }, icon('pen'), 'Write your note')))) : null,
      h('li', {}, h('span', { class: 'tl-num', text: card.locked ? '3' : '2' }), h('div', { class: 'tl-body' },
        h('h3', { text: card.locked ? 'On the day, give ' + card.recipient + ' their link' : 'Send ' + card.recipient + ' their link' }),
        linkCard({
          tone: 'recipient', label: 'Recipient link', url: urls.view, shareText: 'Your team made you a farewell card.',
          note: 'Share this with ' + card.recipient + '. Anyone with this link can read the notes ' + (card.locked
            ? 'once the card unlocks. Until then, it shows a countdown.' : 'now.'),
          open: 'Preview',
        })))),
    h('details', { class: 'private', open: fresh },
      h('summary', {}, icon('lock'), 'Your private management link'),
      linkCard({ tone: 'private', label: 'Private management link', url: urls.manage, note: 'Keep this to yourself. Anyone with it can see these links and delete the card.' })),
    h('div', { class: 'danger-zone' }, remove, problem),
    card.locked ? h('div', { class: 'dock' },
      h('button', { type: 'button', class: 'button primary block', onclick: () => shareOrCopy({ url: urls.guest, text: inviteText, label: 'Team invitation link' }) },
        icon('share'), 'Invite the team')) : null);

  mount(view, 'Your card for ' + card.recipient, { dock: card.locked });
  setCount(total, 0);
  if (card.locked) {
    every(() => { left.textContent = timeLeft(card.revealAt); }, 30000);
    every(() => { if (document.visibilityState === 'visible') void pull(true); }, 30000);
  }
  if (fresh) after(() => confetti(), 250);
}

/* ---------- teammate writing a note ---------- */
const starters = [
  ['A favorite memory', 'My favorite memory is '],
  ['A thank-you', 'Thank you for '],
  ['What I’ll miss', 'I’ll really miss '],
  ['Good luck', 'Wherever you go next, '],
  ['Inside joke', 'I’ll never forget '],
];

function guest(card) {
  if (!card.locked) {
    mount(h('section', { class: 'view center' },
      envelope([h('span', { class: 'letter-kicker', text: 'FOR ' + card.recipient.toUpperCase() }), h('span', { class: 'letter-title', text: 'Opened!' })], 'is-open drop-in'),
      eyebrow('This card has opened'),
      title('You just missed it.'),
      h('p', { class: 'description', text: 'The card for ' + card.recipient + ' is already open and no longer taking notes.' }),
      h('a', { class: 'button primary', href: '/?from=guest#create' }, 'Make a card of your own', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }))), 'Card opened');
    return;
  }
  const draftKey = 'pn-draft:' + id;
  const draft = storage('get', draftKey);
  let submissionId = draft?.submissionId ?? crypto.randomUUID();

  const message = h('textarea', {
    id: 'note-message', name: 'message', rows: '6', maxlength: '500', required: true, autocapitalize: 'sentences',
    placeholder: 'I’ll always remember when…', 'aria-describedby': 'message-hint message-count',
  });
  const name = h('input', { id: 'note-name', name: 'name', maxlength: '60', required: true, autocomplete: 'name', autocapitalize: 'words', placeholder: 'Your name', enterkeyhint: 'send' });
  if (draft) {
    name.value = draft.name ?? '';
    message.value = draft.message ?? '';
  }
  const counter = h('p', { class: 'hint counter', id: 'message-count' });
  const announce = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const problem = h('p', { class: 'error', role: 'alert' });
  const submit = h('button', { class: 'button wax block' }, 'Seal my note', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }));

  const grow = () => {
    message.style.height = 'auto';
    message.style.height = Math.max(190, message.scrollHeight) + 'px';
  };
  let lastBand = '';
  const update = () => {
    const left = 500 - message.value.length;
    counter.textContent = plural(left, 'character') + ' left';
    counter.classList.toggle('low', left <= 50);
    const band = left === 0 ? 'none' : left <= 50 ? 'low' : '';
    if (band !== lastBand) announce.textContent = band ? counter.textContent : '';
    lastBand = band;
  };
  const save = () => {
    submissionId = crypto.randomUUID();
    storage('set', draftKey, { name: name.value, message: message.value, submissionId });
  };

  const chips = starters.map(([label, text]) => h('button', {
    type: 'button', class: 'chip', text: label,
    onclick: () => {
      const current = message.value.trimEnd();
      message.value = (current ? current + (/[.!?]$/.test(current) ? ' ' : '. ') : '') + text;
      message.focus();
      message.setSelectionRange(message.value.length, message.value.length);
      update();
      grow();
      save();
      buzz(8);
    },
  }));

  const letter = h('div', { class: 'letter' },
    h('p', { class: 'dear', 'aria-hidden': 'true', text: 'Dear ' + card.recipient + ',' }),
    h('label', { class: 'visually-hidden', for: 'note-message', text: 'Your message' }),
    h('div', { class: 'starters', role: 'group', 'aria-label': 'Ideas to start your note' }, chips),
    message,
    h('div', { class: 'signature' }, h('span', { 'aria-hidden': 'true', text: '—' }),
      h('label', { class: 'visually-hidden', for: 'note-name', text: 'Your name' }), name),
    h('div', { class: 'letter-foot' },
      h('p', { class: 'hint', id: 'message-hint', text: 'Your note stays sealed until the scheduled opening time. After that, anyone with the recipient link can read it.' }),
      counter),
    announce);

  const form = h('form', { class: 'note-form', novalidate: true }, letter,
    h('div', { class: 'send-row' }, problem, submit));
  form.addEventListener('input', () => {
    update();
    save();
  });
  message.addEventListener('input', grow);
  message.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) form.requestSubmit();
  });

  let pending = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    problem.textContent = '';
    const values = { name: name.value.trim(), message: message.value.trim() };
    const missing = !values.message ? message : !values.name ? name : null;
    if (missing) {
      problem.textContent = missing === message ? 'Write a few words first.' : 'Sign your note with your name.';
      restart(missing === message ? letter : missing.parentElement, 'shake');
      missing.focus();
      return;
    }
    pending = true;
    const restore = busy(submit, 'Sealing…');
    letter.classList.add('sealing');
    try {
      await Promise.all([request(endpoint, 'POST', { ...values, submissionId }), wait(800)]);
      storage('remove', draftKey);
      buzz([12, 50, 24]);
      sealed(card, values);
    } catch (cause) {
      letter.classList.remove('sealing');
      problem.textContent = cause.message;
      restore();
      pending = false;
    }
  });

  const signed = card.noteCount;
  const view = h('section', { class: 'view guest' },
    eyebrow('You’re invited'),
    title('Write a note for ' + card.recipient),
    h('p', { class: 'description', text: card.organizer + ' is collecting team memories. ' + card.recipient + ' opens them on ' + dateLabel(card.revealAt) + '.' }),
    h('div', { class: 'signers' },
      signed ? h('span', { class: 'stack', 'aria-hidden': 'true' }, Array.from({ length: Math.min(signed, 5) }, () => h('span'))) : null,
      h('p', { class: 'meta', text: (signed ? plural(signed, 'teammate') + ' already signed' : 'Be the first to sign') + ' · notes close ' + relative(card.revealAt) })),
    form);
  mount(view, 'Write a note for ' + card.recipient);
  update();
  grow();
}

function sealed(card, values) {
  const inviteUrl = location.href;
  const view = h('section', { class: 'view center' },
    eyebrow('Note sealed'),
    title('Your note is in.'),
    h('p', { class: 'description', text: card.recipient + ' can open the card on ' + dateLabel(card.revealAt) + '.' }),
    h('div', { class: 'env-stage' }, envelope([
      h('span', { class: 'letter-kicker', text: 'FOR ' + card.recipient.toUpperCase() }),
      h('span', { class: 'letter-body', text: values.message }),
      h('span', { class: 'letter-sign', text: '— ' + values.name }),
    ], 'drop-in stamp-in')),
    h('div', { class: 'cta-card' },
      h('h2', { text: 'Keep the goodbye going' }),
      h('p', { class: 'meta', text: 'Know a teammate who hasn’t signed yet? Or someone else who’s moving on?' }),
      h('button', {
        type: 'button', class: 'button ghost block',
        onclick: () => shareOrCopy({ url: inviteUrl, text: 'Help write a farewell card for ' + card.recipient + '.', label: 'Invitation link' }),
      }, icon('share'), 'Invite a teammate'),
      h('a', { class: 'button primary block', href: '/?from=guest#create' }, 'Make a card for someone else', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }))));
  mount(view, 'Note sealed');
  after(() => confetti({ count: 90, y: .4 }), 700);
}

/* ---------- recipient ---------- */
function stars() {
  return h('div', { class: 'stars', 'aria-hidden': 'true' }, Array.from({ length: 8 }, () => h('i')));
}

function countdownParts(seconds) {
  return [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
}

function lockedView(card) {
  const units = ['days', 'hours', 'minutes', 'seconds'];
  const faces = units.map(() => h('span', { class: 'flip-face' }, h('span', { text: '00' })));
  const timer = h('div', { class: 'countdown', role: 'timer' },
    units.map((unit, index) => h('div', { class: 'flip', 'aria-hidden': 'true' }, faces[index], h('small', { text: unit }))));
  const status = h('p', { class: 'hint', role: 'status' });
  const lockedEnvelope = envelope([h('span', { class: 'letter-kicker', text: 'FOR ' + card.recipient.toUpperCase() }), h('span', { class: 'letter-title', text: 'Not yet…' })], 'breathe');
  if (card.noteCount) lockedEnvelope.append(h('span', { class: 'env-badge', text: String(card.noteCount) }));
  const view = h('section', { class: 'view center night-view' },
    stars(),
    eyebrow('A farewell from your team'),
    title('For ' + card.recipient),
    h('p', { class: 'description', text: 'Your team left you something to open.' }),
    h('div', { class: 'env-stage' },
      lockedEnvelope),
    card.noteCount ? h('p', { class: 'meta', text: plural(card.noteCount, 'note') + ' waiting for you' }) : null,
    timer,
    h('p', { class: 'meta', text: 'Opens ' + dateLabel(card.revealAt) }),
    status);
  mount(view, 'For ' + card.recipient, { theme: 'night' });

  let previous = [];
  const tick = () => {
    const seconds = Math.max(0, Math.ceil((card.revealAt - Date.now()) / 1000));
    const parts = countdownParts(seconds);
    parts.forEach((value, index) => {
      if (previous[index] === value) return;
      faces[index].firstChild.textContent = String(value).padStart(2, '0');
      if (previous.length) restart(faces[index], 'tick');
    });
    previous = parts;
    timer.setAttribute('aria-label', seconds ? parts.map((value, index) => [value, units[index].slice(0, -1)])
      .filter(([value]) => value).map(([value, unit]) => plural(value, unit)).join(', ') + ' until the card opens' : 'The card is opening');
    if (seconds) return;
    disposers.splice(0).forEach(dispose => dispose());
    if (openAttempts < 3) {
      status.textContent = 'Opening your card…';
      after(() => {
        openAttempts += 1;
        void loadCard();
      }, 1500 * (openAttempts + 1));
    } else {
      status.textContent = 'It’s time! If the card doesn’t open, try again in a moment.';
      const open = h('button', { type: 'button', class: 'button primary', text: 'Open card' });
      open.addEventListener('click', () => {
        busy(open, 'Opening…');
        void loadCard();
      }, { once: true });
      view.append(open);
    }
  };
  every(tick, 1000);
  tick();
}

function noteCard(card, note, index, total) {
  return h('article', { class: 'note-card', 'aria-label': 'Note ' + (index + 1) + ' of ' + total + ', from ' + note.name },
    h('span', { class: 'note-seal', 'aria-hidden': 'true', text: '✳' }),
    h('p', { class: 'note-dear', text: 'Dear ' + card.recipient + ',' }),
    h('p', { class: 'note-text', text: note.message }),
    h('p', { class: 'note-sign', text: '— ' + note.name }));
}

function nextCardLink(demo) {
  return h('a', { class: 'button primary', href: demo ? '/#create' : '/?from=recipient#create' },
    demo ? 'Make a real farewell card' : 'Make a card for someone else', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }));
}

function openedView(card, notes, demo) {
  openAttempts = 0;
  const stage = h('div', { class: 'open-stage' });
  const view = h('section', { class: 'view center night-view' },
    stars(),
    demo ? null : eyebrow('A farewell from your team'),
    title(demo ? 'Sample group farewell card' : 'For ' + card.recipient),
    h('p', { class: 'description', text: demo ? 'Open Alex’s envelope and read four notes from the team.' : 'A few memories and good wishes from the people who worked with you.' }),
    stage);
  mount(view, demo ? 'Sample Group Farewell Card' : 'For ' + card.recipient, { theme: 'night' });

  if (!notes.length) {
    stage.append(h('p', { class: 'meta', text: 'No notes were added before the card opened.' }), nextCardLink(demo));
    return;
  }
  const env = envelope([
    h('span', { class: 'letter-kicker', text: 'FOR ' + card.recipient.toUpperCase() }),
    h('span', { class: 'letter-title', text: plural(notes.length, 'note') }),
    h('span', { class: 'letter-sign', text: 'from your team' }),
  ], 'breathe');
  const open = h('button', { type: 'button', class: 'button primary' }, 'Open your card', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }));
  const hit = h('div', { class: 'env-hit' }, env);
  const intro = h('div', { class: 'intro-stage' }, hit, h('p', { class: 'tap-hint', text: coarse() ? 'Tap to open' : 'Click to open' }), open);
  stage.append(intro);
  let opening = false;
  const go = async () => {
    if (opening) return;
    opening = true;
    open.disabled = true;
    env.classList.remove('breathe');
    env.classList.add('is-open');
    buzz([10, 60, 20]);
    await wait(1100);
    confetti();
    intro.classList.add('leaving');
    await wait(380);
    deck(stage, card, notes, demo);
  };
  open.addEventListener('click', go);
  hit.addEventListener('click', go);
}

function deck(stage, card, notes, demo) {
  const total = notes.length;
  let index = 0;
  let seen = 0;
  let celebrated = false;
  let turning = false;
  const cards = notes.map((note, i) => noteCard(card, note, i, total));
  const finale = h('article', { class: 'note-card finale', 'aria-label': 'The end' },
    h('span', { class: 'finale-mark', 'aria-hidden': 'true', text: '❦' }),
    h('h2', { text: 'That’s everyone.' }),
    h('p', { text: plural(total, 'person', 'people') + ' wrote to you. Bookmark this page to read them again.' }),
    nextCardLink(demo));
  const all = [...cards, finale];
  const pile = h('div', { class: 'deck', 'aria-live': 'polite' }, all);
  const progress = h('p', { class: 'deck-count' });
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, notes.map(() => h('span')));
  const prev = h('button', { type: 'button', class: 'button ghost icon-only', 'aria-label': 'Previous note' }, icon('back'));
  const next = h('button', { type: 'button', class: 'button primary' });
  const gridToggle = h('button', { type: 'button', class: 'text-link' });
  const grid = h('div', { class: 'notes-grid', hidden: true },
    notes.map((note, i) => {
      const item = h('div', { class: 'mini-note' }, h('p', { text: note.message }), h('span', { text: '— ' + note.name }));
      item.style.setProperty('--i', i);
      return item;
    }));
  const gridEnd = h('div', { hidden: true }, nextCardLink(demo));
  const deckParts = [h('div', { class: 'deck-top' }, progress, dots), pile,
    h('div', { class: 'deck-controls' }, prev, next),
    h('p', { class: 'swipe-hint', text: coarse() ? 'Swipe the card to flip through' : 'Use ← → keys to flip through' })];

  const render = () => {
    all.forEach((element, i) => {
      const offset = i - index;
      element.dataset.pos = offset < 0 ? 'past' : offset > 2 ? 'hidden' : String(offset);
      element.inert = offset !== 0;
    });
    seen = Math.max(seen, Math.min(index + 1, total));
    progress.textContent = index < total ? 'Note ' + (index + 1) + ' of ' + total : 'All ' + total + ' opened';
    [...dots.children].forEach((dot, i) => {
      dot.classList.toggle('seen', i < seen);
      dot.classList.toggle('now', i === index);
    });
    prev.disabled = index === 0;
    next.replaceChildren(index < total - 1 ? 'Next note' : index === total - 1 ? 'Finish' : 'Read again',
      h('span', { class: 'arrow', 'aria-hidden': 'true', text: index < total ? '→' : '↺' }));
  };
  const go = to => {
    const target = Math.max(0, Math.min(total, to));
    if (turning || target === index) return;
    const outgoing = all[index];
    const forward = target === index + 1;
    pile.classList.toggle('turning-forward', forward);
    index = target;
    render();
    buzz(6);
    if (forward) {
      turning = true;
      Promise.allSettled(outgoing.getAnimations().map(animation => animation.finished)).then(() => {
        turning = false;
        pile.classList.remove('turning-forward');
        if (index === total && !celebrated) {
          celebrated = true;
          confetti({ count: 100, y: .45 });
        }
      });
    }
  };
  next.addEventListener('click', () => go(index >= total ? -total : index + 1));
  prev.addEventListener('click', () => go(index - 1));
  listen(document, 'keydown', event => {
    if (grid.hidden === false || event.target.closest?.('input, textarea')) return;
    if (event.key === 'ArrowRight') go(index + 1);
    if (event.key === 'ArrowLeft') go(index - 1);
  });

  let startX = null;
  let dx = 0;
  const current = () => all[index];
  pile.addEventListener('pointerdown', event => {
    if (turning || event.button > 0 || event.target.closest('a, button')) return;
    startX = event.clientX;
    dx = 0;
  });
  pile.addEventListener('pointermove', event => {
    if (startX === null) return;
    dx = event.clientX - startX;
    if (Math.abs(dx) > 8) {
      if (!pile.classList.contains('dragging')) pile.setPointerCapture?.(event.pointerId);
      pile.classList.add('dragging');
      current().style.setProperty('--drag', String(dx));
    }
  });
  const release = () => {
    if (startX === null) return;
    startX = null;
    pile.classList.remove('dragging');
    current().style.removeProperty('--drag');
    if (dx < -70) go(index + 1);
    else if (dx > 70) go(index - 1);
    dx = 0;
  };
  pile.addEventListener('pointerup', release);
  pile.addEventListener('pointercancel', release);

  const setMode = showGrid => {
    grid.hidden = !showGrid;
    gridEnd.hidden = !showGrid;
    deckParts.forEach(part => { part.hidden = showGrid; });
    gridToggle.replaceChildren(icon(showGrid ? 'stack' : 'grid'), showGrid ? 'Back to one at a time' : 'See all notes at once');
  };
  gridToggle.addEventListener('click', () => setMode(grid.hidden));
  stage.replaceChildren(h('div', { class: 'deck-wrap' }, deckParts, gridToggle, grid, gridEnd));
  setMode(false);
  render();
  next.focus({ preventScroll: true });
}

function reveal(card, notes, demo = false) {
  if (card.locked) lockedView(card);
  else openedView(card, notes, demo);
}

function unavailable(cause) {
  const missing = cause.status === 404;
  const retry = h('button', { type: 'button', class: 'button primary', text: 'Try again' });
  retry.addEventListener('click', () => {
    busy(retry, 'Trying again…');
    void loadCard();
  }, { once: true });
  mount(h('section', { class: 'view center' },
    h('div', { class: 'torn' }),
    eyebrow('Parting Notes'),
    title(missing ? 'Card unavailable' : 'We couldn’t open the card'),
    h('p', { class: 'description', text: cause.message || 'Try opening the original link again.' }),
    missing ? h('p', { class: 'hint', text: 'Check that the whole link was copied, including everything after the “#”. If the card was deleted, ask the organizer for a new link.' }) : null,
    retry,
    h('a', { class: 'text-link', href: '/', text: 'Back to home' })), missing ? 'Card unavailable' : 'Couldn’t open card');
}

async function loadCard() {
  if (!tokenPattern.test(token)) {
    unavailable(new RequestError('This card link is incomplete or invalid.', 404));
    return;
  }
  try {
    const data = await request(endpoint);
    if (role === 'manage') manage(data);
    if (role === 'guest') guest(data.card);
    if (role === 'view') reveal(data.card, data.notes ?? []);
  } catch (cause) {
    unavailable(cause);
  }
}

/* ---------- landing + create wizard ---------- */
function localValue(date) {
  const pad = value => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function presetTimes() {
  const at = (days, hour) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    if (hour !== undefined) date.setHours(hour, 0, 0, 0);
    else date.setMinutes(0, 0, 0);
    return date;
  };
  const today = new Date();
  let toFriday = (5 - today.getDay() + 7) % 7;
  if (toFriday === 0 && today.getHours() >= 16) toFriday = 7;
  const time = new Intl.DateTimeFormat(displayLocale, { hour: 'numeric', minute: '2-digit' });
  const day = new Intl.DateTimeFormat(displayLocale, { weekday: 'short', month: 'short', day: 'numeric' });
  return [
    ['Tomorrow', at(1, 16), date => time.format(date)],
    [toFriday === 0 ? 'Today' : toFriday === 7 ? 'Next Friday' : 'Friday', at(toFriday, 16), date => time.format(date)],
    ['In a week', at(7), date => day.format(date)],
  ].filter((_, index) => index !== 1 || toFriday !== 1);
}

function setupCreate() {
  const form = document.querySelector('#creation');
  if (!form) return;
  const steps = [...form.querySelectorAll('.wstep')];
  const { recipient, organizer, revealAt: when } = form.elements;
  const fields = [recipient, organizer, when];
  const nextButton = form.querySelector('.wizard-next');
  const backButton = form.querySelector('.wizard-back');
  const bar = form.querySelector('.wizard-bar span');
  const counter = form.querySelector('.wizard-count');
  const problem = form.querySelector('.error');
  const zoneHint = document.querySelector('#timezone');
  const presets = document.querySelector('#presets');
  const preview = { name: document.querySelector('#pv-name'), from: document.querySelector('#pv-from'), date: document.querySelector('#pv-date') };
  const zone = 'Your time zone · ' + Intl.DateTimeFormat().resolvedOptions().timeZone;
  let step = 0;
  let pending = false;

  const check = () => {
    const now = Date.now();
    when.min = localValue(new Date(now + 60000));
    when.max = localValue(new Date(now + yearMs - 86400000));
    const at = new Date(when.value).getTime();
    when.setCustomValidity('');
    if (!when.value || Number.isNaN(at)) {
      zoneHint.textContent = zone;
      preview.date.textContent = 'Pick a reveal time';
      return;
    }
    if (at <= now) when.setCustomValidity('Choose a time in the future.');
    else if (at > now + yearMs) when.setCustomValidity('Choose a time within the next year.');
    zoneHint.textContent = when.validity.customError ? when.validationMessage : 'Opens ' + relative(at) + ' · ' + zone;
    zoneHint.classList.toggle('invalid', when.validity.customError);
    preview.date.textContent = when.validity.customError ? 'Pick a reveal time' : 'Opens ' + shortDate(at);
  };
  let lastName = '';
  const updatePreview = () => {
    const nameText = recipient.value.trim() || 'Your teammate';
    if (nameText !== lastName) {
      preview.name.textContent = nameText;
      if (lastName) restart(preview.name, 'pop');
      lastName = nameText;
    }
    preview.from.textContent = 'from ' + (organizer.value.trim() || 'you') + ' & the team';
  };
  recipient.addEventListener('input', updatePreview);
  organizer.addEventListener('input', updatePreview);

  const tiles = presetTimes().map(([label, date, detail]) => {
    const tile = h('button', { type: 'button', class: 'tile', 'aria-pressed': 'false' },
      h('strong', { text: label }), h('span', { text: detail(date) }));
    tile.addEventListener('click', () => {
      when.value = localValue(date);
      tiles.forEach(other => other.setAttribute('aria-pressed', String(other === tile)));
      check();
      problem.textContent = '';
      buzz(8);
    });
    return tile;
  });
  presets.replaceChildren(...tiles);
  const manual = () => {
    tiles.forEach(tile => tile.setAttribute('aria-pressed', 'false'));
    check();
  };
  when.addEventListener('input', manual);
  when.addEventListener('change', manual);

  const show = (to, direction) => {
    steps.forEach((element, index) => { element.hidden = index !== to; });
    if (direction) restart(steps[to], direction > 0 ? 'from-right' : 'from-left');
    step = to;
    bar.style.setProperty('--p', String((to + 1) / steps.length));
    counter.textContent = 'Step ' + (to + 1) + ' of ' + steps.length;
    backButton.hidden = to === 0;
    const last = to === steps.length - 1;
    nextButton.replaceChildren(last ? 'Create card' : 'Continue', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }));
    problem.textContent = '';
    if (direction) (last ? tiles[0] ?? when : fields[to]).focus({ preventScroll: true });
  };

  const validate = index => {
    if (index === 0 && !recipient.value.trim()) return 'Enter the name of the person who’s leaving.';
    if (index === 1 && !organizer.value.trim()) return 'Enter your name so the team knows who’s organizing.';
    if (index === 2) {
      check();
      if (!when.value) return 'Choose when the card opens.';
      if (when.validity.customError) return when.validationMessage;
      if (when.validity.rangeUnderflow) return 'Choose a time at least one minute from now.';
      if (when.validity.rangeOverflow) return 'Choose a time within the next year.';
      if (!when.validity.valid) return 'Enter a valid date and time.';
    }
    return '';
  };

  backButton.addEventListener('click', () => show(step - 1, -1));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    const message = validate(step);
    if (message) {
      problem.textContent = message;
      restart(fields[step], 'shake');
      if (step < 2) fields[step].focus();
      return;
    }
    if (step < steps.length - 1) {
      show(step + 1, 1);
      return;
    }
    pending = true;
    const restore = busy(nextButton, 'Creating card…');
    try {
      const revealAt = new Date(when.value).getTime();
      const source = new URLSearchParams(location.search).get('from');
      const result = await request('/api/cards', 'POST', {
        recipient: recipient.value, organizer: organizer.value, revealAt, source,
      });
      storage('set', 'pn-created', result.id);
      buzz([10, 40, 10]);
      location.assign(cardLink(result.id, 'manage', result.tokens.manage));
    } catch (cause) {
      problem.textContent = cause.message || 'Something went wrong. Try again.';
      restore();
      pending = false;
    }
  });

  check();
  updatePreview();
  show(0, 0);
  return () => recipient.focus({ preventScroll: true });
}

function setupLanding() {
  const focusCreate = setupCreate();
  const header = document.querySelector('.site-header');
  const onScroll = () => header.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const from = new URLSearchParams(location.search).get('from');
  if (from === 'guest' || from === 'recipient') document.querySelector('#from-banner').hidden = false;

  document.querySelectorAll('[data-start]').forEach(start => start.addEventListener('click', event => {
    event.preventDefault();
    document.querySelector('#create').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    setTimeout(() => focusCreate?.(), calm() ? 0 : 650);
  }));

  const revealed = document.querySelectorAll('[data-reveal]');
  revealed.forEach((element, index) => element.style.setProperty('--i', index % 3));
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('in');
      observer.unobserve(entry.target);
    }), { rootMargin: '0px 0px -8% 0px' });
    revealed.forEach(element => observer.observe(element));

    const cta = document.querySelector('#mobile-cta');
    const visible = new Map();
    const sync = () => cta.classList.toggle('show', !visible.get('actions') && !visible.get('create'));
    const watcher = new IntersectionObserver(entries => {
      entries.forEach(entry => visible.set(entry.target.dataset.watch, entry.isIntersecting));
      sync();
    });
    const actions = document.querySelector('.hero .actions');
    const create = document.querySelector('#create');
    actions.dataset.watch = 'actions';
    create.dataset.watch = 'create';
    watcher.observe(actions);
    watcher.observe(create);
  } else {
    revealed.forEach(element => element.classList.add('in'));
  }

  const scene = document.querySelector('.scene');
  const tilt = scene?.querySelector('.scene-tilt');
  if (scene && tilt && matchMedia('(pointer: fine)').matches && !calm()) {
    scene.addEventListener('pointermove', event => {
      const box = scene.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width - .5;
      const y = (event.clientY - box.top) / box.height - .5;
      tilt.style.setProperty('--ry', (x * 16).toFixed(2) + 'deg');
      tilt.style.setProperty('--rx', (-y * 12).toFixed(2) + 'deg');
    });
    scene.addEventListener('pointerleave', () => {
      tilt.style.setProperty('--ry', '0deg');
      tilt.style.setProperty('--rx', '0deg');
    });
  }
}

/* ---------- boot ---------- */
if (route) {
  app.setAttribute('aria-busy', 'true');
  mount(h('section', { class: 'view center loading-view' },
    envelope([h('span', { class: 'letter-kicker', text: 'PARTING NOTES' })], 'breathe'),
    title('Opening your card…')), 'Opening card');
  firstRender = true;
  void loadCard();
} else if (location.pathname === '/demo') {
  reveal({ recipient: 'Alex', locked: false }, [
    { name: 'Sam', message: 'You made our last-minute Friday demos feel like a team sport. We’ll miss having you in our corner.' },
    { name: 'Jules', message: 'Thanks for making my first week feel like my tenth. Your next team is lucky to have you.' },
    { name: 'Morgan', message: 'I’m stealing your “show me the rough draft” line for every project from here on out.' },
    { name: 'Priya', message: 'The office playlist will never recover. Neither will the snack drawer. Go be brilliant.' },
  ], true);
} else {
  setupLanding();
}
