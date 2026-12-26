// The home page: four dials inside each other, one for each kind of music, one tick for each artist.
// The first ticks are in colour: as many as there are artists in your collection.
import * as passport from './src/passport.js';
import { shareCard } from './src/share-card.js';

const $ = (s) => document.querySelector(s), root = document.documentElement;
const bands = [...document.querySelectorAll('.band')];
const LABELS = Object.fromEntries(bands.map((band) => [band.dataset.side, band.querySelector('b').textContent]));
const counts = {}; // side -> how many artists, from data/landing.json
const el = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

const TICK = 14, POINTER = 8;                   // px: how long a tick is, and how far a pointer stands out of its ring
const TITLE = 6.3, WORD = 3.8;                  // em: "Bias Roulette", and "Roulette" when it stands on two lines
const NAMES = [2.75, 5.35, 3.15, 4.85];         // em: how wide the four names are, in the order of the page
const COUNT = 6;                                // em: "12,345 songs"

/**
 * Wide windows: the names stand side by side on the pointers' line. Each ring gets the room its name and its numbers need,
 * so nothing comes near the next pointer; what is left over is shared out.
 */
function sideways(W, short) {
  const first = W * (short ? 0.3 : 0.34 + 0.06 * clamp((W - 1024) / 416, 0, 1));
  const lead = short ? 32 : W < 1280 ? 36 : 44, clear = POINTER + (short ? 12 : W < 1280 ? 20 : 32), small = short ? 14 : W < 1920 ? 15 : W < 2400 ? 17 : 20;
  const need = (size) => NAMES.map((em) => lead + Math.max(em * size, COUNT * small) + clear), sum = (list) => list.reduce((a, b) => a + b, 0);
  let size = short ? 28 : clamp(W / 36, 28, 56);
  while (size > 17 && sum(need(size)) > W - first) size -= 0.5;
  const rest = Math.max(0, W - first - sum(need(size))) / 4, rooms = need(size).map((room) => room + rest);
  return { first, rooms, lead, size, small, widths: rooms.map((room) => room - lead - clear) };
}

function place() {
  // Not innerWidth: on a phone that is wider for a moment, while the places of the old window still stand out of the new one.
  const W = root.clientWidth, H = root.clientHeight, side = W > H * 1.05, short = side && H < 520;
  const top = parseFloat(getComputedStyle(root).getPropertyValue('--safe-top')) || 0;
  for (const [name, on] of Object.entries({ side, up: !side, short, tight: !side && H < 720 })) root.classList.toggle(name, on);
  const across = side && sideways(W, short), first = side ? across.first : Math.max(208, H * 0.27) + top;
  const rooms = side ? across.rooms : bands.map(() => (H - first) / 4), last = first + rooms[0] + rooms[1] + rooms[2];
  const centre = last + (side ? Math.max(H * 0.72, 380) : Math.max(W * 0.85, 330));
  const room = first - (short ? 24 : 64) - (short ? 24 : 32), title = room / TITLE;
  const set = {
    'home-w': `${room}px`, title: `${!side ? (W < 600 ? 40 : 56) : title >= 56 ? Math.min(title, 120) : Math.min(room / WORD, short ? 40 : 72)}px`,
    'band-size': `${side ? across.size : Math.min(W < 600 ? 40 : 56, rooms[0] * 0.3)}px`, lead: `${across.lead}px`, text: `${short ? 17 : W >= 1920 ? 28 : side || W >= 600 ? 20 : 17}px`, small: `${across.small || (W < 600 ? 15 : 17)}px`,
  };
  for (const [name, value] of Object.entries(set)) root.style.setProperty(`--${name}`, value);
  let rim = first;
  bands.forEach((band, k) => {
    const R = centre - rim, cx = side ? centre : W / 2, cy = side ? H / 2 : centre, r = R - TICK / 2, count = counts[band.dataset.side], round = 2 * Math.PI * r;
    rim += rooms[k];
    Object.assign(band.style, { left: `${cx - R}px`, top: `${cy - R}px`, width: `${2 * R}px`, height: `${2 * R}px` });
    band.style.setProperty('--room', side ? `${across.widths[k]}px` : '');
    const won = Math.min(count || 0, read(`${band.dataset.storage}.collection.v1`)?.a?.length || 0), step = round / count;
    const [all, mine] = band.querySelectorAll('circle');
    all.style.display = count ? '' : 'none';
    mine.style.display = won ? '' : 'none';
    if (!count) return;
    band.style.setProperty('--turn', `${(side ? -1 : 1) * 360 / count * Math.max(2, Math.round(70 / step))}deg`); // whole ticks: one of them stands at the pointer again
    for (const [circle, width] of [[all, 1.5], [mine, 3]]) {
      for (const [name, value] of Object.entries({ cx: R, cy: R, r, 'stroke-width': TICK, transform: `rotate(${side ? 180 : -90} ${R} ${R})` })) circle.setAttribute(name, value);
      circle.setAttribute('stroke-dashoffset', width / 2);
      circle.setAttribute('stroke-dasharray', circle === all ? `${width} ${step - width}` : `${`${width} ${step - width} `.repeat(won)}0 ${round}`);
    }
  });
  // A long title stands closer. Half of "Demon Slayer: Kimetsu" says less than the song alone, so such a name is left out.
  const over = (node) => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 2;
  const lines = [...document.querySelectorAll('.song, .by')];
  for (const line of lines) line.classList.remove('long', 'sr-only');
  const long = lines.filter(over);
  for (const line of long) line.classList.add(line.classList.contains('by') ? 'sr-only' : 'long');
}

/** Under each name: what you got there last, or how much there is. */
function resume() {
  for (const band of bands) {
    const last = read(`${band.dataset.storage}.last`), played = typeof last?.song === 'string' && typeof last.artist === 'string';
    const [one = '', two = ''] = played ? [last.song, last.artist] : JSON.parse(band.dataset.stats ?? '[]');
    const first = el('span', played ? 'song' : 'count', one);
    if (played) first.prepend(el('span', 'when', 'Last time: '));
    band.querySelector('small').replaceChildren(first, el('span', 'comma', two && ', '), el('span', played ? 'by' : 'count', two));
  }
  place();
}

async function loadCounts() {
  try {
    const response = await fetch(new URL('data/landing.json', import.meta.url));
    const manifest = response.ok ? await response.json() : null;
    for (const band of bands) {
      const stats = manifest?.[band.dataset.side]?.stats;
      if (!Array.isArray(stats) || !stats.length) continue;
      counts[band.dataset.side] = Number.parseInt(stats[0].replaceAll(',', ''), 10) || 0;
      band.dataset.stats = JSON.stringify(stats);
    }
  } catch { /* The names alone are enough. */ }
  resume();
}

$('#surprise').addEventListener('click', () => location.assign(`${bands[Math.floor(Math.random() * bands.length)].dataset.side}/#surprise`));

// ---------- into a side: its ring becomes the dial of the next page, and with Back the dial becomes the ring (look.css) ----------
const ringOf = (url) => url && bands.find((band) => new URL(band.href).pathname === new URL(url).pathname);
addEventListener('pageswap', ({ activation, viewTransition }) => {
  const band = viewTransition && ringOf(activation?.entry?.url);
  if (band) band.style.viewTransitionName = 'ring';
});
addEventListener('pagereveal', ({ viewTransition }) => {
  for (const band of bands) band.style.viewTransitionName = '';
  const band = viewTransition && ringOf(globalThis.navigation?.activation?.from?.url);
  if (!band) return;
  band.style.viewTransitionName = 'ring';
  viewTransition.finished.finally(() => { band.style.viewTransitionName = ''; });
});

// ---------- the two sheets ----------
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target.closest('[data-close]')) dialog.close(); });
}
// The browser may keep this page as it is and bring it back with Back: without what was open over it.
addEventListener('pagehide', () => { for (const open of document.querySelectorAll('dialog[open]')) open.close(); });
$('#help').addEventListener('click', () => $('#guide').showModal());
$('#passportBar').addEventListener('click', async () => {
  const { totalOwned, totalCards } = passport.summary(), list = $('#setsList');
  $('#sheetNumbers').textContent = `${totalOwned.toLocaleString('en')} ${totalCards ? `of ${totalCards.toLocaleString('en')} ` : ''}cards in your collection.`;
  $('#passportShare').hidden = !totalOwned;
  $('#passportSheet').showModal();
  const sets = passport.setProgress(await passport.loadSets());
  list.replaceChildren(...sets.map((set) => {
    const row = el('li', set.complete ? 'complete' : '');
    const missing = [...new Set(set.items.filter((item) => !item.owned).map((item) => LABELS[item.side]))].join(', ');
    row.append(el('b', '', set.name), el('span', 'set-count', set.complete ? 'Complete' : `${set.ownedCount} of ${set.totalCount}`), el('span', 'set-text', set.complete || !missing ? set.blurb : `${set.blurb} Missing: ${missing}.`));
    return row;
  }));
  if (!sets.length) list.replaceChildren(el('li', '', 'The sets did not load. Check the connection, then open this again.'));
});
$('#passportShare').addEventListener('click', async ({ currentTarget: button }) => {
  button.disabled = true;
  try { await shareCard(passport.summary()); } finally { button.disabled = false; }
});

addEventListener('resize', place);
addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return;
  for (const band of bands) band.style.viewTransitionName = ''; // where a browser has pageswap and no pagereveal
  resume();
});
document.fonts?.ready.then(place); // the width of a singer's name decides whether it is shown
resume();
loadCounts();
