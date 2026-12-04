const app = document.querySelector('#app');
const route = location.pathname.match(/^\/(guest|manage|view)\/([a-f0-9]{32})$/);
const [, role, id] = route ?? [];
const token = location.hash.slice(1);
const endpoint = '/api/cards/' + id + '/' + role;
const tokenPattern = /^[a-f0-9]{48}$/;
const yearMs = 366 * 86400000;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let countdown;
let retryTimer;
let openAttempts = 0;
let firstRender = true;

function node(tag, value = '', className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function plural(count, one, many = one + 's') {
  return count + ' ' + (count === 1 ? one : many);
}

function shell(label, title, description, pageTitle = title) {
  clearInterval(countdown);
  clearTimeout(retryTimer);
  const section = node('section', '', 'panel page-panel');
  const heading = node('h1', title);
  heading.tabIndex = -1;
  section.append(node('p', label, 'eyebrow'), heading);
  if (description) section.append(node('p', description, 'description'));
  app.replaceChildren(section);
  app.removeAttribute('aria-busy');
  document.title = pageTitle + ' · Parting Notes';
  // Move focus on view changes so screen readers announce the new page; skip on first paint.
  if (!firstRender) {
    window.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
  }
  firstRender = false;
  return section;
}

function link(text, href, className = 'button') {
  const element = node('a', text, className);
  element.href = href;
  return element;
}

function button(text, className = 'button') {
  const element = node('button', text, className);
  element.type = 'button';
  return element;
}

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
  element.textContent = label;
  return () => {
    element.disabled = false;
    element.replaceChildren(...original);
  };
}

// `submit` may return true to keep the form locked (e.g. while navigating away).
function bindForm(form, submit, busyLabel) {
  const submitButton = form.querySelector('button:not([type="button"])');
  const notice = form.querySelector('.error');
  let pending = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    const restore = busy(submitButton, busyLabel);
    form.setAttribute('aria-busy', 'true');
    notice.textContent = '';
    let keepLocked = false;
    try {
      keepLocked = await submit(Object.fromEntries(new FormData(form))) === true;
    } catch (cause) {
      notice.textContent = cause.message || 'Something went wrong. Try again.';
      notice.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    } finally {
      if (!keepLocked) {
        pending = false;
        restore();
        form.removeAttribute('aria-busy');
      }
    }
  });
}

function dateLabel(timestamp) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' }).format(timestamp);
}

function relative(timestamp) {
  const diff = timestamp - Date.now();
  const size = Math.abs(diff);
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (size < 3600000) return format.format(Math.round(diff / 60000), 'minute');
  if (size < 2 * 86400000) return format.format(Math.round(diff / 3600000), 'hour');
  return format.format(Math.round(diff / 86400000), 'day');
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
    input.focus();
    input.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

function showLink(section, { title, note, url, tone, shareText, open }) {
  const block = node('div', '', 'share-block share-' + tone);
  const fieldId = 'link-' + tone;
  const label = node('label', title);
  label.htmlFor = fieldId;
  const hint = node('p', note, 'hint');
  hint.id = fieldId + '-note';
  const input = document.createElement('input');
  input.id = fieldId;
  input.value = url;
  input.readOnly = true;
  input.spellcheck = false;
  input.setAttribute('aria-describedby', hint.id);
  input.addEventListener('focus', () => input.select());
  const actions = node('div', '', 'share-actions');
  const copy = button('Copy link', 'button' + (tone === 'invite' ? '' : ' secondary'));
  const status = node('p', '', 'hint share-status');
  status.setAttribute('role', 'status');
  let reset;
  copy.addEventListener('click', async () => {
    clearTimeout(reset);
    if (await copyText(url, input)) {
      copy.textContent = 'Copied ✓';
      status.textContent = title + ' copied.';
      reset = setTimeout(() => {
        copy.textContent = 'Copy link';
        status.textContent = '';
      }, 2500);
    } else {
      status.textContent = 'Select the link above and copy it.';
    }
  });
  actions.append(copy);
  if (shareText && navigator.share) {
    const share = button('Share…', 'button secondary');
    share.addEventListener('click', async () => {
      try {
        await navigator.share({ title: 'Parting Notes', text: shareText, url });
      } catch (cause) {
        if (cause?.name !== 'AbortError') status.textContent = 'Sharing isn’t available here. Copy the link instead.';
      }
    });
    actions.append(share);
  }
  if (open) {
    const opener = link(open + ' ↗', url, 'quiet-link');
    opener.target = '_blank';
    opener.rel = 'noopener';
    actions.append(opener);
  }
  block.append(label, hint, input, actions, status);
  section.append(block);
}

function manage({ card, tokens }) {
  const main = shell('CARD MANAGEMENT', 'Your card for ' + card.recipient,
    (card.locked ? 'Scheduled to open ' + dateLabel(card.revealAt) + ' (' + relative(card.revealAt) + ')'
      : 'Opened ' + dateLabel(card.revealAt)) + '.');
  if (storage('get', 'pn-created') === id) {
    storage('remove', 'pn-created');
    main.append(node('p', 'Your card is ready. Bookmark this page or copy the private link at the bottom — it’s the only way back here.', 'callout'));
  }
  const status = node('p', '', 'error');
  status.setAttribute('role', 'alert');
  const tally = node('div', '', 'tally');
  const count = node('p', '', 'count');
  count.setAttribute('aria-live', 'polite');
  const setCount = total => { count.textContent = plural(total, 'note') + ' collected'; };
  setCount(card.noteCount);
  const refresh = button('Refresh', 'text-button quiet');
  const refreshCount = async () => {
    if (refresh.disabled || !refresh.isConnected) return;
    const restore = busy(refresh, 'Refreshing…');
    status.textContent = '';
    try {
      setCount((await request(endpoint)).card.noteCount);
    } catch (cause) {
      status.textContent = cause.message;
    } finally {
      restore();
    }
  };
  refresh.addEventListener('click', refreshCount);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshCount();
  });
  tally.append(count, refresh);
  main.append(tally);

  main.append(node('h2', 'Who gets which link', 'section-title'));
  showLink(main, {
    title: 'Team invitation link', tone: 'invite', url: cardLink(id, 'guest', tokens.guest),
    note: card.locked ? 'For the coworkers writing notes. They can sign until the card opens.'
      : 'The card has opened, so this link no longer takes notes.',
    shareText: 'Help write a farewell card for ' + card.recipient + '.',
    open: card.locked ? 'Write your own note' : '',
  });
  showLink(main, {
    title: 'Recipient link', tone: 'recipient', url: cardLink(id, 'view', tokens.view),
    note: 'Only for ' + card.recipient + ' — don’t send it to the team. ' + (card.locked
      ? 'It shows a countdown until the reveal, then every note. Great on a big screen.'
      : 'It opens every note now.'),
    shareText: 'Your team made you a farewell card.',
    open: 'Preview',
  });
  showLink(main, {
    title: 'Private management link', tone: 'private', url: cardLink(id, 'manage', tokens.manage),
    note: 'Keep this to yourself. Anyone with it can see these links and delete the card.',
  });
  const remove = button('Delete card', 'text-button');
  remove.addEventListener('click', async () => {
    if (!window.confirm('Permanently delete the card for ' + card.recipient + ' and all its notes? This can’t be undone.')) return;
    status.textContent = '';
    const restore = busy(remove, 'Deleting…');
    try {
      await request(endpoint, 'DELETE');
      const done = shell('CARD DELETED', 'This card is gone.', 'The invitation and recipient links are now closed.');
      done.append(link('Back to Parting Notes', '/'));
    } catch (cause) {
      status.textContent = cause.message + ' The card was not deleted.';
      restore();
    }
  });
  main.append(node('div', '', 'danger-zone'));
  main.lastChild.append(remove, status);
}

function guest(card) {
  const main = shell('YOU’RE INVITED', 'Write a note for ' + card.recipient,
    card.organizer + ' is collecting team memories to share on ' + dateLabel(card.revealAt) + '.');
  if (!card.locked) {
    main.append(node('p', 'The card is already open and no longer taking messages.'));
    main.append(link('Make a card of your own', '/?from=guest#create'));
    return;
  }
  main.append(node('p', (card.noteCount ? plural(card.noteCount, 'teammate') + ' already signed'
    : 'Be the first to sign') + ' · notes close ' + relative(card.revealAt), 'meta'));
  const form = document.createElement('form');
  form.innerHTML = '<label>Your name<input name="name" maxlength="60" required autocomplete="name" autocapitalize="words" enterkeyhint="next"></label>' +
    '<label>Your message<textarea name="message" rows="6" maxlength="500" required autocapitalize="sentences" placeholder="I’ll always remember when…" aria-describedby="message-hint message-count"></textarea></label>' +
    '<div class="field-foot"><p class="hint" id="message-hint">A favorite memory, a thank-you, or something you’ll miss. It stays sealed until the card opens.</p>' +
    '<p class="hint counter" id="message-count"></p></div>' +
    '<p class="visually-hidden" aria-live="polite"></p>' +
    '<button class="button">Seal my note <span aria-hidden="true">→</span></button><p class="error" role="alert"></p>';
  const { name, message } = form.elements;
  const counter = form.querySelector('.counter');
  const announce = form.querySelector('.visually-hidden');
  const draftKey = 'pn-draft:' + id;
  const draft = storage('get', draftKey);
  let submissionId = draft?.submissionId ?? crypto.randomUUID();
  if (draft) {
    name.value = draft.name ?? '';
    message.value = draft.message ?? '';
  }
  let lastBand = '';
  const update = () => {
    const left = 500 - message.value.length;
    counter.textContent = plural(left, 'character') + ' left';
    counter.classList.toggle('low', left <= 50);
    const band = left === 0 ? 'none' : left <= 50 ? 'low' : '';
    if (band !== lastBand) announce.textContent = band ? counter.textContent : '';
    lastBand = band;
  };
  update();
  form.addEventListener('input', () => {
    update();
    submissionId = crypto.randomUUID();
    storage('set', draftKey, { name: name.value, message: message.value, submissionId });
  });
  message.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) form.requestSubmit();
  });
  bindForm(form, async values => {
    await request(endpoint, 'POST', { ...values, submissionId });
    storage('remove', draftKey);
    const saved = shell('NOTE SEALED', 'Your note is in.', card.recipient + ' can open the card on ' +
      dateLabel(card.revealAt) + '.');
    const sealed = node('div', '', 'note sealed-preview');
    sealed.append(node('span', '✳', 'seal-badge'), node('p', values.message.trim()), node('span', '— ' + values.name.trim(), 'note-author'));
    sealed.firstChild.setAttribute('aria-hidden', 'true');
    saved.append(sealed, link('Make a card for someone else', '/?from=guest#create'));
  }, 'Sealing…');
  main.append(form);
}

function countdownParts(seconds) {
  return [['day', Math.floor(seconds / 86400)], ['hour', Math.floor(seconds / 3600) % 24],
    ['minute', Math.floor(seconds / 60) % 60], ['second', seconds % 60]];
}

function reveal(card, notes, demo = false) {
  const main = shell(demo ? 'SAMPLE FAREWELL CARD' : 'A FAREWELL FROM YOUR TEAM',
    'For ' + card.recipient, card.locked ? 'Your team left you something to open.' :
      'A few memories and good wishes from the people who worked with you.');
  if (card.locked) {
    main.append(node('p', 'Opens ' + dateLabel(card.revealAt)));
    if (card.noteCount) main.append(node('p', plural(card.noteCount, 'note') + ' waiting for you', 'meta'));
    const timer = node('div', '', 'timer');
    timer.setAttribute('role', 'timer');
    const cells = countdownParts(0).map(([unit]) => {
      const cell = node('span', '', 'timer-unit');
      const value = node('strong', '00');
      cell.append(value, node('small', unit + 's'));
      cell.setAttribute('aria-hidden', 'true');
      timer.append(cell);
      return value;
    });
    const status = node('p', '', 'hint');
    status.setAttribute('role', 'status');
    main.append(timer, status);
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((card.revealAt - Date.now()) / 1000));
      const parts = countdownParts(seconds);
      parts.forEach(([, value], index) => { cells[index].textContent = String(value).padStart(2, '0'); });
      timer.setAttribute('aria-label', seconds ? parts.filter(([, value]) => value).map(([unit, value]) =>
        plural(value, unit)).join(', ') + ' until the card opens' : 'The card is opening');
      if (seconds) return;
      clearInterval(countdown);
      // Open automatically; fall back to a button if the server clock still says locked.
      if (openAttempts < 3) {
        status.textContent = 'Opening your card…';
        retryTimer = setTimeout(() => {
          openAttempts += 1;
          void loadCard();
        }, 1500 * (openAttempts + 1));
      } else {
        status.textContent = 'It’s time! If the card doesn’t open, try again in a moment.';
        const open = button('Open card');
        open.addEventListener('click', () => {
          busy(open, 'Opening…');
          void loadCard();
        }, { once: true });
        main.append(open);
      }
    };
    countdown = setInterval(tick, 1000);
    tick();
    return;
  }
  openAttempts = 0;
  const grid = node('div', '', 'notes-grid');
  if (!notes.length) grid.append(node('p', 'No notes were added before the card opened.'));
  const envelopes = notes.map(({ name, message }, index) => {
    const envelope = node('details', '', 'note');
    const summary = node('summary');
    const seal = node('span', '✳', 'seal-badge');
    seal.setAttribute('aria-hidden', 'true');
    summary.append(seal, node('span', 'Note ' + (index + 1) + ' · from ' + name));
    envelope.append(summary, node('p', message), node('span', '— ' + name, 'note-author'));
    grid.append(envelope);
    return envelope;
  });
  if (envelopes.length) {
    const tools = node('div', '', 'reveal-tools');
    const progress = node('p', '', 'meta');
    progress.setAttribute('aria-live', 'polite');
    const next = button('Open next note');
    const all = button('Open all', 'button secondary');
    const sync = () => {
      const opened = envelopes.filter(envelope => envelope.classList.contains('read')).length;
      progress.textContent = opened + ' of ' + plural(envelopes.length, 'note') + ' opened';
      const remaining = envelopes.some(envelope => !envelope.open);
      next.disabled = !remaining;
      next.textContent = remaining ? 'Open next note' : 'All notes open';
      all.textContent = remaining ? 'Open all' : 'Close all';
    };
    envelopes.forEach(envelope => envelope.addEventListener('toggle', () => {
      if (envelope.open) envelope.classList.add('read');
      sync();
    }));
    next.addEventListener('click', () => {
      const target = envelopes.find(envelope => !envelope.open);
      if (!target) return;
      target.open = true;
      target.querySelector('summary').focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });
    all.addEventListener('click', () => {
      const openAll = envelopes.some(envelope => !envelope.open);
      envelopes.forEach(envelope => { envelope.open = openAll; });
    });
    tools.append(progress, next, all);
    main.append(tools);
    sync();
  }
  main.append(grid, link(demo ? 'Make a real farewell card' : 'Make a card for someone else',
    demo ? '/#create' : '/?from=recipient#create'));
}

function unavailable(cause) {
  const missing = cause.status === 404;
  const main = shell('PARTING NOTES', missing ? 'Card unavailable' : 'We couldn’t open the card',
    cause.message || 'Try opening the original link again.');
  if (missing) {
    main.append(node('p', 'Check that the whole link was copied, including everything after the “#”. ' +
      'If the card was deleted, ask the organizer for a new link.', 'hint'));
  }
  const retry = button('Try again', 'button secondary');
  retry.addEventListener('click', () => {
    busy(retry, 'Trying again…');
    void loadCard();
  }, { once: true });
  main.append(retry, link('Back to home', '/', 'quiet-link'));
}

async function loadCard() {
  clearInterval(countdown);
  clearTimeout(retryTimer);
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
  return [
    ['Tomorrow, 4 PM', at(1, 16)],
    [toFriday === 0 ? 'Today, 4 PM' : 'Friday, 4 PM', at(toFriday, 16)],
    ['In one week', at(7)],
  ].filter((_, index) => index !== 1 || toFriday !== 1);
}

function setupCreate() {
  const form = document.querySelector('#creation');
  const when = form.elements.revealAt;
  const preview = document.querySelector('#timezone');
  const presets = document.querySelector('#presets');
  const zone = 'Your time zone · ' + Intl.DateTimeFormat().resolvedOptions().timeZone;
  const check = () => {
    const now = Date.now();
    when.min = localValue(new Date(now + 60000));
    when.max = localValue(new Date(now + yearMs - 86400000));
    const at = new Date(when.value).getTime();
    when.setCustomValidity('');
    if (!when.value || Number.isNaN(at)) {
      preview.textContent = zone;
      return;
    }
    if (at <= now) when.setCustomValidity('Choose a time in the future.');
    else if (at > now + yearMs) when.setCustomValidity('Choose a time within the next year.');
    preview.textContent = when.validity.customError ? when.validationMessage
      : 'Opens ' + relative(at) + ' · ' + zone;
    preview.classList.toggle('invalid', when.validity.customError);
  };
  presets.replaceChildren(...presetTimes().map(([label, date]) => {
    const chip = button(label, 'chip');
    chip.addEventListener('click', () => {
      when.value = localValue(date);
      check();
    });
    return chip;
  }));
  presets.hidden = false;
  when.addEventListener('input', check);
  when.addEventListener('change', check);
  check();
  bindForm(form, async values => {
    check();
    if (!when.checkValidity()) {
      when.focus();
      throw new Error(when.validationMessage);
    }
    const revealAt = new Date(values.revealAt).getTime();
    const source = new URLSearchParams(location.search).get('from');
    const result = await request('/api/cards', 'POST', { ...values, revealAt, source });
    storage('set', 'pn-created', result.id);
    location.assign(cardLink(result.id, 'manage', result.tokens.manage));
    return true;
  }, 'Creating card…');
}

if (route) {
  app.setAttribute('aria-busy', 'true');
  shell('PARTING NOTES', 'Opening your card…', '', 'Opening card');
  firstRender = true;
  void loadCard();
} else if (location.pathname === '/demo') {
  reveal({ recipient: 'Alex', locked: false }, [
    { name: 'Sam', message: 'You made our last-minute Friday demos feel like a team sport. We’ll miss having you in our corner.' },
    { name: 'Jules', message: 'Thanks for making my first week feel like my tenth. Your next team is lucky to have you.' },
    { name: 'Morgan', message: 'I’m stealing your “show me the rough draft” line for every project from here on out.' },
  ], true);
} else {
  setupCreate();
}
