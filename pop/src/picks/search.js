// Search over the artists and songs of a side. No page here, so that it can be tested.

/** Accent-free, case-free text for searching. */
export const fold = (text) => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** The words of a song a visitor may look for. */
const wordsOf = (song) => [song.t, song.by, song.film, song.show].filter(Boolean).join(' ');

/**
 * find(query, most) -> { artists, songs, more }: every word of the query must be there, in any order. First come those whose
 * name begins with it. more: how many did not fit into `most`.
 */
export function createSearch({ artists, songs }) {
  let all = null;
  const build = () => ({
    artists: artists.map((item) => ({ item, name: fold(item.name), text: fold([item.name, item.group, ...(item.bands ?? [])].filter(Boolean).join(' ')) })),
    songs: songs.map((item) => ({ item, name: fold(item.t), text: fold(wordsOf(item)) })),
  });
  return function find(query, most = 40) {
    const typed = fold(query).trim().replace(/\s+/g, ' ');
    if (!typed) return { artists: [], songs: [], more: 0 };
    all ??= build();
    const words = typed.split(' ');
    const rank = ({ name }) => (name === typed ? 0 : name.startsWith(typed) ? 1 : name.includes(` ${typed}`) ? 2 : 3);
    const pick = (list) => list.filter(({ text }) => words.every((word) => text.includes(word)))
      .map((one, at) => ({ ...one, at, rank: rank(one) })).sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ item }) => item);
    const found = { artists: pick(all.artists), songs: pick(all.songs) };
    const first = found.artists.slice(0, Math.ceil(most / 3)), rest = found.songs.slice(0, most - first.length);
    return { artists: first, songs: rest, more: found.artists.length + found.songs.length - first.length - rest.length };
  };
}
