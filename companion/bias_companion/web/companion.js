// Added to the game's pages by the local companion only. The public site never loads this file.
// The game says what plays with a "bias:video" event on the player's element; everything else is here.
const API = '/_companion/';
const OPEN = ['queued', 'running', 'paused'];
const FORMATS = [
  ['audio', 'm4a', 'Audio, M4A'], ['audio', 'mp3', 'Audio, MP3'], ['audio', 'opus', 'Audio, Opus'],
  ['video', '720', 'Video, 720p'], ['video', '1080', 'Video, 1080p'], ['video', '2160', 'Video, up to 4K'],
];
const STAGES = { checking: 'Checking', downloading: 'Saving', converting: 'Converting', tagging: 'Adding tags and cover', waiting: 'Trying again soon' };
const FORMAT_KEY = 'bias-roulette.companion.format';

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const mb = (bytes) => (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0) + ' MB';

async function post(path, body = {}) {
  const response = await fetch(API + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bias-Companion': '1' }, body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error || 'The companion did not answer.');
  return answer;
}

let state = { jobs: [], tools: { problems: [] }, library: '' };
let song = null; // what the game plays now
const say = el('p', { className: 'co-say' });
say.setAttribute('role', 'status');
const attempt = (work) => { say.textContent = ''; return work().catch((error) => { say.textContent = error.message; }); };

// ---------- one job, as a row ----------
function describe(job) {
  if (job.status === 'done') return `Saved · ${mb(job.bytes)}`;
  if (job.status === 'failed') return job.error;
  if (job.status !== 'running') return { queued: 'Waiting', paused: 'Paused', cancelled: 'Cancelled' }[job.status];
  const parts = [STAGES[job.stage] ?? 'Working'];
  if (job.stage === 'downloading' && job.total) {
    parts.push(`${mb(job.downloaded)} of ${mb(job.total)}`);
    if (job.speed) parts.push(`${mb(job.speed)}/s`);
  }
  return parts.join(' · ');
}
const ACTIONS = {
  queued: [['pause', 'Pause'], ['cancel', 'Cancel']], running: [['pause', 'Pause'], ['cancel', 'Cancel']],
  paused: [['resume', 'Resume'], ['cancel', 'Cancel']], failed: [['retry', 'Retry']], cancelled: [['retry', 'Save again']], done: [],
};

/** A row that is updated in place, so a focused button stays focused while numbers change. */
function createRow() {
  const title = el('b'), by = el('span', { className: 'co-by' }), text = el('span', { className: 'co-text' });
  const bar = el('progress', { max: 1 }), actions = el('span', { className: 'co-actions' });
  const node = el('li', { className: 'co-row' }, el('span', { className: 'co-name' }, title, by), bar, text, actions);
  let status = null;
  return {
    node,
    update(job) {
      node.dataset.status = job.status;
      node.dataset.job = job.id;
      title.textContent = job.title || job.video_id;
      by.textContent = job.artist;
      text.textContent = describe(job);
      bar.hidden = job.status !== 'running' && job.status !== 'paused';
      bar.setAttribute('aria-label', `Progress of ${title.textContent}`);
      if (job.stage === 'downloading' && job.total) bar.value = job.downloaded / job.total;
      else if (job.status === 'running') bar.removeAttribute('value');
      if (job.status === status) return;
      status = job.status;
      actions.replaceChildren(...ACTIONS[status].map(([action, label]) => {
        const button = el('button', { type: 'button', className: 'chip-btn', textContent: label });
        button.setAttribute('aria-label', `${label}: ${title.textContent}`);
        button.addEventListener('click', () => attempt(() => post(`jobs/${job.id}/${action}`)));
        return button;
      }));
    },
  };
}

// ---------- beside the player: save what plays now ----------
const format = el('select', { className: 'co-format' }, ...FORMATS.map(([kind, quality, label]) => el('option', { value: `${kind}:${quality}`, textContent: label })));
format.setAttribute('aria-label', 'Format');
try { format.value = localStorage.getItem(FORMAT_KEY) || format.value; } catch {}
if (!format.value) format.selectedIndex = 0;
format.addEventListener('change', () => {
  try { localStorage.setItem(FORMAT_KEY, format.value); } catch {}
  render();
});
const save = el('button', { type: 'button', className: 'ghost co-save', textContent: 'Save song' });
save.addEventListener('click', () => song && attempt(async () => {
  const [kind, quality] = format.value.split(':');
  const { jobs } = await post('jobs', { ids: [song.id], kind, quality });
  if (jobs[0].already) say.textContent = jobs[0].status === 'done' ? `Already saved as ${jobs[0].file}.` : 'Already in the queue.';
}));
const nowRow = createRow();
const nowList = el('ul', { className: 'co-list', hidden: true }, nowRow.node);
const now = el('div', { className: 'co-now' }, el('div', { className: 'co-line' }, save, format), nowList, say);

document.addEventListener('bias:video', (event) => {
  song = event.detail;
  say.textContent = '';
  event.target.after(now); // under the player, never over it
  render();
});

// ---------- the whole queue, at the end of the page ----------
const rows = new Map();
const list = el('ul', { className: 'co-list' });
const count = el('small');
const place = el('p', { className: 'co-place' });
const problems = el('ul', { className: 'co-problems' });
const panel = el('details', { className: 'co-panel', id: 'saved' }, el('summary', {}, 'Saved songs ', count), problems, list, place,
  el('p', { className: 'co-place', textContent: "Save only what you have the right to keep. YouTube's terms do not allow downloads without permission from YouTube or the owner." }));

function render() {
  const [kind, quality] = format.value.split(':');
  const mine = song && state.jobs.find((job) => job.video_id === song.id && job.kind === kind && job.quality === quality && job.status !== 'cancelled');
  nowList.hidden = !mine;
  if (mine) nowRow.update(mine);
  save.disabled = !!mine && (OPEN.includes(mine.status) || mine.status === 'done');

  const open = state.jobs.filter((job) => OPEN.includes(job.status)).length;
  const done = state.jobs.filter((job) => job.status === 'done').length;
  count.textContent = [open && `${open} in progress`, `${done} saved`].filter(Boolean).join(' · ');
  place.textContent = `Folder: ${state.library}`;
  problems.replaceChildren(...state.tools.problems.map((problem) => el('li', {}, problem.text + ' ', el('code', { textContent: problem.fix }))));
  const keep = new Set(state.jobs.map((job) => job.id));
  for (const [id, row] of rows) if (!keep.has(id)) { row.node.remove(); rows.delete(id); }
  state.jobs.forEach((job, index) => {
    let row = rows.get(job.id);
    if (!row) rows.set(job.id, row = createRow());
    row.update(job);
    if (list.children[index] !== row.node) list.insertBefore(row.node, list.children[index] ?? null);
  });
}

function mount() {
  const footer = document.querySelector('main > footer');
  if (!footer) return;
  footer.before(panel);
  const events = new EventSource(API + 'events');
  events.addEventListener('message', (event) => { state = JSON.parse(event.data); render(); });
  events.addEventListener('error', () => { count.textContent = 'the companion is not running'; });
  addEventListener('pagehide', () => events.close());
  addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
}
// The game draws its page from a module that runs after this one.
if (document.body?.dataset.side) addEventListener('DOMContentLoaded', mount, { once: true });
