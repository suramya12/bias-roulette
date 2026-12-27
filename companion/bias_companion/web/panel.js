// "Saved songs", a sheet over the page that the control in the header opens: the queue, the history,
// the whole Collection, the player's progress from the public site, and the folder.
import { ask, createBulk, createList, createSay, el, keepFocus, OPEN, post, size, songs } from './parts.js';

const PASSPORT = 'bias-roulette.passport.v1';
const JUST_ADDED = 'bias-roulette.companion.added';
const PAGE = 30, FIRST = 10; // rows shown at first, in the queue and in the history
const GONE = 'The companion does not answer. It was stopped, or it was started again after this page was opened. Start it if it is not running, then open the link that it prints.';
const NO_ACCESS = 'This page has no access to the companion. Open the link that the companion printed in its window. The link is new each time the companion starts.';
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
const title = (textContent) => el('h3', { textContent });
const note = (textContent = '') => el('p', { className: 'co-note', textContent });

/** `onLook` is called when the user opens the sheet, and at every change while it is open. */
export function createPanel(onLook) {
  const { node: said, say, attempt } = createSay();
  const act = (path) => () => attempt(() => post(path));
  let state = null;

  // ---------- what needs the user: no companion, a hold, a missing program ----------
  const gone = el('div', { className: 'co-notice', role: 'status', hidden: true }, el('p'));
  const holdText = el('p');
  const goOn = button('Continue', act('queue/continue'), 'co-btn co-main');
  const hold = el('div', { className: 'co-notice', role: 'status', hidden: true }, holdText, goOn);
  const problems = el('ul', { className: 'co-problems' });

  // ---------- the queue ----------
  const queue = createList(attempt, { order: true });
  const queueTitle = title();
  const pauseAll = button('Pause all', act('queue/pause'));
  const more = note();
  const moreQueue = button('Show more', () => {
    const from = page;
    page += PAGE;
    stay(renderQueue, () => queue.button(from));
  });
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
    const node = button('', () => { shown.group = group; shown.jobs = []; load(); }, 'co-btn choice-btn');
    node.dataset.group = group;
    return node;
  });
  const retryAll = button('Retry all', act('queue/retry'));
  const nothing = note();
  const moreHistory = button('Show more', () => load(shown.jobs.length, 50));
  const historyBox = el('section', { hidden: true }, el('div', { className: 'co-head' }, title('Saved so far'), ...groups, retryAll),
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
    stay(renderHistory, () => history.button(skip));
  }
  function renderHistory() {
    history.update(shown.jobs);
    moreHistory.hidden = !shown.more;
    for (const node of groups) node.setAttribute('aria-pressed', String(node.dataset.group === shown.group));
    retryAll.hidden = shown.group !== 'unsaved' || !state.failed;
    nothing.hidden = shown.jobs.length > 0;
    nothing.textContent = search.value.trim() ? `No song matches “${search.value.trim()}”.`
      : shown.group === 'saved' ? 'Nothing saved yet. Play a song, then use Save song under the player.' : 'Nothing went wrong so far.';
  }
  let typing = 0;
  search.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => load(), 150); });

  // ---------- the Collection, on all sides ----------
  const all = createBulk(() => collected(), (n) => `all ${songs(n)}`);
  const allBox = el('section', { hidden: true }, title('Your Collection'), note('Every song you won, on all four sides.'), all.node);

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
  const progressBox = el('section', { hidden: true }, title('Progress from the public site'),
    note('What you won there is kept there. Save it to a file in its Settings, then add the file here. Nothing you have here is lost.'),
    el('div', { className: 'co-line' }, file, el('label', { className: 'co-btn', htmlFor: 'coProgress', textContent: 'Add a progress file' })));

  // ---------- where it all goes ----------
  const place = note();
  const placeBox = el('section', { hidden: true }, title('Folder'), place, button('Open folder', act('library/show')), note(TERMS));

  // ---------- the sheet ----------
  const close = button('Close', () => node.close());
  const node = el('dialog', { className: 'sheet co-panel', id: 'saved', 'aria-labelledby': 'savedTitle' },
    el('div', { className: 'sheet-head co-title' }, el('h2', { id: 'savedTitle', textContent: 'Saved songs' }), close),
    el('div', { className: 'co-body' }, gone, hold, problems, said, queueBox, historyBox, allBox, progressBox, placeBox));
  node.addEventListener('click', (event) => { if (event.target === node) node.close(); }); // beside the sheet
  node.addEventListener('close', () => { calm(); say(''); });
  function open() {
    if (node.open) return;
    node.showModal(); // a video that is covered pauses, and goes on afterwards: the game sees to both
    node.scrollTop = 0;
    if (state) { load(); onLook(state); }
  }

  /** What took the place of a button that left when it was pressed. */
  const instead = new Map([[pauseAll, goOn], [goOn, pauseAll], [cancelAll, groups[1]], [retryAll, pauseAll]]);
  /** Change the lists and keep the keyboard's place. `added` gives the first button that "Show more" brought. */
  const stay = (work, added) => keepFocus(node, work, (had) => [
    had === moreQueue || had === moreHistory ? added?.() : instead.get(had), ...groups, close]);

  function render() {
    const { hold: held, open } = state;
    gone.hidden = true;
    historyBox.hidden = placeBox.hidden = false; // they need the companion's answer
    hold.hidden = !held || !open;
    // "In about an hour" needs a start, also after the companion was closed and opened again.
    holdText.textContent = [held?.message, held?.since && `On hold since ${clock.format(held.since * 1000)}.`].filter(Boolean).join(' ');
    pauseAll.hidden = !!held;
    if (!open) { calm(); page = PAGE; }
    queueBox.hidden = !open;
    queueTitle.textContent = `Queue · ${songs(open)}`;
    renderQueue();
    groups[0].textContent = `Saved ${state.saved.toLocaleString()}`;
    groups[1].textContent = `Not saved ${state.unsaved.toLocaleString()}`;
    // Nothing to search or choose from before the first song. This does not wait for the history: Cancel all gives its focus to a group.
    for (const node of [search, ...groups]) node.hidden = !state.saved && !state.unsaved;
    problems.replaceChildren(...state.tools.problems.map((problem) => el('li', {}, problem.text + ' ', el('code', { textContent: problem.fix }))));
    all.render(state);
    allBox.hidden = all.node.hidden;
    progressBox.hidden = !state.progress; // only when the public site has a way to export it
    place.textContent = `${state.library} · ${size(state.free)} free`;
  }

  let finished = '';
  return {
    open,
    mount() {
      document.body.append(node);
      try {
        const added = sessionStorage.getItem(JUST_ADDED);
        if (added) { sessionStorage.removeItem(JUST_ADDED); open(); say(added, true); }
      } catch { /* no message then */ }
    },
    lost(refused) { gone.firstChild.textContent = refused ? NO_ACCESS : GONE; gone.hidden = false; },
    progress(jobs) { queue.progress(jobs, state.hold); },
    update(next) {
      const first = !state;
      state = next;
      stay(render);
      const last = next.jobs.find((job) => !OPEN.includes(job.status));
      const mark = [next.saved, next.unsaved, last?.id, last?.finished_at].join();
      if (node.open && (first || mark !== finished)) load(0, Math.max(FIRST, shown.jobs.length));
      finished = mark;
      if (node.open) onLook(next);
    },
  };
}
