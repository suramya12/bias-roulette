// Your ranking: the songs of one side in the order that your own choices in cups give them.
//
// THE METHOD. Every match says one thing: you like this song better than that one. A few dozen such answers about a few dozen
// songs are too few for counting wins (a song that met only weak ones would lead), and a rating that changes match by match,
// like Elo, depends on the order in which the matches came. So this is the model of Bradley and Terry: each song has a
// strength p, and a wins against b with the chance p(a) / (p(a) + p(b)). The strengths are the ones that explain all choices
// together best. With few choices that alone fails: a song that never lost would be infinitely strong. So each song also gets
// one imaginary draw against a song of strength 1. It keeps every number finite, there is exactly one solution, and a
// song that won once is not above one that won five times out of six.
//   Bradley and Terry, 1952. How it is solved: Hunter, "MM algorithms for generalized Bradley-Terry models", 2004.
//
// WHAT COUNTS. Only cups of songs, and only choices of your own: a match that the dial decided is left out (`dial` in
// store.js), and so is one with a song that is not in the deck any more. The cups that this browser keeps, the last 40, are
// the only source, so there is nothing else to save, and what you take back in a cup is taken back here.
//
// LITTLE DATA. There is no ranking before ENOUGH choices in two cups. A song that was asked about only once is not in it:
// it met one other song, and that says too little. Two songs whose chance against each other is nearly even share a number.
// The same choices give the same list, whatever order they came in: songs and pairs are sorted by their code, and there is
// nothing but + * and / in it, which every browser computes alike.
import { bracket } from '../pop/src/cup/rules.js';

export const ENOUGH = 20;
const CUPS = 2, ASKED = 2, DRAW = 0.5;
// 0.525 against 0.475: closer than that nobody can say which one you like better
const EVEN = 0.525 / 0.475;

/** games: [{ kind, cup, dial }], as readCups() in pop/src/cup/store.js gives them. -> [{ won, lost }], codes of songs, and in how many cups */
function choicesIn(games, knows) {
  const list = [];
  let cups = 0;
  for (const { kind, cup, dial = '' } of games) {
    if (kind !== 'song') continue;
    const before = list.length;
    let at = 0;
    for (const { pair, pick } of bracket(cup).flat()) {
      if (pick === null) break;
      const codes = pair.map((slot) => cup.entrants[slot]);
      if (dial[at++] !== '1' && codes.every(knows)) list.push({ won: codes[pick], lost: codes[1 - pick] });
    }
    if (list.length > before) cups++;
  }
  return { list, cups };
}

/** The strengths that explain these choices best. -> Map(code -> strength) */
function strengths(list) {
  const codes = [...new Set(list.flatMap(({ won, lost }) => [won, lost]))].sort(), at = new Map(codes.map((code, i) => [code, i]));
  const wins = codes.map(() => DRAW), met = codes.map(() => new Map());
  for (const { won, lost } of list) {
    const a = at.get(won), b = at.get(lost);
    wins[a]++;
    met[a].set(b, (met[a].get(b) ?? 0) + 1);
    met[b].set(a, (met[b].get(a) ?? 0) + 1);
  }
  const others = met.map((map) => [...map].sort(([a], [b]) => a - b));
  let p = codes.map(() => 1);
  for (let round = 0, moved = 1; round < 2000 && moved > 1e-12; round++) {
    const next = p.map((mine, i) => wins[i] / others[i].reduce((sum, [j, n]) => sum + n / (mine + p[j]), 2 * DRAW / (mine + 1)));
    moved = next.reduce((most, value, i) => Math.max(most, Math.abs(value / p[i] - 1)), 0);
    p = next;
  }
  return new Map(codes.map((code, i) => [code, p[i]]));
}

/**
 * knows(code): is this song still in the deck?
 * -> { choices, cups, once, rows: [{ code, place, won, lost }] }, best first. once: how many songs were asked about only once.
 * rows is empty while there is too little to say.
 */
export function rank(games, knows = () => true) {
  const { list, cups } = choicesIn(games, knows), score = new Map();
  for (const { won, lost } of list) for (const [code, key] of [[won, 'won'], [lost, 'lost']]) {
    if (!score.has(code)) score.set(code, { code, won: 0, lost: 0 });
    score.get(code)[key]++;
  }
  const asked = [...score.values()].filter(({ won, lost }) => won + lost >= ASKED), out = { choices: list.length, cups, once: score.size - asked.length, rows: [] };
  if (list.length < ENOUGH || cups < CUPS) return out;
  const p = strengths(list);
  asked.sort((a, b) => p.get(b.code) - p.get(a.code) || (a.code < b.code ? -1 : 1));
  let first = null;
  out.rows = asked.map((row, i) => {
    if (!first || p.get(first.code) / p.get(row.code) > EVEN) first = { ...row, place: i + 1 };
    return { ...row, place: first.place };
  });
  return out;
}
