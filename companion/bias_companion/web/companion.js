// Added to the game's pages by the local companion only. The public site never loads this file.
// The game says what plays with a "bias:video" event on the player's element. This file also listens
// for "bias:songs", with the songs of a finished cup, on the cup's result: the game has no cups yet,
// and until it sends that event no cup button appears. Everything else is here.
import { ask, createBulk, createFormat, createRow, createSay, el, format, onFormat, OPEN, post, songs } from './parts.js';
import { collected, createPanel } from './panel.js';

const panel = createPanel();
let state = null;

// ---------- beside the player: save what plays now ----------
let song = null;      // the video the game plays now
let known = [];       // its jobs, also those from long ago
const { node: said, say, attempt } = createSay();
const save = el('button', { type: 'button', className: 'co-btn co-main co-save', textContent: 'Save song' });
const toQueue = el('button', { type: 'button', className: 'co-btn co-link', hidden: true });
toQueue.addEventListener('click', panel.open);
const row = createRow(attempt);
const rowList = el('ul', { className: 'co-list', hidden: true }, row.node);
const now = el('div', { className: 'co-now' }, el('div', { className: 'co-line' }, save, createFormat(), toQueue), rowList, said);
save.addEventListener('click', () => attempt(async () => {
  const { kind, quality } = format();
  save.disabled = true;
  try { known = (await post('jobs', { ids: [song.id], kind, quality })).jobs; } finally { renderNow(); }
}));

function renderNow() {
  if (!song || !state) return;
  const { kind, quality } = format();
  const job = [...state.jobs, ...known].find((one) => one.video_id === song.id && one.kind === kind && one.quality === quality && one.status !== 'cancelled');
  rowList.hidden = !job;
  if (job) row.update(job, state.hold);
  const waits = !!job && OPEN.includes(job.status), saved = job?.status === 'done' && !job.missing;
  save.disabled = waits || saved;
  save.textContent = saved ? 'Saved' : waits ? 'In the queue' : 'Save song';
  toQueue.hidden = !state.open;
  toQueue.textContent = state.hold ? `Queue on hold · ${state.open}` : `Queue · ${state.open}`;
}
async function readSong() {
  const asked = song;
  try {
    const { jobs } = await ask(`song?id=${encodeURIComponent(asked.id)}`);
    if (song === asked) { known = jobs; renderNow(); }
  } catch { /* the panel already says that the companion is gone */ }
}
document.addEventListener('bias:video', (event) => {
  song = event.detail;
  known = [];
  say('');
  event.target.after(now); // under the player, never over it
  renderNow();
  readSong();
});
onFormat(() => { say(''); renderNow(); });

// ---------- a finished cup ----------
let cupIds = [];
const cup = createBulk(() => cupIds, (n) => `these ${songs(n)}`);
document.addEventListener('bias:songs', (event) => {
  const ids = Array.isArray(event.detail?.ids) ? event.detail.ids : [];
  cupIds = [...new Set(ids.filter((id) => typeof id === 'string' && /^[\w-]{11}$/.test(id)))];
  cup.render(state);
  event.target.append(cup.node);
});

// ---------- the Collection of this side, in its dialog ----------
const side = document.body.dataset.side;
const collection = createBulk(() => collected(side), (n) => (n === 1 ? 'your song' : `your ${songs(n)}`));

// ---------- news from the companion ----------
let events = null;
function update(next) {
  const finished = state && (state.saved !== next.saved || state.unsaved !== next.unsaved);
  state = next;
  panel.update(state);
  renderNow();
  cup.render(state);
  collection.render(state);
  if (finished && song) readSong();
}
function listen() {
  events?.close();
  events = new EventSource('/_companion/events');
  events.addEventListener('message', (event) => update(JSON.parse(event.data)));
  events.addEventListener('progress', (event) => {
    const { jobs } = JSON.parse(event.data);
    state.jobs = state.jobs.map((job) => jobs.find((one) => one.id === job.id) ?? job);
    panel.progress(jobs);
    renderNow();
  });
  events.addEventListener('error', () => panel.lost());
}

function mount() {
  const main = document.querySelector('main');
  const footer = main.querySelector(':scope > footer');
  if (footer) footer.before(panel.node); else main.append(panel.node);
  document.querySelector('#binder .binder-head')?.after(collection.node);
  document.querySelector('#openBinder')?.addEventListener('click', () => collection.render(state));
  listen();
  // A browser allows six open connections to one address, so pages nobody looks at give theirs back.
  document.addEventListener('visibilitychange', () => { if (document.hidden) events.close(); else listen(); });
  addEventListener('pagehide', () => events.close());
  addEventListener('pageshow', (event) => { if (event.persisted) listen(); });
}
// The game draws its page from a module that runs after this one.
addEventListener('DOMContentLoaded', mount, { once: true });
