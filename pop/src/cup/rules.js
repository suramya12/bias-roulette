// The rules of a cup: pure functions, no page. A cup is { entrants, picks } and never changes; every move
// gives a new one.
//
//   entrants  8, 16 or 32 different values. Their place in this list is their slot, and the slots fix the
//             whole bracket: 0 meets 1, 2 meets 3, and the winner of 0-1 meets the winner of 2-3.
//   picks     One 0 or 1 for every match played, in order: first round from top to bottom, then the next.
//             0 is the upper one of the pair (side A), 1 the lower one (side B).
//
// So the entrants and the picks are the whole story, which is why a cup fits in a link (link.js).
// Everything below speaks in slots, so that two entrants that left the catalogue stay two entrants.
export const SIZES = Object.freeze([8, 16, 32]);
export const isSize = (n) => SIZES.includes(n);

export function createCup(entrants, picks = []) {
  if (!Array.isArray(entrants) || !isSize(entrants.length)) throw new Error('A cup needs 8, 16 or 32 entrants');
  if (new Set(entrants).size !== entrants.length) throw new Error('An entrant can be in a cup only once');
  if (!Array.isArray(picks) || picks.length >= entrants.length || picks.some((p) => p !== 0 && p !== 1)) throw new Error('These picks do not fit the cup');
  return Object.freeze({ entrants: Object.freeze([...entrants]), picks: Object.freeze([...picks]) });
}

/** The whole bracket: rounds of matches { pair: [slot, slot], pick }. What is not known yet is null. */
export function bracket(cup) {
  const rounds = [];
  let slots = cup.entrants.map((_, slot) => slot), at = 0;
  while (slots.length > 1) {
    const matches = [];
    for (let i = 0; i < slots.length; i += 2) {
      const pick = cup.picks[at++] ?? null;
      matches.push({ pair: [slots[i], slots[i + 1]], pick });
    }
    rounds.push(matches);
    slots = matches.map(({ pair, pick }) => (pick === null ? null : pair[pick]));
  }
  return rounds;
}

export const matchCount = (cup) => cup.entrants.length - 1;
export const isDone = (cup) => cup.picks.length === matchCount(cup);

/** The match to play now: { round, index, of, size, pair }, or null when the cup is over. size: entrants still in. */
export function match(cup) {
  if (isDone(cup)) return null;
  let index = cup.picks.length, of = cup.entrants.length / 2, round = 0;
  while (index >= of) { index -= of; of /= 2; round++; }
  return { round, index, of, size: of * 2, pair: bracket(cup)[round][index].pair };
}

export function choose(cup, side) {
  if (side !== 0 && side !== 1) throw new Error('Choose 0 or 1');
  if (isDone(cup)) throw new Error('This cup is over');
  return createCup(cup.entrants, [...cup.picks, side]);
}

/** Take back the last pick. A cup without picks stays as it is. */
export const undo = (cup) => (cup.picks.length ? createCup(cup.entrants, cup.picks.slice(0, -1)) : cup);

/**
 * null until the last match is played, then slots:
 * { champion, runnerUp, semis: [slot, slot], path: [{ size, beat }] }. path is the champion's way, first round first.
 */
export function result(cup) {
  if (!isDone(cup)) return null;
  const rounds = bracket(cup);
  const loser = ({ pair, pick }) => pair[1 - pick];
  const final = rounds.at(-1)[0];
  const champion = final.pair[final.pick];
  return {
    champion, runnerUp: loser(final), semis: rounds.at(-2).map(loser),
    path: rounds.map((matches) => ({ size: matches.length * 2, beat: loser(matches.find(({ pair }) => pair.includes(champion))) })),
  };
}

/** Every slot, best first: champion, runner-up, the semi-finalists, and so on. */
export function ranking(cup) {
  const { champion } = result(cup);
  return [champion, ...bracket(cup).reverse().flatMap((matches) => matches.map(({ pair, pick }) => pair[1 - pick]))];
}

/**
 * Two finished cups with the same entrants. Only the first round counts pick by pick: later rounds have
 * different pairs, so equal picks there would mean nothing.
 * counts(slot) says whether an entrant can still be chosen; a match without a real choice is left out.
 */
export function compare(mine, theirs, counts = () => true) {
  const a = result(mine), b = result(theirs);
  if (!a || !b) return null;
  const four = (r) => [r.champion, r.runnerUp, ...r.semis];
  const first = bracket(mine)[0].map(({ pair, pick }, i) => ({ pair, mine: pick, theirs: theirs.picks[i], counted: pair.every(counts) }));
  const real = first.filter((m) => m.counted);
  return {
    first, of: real.length, same: real.filter((m) => m.mine === m.theirs).length,
    champion: a.champion === b.champion, four: four(a).filter((slot) => four(b).includes(slot)).length,
  };
}

/** What a round is called, by the number of entrants still in. */
export const roundName = (size) => ({ 2: 'Final', 4: 'Semi-final', 8: 'Quarter-final' })[size] ?? `Round of ${size}`;

/**
 * Draw a cup of n from the pool (best first). Nobody comes twice under the same key (artist, group, show)
 * while others are left. Neighbours in the ranking meet first, so the first round is already close;
 * where those pairs stand in the bracket is left to chance.
 */
export function drawEntrants(pool, n, keyOf = (item) => item, rand = Math.random) {
  const deal = shuffled(pool, rand), seen = new Set(), chosen = [], spare = [];
  for (const item of deal) {
    const key = keyOf(item);
    if (seen.has(key)) spare.push(item); else { seen.add(key); chosen.push(item); }
  }
  const place = new Map(pool.map((item, i) => [item, i]));
  const drawn = [...chosen, ...spare].slice(0, n).sort((a, b) => place.get(a) - place.get(b));
  const pairs = [];
  for (let i = 0; i < drawn.length; i += 2) pairs.push(shuffled(drawn.slice(i, i + 2), rand));
  return shuffled(pairs, rand).flat();
}

function shuffled(list, rand) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
