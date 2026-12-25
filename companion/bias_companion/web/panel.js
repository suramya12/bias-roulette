// "Saved songs", at the end of every page: the queue, the history, the whole Collection, and the
// player's progress from the public site.
import { ask, createBulk, createList, createSay, el, OPEN, post, size, songs } from './parts.js';

const PASSPORT = 'bias-roulette.passport.v1';
const JUST_ADDED = 'bias-roulette.companion.added';
const PAGE = 30, FIRST = 10; // rows shown at first, in the queue and in the history
const TERMS = "YouTube's terms do not allow downloads unless the video's licence or its owner does. You are responsible for what you save.";

/** The ids of the songs collected on one side, or on all of them. The game keeps them in its Passport. */
export function collected(side) {
  try {
    const ids = JSON.parse(localStorage.getItem(PASSPORT))?.ids ?? {};
    const lists = side ? [ids[side]] : Object.values(ids);
    return [...new Set(lists.filter(Array.isArray).flat().filter((id) => /^[\w-]{11}$/.test(id)))];
  } catch { return []; }
}

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const button = (textContent, onClick, className = 'co-btn') => {
  const node = el('button', { type: 'button', className, textContent });
  node.addEventListener('click', onClick);
  return node;
};

export function createPanel() {
  const { node: said, say, attempt } = createSay();
  const act = (path) => () => attempt(() => post(path));
  const count = el('small');

  // ---------- hold and missing programs ----------
  const holdText = el('p');
  const hold = el('div', { className: 'co-notice', role: 'status', hidden: true }, holdText, button('Continue', act('queue/continue'), 'co-btn co-main'));
  const problems = el('ul', { className: 'co-problems' });

  // ---------- the queue ----------
  const queue = createList(attempt, { order: true });
  const queueTitle = el('h2');
  const pauseAll = button('Pause all', act('queue/pause'));
  const more = el('p', { className: 'co-note' });
  const moreQueue = button('Show more', () => { page += PAGE; renderQueue(); });
  let page = PAGE; // drawing hundreds of rows at once would make the wheel stutter
  function renderQueue() {
    const open = state.jobs.filter((job) => OPEN.includes(job.status));
    queue.update(open.slice(0, page), state.hold);
    moreQueue.hidden = open.length <= page;
    const rest = state.open - Math.min(open.length, page);
    more.hidden = !rest;
    more.textContent = `and ${rest.toLocaleString()} more`;
  }
  const cancelAll = button('Cancel all', () => {
    // A long queue is work to build again, so it takes two clicks.
    if (cancelAll.dataset.sure || state.open < 3) { calm(); act('queue/cancel')(); return; }
    cancelAll.dataset.sure = '1';
    cancelAll.textContent = `Really cancel ${songs(state.open)}?`;
    calmTimer = setTimeout(calm, 5000);
  });
  let calmTimer = 0;
  const calm = () => { clearTimeout(calmTimer); delete cancelAll.dataset.sure; cancelAll.textContent = 'Cancel all'; };
  const queueBox = el('section', { hidden: true }, el('div', { className: 'co-head' }, queueTitle, pauseAll, cancelAll), queue.node, more, moreQueue);

  // ---------- the history ----------
  const history = createList(attempt);
  const search = el('input', { type: 'search', placeholder: 'Search saved songs', 'aria-label': 'Search saved songs', autocomplete: 'off', spellcheck: false });
  const groups = ['saved', 'unsaved'].map((group) => {
    const node = button('', () => { shown.group = group; shown.jobs = []; load(); });
    node.dataset.group = group;
    return node;
  });
  const retryAll = button('Retry all', act('queue/retry'));
  const nothing = el('p', { className: 'co-note' });
  const moreHistory = button('Show more', () => load(shown.jobs.length, 50));
  const historyBox = el('section', {}, el('div', { className: 'co-head' }, el('h2', { textContent: 'History' }), ...groups, retryAll),
    search, history.node, nothing, moreHistory);
  const shown = { group: 'saved', jobs: [], more: false };
  let turn = 0;
  async function load(skip = 0, limit = FIRST) {
    const mine = ++turn;
    const query = new URLSearchParams({ group: shown.group, search: search.value, skip, limit });
    try {
      const found = await ask(`history?${query}`);
      if (mine !== turn) return;
      shown.jobs = skip ? [...shown.jobs, ...found.jobs] : found.jobs;
      shown.more = found.more;
    } catch (error) { say(error.message); return; }
    renderHistory();
  }
  function renderHistory() {
    history.update(shown.jobs);
    moreHistory.hidden = !shown.more;
    // Nothing to search or choose from before the first song.
    const empty = !state.saved && !state.unsaved;
    for (const node of [search, ...groups]) node.hidden = empty;
    for (const node of groups) node.setAttribute('aria-pressed', String(node.dataset.group === shown.group));
    retryAll.hidden = shown.group !== 'unsaved' || !state.failed;
    nothing.hidden = shown.jobs.length > 0;
    nothing.textContent = search.value.trim() ? `No song matches “${search.value.trim()}”.`
      : shown.group === 'saved' ? 'Nothing saved yet. Play a song, then use Save song under the player.' : 'Nothing went wrong so far.';
  }
  let typing = 0;
  search.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(load, 150); });

  // ---------- the Collection, on all sides ----------
  const all = createBulk(() => collected(), (n) => `all ${songs(n)}`);
  const allBox = el('section', {}, el('h2', { textContent: 'Your Collection' }), el('p', { className: 'co-note', textContent: 'Every song card you have, from all four genres.' }), all.node);

  // ---------- progress from the public site ----------
  const file = el('input', { type: 'file', accept: '.json,application/json', className: 'co-file', id: 'coProgress' });
  file.addEventListener('change', () => attempt(async () => {
    const [picked] = file.files;
    file.value = '';
    if (!picked) return;
    if (picked.size > 5e6) throw new Error('That file is too large to be a copy of your progress.');
    const progress = await import('/src/progress.js');
    const before = collected().length;
    const result = progress.importAll(await picked.text());
    if (!result.ok) throw new Error(result.reason); // the game knows why: another file, a newer version, no space
    const more = collected().length - before;
    try { sessionStorage.setItem(JUST_ADDED, more > 0 ? `Your progress was added, with ${songs(more)} new here.` : 'Your progress was added. No new songs in it.'); } catch { /* no message then */ }
    location.reload(); // the game reads its progress when it starts
  }));
  const progressBox = el('section', { hidden: true }, el('h2', { textContent: 'Progress from the public site' }),
    el('p', { className: 'co-note', textContent: 'Your cards there and here are separate. Export your progress there, then add the file here. Nothing you have here is lost.' }),
    el('div', { className: 'co-line' }, file, el('label', { className: 'co-btn', htmlFor: 'coProgress', textContent: 'Add a progress file' })));

  // ---------- where it all goes ----------
  const place = el('p', { className: 'co-note' });
  const placeBox = el('section', {}, el('h2', { textContent: 'Folder' }), place, button('Open folder', act('library/show')), el('p', { className: 'co-note', textContent: TERMS }));

  const node = el('details', { className: 'co-panel', id: 'saved' }, el('summary', {}, 'Saved songs ', count),
    el('div', { className: 'co-body' }, hold, problems, said, queueBox, historyBox, allBox, progressBox, placeBox));
  let state = { open: 0, failed: 0 };
  let finished = '';
  node.addEventListener('toggle', () => { if (node.open) load(); });
  try {
    const added = sessionStorage.getItem(JUST_ADDED);
    if (added) { sessionStorage.removeItem(JUST_ADDED); node.open = true; say(added, true); requestAnimationFrame(() => node.scrollIntoView({ block: 'start' })); }
  } catch { /* no message then */ }

  return {
    node,
    open() { node.open = true; node.scrollIntoView({ block: 'start' }); node.querySelector('summary').focus({ preventScroll: true }); },
    lost() { count.textContent = 'The companion is not running'; },
    progress(jobs) { queue.progress(jobs, state.hold); },
    update(next) {
      state = next;
      count.textContent = [next.hold && next.open ? 'on hold' : '', next.open ? `${next.open} in the queue` : '', `${next.saved} saved`].filter(Boolean).join(' · ');
      hold.hidden = !next.hold || !next.open;
      // "In about an hour" needs a start, also after the companion was closed and opened again.
      holdText.textContent = [next.hold?.message, next.hold?.since && `On hold since ${clock.format(next.hold.since * 1000)}.`].filter(Boolean).join(' ');
      pauseAll.hidden = !!next.hold;
      if (!next.open) calm();
      queueBox.hidden = !next.open;
      queueTitle.textContent = `Queue · ${songs(next.open)}`;
      if (!next.open) page = PAGE;
      renderQueue();
      groups[0].textContent = `Saved ${next.saved}`;
      groups[1].textContent = `Not saved ${next.unsaved}`;
      problems.replaceChildren(...next.tools.problems.map((problem) => el('li', {}, problem.text + ' ', el('code', { textContent: problem.fix }))));
      all.render(next);
      allBox.hidden = all.node.hidden;
      progressBox.hidden = !next.progress; // only when the public site has a way to export it
      place.textContent = `${next.library} · ${size(next.free)} free`;
      const last = next.jobs.find((job) => !OPEN.includes(job.status));
      const mark = [next.saved, next.unsaved, last?.id, last?.finished_at].join();
      if (mark !== finished) { finished = mark; if (node.open) load(0, Math.max(FIRST, shown.jobs.length)); }
    },
  };
}
