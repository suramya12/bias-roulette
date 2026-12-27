// Added to the game's pages by the local companion only. The public site never loads this file.
// The game says what plays with a "bias:video" event on the player's element. This file also listens
// for "bias:songs", with { ids } of the songs of a finished cup, on the cup's result: until the game
// sends that event no cup button appears. Everything else is here.
import { News, ask, createBulk, createFormat, createRow, createSay, el, format, keepFocus, onFormat, OPEN, post, rest, rests, songs } from './parts.js';
import { collected, createPanel } from './panel.js';
import { createStatus, describe } from './status.js';

const status = createStatus(() => panel.open());
const panel = createPanel((now) => { status.look(now); status.update(now); });
let state = null;
const queueLink = (textContent = 'Show the queue') => {
  const node = el('button', { type: 'button', className: 'co-btn co-link', textContent });
  node.setAttribute('aria-haspopup', 'dialog');
  node.addEventListener('click', panel.open);
  return node;
};

// ---------- under each player: save what it plays ----------
const bars = new WeakMap(); // player's element -> its bar, so that every player keeps its own
const shown = new Set();
function createBar() {
  let song = null;      // the video the game plays here now
  let known = [];       // its jobs, also those from long ago
  const { node: said, say, attempt } = createSay();
  const save = el('button', { type: 'button', className: 'co-btn co-main co-save', textContent: 'Save song' });
  const toQueue = queueLink('');
  toQueue.hidden = true;
  const row = createRow(attempt);
  const rowList = el('ul', { className: 'co-list', hidden: true }, row.node);
  const node = el('div', { className: 'co-now' }, el('div', { className: 'co-line' }, save, createFormat(), toQueue), rowList, said);
  save.addEventListener('click', () => rests(save) || attempt(async () => {
    const { kind, quality } = format();
    rest(save, true);
    try { known = (await post('jobs', { ids: [song.id], kind, quality })).jobs; } finally { render(); }
  }));
  const draw = () => {
    const { kind, quality } = format();
    const job = [...state.jobs, ...known].find((one) => one.video_id === song.id && one.kind === kind && one.quality === quality && one.status !== 'cancelled');
    rowList.hidden = !job;
    if (job) row.update(job, state.hold);
    const waits = !!job && OPEN.includes(job.status), saved = job?.status === 'done' && !job.missing;
    rest(save, waits || saved);
    save.textContent = saved ? 'Saved' : waits ? 'In the queue' : 'Save song';
    toQueue.hidden = state.open < 2; // one song: its own row says it
    if (state.open) toQueue.textContent = describe(state).full;
  };
  const render = () => { if (state) keepFocus(node, draw, () => [save]); };
  async function read() {
    const asked = song;
    try {
      const { jobs } = await ask(`song?id=${encodeURIComponent(asked.id)}`);
      if (song === asked) { known = jobs; render(); }
    } catch { /* the header already says that the companion is gone */ }
  }
  onFormat(() => { say(''); render(); });
  return { node, render, read, play(next) { song = next; known = []; say(''); render(); read(); } };
}
document.addEventListener('bias:video', (event) => {
  const host = event.target;
  if (!bars.has(host)) bars.set(host, createBar());
  const bar = bars.get(host);
  shown.add(bar);
  host.after(bar.node); // under the player, never over it
  bar.host = host;
  align();
  bar.play(event.detail);
});
/** On a phone the player goes from edge to edge, the words under it do not. */
const align = () => eachBar(({ host, node }) => node.classList.toggle('co-edge', host.getBoundingClientRect().left < 8));
addEventListener('resize', () => requestAnimationFrame(align));
function eachBar(work) {
  for (const bar of shown) if (bar.node.isConnected) work(bar); else shown.delete(bar);
}

// ---------- a finished cup ----------
let cupIds = [];
const cup = createBulk(() => cupIds, (n) => `these ${songs(n)}`, queueLink());
document.addEventListener('bias:songs', (event) => {
  const ids = Array.isArray(event.detail?.ids) ? event.detail.ids : [];
  cupIds = [...new Set(ids.filter((id) => typeof id === 'string' && /^[\w-]{11}$/.test(id)))];
  cup.reset();
  cup.render(state);
  event.target.append(cup.node);
});

// ---------- the Collection of this side ----------
const side = document.body.dataset.side;
const collection = createBulk(() => collected(side), (n) => (n === 1 ? 'your song' : `your ${songs(n)}`), queueLink());

// ---------- news from the companion ----------
let events = null;
function update(next) {
  const finished = state && (state.saved !== next.saved || state.unsaved !== next.unsaved);
  state = next;
  status.update(state);
  panel.update(state);
  cup.render(state);
  collection.render(state);
  eachBar((bar) => { bar.render(); if (finished) bar.read(); });
}
function listen() {
  events?.close();
  events = new News();
  events.addEventListener('message', (event) => update(JSON.parse(event.data)));
  events.addEventListener('progress', (event) => {
    const { jobs } = JSON.parse(event.data);
    state.jobs = state.jobs.map((job) => jobs.find((one) => one.id === job.id) ?? job);
    status.update(state);
    panel.progress(jobs);
    eachBar((bar) => bar.render());
  });
  events.addEventListener('error', ({ refused }) => { status.update(state, refused ? 'No access' : 'Not running'); panel.lost(refused); });
}

function mount() {
  document.body.append(status.spoken);
  status.mount(document.querySelector(HEADER));
  panel.mount();
  document.querySelector('.col-tools')?.after(collection.node); // goes with the list when one card is open
  document.querySelector('#tab-collection')?.addEventListener('click', () => { collection.reset(); collection.render(state); });
  listen();
  // A browser allows six open connections to one address, so pages nobody looks at give theirs back.
  document.addEventListener('visibilitychange', () => { if (document.hidden) events.close(); else listen(); });
  addEventListener('pagehide', () => events.close());
  addEventListener('pageshow', (event) => { if (event.persisted) listen(); });
}
// The game draws its page from a module that runs after this one, and that waits for its font first.
const HEADER = '.top, body > header';
function whenDrawn() {
  if (document.querySelector(HEADER)) { mount(); return; }
  const watch = new MutationObserver(() => {
    if (!document.querySelector(HEADER)) return;
    watch.disconnect();
    mount();
  });
  watch.observe(document.body, { childList: true, subtree: true });
}
addEventListener('DOMContentLoaded', whenDrawn, { once: true });
