// Game rules: pure functions, no DOM. Tested with `node --test`.

export const TIERS = [
  { id: 'legendary', label: 'Legendary', max: 10 },
  { id: 'epic', label: 'Epic', max: 30 },
  { id: 'rare', label: 'Rare', max: 100 },
  { id: 'common', label: 'Common', max: Infinity },
];

/** Rarity of a song from its overall rank (1 = biggest song of the genre). */
export const songRarity = (overall) => TIERS.find((t) => overall <= t.max);

/** Average of the streams and views that exist; a missing stat is skipped, never NaN. */
export function score(s) {
  const have = [s?.s, s?.v].filter((n) => Number.isFinite(n) && n > 0);
  return have.length ? have.reduce((a, b) => a + b, 0) / have.length : 0;
}

/** 1234567890 -> "1.23B". */
export function fmt(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 1 : 2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K';
  return String(Math.round(n));
}

/** The Top 100: songs ordered by overall rank, no duplicates. */
export function top100(songs) {
  const seen = new Set();
  return songs
    .filter((s) => s.o <= 100)
    .sort((a, b) => a.o - b.o)
    .filter((s) => !seen.has(s.id) && seen.add(s.id));
}

/** A small number for a text, the same every time. The links of the cup are made of it. */
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Seeded RNG (mulberry32) so tests are repeatable; the app passes Math.random. */
export function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rand = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Pick `n` distinct items. */
export const sample = (list, n, rand = Math.random) => shuffle(list, rand).slice(0, n);

/** Draw `size` songs from `pool` that are not in `shown` yet. When too few are left, all of them come back. */
export function deal(pool, size, shown = new Set(), rand = Math.random) {
  let fresh = pool.filter((s) => !shown.has(s.id));
  if (fresh.length < size) { shown.clear(); fresh = pool; }
  return sample(fresh, Math.min(size, fresh.length), rand);
}

/** Collection stored as { a: [artist names], s: [song ids] }. */
export function collect(col, kind, id) {
  const key = kind === 'artist' ? 'a' : 's';
  const list = col[key] || [];
  const isNew = !list.includes(id);
  return { col: { ...col, [key]: isNew ? [...list, id] : list }, isNew };
}

/** The songs of an artist, best-known first, never the same song twice. */
export function wheelSongs(artist, songsById, max = 12) {
  const seen = new Set();
  return artist.songs
    .map((id) => songsById.get(id))
    .filter((s) => s && !seen.has(s.id) && seen.add(s.id))
    .slice(0, max);
}

/**
 * One roulette stage, the rules of a showdown:
 * the dial holds every item; spin to draw up to `finalists` of them (each can be drawn once),
 * then the dial holds only the finalists (each twice) and the first to `target` hits wins.
 * round.js has the two lengths the page offers.
 */
export const FINALISTS = 5;
export class Duel {
  constructor(n, { finalists = FINALISTS, target = 3, rand = Math.random } = {}) {
    if (n < 1) throw new Error('Nothing to spin');
    Object.assign(this, { n, finalists, target, rand, fin: [], hits: [], winner: null, phase: 'draw' });
    if (n === 1) { this.fin = [0]; this.hits = [0]; this.winner = 0; this.phase = 'done'; }
  }

  get needed() { return Math.min(this.finalists, this.n); }

  /** What stands on the dial. draw: every item, `taken` if already a finalist. duel: each finalist twice. */
  wheel() {
    if (this.phase === 'draw') return Array.from({ length: this.n }, (_, i) => ({ index: i, taken: this.fin.includes(i) }));
    const once = this.fin.map((index, finalist) => ({ index, finalist, taken: false }));
    return [...once, ...once];
  }

  /** One spin; the state has already moved on when it returns. */
  spin() {
    if (this.phase === 'done') throw new Error('This stage is over');
    const pick = (k) => Math.floor(this.rand() * k);
    if (this.phase === 'draw') {
      const open = [];
      for (let i = 0; i < this.n; i++) if (!this.fin.includes(i)) open.push(i);
      const index = open[pick(open.length)];
      this.fin.push(index); this.hits.push(0);
      const ev = { kind: 'draw', segment: index, index, finalist: this.fin.length - 1, count: this.fin.length, needed: this.needed, won: false };
      if (this.fin.length >= this.needed) this.phase = 'duel';
      return ev;
    }
    const f = pick(this.fin.length);
    this.hits[f] += 1;
    const ev = { kind: 'hit', segment: f + pick(2) * this.fin.length, index: this.fin[f], finalist: f, hits: this.hits[f], target: this.target, won: false };
    if (this.hits[f] >= this.target) { this.winner = this.fin[f]; this.phase = 'done'; ev.won = true; }
    return ev;
  }
}
