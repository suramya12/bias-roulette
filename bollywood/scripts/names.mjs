// The names of people in the lists of the Bollywood side.
//   cleanNames(text)      singers or composers as a film's track list or a video's title gives them -> the names in them
//   readCredits(rows)     data/credits.csv -> who sings on a video
//   actorsAmong(songs)    who is an actor by the songs: often on screen, seldom named as a singer
//   readAliases(rows)     data/aliases.csv -> { star(name, film), singer(name), film(name, year) }: the one name a person or a film has here
//   plainFilm(name)      the film's name without the remark that tells two of one name apart
//   wrongCard(card)       why a card cannot be right, or ''
//   otherFilm(films)(card)  the other film its video is from, or ''
//   tooEarly(songs)       cards from long before the star's other films
//   readConfirmed(rows)  data/confirmed.csv -> the videos whose card looks wrong to these rules and is right
//   withOld(songs, ids)   the older videos of a song that were a card in a release; newVideos(songs) is new-videos.js, which says so to the page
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

/**
 * songs ({ stars, singers }) -> the names of people who are on screen in three songs or more and sing in a third as many at most.
 * Such a name among the singers was read from the title of a video, "Rajkumar, Mohd Rafi": it needs a row in credits.csv.
 */
export function actorsAmong(songs) {
  const seen = new Map(), sung = new Map(), add = (map, names) => { for (const name of new Set(names.map(key))) map.set(name, (map.get(name) ?? 0) + 1); };
  for (const { stars, singers } of songs) { add(seen, stars); add(sung, singers); }
  const actors = new Set([...seen].filter(([name, times]) => times >= 3 && (sung.get(name) ?? 0) * 3 <= times).map(([name]) => name));
  return (name) => actors.has(key(name));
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

/** "Agent Vinod (1977 film)" and "Single (Neeru Bajwa)" are names in a list; the card says the film, or that there is none. */
export const plainFilm = (film) => film.replace(/^Single \(.*\)$/, 'Single').replace(/\s+\((?:(?:\d{4}|[\p{L}-]+)\s+)*(?:film|soundtrack|album)\)$|\s+\(\d{4}\)$/iu, '');

// What a video's title adds to the song and what is no song at all. "Lyrical" or "Live" can be a word of the song.
const LEFTOVER = /with\s*lyrics\b|\b(?:teasers?|trailers?|jukebox|full (?:video|song)|video song|lyrical video|official (?:video|audio))\b|^(?:singers?|lyrics?|songs?|audio|video)$/i;
// Another recording than the one in the film.
const OTHER = /\b(recreat(?:ed|ion)|covers?|tribute (?:by|song|version)|concept song|behind the scenes?|making of|teasers?|trailers?|a ?capp?ella|dance cover|success meet)\b/i;

/**
 * -> why the card of a song cannot be right, or '': the clear cases only, so that a list can be refused for them.
 * song, film, stars and singers as the card has them, title: the title of its video.
 */
export function wrongCard({ song, film, title = '', stars = [], singers = [] }) {
  const other = title.match(OTHER)?.[0], says = ` ${key(song)} ${key(film)} `;
  if (LEFTOVER.test(song)) return 'the title of a video, not of a song';
  if ([...stars, ...singers].some((name) => key(name) === key(song))) return 'a name, not a song';
  // A single is nobody's film: there a new recording of an old song is the song.
  if (other && film !== 'Single' && !says.includes(` ${key(other).split(' ')[0]} `)) return `another recording: ${other}`;
  return '';
}

// One name in the spellings of several labels: "Pyaar Tune" and "Pyar Tune", "Fool & Final" and "Fool N Final".
const loose = (text) => key(text.replace(/&/g, ' n ')).replace(/\band\b/g, 'n').replace(/ /g, '').replace(/w/g, 'v').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/h/g, '').replace(/(.)\1+/g, '$1');
// The parts of a video's title, as they are and without "Movie", "Full Video" and the like.
const partsOf = (title) => title.split(/[|:()"“”[\]–]+|\s-\s/).flatMap((part) => [part.trim(), part.replace(/\b(?:movie|film|full|video|telugu|tamil|hindi|title track|4k|8k|hd|(?:19|20)\d\d)\b/gi, ' ').trim()]).filter(Boolean);

/**
 * films: all films of the lists. aliasOf(name, year): another name of the film of the card, as data/aliases.csv has it.
 * -> (card) => the film the title of its video names in a part of its own, while it does not name the one of the card, or ''.
 * A name of one word can be a person, so it does not count.
 */
export function otherFilm(films, aliasOf = (name) => name) {
  const known = new Set(films.filter((name) => /\S\s+\S/.test(name)).map(loose));
  return ({ song, film, year = '', title = '' }) => {
    const own = loose(film.replace(/[:(].*/, '')), parts = partsOf(title);
    if (film === 'Single' || loose(title).includes(own) || parts.some((part) => loose(part).includes(own))) return '';
    return parts.find((part) => /\S\s+\S/.test(part) && known.has(loose(part)) && !loose(song).includes(loose(part)) && loose(aliasOf(part, String(year))) !== loose(film)) ?? '';
  };
}

/**
 * Cards of a star that stand alone, more than 15 years before all the others: the film is another one of that name, or the star is
 * in a single that has the name of an old film. songs: { id, year, stars } -> [[id, star]]
 */
export function tooEarly(songs) {
  const years = new Map(), out = [];
  for (const { id, year, stars } of songs) for (const star of stars) years.set(star, [...(years.get(star) ?? []), [Number(year), id]]);
  for (const [star, list] of years) {
    list.sort(([a], [b]) => a - b);
    if (list.length >= 3 && list[1][0] - list[0][0] > 15) out.push([list[0][1], star]);
  }
  return out;
}

/** data/confirmed.csv (video, song, film, looks, source): a card that wrongCard, otherFilm or tooEarly would stop, and the source that says it is right. */
export function readConfirmed(rows) {
  const ids = new Set();
  for (const { video, looks, source } of rows) {
    if (!/^[\w-]{11}$/.test(video) || !looks || !source) throw new Error(`confirmed.csv: incomplete row for ${video}`);
    if (ids.has(video)) throw new Error(`confirmed.csv: ${video} twice`);
    ids.add(video);
  }
  return ids;
}

/** The older videos of the songs -> the song each stands for now. A video of two songs, and one that is a song itself, stand for nothing. */
export function olderVideos(songs) {
  const ids = new Set(songs.map((s) => s.id)), now = new Map();
  for (const s of songs) for (const old of s.backups ?? []) if (!ids.has(old)) now.set(old, now.has(old) ? null : s.id);
  return new Map([...now].filter(([, id]) => id));
}
/** The songs, each with `was`: its older videos that were a card in a release. released: a Set of ids. Nobody has a card of the others. */
export function withOld(songs, released) {
  const was = new Map();
  for (const [old, id] of olderVideos(songs)) if (released.has(old)) was.set(id, [...(was.get(id) ?? []), old].sort());
  return songs.map(({ was: before, ...song }) => (was.has(song.id) ? { ...song, was: was.get(song.id) } : song));
}
const SAVED_CARDS = '../pop/src/saved-cards.js'; // as new-videos.js sees it
/** new-videos.js, which the page loads before the Collection: only what somebody can have, so that it stays small. */
export function newVideos(songs) {
  const lines = songs.flatMap((s) => (s.was ?? []).map((old) => `  '${old}': '${s.id}',\n`)).sort();
  return `// Written by bollywood/scripts/resolve.mjs: the video that took the place of an older one, for the cards of every release (tests/fixtures).\nimport { renew } from '${SAVED_CARDS}';\n\nrenew('bolly.collection.v1', {\n${lines.join('')}});\n`;
}

/** Photos stay with their person when the name changes. -> the same photos under the names of today; one that is there under both is the one of today. */
export function renamePhotos(photos, { star }) {
  const out = {};
  for (const [name, photo] of Object.entries(photos)) if (star(name) === name || !photos[star(name)]) out[star(name)] = photo;
  return out;
}
