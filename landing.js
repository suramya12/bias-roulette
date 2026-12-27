// The home page: four dials inside each other, one for each kind of music, one tick for each artist.
// The first ticks are in colour: as many as there are artists in your collection.
// Beside "Surprise me" stands the cup of the day (src/daily.js).

import { rowText, today } from './src/daily.js';

const $ = (s) => document.querySelector(s), root = document.documentElement;
const bands = [...document.querySelectorAll('.band')];
const counts = {}; // side -> how many artists, from data/landing.json
const el = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

const POINTER = 8;                              // px: how far a pointer stands out of its ring
const TITLE = 6.3, WORD = 3.8;                  // em: "Bias Roulette", and "Roulette" when it stands on two lines
const NAMES = [2.75, 5.35, 3.15, 4.85];         // em: how wide the four names are, in the order of the page
const COUNT = 6.6;                              // em: "12,345 songs", and most words of a title
const LOWEST = 320;                             // px: names side by side need this much height for what stands under them
const UNDER = 40;                               // px: two small lines under the last line of the words, up to the first ring
const LINES = 3;                                // under a name, when the names stand side by side
const STACKED = 88, FLAT = 47;                  // px: an upright ring with its number under the name, and beside it

/**
 * Wide windows: the names stand side by side on the pointers' line. Each ring gets the room its name and its numbers need,
 * so nothing comes near the next pointer; what is left over is shared out. When the four of them need more, the words on
 * the left give way, down to the width of "Surprise me" and "Today's cup". Null: there is no room even then.
 */
function sideways(W, short) {
  const least = short ? 253 : 308, wish = Math.max(least, W * (short ? 0.3 : 0.34 + 0.06 * clamp((W - 1024) / 416, 0, 1)));
  const lead = short ? 32 : W < 1280 ? 36 : 44, clear = POINTER + (short ? 12 : W < 1280 ? 20 : 32), small = short ? 14 : W < 1920 ? 15 : W < 2400 ? 17 : 20;
  const need = (size) => NAMES.map((em) => lead + Math.max(em * size, COUNT * small) + clear), sum = (list) => list.reduce((a, b) => a + b, 0);
  let size = short ? 28 : clamp(W / 36, 28, 56);
  while (size > 17 && sum(need(size)) > W - wish) size -= 0.5;
  const first = Math.min(wish, W - sum(need(size)));
  if (first < least) return null;
  const rest = (W - first - sum(need(size))) / 4, rooms = need(size).map((room) => room + rest);
  return { first, rooms, lead, size, small, widths: rooms.map((room) => room - lead - clear) };
}

/**
 * Upright windows: where the first ring begins, under the words. In a low window the words stand closer (landing.css), then
 * the line under the title is left out, and then a ring has its name and its number on one line.
 * Under the last line there is room for the champion of the day and the days in a row (placeToday): whether there is
 * something to write there or not, so that the rings stand where they stood. A low window gives what it can spare.
 */
function upright(H, top) {
  if (H >= 600) return Math.max(Math.max(208, H * 0.27) + top, $('.home-text').offsetTop + $('.home-text').offsetHeight + UNDER);
  const words = $('.home-text'), end = () => words.offsetTop + words.offsetHeight + (root.classList.contains('flat') ? 4 : 8), tooFew = () => H - end() < 4 * STACKED;
  root.classList.add('low');
  if (tooFew()) root.classList.add('brief');
  if (tooFew()) root.classList.add('flat');
  return end() + (root.classList.contains('flat') ? 0 : clamp(H - end() - 4 * STACKED, 0, UNDER - 8));
}

function place() {
  // Not innerWidth: on a phone that is wider for a moment, while the places of the old window still stand out of the new one.
  const W = root.clientWidth, seen = root.clientHeight;
  const across = W > seen * 1.05 && seen >= LOWEST ? sideways(W, seen < 520) : null, side = !!across, short = side && seen < 520;
  const top = parseFloat(getComputedStyle(root).getPropertyValue('--safe-top')) || 0;
  root.classList.remove('low', 'brief', 'flat');
  for (const [name, on] of Object.entries({ side, up: !side, short, tight: !side && seen < (W < 600 ? 760 : 792) /* no room for a second line under the name */ })) root.classList.toggle(name, on);
  // Upright, how high the words are decides where the first ring begins, so their sizes come first.
  const write = (sizes) => { for (const [name, value] of Object.entries(sizes)) root.style.setProperty(`--${name}`, value); };
  if (!side) write({ title: `${W < 600 ? 40 : 56}px`, text: `${W < 600 ? 17 : 20}px` });
  const first = side ? across.first : upright(seen, top), H = side ? seen : Math.max(seen, first + 4 * FLAT);
  root.classList.toggle('scrolls', H > seen); // too low for four rings: then the page can be scrolled
  const rooms = side ? across.rooms : bands.map(() => (H - first) / 4), last = first + rooms[0] + rooms[1] + rooms[2];
  const flat = !side && root.classList.contains('flat'), tick = flat ? 8 : 14; // flat: wider arcs and shorter ticks stay above the one line
  const centre = last + (side ? Math.max(H * 0.72, 380) : Math.max(W * (flat ? 3 : 0.85), 330));
  const room = first - (short ? 24 : 64) - (short ? 24 : 32), title = room / TITLE;
  const small = across?.small ?? (W < 600 ? 15 : 17);
  // Upright, a name is never so large that what stands under it comes near the next pointer.
  const name = () => flat ? clamp(rooms[0] * 0.4, 17, 28) : Math.min(W < 600 ? 40 : 56, rooms[0] * 0.3, rooms[0] - 48 - small * 1.3);
  // One line under the name, or room for the singer on a second one: 32 px from the ring to the name, 4 to the lines, 4 below.
  const one = !side && (flat || root.classList.contains('tight') && rooms[0] - POINTER < 40 + name() + 2.6 * small);
  root.classList.toggle('one', one);
  // How wide the header may be: up there the first ring has already gone back a little.
  const rise = H / 2 - (short ? 48 : 60), far = centre - first, head = centre - Math.sqrt(Math.max(0, far * far - rise * rise)) - (short ? 24 : 64) - 8;
  if (side) write({ title: `${title >= 56 ? Math.min(title, 120) : Math.min(room / WORD, short ? 40 : 72)}px`, text: `${short ? 17 : W >= 1920 ? 28 : 20}px` });
  write({ head: `${head}px`, 'home-w': `${room}px`, 'band-size': `${across?.size ?? name()}px`, lead: `${across?.lead}px`, small: `${small}px`, page: `${H}px`, arc: `${2 * Math.sqrt(28 * (centre - last))}px` /* how wide a flat ring is 14 px under its top */ });
  let rim = first;
  bands.forEach((band, k) => {
    const R = centre - rim, cx = side ? centre : W / 2, cy = side ? H / 2 : centre, r = R - tick / 2, count = counts[band.dataset.side], round = 2 * Math.PI * r;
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
      for (const [name, value] of Object.entries({ cx: R, cy: R, r, 'stroke-width': tick, transform: `rotate(${side ? 180 : -90} ${R} ${R})` })) circle.setAttribute(name, value);
      circle.setAttribute('stroke-dashoffset', width / 2);
      circle.setAttribute('stroke-dasharray', circle === all ? `${width} ${step - width}` : `${`${width} ${step - width} `.repeat(won)}0 ${round}`);
    }
  });
  for (const band of bands) if (band.last) remember(band, side ? LINES * 1.3 * small + 2 : Infinity, one);
  placeToday();
}

/** What stands under a name. last: [song, singer], or null for how much there is. */
function write(band, last) {
  const [one = '', two = ''] = last ?? JSON.parse(band.dataset.stats ?? '[]'), first = el('span', last ? 'song' : 'count', one);
  if (last) first.prepend(el('span', 'when', 'Last time: '));
  band.querySelector('small').replaceChildren(first, el('span', 'comma', two && ', '), el('span', last ? 'by' : 'count', two));
}
/**
 * "Last time" is told as far as it is whole there: nothing is cut or set narrower, and beside each other the words end before the
 * ticks of the ring come back to them. First the singer goes, then "Last time", then it is the singer alone. A screen reader
 * has all of it. most: px, how high it may be. one: on one line.
 */
function remember(band, most, one) {
  write(band, band.last);
  const small = band.querySelector('small'), [song, comma, by] = small.children, when = song.firstChild, all = [small, song, by];
  for (const left of [[], [by], [by, when], ...(by.textContent ? [[song]] : [])]) {
    for (const node of [song, by, when]) node.classList.toggle('sr-only', left.includes(node));
    band.classList.toggle('joined', one && !!by.textContent && !left.includes(by));
    band.classList.toggle('alone', left.includes(song));
    comma.hidden = left.length > 0;
    if (small.offsetHeight <= most && !all.some((node) => !left.includes(node) && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline')) return;
  }
  band.classList.remove('joined', 'alone');
  write(band, null);
}

// ---------- the cup of the day ----------
/** The name of the champion has a line of its own when it is long, and stands closer when that is not enough, and the days in a row are shown where there is room for a line. */
function placeToday() {
  const link = $('#today a'), row = $('#today small');
  if (!link) return;
  $('#today').classList.remove('under', 'reach');
  link.classList.remove('long');
  row?.classList.add('sr-only'); // the champion comes first
  const side = root.classList.contains('side');
  // Upright, the line under it belongs to the days in a row.
  if (!side && row && link.scrollWidth > link.clientWidth) link.classList.add('long');
  const low = (side ? root.clientHeight : bands[0].querySelector('i').getBoundingClientRect().top) - 4;
  // There may be little room to the right of "Surprise me", and enough below.
  if (link.scrollWidth > link.clientWidth) {
    $('#today').classList.add('under');
    link.classList.remove('long');
    const whose = $('#today .whose');
    const over = () => whose.scrollWidth > whose.clientWidth;
    $('#today').classList.toggle('reach', over());
    link.classList.toggle('long', over());
    if (whose.getBoundingClientRect().bottom > low) { $('#today').classList.remove('under', 'reach'); link.classList.add('long'); }
  }
  if (!row) return;
  row.classList.remove('sr-only');
  const box = row.getBoundingClientRect(), right = side ? $('.home-text').getBoundingClientRect().right : root.clientWidth - 24;
  // In a flat window it stands on the line, beside the champion, and must not take the room from that name.
  const none = root.classList.contains('flat') ? [link, row].some((node) => node.scrollWidth > node.clientWidth) : box.right > right + 1 || box.bottom > low;
  row.classList.toggle('sr-only', none);
}
let written = '';
/** Written again when the page comes back into sight: the day may be another one by then. */
function showToday() {
  const now = today(), text = JSON.stringify(now);
  if (text === written) return;
  written = text;
  const band = bands.find(({ dataset }) => dataset.side === now.side), link = el('a', 'text-btn'), held = $('#today').contains(document.activeElement);
  link.href = `${now.side}/#cup=today`;
  link.dataset.side = now.side;
  link.append('Today’s cup', el('span', 'colon', ': '), el('span', 'whose', now.champion ?? (now.done ? 'played' : band.querySelector('b').textContent)));
  $('#today').replaceChildren(link);
  const row = now.done ? rowText(now.row) : '';
  if (row) $('#today').append(el('small', '', row));
  if (held) link.focus();
  placeToday();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) showToday(); });
$('#today').addEventListener('pointerdown', showToday);

/** Under each name: what you got there last, or how much there is. Your collection is the one of the side you were on last. */
function resume() {
  for (const band of bands) {
    const last = read(`${band.dataset.storage}.last`);
    band.last = typeof last?.song === 'string' && typeof last.artist === 'string' ? [last.song, last.artist] : null;
    band.classList.remove('joined', 'alone');
    write(band, band.last);
  }
  let last = null;
  try { last = localStorage.getItem('bias-roulette.lastSide'); } catch { /* the first side, then */ }
  showToday();
  $('#collection').href = `${(bands.find((band) => band.dataset.side === last) ?? bands[0]).dataset.side}/#collection`;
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
/** The Collection has a small dial of its own, somewhere else: that page comes at once. */
const apart = (url) => !!url && new URL(url).hash.startsWith('#collection');
addEventListener('pageswap', ({ activation, viewTransition }) => {
  if (apart(activation?.entry?.url)) { viewTransition?.skipTransition(); return; }
  const band = viewTransition && ringOf(activation?.entry?.url);
  if (band) band.style.viewTransitionName = 'ring';
});
addEventListener('pagereveal', ({ viewTransition }) => {
  for (const band of bands) band.style.viewTransitionName = '';
  const from = globalThis.navigation?.activation?.from?.url, band = viewTransition && ringOf(from);
  if (apart(from)) { viewTransition?.skipTransition(); return; }
  if (!band) return;
  band.style.viewTransitionName = 'ring';
  viewTransition.finished.finally(() => { band.style.viewTransitionName = ''; });
});

// ---------- how to play ----------
const guide = $('#guide');
guide.addEventListener('click', (event) => { if (event.target === guide || event.target.closest('[data-close]')) guide.close(); });
// The browser may keep this page as it is and bring it back with Back: without what was open over it.
addEventListener('pagehide', () => guide.close());
$('#help').addEventListener('click', () => guide.showModal());

addEventListener('resize', place);
addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return;
  for (const band of bands) band.style.viewTransitionName = ''; // where a browser has pageswap and no pagereveal
  resume();
});
document.fonts?.ready.then(place); // the width of a singer's name decides whether it is shown
resume();
loadCounts();
