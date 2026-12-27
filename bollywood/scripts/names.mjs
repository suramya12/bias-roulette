// The names of people in the lists of the Bollywood side.
//   cleanNames(text)      singers or composers as a film's track list or a video's title gives them -> the names in them
//   readCredits(rows)     data/credits.csv -> who sings on a video
//   readAliases(rows)     data/aliases.csv -> { star(name, film), singer(name), film(name, year) }: the one name a person or a film has here
//   newVideos(songs)      new-videos.js: the song an older video stands for now
// data/aliases.csv: kind (star, singer or film), name (as the person writes it today), also (another spelling), film (only there, for a film its year;
// empty: everywhere). Two people a list runs together are "One, Two" there. A bare "Anushka" is somebody else in another film, so it needs the film.

export const parseCSV = text => {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (c === ',' && !quoted) { row.push(field); field = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); if (row.some(Boolean)) rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const keys = rows.shift(); return rows.map(r => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])));
};

const LETTERS = /\p{L}.*\p{L}/u;
// What track lists put where a singer should be, and what they add to one.
const REMARK = /^(?:(?:kids|male|female|children'?s?|backing|additional|extra|with|and|&)\s+)*(?:chorus|choir|humming|vocals?|voices?|instrumental|theme(?: music)?|music|dialogues?|rap|alaap|various(?: artists)?|unknown|others?|not (?:known|available)|n\/?a|tba|solo|remix|version|reprise|composition|traditional|score|group|party|children|woodwinds)\.?$|^(?:remixed|re-?created by|except\b.*|despite\b.*)$/i;
// Older track lists have a column for the raga beside the one for the singer. Kalyani, Durga and Sindhu are also people.
const RAGA = /^(?:raga? )?(?:bhimpalasi|malkauns|pahadi|bhairavi|yaman(?: kalyan)?|shivaranjani|darbari(?: kanada)?|khamaj|bageshri|charukeshi|kirwani|bhoopali|hamsadhwani|jhinjhoti)$/i;
const LEAD = /^(?:(?:and|with|by|rap by|humming by|sung by|dialogues? by|composed by|music by|(?:additional |backing |extra |crescendo )?vocals? by|(?:[\w ]+ )?vocals?(?= *:)|singers?(?= *:)|music(?= *:)|(?:additional|backing|extra|crescendo) vocals?)(?:\s*:\s*|\s+))+/i;
const TAIL = /\s+(?:except (?:where|as|when) .*|on T-Series|\(?uncredited\)?)$/i;
// Between two names. A dot after "feat" belongs to it.
const BETWEEN = /\s*[,;|\n]\s*|\s\/\s|\s+(?:feat|ft|featuring)\b\.?\s*|\s+original (?:track|song|composition) by\s+/i;

function cleanName(raw) {
  let name = raw.replace(/[\u200b\u200e\u200f]/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
  name = name.replace(LEAD, '').replace(TAIL, '');
  if (/^".*"\s*(?:fans|team|cast|crew)$/i.test(name) || /\b(?:fans of|cast of|team of)\b/i.test(name)) return '';
  if (/^"[^"]*"$/.test(name)) name = name.slice(1, -1);
  // A bracket that is still here has lost its other half.
  name = name.replace(/[()[\]{}<>*#=|]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.,:;'"&/–—-]+/, '').replace(/[\s,:;"&/–—-]+$/, '');
  // "Sricharan." ends a sentence, "Sam C. S." and "Jr." do not.
  name = name.replace(/(\p{Ll}{2})\.$/u, (all, end) => (/\b(?:jr|sr|bros|dr)\.$/i.test(name) ? all : end)).replace(/(\p{Ll}{2})\.(\p{Lu})\.$/u, '$1 $2.');
  if (!LETTERS.test(name) || REMARK.test(name) || RAGA.test(name) || /\d:\d\d/.test(name)) return '';
  return name;
}

/** -> the names, each once, in the order of the text. A name has two letters at least, no stray bracket and no remark. */
export function cleanNames(text) {
  let rest = String(text ?? '').replace(/\bN\s*[,/]\s*A\b\.?/g, ' ');
  // What stands in brackets is a remark: "(Chorus, Humming)". It may hold a comma, so it goes before the text is split.
  for (let before = ''; before !== rest;) { before = rest; rest = rest.replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, ' '); }
  // An open bracket without its other half takes the rest of its own name along, "Mahalakshmi Iyer (Chorus".
  return [...new Set(rest.split(BETWEEN).map((part) => cleanName(part.replace(/[([{].*$/, ''))).filter(Boolean))];
}

/**
 * data/credits.csv (video, song, film, singers, source): who sings on a video, from a source that says so.
 * -> (video, singers of the seed list, stars of the song) => the singers to show. A row of the file wins. Without one, a star of
 * the song or of the wheel (`wheel`) is not taken for the singer: the names in a video's title are mostly the actors.
 */
export function readCredits(rows, singer = (name) => name, wheel = []) {
  const acts = new Set(wheel.map((name) => key(name)));
  const known = new Map();
  for (const { video, singers, source } of rows) {
    if (!/^[\w-]{11}$/.test(video) || !source) throw new Error(`credits.csv: incomplete row for ${video}`);
    if (known.has(video)) throw new Error(`credits.csv: ${video} twice`);
    known.set(video, [...new Set(cleanNames(singers).flatMap((name) => singer(name).split(', ')))]);
  }
  return (video, singers, stars = []) => known.get(video) ?? singers.filter((name) => !acts.has(key(name)) && !stars.some((star) => key(star) === key(name)));
}

const key = (name) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function readAliases(rows) {
  const maps = { star: new Map(), singer: new Map(), film: new Map() };
  for (const { kind, name, also, film = '' } of rows) {
    if (!maps[kind] || !name || !also) throw new Error(`aliases.csv: incomplete row for ${name || also || kind}`);
    const at = `${key(also)}|${key(film)}`;
    if (maps[kind].has(at)) throw new Error(`aliases.csv: ${also} twice`);
    maps[kind].set(at, name);
  }
  for (const [kind, map] of Object.entries(maps)) for (const name of map.values()) {
    if (map.has(`${key(name)}|`) && key(map.get(`${key(name)}|`)) !== key(name)) throw new Error(`aliases.csv: ${name} is the name of a ${kind} and another spelling at once`);
  }
  const find = (map) => (name, film = '') => map.get(`${key(name)}|${key(film)}`) ?? map.get(`${key(name)}|`) ?? name;
  return { star: find(maps.star), singer: find(maps.singer), film: find(maps.film) };
}

/** new-videos.js: every video in the `backups` of a song that is no other song's, with the song it is a card of now. */
export function newVideos(songs) {
  const ids = new Set(songs.map((s) => s.id)), now = new Map();
  for (const s of songs) for (const old of s.backups ?? []) if (!ids.has(old)) now.set(old, now.has(old) ? null : s.id);
  const lines = [...now].filter(([, id]) => id).sort(([a], [b]) => (a < b ? -1 : 1)).map(([old, id]) => `  '${old}': '${id}',\n`);
  return `// Written by bollywood/scripts/resolve.mjs from the backups in data/picks.csv: the video that took the place of an older one.\nimport { renew } from '../pop/src/saved-cards.js';\n\nrenew('bolly.collection.v1', {\n${lines.join('')}});\n`;
}

/** Photos stay with their person when the name changes. -> the same photos under the names of today; one that is there under both is the one of today. */
export function renamePhotos(photos, { star }) {
  const out = {};
  for (const [name, photo] of Object.entries(photos)) if (star(name) === name || !photos[star(name)]) out[star(name)] = photo;
  return out;
}
