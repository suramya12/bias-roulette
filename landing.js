// The home page: four dials inside each other, one for each kind of music, one tick for each artist.
// The first ticks are in colour: as many as there are artists in your collection.
import * as passport from './src/passport.js';
import { shareCard } from './src/share-card.js';

const $ = (s) => document.querySelector(s), root = document.documentElement;
const bands = [...document.querySelectorAll('.band')];
const LABELS = Object.fromEntries(bands.map((band) => [band.dataset.side, band.querySelector('b').textContent]));
const counts = { kpop: 170, pop: 164, anime: 285, bollywood: 100 }; // until data/landing.json is here
const el = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

/** Each ring shows the same width of the page, so all four names stand on one line. */
function place() {
  const W = innerWidth, H = innerHeight, side = W > H * 1.05, short = side && H < 520;
  const top = parseFloat(getComputedStyle(root).getPropertyValue('--safe-top')) || 0;
  root.classList.toggle('side', side); root.classList.toggle('up', !side);
  root.classList.toggle('short', short); root.classList.toggle('tight', !side && H < 720);
  const first = side ? W * (short ? 0.38 : 0.4) : Math.max(208, H * 0.27) + top, gap = ((side ? W : H) - first) / 4;
  const centre = first + gap * 3 + (side ? Math.max(H * 0.72, 380) : Math.max(W * 0.85, 330)), tick = 14;
  root.style.setProperty('--home-w', `${first - (short ? 40 : 104)}px`);
  root.style.setProperty('--band-size', `${Math.min(40, side ? (gap - (short ? 46 : 60)) / 5.3 : gap * 0.3)}px`);
  root.style.setProperty('--band-w', `${gap - (short ? 40 : 60)}px`);
  bands.forEach((band, k) => {
    const R = centre - (first + gap * k), cx = side ? centre : W / 2, cy = side ? H / 2 : centre, r = R - tick / 2, step = 2 * Math.PI * r / counts[band.dataset.side];
    Object.assign(band.style, { left: `${cx - R}px`, top: `${cy - R}px`, width: `${2 * R}px`, height: `${2 * R}px` });
    const won = Math.min(counts[band.dataset.side], read(`${band.dataset.storage}.collection.v1`)?.a?.length || 0);
    const [all, mine] = band.querySelectorAll('circle');
    for (const [circle, width] of [[all, 1.5], [mine, 3]]) {
      for (const [name, value] of Object.entries({ cx: R, cy: R, r, 'stroke-width': tick, transform: `rotate(${side ? 180 : -90} ${R} ${R})` })) circle.setAttribute(name, value);
      circle.setAttribute('stroke-dashoffset', width / 2);
      circle.setAttribute('stroke-dasharray', circle === all ? `${width} ${step - width}` : `${`${width} ${step - width} `.repeat(won)}0 ${2 * Math.PI * r}`);
    }
    mine.style.display = won ? '' : 'none';
  });
}

function resume() {
  for (const band of bands) {
    const last = read(`${band.dataset.storage}.last`);
    band.querySelector('small').textContent = typeof last?.song === 'string' && typeof last.artist === 'string' ? `Last time: ${last.song}, ${last.artist}`
      : band.dataset.count ?? '';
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
      counts[band.dataset.side] = Number.parseInt(stats[0], 10) || counts[band.dataset.side];
      band.dataset.count = stats.join(', ');
    }
  } catch { /* The names alone are enough. */ }
  resume();
}

$('#surprise').addEventListener('click', () => location.assign(`${bands[Math.floor(Math.random() * bands.length)].dataset.side}/#surprise`));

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
addEventListener('pageshow', ({ persisted }) => { if (persisted) resume(); });
resume();
loadCounts();
