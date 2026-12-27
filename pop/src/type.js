// Large type: how big a name can be in the room it has. All of it is measured on a canvas, so the page is not laid out for it.
export const FAMILY = '"Instrument Sans", system-ui, sans-serif';
const SIZES = [200, 172, 144, 120, 100, 84, 72, 62, 54, 46, 40, 34, 30, 26, 22];
const TIGHT = 0.035, TIGHT_LONG = 0.02; // letter-spacing of .name and .name.long in styles.css, in em
let canvas = null;
const penWith = (font) => { canvas ??= document.createElement('canvas').getContext('2d'); canvas.font = font; return canvas; };

/** "Take On Me (animated music video)": the bracket is a note, not a part of the name. */
export function split(title) {
  const found = /^(.*\S)\s+\(([^()]+)\)$/.exec(title);
  return found ? [found[1], found[2]] : [title, ''];
}
export const bare = (title) => split(title)[0];

/** Text for a search: no accents, small letters, and one kind of apostrophe, because every keyboard types another one. */
export const fold = (text) => String(text ?? '').replace(/[’‘ʼ´`]/g, "'").normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** The letter a name stands under on the dial: A to Z, and # for everything else. */
export function initial(name) {
  const letter = (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '#').normalize('NFD')[0].toUpperCase();
  return letter >= 'A' && letter <= 'Z' ? letter : '#';
}
const plain = (name) => name.normalize('NFD').replace(/[^\p{L}\p{N} ]/gu, '').trim().toUpperCase();
/** By letter, # last. Not localeCompare: its first call alone costs a slow phone more than the whole sort. */
export function byLetter(items, nameOf) {
  return items.map((item) => { const letter = initial(nameOf(item)); return [letter === '#' ? '~' : letter, plain(nameOf(item)), item]; })
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0)).map(([, , item]) => item);
}

/** Lines no wider than `width`. A word that is wider gets a line of its own, or, with `whole`, there is no answer: null. */
export function linesOf(text, width, measure, { whole = false } = {}) {
  const lines = [];
  for (const word of text.split(' ')) {
    const next = `${lines.at(-1)} ${word}`;
    if (lines.length && measure(next) <= width) lines[lines.length - 1] = next;
    else if (whole && measure(word) > width) return null;
    else lines.push(word);
  }
  return lines;
}
const WHOLE = { whole: true };

/** The same number of lines, as even as they can be: no word stands alone below. */
function balanced(text, width, measure) {
  let lines = linesOf(text, width, measure, WHOLE);
  if (!lines || lines.length === 1) return lines;
  let low = width / 2, high = width;
  for (let i = 0; i < 7; i++) {
    const mid = (low + high) / 2, next = linesOf(text, mid, measure, WHOLE);
    if (next?.length === lines.length) { high = mid; lines = next; } else low = mid;
  }
  return lines;
}

const fitted = new Map();
/** Font sizes and lines for a name in a box of w x h: whole, never cut. -> { size, lines, long, note } */
export function fitName(text, { w, h, top = 200 }) {
  const key = [text, Math.round(w), Math.round(h), top].join('/');
  if (fitted.has(key)) return fitted.get(key);
  const [main, note] = split(text), extra = note ? 44 : 0;
  let best = null, measure;
  for (const long of [false, true]) {
    if (long && best?.size >= 54) break; // condensed only when it helps to read it
    for (const size of SIZES) {
      if (size > top || size <= best?.size) continue;
      const pen = penWith(`600 ${long ? 'condensed ' : ''}${size}px ${FAMILY}`);
      measure = (t) => pen.measureText(t).width - t.length * size * (long ? TIGHT_LONG : TIGHT) + size * 0.05;
      const lines = balanced(main, w, measure);
      if (lines && lines.length <= (size >= 100 ? 2 : 4) && lines.length * size * 1.02 + extra <= h) { best = { size, lines, long, note }; break; }
    }
  }
  best ??= { size: 22, lines: balanced(main, w, measure) ?? [main], long: true, note }; // no room at all: never out at the side
  if (fitted.size > 400) fitted.clear();
  fitted.set(key, best);
  return best;
}

/**
 * The letters of a name that stands in for a picture (.pic.word), for the smallest card: 100 x 125 px, 88 x 109 px of it for
 * the text. -> { size, whole }. size: px, below 14 when one word is so long that only a larger card has it in one piece.
 * whole: all of it fits, though such a word may be broken.
 */
export function fitCard(text) {
  const width = 87, high = 109, lead = 0.95;
  const measureAt = (size) => { const pen = penWith(`700 condensed ${size}px ${FAMILY}`); return (t) => pen.measureText(t).width - t.length * size * TIGHT_LONG; };
  for (const size of [20, 17, 15, 14]) {
    const lines = linesOf(text, width, measureAt(size), WHOLE);
    if (lines && lines.length * size * lead <= high) return { size, whole: true };
  }
  const measure = measureAt(14), lines = linesOf(text, width, measure).reduce((sum, line) => sum + Math.ceil(measure(line) / width), 0);
  return { size: Math.min(14, 14 * width / Math.max(...text.split(' ').map(measure))), whole: lines * 14 * lead <= high };
}

// ---------- a poster of song titles ----------
export const POSTER = { weight: 700, tight: 0.03, lead: 0.9 };
const posterFont = (size) => `${POSTER.weight} condensed ${size}px ${FAMILY}`;
const unit = (text) => { const pen = penWith(posterFont(100)); return pen.measureText(text).width / 100 - text.length * POSTER.tight; };

/** Break a title into `rows` lines whose widest one is as short as possible. */
function even(words, rows) {
  let best = null;
  const cut = (from, left, lines) => {
    if (left === 1) {
      const all = [...lines, words.slice(from).join(' ')], wide = Math.max(...all.map(unit));
      if (!best || wide < best.wide) best = { lines: all, wide };
      return;
    }
    for (let i = from + 1; i <= words.length - left + 1; i++) cut(i, left - 1, [...lines, words.slice(from, i).join(' ')]);
  };
  cut(0, rows, []);
  return best;
}

/**
 * Titles as a poster in a box of w x h.
 * Up to six: each has its own lines, as large as the width allows. More: one running text.
 * -> { size?, more?, blocks: [{ at, size, lines }] }   at: the index of the title. more: not all of them fit, even in the smallest type
 */
export function fitPoster(titles, { w, h, max = 220 }) {
  if (titles.length > 6) {
    let low = 12, high = 120, best = null;
    while (high - low > 0.5) {
      const size = (low + high) / 2;
      const pen = penWith(posterFont(size));
      const lines = linesOf(titles.join('  ').split(' ').filter(Boolean).join(' '), w, (t) => pen.measureText(t).width - t.length * size * POSTER.tight, WHOLE);
      if (lines && lines.length * size * 1.02 <= h) { best = size; low = size; } else high = size;
    }
    return { size: Math.floor(best ?? 12), more: !best, blocks: titles.map((title, at) => ({ at, lines: [title] })) };
  }
  const sets = titles.map((title) => {
    const words = title.split(' ');
    return Array.from({ length: Math.min(4, words.length) }, (_, i) => even(words, i + 1));
  });
  const rows = titles.map(() => 0), gap = Math.min(w, h) * 0.03;
  const solve = (chosen) => {
    const natural = chosen.map((r, i) => Math.min(max, w / sets[i][r].wide));
    const tall = (cap) => chosen.reduce((sum, r, i) => sum + Math.min(cap, natural[i]) * sets[i][r].lines.length * POSTER.lead, gap * (chosen.length - 1));
    let low = 0, high = max;
    if (tall(max) > h) for (let i = 0; i < 24; i++) { const cap = (low + high) / 2; if (tall(cap) > h) high = cap; else low = cap; } else low = max;
    const size = natural.map((n) => Math.min(n, low));
    // How good it is: the smallest title counts, then how much of the box is filled.
    return { size, worth: Math.min(...size) * 3 + size.reduce((sum, s, i) => sum + s * sets[i][chosen[i]].lines.length, 0) / size.length };
  };
  let now = solve(rows);
  for (let round = 0; round < 12; round++) {
    let better = null;
    rows.forEach((r, i) => {
      if (r + 1 >= sets[i].length) return;
      const next = rows.with(i, r + 1), result = solve(next);
      if (result.worth > (better?.result ?? now).worth) better = { i, result };
    });
    if (!better) break;
    rows[better.i]++;
    now = better.result;
  }
  return { blocks: titles.map((_, at) => ({ at, size: Math.floor(now.size[at] * 10) / 10, lines: sets[at][rows[at]].lines })) };
}
