// Pure helpers for data/roster.json, shared by the data scripts and the tests. No page loads this file.

export const songKey = (artist, title) => `${artist} | ${title}`;

/** Every song on an idol's wheel: group songs, shared sets, then solo songs. No duplicates. */
export function idolSongs(roster, idol) {
  const group = roster.groups.find((g) => g.id === idol.group);
  if (!group) throw new Error(`Unknown group "${idol.group}" for ${idol.name}`);
  const out = [];
  const seen = new Set();
  const add = (artist, title) => {
    const key = songKey(artist, title);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ title, artist, key });
  };
  group.songs.forEach((t) => add(group.act, t));
  (idol.also || []).forEach((id) => {
    const set = roster.sets?.[id];
    if (!set) throw new Error(`Unknown set "${id}" for ${idol.name}`);
    set.songs.forEach((t) => add(set.artist, t));
  });
  (idol.solo || []).forEach((s) => s.songs.forEach((t) => add(s.artist, t)));
  return out;
}

/** Map of key -> {artist, title} for every distinct song in the roster. */
export function allSongs(roster) {
  const map = new Map();
  for (const idol of roster.idols) {
    for (const s of idolSongs(roster, idol)) {
      if (!map.has(s.key)) map.set(s.key, { artist: s.artist, title: s.title });
    }
  }
  return map;
}
