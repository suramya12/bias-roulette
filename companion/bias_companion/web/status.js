// The companion's one control in the page header: what the queue does now, and the way to it from
// every screen. It shares the row with the game's own buttons, so it says as much as there is room for.
import { el, OPEN } from './parts.js';

const SEEN = 'bias-roulette.companion.seen'; // the finished batch the user has looked at
const icon = (path) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true">${path}</svg>`;
const ICONS = {
  save: icon('<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>'),
  hold: icon('<path d="M9 5v14m6-14v14" stroke-width="2.6"/>'),
  alert: icon('<path d="M12 4 2.8 20h18.4zM12 10v4.5m0 2.7v.1"/>'),
};
// From roomy to tight: which words, and how far the game's own buttons move together for them (companion.css).
// While nothing is being saved, the control shows its icon rather than take their names away.
const FITS = [['full', 0], ['full', 1], ['full', 2], ['short', 1], ['short', 2], ['short', 3], ['none', 3]];
const IDLE = [['full', 0], ['full', 1], ['none', 0], ['none', 1], ['none', 2], ['none', 3]];

/** What the header says: { look, full, short, share }. `share` is how much of the batch is saved, 0 to 1. */
/** `lost`: why there is no news, in two words. */
export function describe(state, { lost = '', seen = null } = {}) {
  if (lost) return { look: 'alert', full: lost, short: lost };
  const { batch, open, hold, jobs } = state;
  const ended = batch.saved + batch.failed;
  if (open) {
    const running = jobs.filter((job) => job.status === 'running');
    const share = (ended + running.reduce((sum, job) => sum + (job.total ? Math.min(job.downloaded / job.total, 1) : 0), 0)) / (ended + open);
    const works = jobs.some((job) => job.status === 'running' || job.status === 'queued');
    if (hold && hold.code !== 'paused') return { look: 'hold', full: `On hold · ${open.toLocaleString()} left`, short: 'On hold', share };
    if (hold || !works) return { look: 'hold', full: `Paused · ${open.toLocaleString()} left`, short: 'Paused', share };
    const place = `${(ended + 1).toLocaleString()} of ${(ended + open).toLocaleString()}`;
    return { look: 'busy', full: ended + open === 1 ? 'Saving 1 song' : `Saving ${place}`, short: place, share };
  }
  if (ended && String(batch.since) !== seen) {
    const text = batch.failed ? `${batch.failed.toLocaleString()} not saved` : `${batch.saved.toLocaleString()} saved`;
    return { look: batch.failed ? 'alert' : 'saved', full: text, short: text };
  }
  return { look: 'idle', full: 'Saved songs', short: '' };
}

/** Is there a name in the header that runs to a second line? A squeezed button breaks its words without getting any bigger. */
function broken(header) {
  const line = document.createRange(), texts = document.createTreeWalker(header, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode;
    if (!text.data.trim() || text.parentElement.closest('details > :not(summary)')) continue; // the open list of music is not in the row
    line.selectNodeContents(text);
    const boxes = line.getClientRects(); // none when it is hidden
    if (boxes.length > 1 && boxes[boxes.length - 1].top > boxes[0].top + boxes[0].height / 2) return true;
  }
  return false;
}

export function createStatus(onOpen) {
  const picture = el('span', { className: 'co-picture' }), words = el('span', { className: 'co-words' });
  const node = el('button', { type: 'button', className: 'co-status', id: 'openSaved' }, picture, words);
  node.setAttribute('aria-haspopup', 'dialog');
  node.addEventListener('click', onOpen);
  const spoken = el('p', { className: 'co-spoken', role: 'status' }); // screen readers hear of a stop and of the end, not of every song
  let header = null, now = null, form = 'full', measured = '', news = null;
  let seen = null;
  try { seen = localStorage.getItem(SEEN); } catch { /* storage is blocked: the result stays in the header */ }

  function write() {
    words.textContent = now[form] ?? '';
    words.hidden = !words.textContent;
  }
  /** Is the control beside the other buttons, with everything inside the header, inside its group and on one line, and the header no higher than without it? */
  function fits(height) {
    if (header.offsetHeight > height || broken(header)) return false;
    const room = header.getBoundingClientRect(), mine = node.getBoundingClientRect();
    const { paddingLeft, paddingRight } = getComputedStyle(header), zoom = room.width / header.offsetWidth;
    const left = room.left + parseFloat(paddingLeft) * zoom, right = room.right - parseFloat(paddingRight) * zoom;
    return [...header.children].every((one) => {
      const box = one.getBoundingClientRect();
      if (!box.width) return true;
      if (box.left < left - 1 || box.right > right + 1) return false;
      // A group can get narrower than its buttons: the last one then lies under what comes next.
      for (const button of one.querySelectorAll('button')) {
        const inner = button.getBoundingClientRect();
        if (inner.width && (inner.left < box.left - 1 || inner.right > box.right + 1)) return false;
      }
      return one === node || box.right + 4 <= mine.left || mine.right + 4 <= box.left || box.bottom <= mine.top || mine.bottom <= box.top;
    });
  }
  function fit() {
    if (!header || !now) return;
    header.dataset.coRoom = '';
    node.style.position = 'absolute'; // out of the row, but not hidden: that could take the keyboard focus away
    const height = header.offsetHeight;
    node.style.position = '';
    for (const [words, room] of now.look === 'idle' ? IDLE : FITS) {
      form = words;
      header.dataset.coRoom = '012'.slice(0, room);
      write();
      if (fits(height)) return;
    }
  }

  return {
    spoken,
    mount(place) {
      header = place;
      header.classList.add('co-top');
      const before = header.querySelector('#settingsOpen, #help');
      if (before) before.before(node); else header.append(node);
      // The game's buttons change width too: the card count grows, the font arrives, the window turns.
      let asked = 0;
      const again = () => { cancelAnimationFrame(asked); asked = requestAnimationFrame(fit); };
      const watch = new ResizeObserver(again);
      addEventListener('resize', again); // the header is as wide as its buttons: it does not grow with the window
      for (const one of [header, ...header.children]) if (one !== node) watch.observe(one);
      fit();
    },
    /** The user looks at the list now: the result of the last batch need not stay in the header. */
    look(state) {
      if (!state?.batch.since || state.open) return;
      seen = String(state.batch.since);
      try { localStorage.setItem(SEEN, seen); } catch { /* see above */ }
    },
    update(state, lost) {
      if (!state && !lost) return;
      now = describe(state, { lost, seen });
      const name = now.look === 'idle' ? now.full : `${now.full}. Open saved songs`;
      if (node.getAttribute('aria-label') !== name) node.setAttribute('aria-label', name);
      if (node.title !== now.full) node.title = now.full;
      if (node.dataset.look !== now.look) {
        node.dataset.look = now.look;
        picture.innerHTML = ICONS[now.look] ?? ICONS.save;
      }
      node.style.setProperty('--co-share', `${(100 * (now.share ?? 0)).toFixed(1)}%`);
      // Digits are all as wide as each other, so the room is measured again only when the number of letters changes.
      const size = [now.look, now.full.length, now.short.length].join();
      if (size !== measured) { measured = size; fit(); } else write();
      const text = now.look === 'idle' || now.look === 'busy' ? '' : now.full;
      if (news !== null && news !== text) spoken.textContent = text && `Saved songs: ${text}`;
      news = text;
    },
  };
}
