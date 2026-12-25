// Pieces that the companion's controls share: the connection to the local program, the chosen
// format, and a row for one song. Added to the game's pages by the companion only.
const API = '/_companion/';
const FORMATS = [
  ['audio:m4a', 'Audio, M4A'], ['audio:mp3', 'Audio, MP3'], ['audio:opus', 'Audio, Opus'],
  ['video:480', 'Video, 480p'], ['video:720', 'Video, 720p'], ['video:1080', 'Video, 1080p'], ['video:2160', 'Video, up to 4K'],
];
const STAGES = {
  starting: 'Starting', checking: 'Asking YouTube', downloading: 'Saving', converting: 'Converting', tagging: 'Adding tags and cover',
  waiting: 'No luck, trying again soon', pacing: 'Waiting a moment, so that YouTube does not limit this connection',
  storing: 'Waiting for the list of songs',
};
const FORMAT_KEY = 'bias-roulette.companion.format';
const ICONS = {
  first: '<path d="M5 4h14M12 20V9m-5 5 5-5 5 5"/>', up: '<path d="M12 19V6m-6 6 6-6 6 6"/>', down: '<path d="M12 5v13m-6-6 6 6 6-6"/>',
};
export const OPEN = ['queued', 'running', 'paused'];

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name in node) node[name] = value; else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

export function size(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
}
export const songs = (count) => `${count.toLocaleString()} ${count === 1 ? 'song' : 'songs'}`;

// ---------- the connection ----------
async function answer(request) {
  let response;
  try { response = await request; } catch { throw new Error('The companion is not running. Start it again, then open the link it prints.'); }
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error || 'This page has lost its access. Open the link that the companion printed.');
  return value;
}
export const ask = (path) => answer(fetch(API + path));
export const post = (path, body = {}) => answer(fetch(API + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bias-Companion': '1' }, body: JSON.stringify(body),
}));

/** A line that says how the last click went. Screen readers hear it. */
export function createSay() {
  const node = el('p', { className: 'co-say', role: 'status' });
  const say = (text, good = false) => { node.textContent = text; node.classList.toggle('co-good', good); };
  return { node, say, attempt: (work) => { say(''); return Promise.resolve().then(work).catch((error) => say(error.message)); } };
}

// ---------- the keyboard's place ----------
/** Do `work`. If that takes away the control in `box` that had the focus, focus the first of `next(control)` that is there. */
export function keepFocus(box, work, next) {
  const had = box.contains(document.activeElement) ? document.activeElement : null;
  work();
  const now = document.activeElement;
  if (!had || now && now !== document.body && now.checkVisibility()) return;
  next(had).find((one) => one?.checkVisibility())?.focus();
}
/** A button that has nothing to do right now. It keeps the focus, which `disabled` would drop. */
export const rest = (button, resting) => button.setAttribute('aria-disabled', String(resting));
export const rests = (button) => button.getAttribute('aria-disabled') === 'true';

// ---------- the format: one choice, shown in several places ----------
const selects = new Set();
const formatListeners = new Set();
let chosen = FORMATS[0][0];
try {
  const saved = localStorage.getItem(FORMAT_KEY);
  if (FORMATS.some(([value]) => value === saved)) chosen = saved;
} catch { /* storage is blocked: the choice lasts for this page */ }

export const format = () => { const [kind, quality] = chosen.split(':'); return { key: chosen, kind, quality }; };
export const onFormat = (listener) => formatListeners.add(listener);
export function createFormat() {
  const select = el('select', { className: 'co-format', 'aria-label': 'Format' }, ...FORMATS.map(([value, label]) => el('option', { value, textContent: label })));
  select.value = chosen;
  selects.add(select);
  select.addEventListener('change', () => {
    chosen = select.value;
    try { localStorage.setItem(FORMAT_KEY, chosen); } catch { /* see above */ }
    for (const other of selects) other.value = chosen;
    for (const listener of formatListeners) listener();
  });
  return select;
}

// ---------- one song, as a row ----------
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const form = (job) => (job.kind === 'audio' ? job.quality.toUpperCase() : `Video ${job.quality}p`);

function describe(job, hold) {
  if (job.status === 'done') return job.missing ? 'The file was moved, renamed or deleted' : `Saved · ${form(job)} · ${size(job.bytes)} · ${day.format(job.finished_at * 1000)}`;
  if (job.status === 'failed') return job.error;
  if (job.status === 'queued') return `${hold ? 'On hold' : 'Waiting'} · ${form(job)}`;
  if (job.status !== 'running') return `${{ paused: 'Paused', cancelled: 'Cancelled' }[job.status]} · ${form(job)}`;
  const parts = [STAGES[job.stage] ?? 'Working'];
  if (job.stage === 'downloading' && job.total) {
    parts.push(`${size(job.downloaded)} of ${size(job.total)}`);
    if (job.speed) parts.push(`${size(job.speed)}/s`);
  }
  return parts.join(' · ');
}

function actionsOf(job, order) {
  const moves = order ? [['move', 'Save first', 'first'], ['move', 'Move up', 'up'], ['move', 'Move down', 'down']] : [];
  switch (job.status) {
    case 'queued': return [...moves, ['pause', 'Pause'], ['cancel', 'Cancel']];
    case 'running': return [['pause', 'Pause'], ['cancel', 'Cancel']];
    case 'paused': return [...moves, ['resume', 'Resume'], ['cancel', 'Cancel']];
    case 'done': return job.missing ? [['retry', 'Save again'], ['forget', 'Remove']] : [['show', 'Show in folder']];
    default: return [['retry', job.status === 'failed' ? 'Retry' : 'Save again'], ['forget', 'Remove']];
  }
}

/** A row that is updated in place, so a focused button stays focused while the numbers change. */
export function createRow(attempt, { order = false } = {}) {
  const title = el('b'), by = el('span', { className: 'co-by' }), text = el('span', { className: 'co-text' });
  const bar = el('progress', { max: 1 }), actions = el('span', { className: 'co-actions' });
  const node = el('li', { className: 'co-row' }, el('span', { className: 'co-name' }, title, by), bar, text, actions);
  let shown = '';
  return {
    node,
    update(job, hold) {
      node.dataset.status = job.missing ? 'missing' : job.status;
      node.dataset.job = job.id;
      title.textContent = job.title || job.video_id;
      by.textContent = job.artist;
      text.textContent = describe(job, hold);
      text.title = job.status === 'failed' ? job.detail || '' : job.file || '';
      bar.hidden = job.status !== 'running' && !(job.status === 'paused' && bar.hasAttribute('value'));
      bar.setAttribute('aria-label', `Progress of ${title.textContent}`);
      if (job.stage === 'downloading' && job.total) bar.value = job.downloaded / job.total;
      else if (job.status === 'running') bar.removeAttribute('value');
      const wanted = actionsOf(job, order);
      const key = job.id + wanted.join();
      if (key === shown) return;
      shown = key;
      const focused = actions.contains(document.activeElement);
      actions.replaceChildren(...wanted.map(([action, label, to]) => {
        const button = el('button', { type: 'button', className: to ? 'co-btn co-icon' : 'co-btn', 'aria-label': `${label}: ${title.textContent}` });
        if (to) {
          button.title = label;
          button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[to]}</svg>`;
        } else button.textContent = label;
        button.addEventListener('click', () => attempt(() => post(`jobs/${job.id}/${action}`, to ? { to } : {})));
        return button;
      }));
      if (focused) (actions.querySelector('.co-btn:not(.co-icon)') ?? actions.querySelector('.co-btn'))?.focus({ preventScroll: true });
    },
  };
}

/** Keep a list of rows equal to `jobs`, moving and reusing what is there. */
export function createList(attempt, options) {
  const node = el('ul', { className: 'co-list' });
  const rows = new Map();
  return {
    node,
    /** The first button of a row that is not about its place, or nothing. */
    button: (index) => node.children[index]?.querySelector('.co-btn:not(.co-icon)'),
    update(jobs, hold) {
      const focus = node.contains(document.activeElement) ? document.activeElement : null;
      const place = focus ? [...node.children].indexOf(focus.closest('.co-row')) : -1;
      const keep = new Set(jobs.map((job) => job.id));
      for (const [id, row] of rows) if (!keep.has(id)) { row.node.remove(); rows.delete(id); }
      jobs.forEach((job, index) => {
        let row = rows.get(job.id);
        if (!row) rows.set(job.id, row = createRow(attempt, options));
        row.update(job, hold);
        if (node.children[index] !== row.node) node.insertBefore(row.node, node.children[index] ?? null);
      });
      if (!focus || document.activeElement === focus) return;
      // The focused row moved (then the same button keeps the focus) or left (then its neighbour gets it).
      const next = focus.isConnected ? focus : node.children[Math.min(place, node.children.length - 1)]?.querySelector('.co-btn:not(.co-icon)');
      next?.focus({ preventScroll: focus.isConnected }); // an empty list leaves it to keepFocus()
    },
    /** Progress only: change the rows that are there. */
    progress(jobs, hold) { for (const job of jobs) rows.get(job.id)?.update(job, hold); },
  };
}

// ---------- save several songs at once ----------
/** "Save 16 songs", a format and what it will take. `getIds` is asked again whenever something changes.
    `toQueue`, when given, is a button that opens the queue; it shows after the songs were added. */
export function createBulk(getIds, label = songs, toQueue = null) {
  const button = el('button', { type: 'button', className: 'co-btn co-main' });
  const about = el('span', { className: 'co-about' });
  const { node: said, say, attempt } = createSay();
  const node = el('div', { className: 'co-bulk' }, el('div', { className: 'co-line' }, button, createFormat(), about),
    el('div', { className: 'co-line co-after' }, said, ...(toQueue ? [toQueue] : [])));
  const reset = () => { say(''); if (toQueue) toQueue.hidden = true; };
  reset();
  let sizes = {};
  function render(state) {
    if (state) sizes = state.sizes;
    const count = getIds().length;
    node.hidden = !count;
    button.textContent = `Save ${label(count)}`;
    about.textContent = `about ${size(count * (sizes[format().key] ?? 0))}`;
  }
  button.addEventListener('click', () => rests(button) || attempt(async () => {
    const { kind, quality } = format();
    rest(button, true);
    try {
      const { added, already, unknown } = await post('jobs', { ids: getIds(), kind, quality });
      say([added ? `${songs(added)} added to the queue.` : '', already ? `${songs(already)} already saved or in the queue.` : '',
        unknown ? `${songs(unknown)} left the game and cannot be saved.` : ''].filter(Boolean).join(' '), true);
      if (toQueue) toQueue.hidden = false;
    } finally { rest(button, false); }
  }));
  onFormat(() => render());
  return { node, render, /** Another list of songs: the last answer is old. */ reset };
}
