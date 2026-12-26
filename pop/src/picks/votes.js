// Decide together: friends round one phone each name a song or an artist, and the dial decides. The rules, without a page.
//
// Every person is one vote, and every vote has the same width on the dial. What several people named is one slice, as many
// times wider. Drawn is a vote, so what a slice is worth is what it looks like: three votes of four are three quarters.
export const LEAST = 2, MOST = 12;

/** The picks that count, of a list with a place for each person: a place can be empty. person: whose place it was, from 0. */
export const given = (places) => places.flatMap((pick, person) => (pick.id === undefined ? [] : [{ ...pick, person }]));

/** What one person named: { kind: 'artist' | 'song', id, title, by }. The same thing named twice is one slice. */
export const sameAs = (pick) => `${pick.kind}.${pick.id}`;

/**
 * picks: in the order people named them, each may have a `name` (who it was).
 * -> [{ pick, votes, people: [index of each pick], first: the number of its first vote }], in the order they were named first
 */
export function slicesOf(picks) {
  const slices = new Map();
  picks.forEach((pick, at) => {
    const key = sameAs(pick);
    if (!slices.has(key)) slices.set(key, { pick, people: [] });
    slices.get(key).people.push(at);
  });
  let first = 0;
  return [...slices.values()].map(({ pick, people }) => { const one = { pick, people, votes: people.length, first }; first += people.length; return one; });
}

/**
 * The slices as they stand on the dial. each: how many ticks one vote is wide.
 * -> { count, slices: [{ at, size, name }], of(tick) }: a slice begins at the tick `at` and is `size` ticks wide.
 */
export function bandOf(slices, each) {
  const votes = slices.reduce((sum, { votes: n }) => sum + n, 0), count = votes * each;
  return {
    count, slices: slices.map((slice) => ({ at: slice.first * each, size: slice.votes * each, name: slice.pick.title })),
    of: (tick) => { const vote = Math.floor((((tick % count) + count) % count) / each); return slices.findLast(({ first }) => first <= vote); },
  };
}

/** Draw a vote, and where in its width the dial stops: never on a border, where nobody could say whose it is. -> a tick */
export function drawTick(slices, each, rand = Math.random) {
  const votes = slices.reduce((sum, { votes: n }) => sum + n, 0);
  return Math.floor(rand() * votes) * each + 1 + Math.floor(rand() * (each - 1));
}

/** "Ana", or "Person 2" for somebody who gave no name. */
export const personOf = (pick, index) => pick.name?.trim() || `Person ${(pick.person ?? index) + 1}`;
/** Who named it, in words: "Ana", "Ana and person 2", "4 people". */
export function namedBy({ people }, picks) {
  const names = people.map((i) => personOf(picks[i], i)), later = (name) => name.replace(/^Person (?=\d+$)/, 'person ');
  return names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${later(names[1])}` : `${names.length} people`;
}
