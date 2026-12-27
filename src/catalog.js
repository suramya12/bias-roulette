// Pure data helpers shared by the app, the tests and the resolver script.

export const songKey = (artist, title) => `${artist} | ${title}`;
const DEFAULT_ACCENT = '#b693ff';

/**
 * An act of the roster by id: a set (a sub-unit or a project) or a whole group.
 *   members   who is in a sub-unit or project; `of` = the group whose own wheel shows it as well
 *   released  "YYYY-MM-DD" (or only the year) per title, for acts whose line-up changed
 *   singers   who sings on one song, where that is not the whole act
 */
export function actOf(roster, id) {
  const act = roster.sets?.[id] ?? roster.groups.find((g) => g.id === id);
  return act && { ...act, artist: act.artist ?? act.act };
}

/** Is a song that came out on `released` inside one of the spans? A year or a month will do while it gives one answer. */
function inTime(released, spans, what) {
  const within = (day) => spans.some(([from, until]) => (!from || day >= from) && (!until || day <= until));
  const first = within(released + '-01-01'.slice(released.length - 4));
  const last = within(released + '-12-31'.slice(released.length - 4));
  if (first !== last) throw new Error(`${what}: "${released}" does not say on which side of a line-up change it came out`);
  return first;
}

/**
 * Does this idol sing on this song of the act? The wheel that carries the group's own name keeps every song of the
 * group. For a person the line-up of the song decides, then the time they were in the act (idol.time[id] =
 * [[from, until], ...], null = open).
 */
export function singsOn(roster, idol, id, title) {
  const act = actOf(roster, id);
  const home = roster.groups.find((g) => g.id === idol.group);
  if (id === idol.group && (idol.name === home.act || idol.name === home.label)) return true;
  const singers = act.singers?.[title];
  if (singers) return singers.includes(idol.name);
  const time = idol.time?.[id];
  if (!time) return true;
  const released = act.released?.[title];
  if (!released) throw new Error(`${act.artist} | ${title}: no release date, and ${idol.name} was not always there`);
  return inTime(released, time, `${act.artist} | ${title}`);
}

/** Every song on an idol's wheel: group songs, shared sets, then solo songs. No duplicates. */
export function idolSongs(roster, idol) {
  if (!roster.groups.some((g) => g.id === idol.group)) throw new Error(`Unknown group "${idol.group}" for ${idol.name}`);
  const out = [];
  const seen = new Set();
  const add = (artist, title) => {
    const key = songKey(artist, title);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ title, artist, key });
  };
  for (const id of [idol.group, ...(idol.also || [])]) {
    const act = actOf(roster, id);
    if (!act) throw new Error(`Unknown set "${id}" for ${idol.name}`);
    act.songs.forEach((t) => singsOn(roster, idol, id, t) && add(act.artist, t));
  }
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

const videoIdOf = (entry) => (typeof entry === 'string' ? entry : entry?.id) || '';

/**
 * Join the roster with resolved videos (full records or ID-only map). Songs without a video
 * are left out, and idols left with no songs are left out too (listed in `skipped`).
 */
export function buildCatalog(roster, videos) {
  const idols = [];
  const skipped = [];
  for (const idol of roster.idols) {
    const group = roster.groups.find((g) => g.id === idol.group);
    const songs = idolSongs(roster, idol)
      .filter((s) => videoIdOf(videos[s.key]))
      .map((s) => ({ title: s.title, artist: s.artist, key: s.key, videoId: videoIdOf(videos[s.key]) }));
    if (!songs.length) {
      skipped.push(idol.name);
      continue;
    }
    const color = typeof group.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(group.color) ? group.color : DEFAULT_ACCENT;
    idols.push({ name: idol.name, label: group.label, color, groupId: group.id, songs });
  }
  return { idols, skipped };
}
