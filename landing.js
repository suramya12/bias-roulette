import * as passport from './src/passport.js';
import { videoThumbnail } from './src/validation.js';
import { shareCard } from './src/share-card.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SIDE_COLORS = { kpop: '#b693ff', pop: '#ffb020', anime: '#ff2d55', bollywood: '#22d3b0' };
const SIDE_LABELS = { kpop: 'K-pop', pop: 'Pop', anime: 'Anime', bollywood: 'Bollywood' };

const cards = [...document.querySelectorAll('.stage-card')];
const passportBar = document.getElementById('passportBar');
const passportSheet = document.getElementById('passportSheet');
const passportShare = document.getElementById('passportShare');
const passportClose = document.getElementById('passportClose');
const sheetRing = document.getElementById('sheetRing');
const sheetNumbers = document.getElementById('sheetNumbers');
const setsList = document.getElementById('setsList');

const genre = document.querySelector('#genre');
const record = document.querySelector('.record');
const feature = document.querySelector('.feature');
const counts = document.querySelector('.counts span');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let selected = cards[0];

function select(card) {
  if (!card || card === selected) return;
  selected.setAttribute('aria-pressed', 'false');
  card.setAttribute('aria-pressed', 'true');
  selected = card;
  const { side, description } = card.dataset;
  document.body.dataset.side = side;
  genre.textContent = card.querySelector('.label').textContent;
  counts.textContent = card.querySelector('.stat').textContent || 'Music roulette';
  document.querySelector('.copy p').textContent = description;
  document.querySelector('.continue').href = side + '/#roulette';
  document.querySelector('.charts').href = side + '/#top100';
  const cover = card.querySelector('.card-face').cloneNode(true);
  cover.className = 'artwork';
  record.querySelector('.artwork').replaceWith(cover);
  if (!reduced.matches && record.animate) {
    record.animate([{transform:'translateX(5%) rotate(4deg)'}, {transform:'none'}],
      { duration: 380, easing: 'cubic-bezier(.2,.85,.25,1)' });
  }
}

function advance(offset, focus = false) {
  select(cards[(cards.indexOf(selected) + offset + cards.length) % cards.length]);
  if (focus) selected.focus();
}

for (const card of cards) {
  card.addEventListener('click', () => select(card));
  card.addEventListener('keydown', event => {
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    advance(event.key === 'ArrowRight' ? 1 : -1, true);
  });
}

let touch;
feature.addEventListener('touchstart', e => { touch = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
feature.addEventListener('touchend', e => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.clientX;
  const dy = e.changedTouches[0].clientY - touch.clientY;
  if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) advance(dx < 0 ? 1 : -1);
  touch = null;
});

function resume() {
  try {
    const last = localStorage.getItem('bias-roulette.lastSide');
    select(cards.find(card => card.dataset.side === last));
  } catch { /* Storage can be disabled. */ }
  const count = passportBar.querySelector('b');
  count.textContent = passport.summary().totalOwned.toLocaleString();
  count.hidden = count.textContent === '0';
  passportBar.setAttribute('aria-label', count.hidden ? 'Passport' : `Passport, ${count.textContent} cards collected`);
}

document.querySelector('#surprise').addEventListener('click', () => {
  const card = cards[Math.floor(Math.random() * cards.length)];
  location.assign(card.dataset.side + '/#surprise');
});
const guide = document.querySelector('#guide');
document.querySelector('#help').addEventListener('click', () => guide.showModal());
guide.querySelector('button').addEventListener('click', () => guide.close());
guide.addEventListener('click', event => { if (event.target === guide) guide.close(); });

async function loadManifest(path) {
  try {
    const response = await fetch(new URL(path, import.meta.url));
    if (!response?.ok) return;
    const manifest = await response.json();
    if (!manifest || typeof manifest !== 'object') return;
    for (const card of cards) {
      const stats = manifest[card.dataset.side]?.stats;
      if (!Array.isArray(stats) || !stats.length) continue;
      const stat = card.querySelector('.stat');
      if (!stat) continue;
      stat.textContent = stats.join(' · ');
      stat.hidden = false;
      if (card === selected) counts.textContent = stat.textContent;
    }
  } catch {
    // Keep the card's static text if a manifest is missing or unreadable.
  }
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function buildRing(info) {
  const svg = svgEl('svg', { class: 'passport-ring', viewBox: '0 0 44 44', width: 44, height: 44, 'aria-hidden': 'true' });
  const r = 18;
  const C = 2 * Math.PI * r;
  const g = svgEl('g', { transform: 'rotate(-90 22 22)' });

  const sumTotals = passport.SIDES.reduce((sum, side) => sum + (info.total[side] || 0), 0);
  const activeSides = sumTotals > 0
    ? passport.SIDES.filter((side) => (info.total[side] || 0) > 0)
    : passport.SIDES;
  const gap = activeSides.length > 1 ? 3 : 0;
  const avail = Math.max(1, C - activeSides.length * gap);
  let cursor = 0;

  for (const side of activeSides) {
    const sideTotal = info.total[side] || 0;
    const share = sumTotals > 0 ? sideTotal / sumTotals : 1 / activeSides.length;
    const arcLen = Math.max(1, avail * share);
    const color = SIDE_COLORS[side];

    g.append(svgEl('circle', {
      cx: 22, cy: 22, r, fill: 'none', stroke: color, 'stroke-width': 3.5,
      'stroke-opacity': 0.18, 'stroke-linecap': 'round',
      'stroke-dasharray': `${arcLen.toFixed(2)} ${C.toFixed(2)}`,
      'stroke-dashoffset': (-cursor).toFixed(2),
    }));

    const ratio = sideTotal > 0 ? Math.min(1, (info.owned[side] || 0) / sideTotal) : 0;
    if (ratio > 0) {
      const fillLen = Math.max(1.5, arcLen * ratio);
      g.append(svgEl('circle', {
        cx: 22, cy: 22, r, fill: 'none', stroke: color, 'stroke-width': 3.5,
        'stroke-linecap': 'round',
        'stroke-dasharray': `${fillLen.toFixed(2)} ${C.toFixed(2)}`,
        'stroke-dashoffset': (-cursor).toFixed(2),
      }));
    }
    cursor += arcLen + gap;
  }

  svg.append(g);
  return svg;
}

async function openPassportSheet() {
  if (!passportSheet) return;
  const info = passport.summary();
  sheetRing.replaceChildren(buildRing(info));
  const parts = [`${info.totalOwned.toLocaleString()} ${info.totalOwned === 1 ? 'card' : 'cards'}`];
  if (info.totalCards > 0) parts[0] += ` of ${info.totalCards.toLocaleString()}`;
  if (info.streak.count > 0) parts.push(`${info.streak.count}-day streak`);
  parts.push(`✦ ${info.dust.toLocaleString()} stardust (from duplicates)`);
  sheetNumbers.textContent = parts.join(' · ');

  setsList.replaceChildren(Object.assign(document.createElement('p'), { className: 'sets-empty', textContent: 'Loading sets…' }));
  passportSheet.showModal();

  const sets = await passport.loadSets();
  if (!sets.length) {
    setsList.replaceChildren(Object.assign(document.createElement('p'), { className: 'sets-empty', textContent: 'No sets available yet.' }));
    return;
  }

  const rows = passport.setProgress(sets).map((set) => {
    const row = document.createElement('article');
    row.className = 'set-row' + (set.complete ? ' is-complete' : '');

    const top = document.createElement('div');
    top.className = 'set-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'set-title-wrap';

    const dots = document.createElement('span');
    dots.className = 'set-dots';
    const distinctSides = set.side === 'bridge'
      ? [...new Set(set.items.map((i) => i.side))]
      : [set.side];
    for (const s of distinctSides) {
      const dot = document.createElement('i');
      dot.className = 'set-dot';
      dot.style.setProperty('--dot', SIDE_COLORS[s] || '#f2c14e');
      dots.append(dot);
    }

    const name = document.createElement('h4');
    name.className = 'set-name';
    name.textContent = set.name;
    titleWrap.append(dots, name);

    const status = document.createElement('span');
    status.className = 'set-status';
    status.textContent = set.complete ? 'Complete' : `${set.ownedCount} / ${set.totalCount}`;
    top.append(titleWrap, status);

    const blurb = document.createElement('p');
    blurb.className = 'set-blurb';
    blurb.textContent = set.blurb;

    const bar = document.createElement('div');
    bar.className = 'set-bar';
    const fill = document.createElement('i');
    fill.style.setProperty('--p', `${(set.ratio * 100).toFixed(1)}%`);
    bar.append(fill);

    const items = document.createElement('div');
    items.className = 'set-items';
    for (const item of set.items) {
      if (item.owned) {
        const thumb = document.createElement('img');
        thumb.className = 'set-thumb';
        thumb.alt = `${SIDE_LABELS[item.side] || item.side} song`;
        thumb.loading = 'lazy';
        thumb.decoding = 'async';
        const src = videoThumbnail(item.id, 'mqdefault');
        if (src) thumb.src = src;
        items.append(thumb);
      } else {
        const missing = document.createElement('span');
        missing.className = 'set-missing';
        missing.style.setProperty('--side', SIDE_COLORS[item.side] || '#a9a3c4');
        missing.textContent = SIDE_LABELS[item.side] || item.side;
        items.append(missing);
      }
    }

    row.append(top, blurb, bar, items);
    return row;
  });
  setsList.replaceChildren(...rows);
}

passportBar?.addEventListener('click', openPassportSheet);
passportShare?.addEventListener('click', async () => {
  passportShare.disabled = true;
  try { await shareCard(passport.summary()); } finally { passportShare.disabled = false; }
});
passportClose?.addEventListener('click', () => passportSheet?.close());
passportSheet?.addEventListener('click', (e) => { if (e.target === passportSheet) passportSheet.close(); });
addEventListener('pageshow', ({ persisted }) => { if (persisted) resume(); });
resume();
loadManifest('data/landing.json');
