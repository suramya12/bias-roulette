// The song list of the Pop & Latin side (data/catalog.json): every song with an official video, one line each.
//   { id, t: title, by: act, with: [other lead acts here], y: year, up: upload date, kind, ch: channel, v: views }
// Visitors' saved cards are stored by video id. So a line leaves this list, or gets another video, only together with a
// line in data/retired.json: { id, t, by, y, now: the video that took its place, why }. Who owns the old card then has the new
// one (src/new-videos.js, written by chart.mjs). Without a `now` the card stays saved and is not shown.
// data/channels.json lists the channels a video may come from, each with its address (`at`), who it belongs to and what says so.
// A name proves nothing: fans call a channel "Billie Eilish" too. The address decides.
// data/videos.json holds what YouTube says of each video, so that a wrong one can be seen without watching it:
//   id: [YouTube's title, seconds or null when unknown, address of the channel, why it stays although the checks below doubt it]
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, fold, key } from './lib.mjs';

const FILE = join(ROOT, 'data/catalog.json');
export const KINDS = ['mv', 'performance', 'special', 'lyric', 'visualizer'];

/** Two songs are the same when act and title key agree. */
export const songKey = (s) => `${s.by}|${key(s.t)}`;

const RETIRED = join(ROOT, 'data/retired.json'), CHANNELS = join(ROOT, 'data/channels.json'), VIDEOS = join(ROOT, 'data/videos.json');
const read = async (file) => JSON.parse(await readFile(file, 'utf8'));
export const readRetired = () => read(RETIRED);
export const readChannels = () => read(CHANNELS);
export const readVideos = () => read(VIDEOS);
/** One video per line, by id. */
export const formatVideos = (videos) => `{\n${Object.keys(videos).sort().map((id) => `${JSON.stringify(id)}:${JSON.stringify(videos[id])}`).join(',\n')}\n}\n`;
export const writeVideos = (videos) => writeFile(VIDEOS, formatVideos(videos));

/** One song per line, acts and years in order, so a change shows as one line in a diff. */
export function format({ asOf, songs }) {
  const order = [...songs].sort((a, b) => a.by.localeCompare(b.by, 'en') || (b.y || 0) - (a.y || 0) || a.t.localeCompare(b.t, 'en') || (a.id < b.id ? -1 : 1));
  const line = ({ id, t, by, with: others, y, up, kind, ch, v }) => JSON.stringify({ id, t, by, ...(others?.length && { with: others }), ...(y && { y }), ...(up && { up }), ...(kind && { kind }), ...(ch && { ch }), ...(v && { v }) });
  return `{"asOf":${JSON.stringify(asOf)},"songs":[\n${order.map(line).join(',\n')}\n]}\n`;
}

export const readCatalog = async (file = FILE) => JSON.parse(await readFile(file, 'utf8'));
export const writeCatalog = async (catalog, file = FILE) => writeFile(file, format(catalog));

/** Seconds. Songs outside of it exist (an interlude, a film around a song), and each of them was looked at. */
export const LENGTH = [95, 720];
const NOT_A_SONG = new RegExp([
  'invitacion', 'invitation', 'video premiere?', '(?:album|disco|concierto) completo', 'full (?:album|concert|show)', 'greatest hits', 'lo mejor de',
  'epk', 'teaser', 'trailer', 'preview', 'snippet', 'sneak peek', 'adelanto', 'behind the (?:scenes|song|video)', 'making[ -]of', 'detras de (?:la|el|camaras)',
  'interview', 'entrevista', '(?<!from the [^)]*)documentary', 'documental', '(?:talks?|speaks?) (?:about|on)', 'speaks', 'explains', 'commentary', 'track by track',
  'megamix', 'medley', 'rehearsals?', 'special footage', 'scene\\W*$', 'dance practice', 'karaoke', '(?<!\\b(?:ft|feat|of|with)\\b[^)]*)bts\\)', 'podcast',
].map((w) => `\\b${w}(?!\\w)`).join('|'));
const ON_STAGE = /\bamerican idol\b|\blive\b|\ben vivo\b|\bao vivo\b|\blistening party\b|\bspotify singles\b|\bvevo (?:lift|presents|dscvr)\b|\bcolors show\b|\btiny desk\b|\bin the studio\b|\bunplugged\b|\bconcert\b|\bawards?\b|\bperformance (?:music )?video\b/;

/** What YouTube's own words and the length say against a video; nothing when it can be the song. */
export function doubts(song, [title, seconds] = []) {
  const out = [], said = fold(title || ''), own = fold(song.t).replace(/\s*[([].*$/, '');
  const word = said.match(NOT_A_SONG)?.[0], stage = said.match(ON_STAGE)?.[0];
  if (word && !own.includes(word)) out.push(`YouTube calls it "${title}", which is not the song`);
  if (seconds && (seconds < LENGTH[0] || seconds > LENGTH[1])) out.push(`${seconds} seconds is not the length of a song`);
  if (song.kind === 'mv' && stage && !own.includes(stage)) out.push(`YouTube calls it "${title}", which is a performance and not a music video`);
  return out;
}

/**
 * What is wrong with a catalog; an empty list when it can be used. `acts` is the set of known act names,
 * `channels` the accepted channels (without them only the lines themselves are read), `retired` the videos that left, `videos` what YouTube says of each, `bands` the bands of each person: { name: [bands] }.
 */
export function problems({ songs }, acts, { channels, retired = [], bands = {}, videos } = {}) {
  const out = [], ids = new Map(), known = channels && new Set(channels.map((c) => c.name)), addresses = channels && new Set(channels.map((c) => c.at)), gone = new Map(retired.map((r) => [r.id, r]));
  for (const s of songs) {
    const name = `${s.by} - ${s.t} (${s.id})`;
    if (!/^[\w-]{11}$/.test(s.id || '')) out.push(`${name}: not a video id`);
    if (ids.has(s.id)) out.push(`${name}: the video is listed twice, also as ${ids.get(s.id)}`);
    ids.set(s.id, name);
    if (gone.has(s.id)) out.push(`${name}: is in data/retired.json (${gone.get(s.id).why})`);
    if (known && !s.ch) out.push(`${name}: no channel`);
    else if (known && !known.has(s.ch)) out.push(`${name}: the channel "${s.ch}" is not in data/channels.json. Add it there when it belongs to the artist, a label or a distributor`);
    else if (known && videos?.[s.id]?.[0] && !addresses.has(videos[s.id][2])) out.push(`${name}: the channel at ${videos[s.id][2] || 'an unknown address'} is called "${s.ch}" too, but its address is not in data/channels.json`);
    if (!s.t?.trim() || s.t !== s.t.trim() || /\s[-–|]$|[\u200b\u200c\u200e\u200f\u2060\ufeff]/.test(s.t)) out.push(`${name}: no clean title`);
    if (/\b(?:official (?:music |lyric )?video|video oficial|visuali[sz]er|lyric video)\b/i.test(s.t)) out.push(`${name}: the title still says what kind of video it is`);
    for (const a of [s.by, ...(s.with || [])]) if (!acts.has(a)) out.push(`${name}: unknown act ${a}`);
    if (s.with?.includes(s.by)) out.push(`${name}: ${s.by} is named twice`);
    if (s.kind && !KINDS.includes(s.kind)) out.push(`${name}: unknown kind ${s.kind}`);
    if (videos && !videos[s.id]?.[0]) out.push(`${name}: data/videos.json has no line with YouTube's title for it`);
    else if (videos && !videos[s.id][3]) out.push(...doubts(s, videos[s.id]).map((d) => `${name}: ${d}. Take another video, or say in data/videos.json why it stays`));
  }
  for (const [one, theirs] of Object.entries(bands)) out.push(...twice(songs, [one, ...theirs]));
  if (videos) {
    // Whoever leads the song has it on the wheel, unless the wheel holds the song already in another version.
    const holds = new Set(songs.flatMap((s) => [s.by, ...(s.with || [])].map((a) => `${a}|${songName(s.t)}`)));
    for (const s of songs) for (const a of unnamed(s, videos[s.id]?.[0], acts, bands)) {
      if (!videos[s.id][3] && !holds.has(`${a}|${songName(s.t)}`)) out.push(`${s.by} - ${s.t} (${s.id}): YouTube's title names ${a} as a lead artist too. Add them to "with", or say in data/videos.json why not`);
    }
  }
  for (const r of retired) {
    const name = `data/retired.json: ${r.by} - ${r.t} (${r.id})`;
    if (!/^[\w-]{11}$/.test(r.id || '') || !r.t || !r.by || !r.why) out.push(`${name}: needs id, t, by and why`);
    if (gone.get(r.id) !== r) out.push(`${name}: is listed twice`);
    if (r.now && !ids.has(r.now)) out.push(`${name}: ${r.now} took its place and is not in the catalog`);
  }
  return out;
}

/** The song behind a title: "Dura REMIX" is "Dura". "Alone, Pt. II" and "Go Hard 2.0" are songs of their own. */
export const songName = (t) => key(fold(t).replace(/#/g, '').replace(/\s*[([][^)\]]*[)\]]/g, ' ').replace(/(?<=\S)\s*\b(?:remix|rmx|acoustic|acustic[oa]|unplugged|a cappella|extended|demo)\b.*$/, '')) || key(t);

/** A wheel holds the songs of a person and of their bands: the same song under two of these names, or as a remix, would stand there twice. */
function twice(songs, names) {
  const seen = new Map(), out = [];
  for (const s of songs) {
    if (![s.by, ...(s.with || [])].some((a) => names.includes(a))) continue;
    const k = songName(s.t), first = seen.get(k);
    if (first) out.push(`${s.by} - ${s.t} (${s.id}): on the wheel of ${names[0]} already, as ${first.by} - ${first.t} (${first.id})`);
    else seen.set(k, s);
  }
  return out;
}

/** The list of accepted channels, by name, one per line. */
export const formatLines = (rows) => `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`;

/** src/new-videos.js: the video a card stands for now, for every retired one that has a successor in the catalog. */
const SAVED_CARDS = './saved-cards.js'; // beside the file that is written, in pop/src
export function newVideos(retired) {
  const now = new Map(retired.filter((r) => r.now).map((r) => [r.id, r.now]));
  const last = (id, n = now.size) => { if (!now.has(id)) return id; if (!n) throw new Error(`data/retired.json: ${id} goes in a circle`); return last(now.get(id), n - 1); };
  const pairs = [...now.keys()].sort().map((id) => `  '${id}': '${last(id)}',`);
  return `// Written by scripts/chart.mjs from data/retired.json: the video that took the place of an older one.\nimport { renew } from '${SAVED_CARDS}';\n\nrenew('encore.collection.v1', {\n${pairs.join('\n')}\n});\n`;
}

const flat = (s) => fold(s).replace(/[^a-z0-9\u0080-\uffff]+/g, '');
const ALIASES = { pink: 'P!nk', cassie: 'Cassie Ventura', cherylcole: 'Cheryl', zaynmalik: 'ZAYN', laliesposito: 'Lali', lolaindigo: 'Lola Índigo' };
const GUEST = /\s*[([]?\b(?:ft|feat|featuring)\b\.?.*$/i;
const JOIN = /\s*[,&+/❌✖✺•×]\uFE0F?\s*|\s+(?:x|and|y|e|vs\.?|con|with)\s+/iu;
const WITH = /[([](?:duet )?with ([^)\]]+)[)\]]/i;

/**
 * The acts a YouTube title names as lead artists: "Lady Gaga, Bruno Mars - Die With A Smile" names two,
 * "Song - A, B", "A | B - Song" and "A - Song (with B)" as well; whoever stands behind "ft." is a guest and is left out.
 * `acts` is the set of known act names.
 */
export function leadActs(title, acts) {
  const byKey = new Map([...acts].map((a) => [flat(a), a]));
  for (const [k, a] of Object.entries(ALIASES)) if (acts.has(a)) byKey.set(k, a);
  const find = (text) => {
    const words = text.replace(GUEST, '').trim();
    if (byKey.has(flat(words))) return [byKey.get(flat(words))];
    const parts = words.split(JOIN).filter(Boolean), out = [];
    // "Selena Gomez & The Scene" is one act: the longest run of parts that is a name wins.
    for (let i = 0; i < parts.length;) {
      let n = parts.length - i;
      while (n && !byKey.has(flat(parts.slice(i, i + n).join(' and '))) && !byKey.has(flat(parts.slice(i, i + n).join('')))) n--;
      if (n) out.push(byKey.get(flat(parts.slice(i, i + n).join(' and '))) || byKey.get(flat(parts.slice(i, i + n).join(''))));
      i += n || 1;
    }
    return [...new Set(out)];
  };
  const names = title.replace(/(?![❌✖✺•×])[\p{Extended_Pictographic}\uFE0F]/gu, ' ');
  const pieces = names.replace(/\s*[([](?!\s*(?:ft|feat|featuring)\b)[^)\]]*[)\]]/gi, ' ').split(/\s+[-–—|:]\s*|\s*[|]\s*|:\s+|\s+["“]/).map((p) => p.trim());
  if (pieces.length < 2) return [];
  const at = pieces.findIndex((p) => find(p).length), out = at < 0 ? [] : find(pieces[at]);
  for (const p of pieces.slice(at + 1)) { if (!out.length || !byKey.has(flat(p))) break; out.push(byKey.get(flat(p))); }
  return [...new Set([...out, ...(out.length ? find(names.match(WITH)?.[1] || '') : [])])];
}

/** The lead acts YouTube's title names and the line does not. A band and its members stand for each other, and an act the song is named after ("Nirvana") does not sing it. */
export function unnamed(song, title, acts, bands = {}) {
  const own = [song.by, ...(song.with || [])], known = new Set(own.flatMap((a) => [a, ...(bands[a] || [])]));
  for (const [one, theirs] of Object.entries(bands)) if (theirs.some((b) => own.includes(b))) known.add(one);
  return leadActs(title || '', acts).filter((a) => !known.has(a) && flat(a) !== flat(song.t.replace(/\s*[([].*$/, '')));
}

/** Titles that name a still or looping picture; "Official Visual" and "Vizualizer" are not music videos. */
export const isVisualizer = (title) => /\bvi[sz]uali[sz](?:er|ador|ar)\b|\bofficial visuals?\b|\(visuals?\)|\([áa]lbum visual\)/i.test(title) && !/\bvideo\b/i.test(title.replace(/\bvisual video\b/i, ''));

/** Three figures are all the page shows ("1.23B"); the rest would only make the file heavier. */
export function round3(n) {
  if (!(n >= 1000)) return Math.round(n || 0);
  const unit = 10 ** (Math.floor(Math.log10(n)) - 2);
  return Math.round(n / unit) * unit;
}

/**
 * The scored songs, best first. `streams(act, titleKey)` and `views(id)` answer with numbers or 0.
 * An act and its title key have their streams counted once, for the video with the most views.
 */
export function score(songs, { streams, views }) {
  const rows = songs.map((s) => ({ ...s, v: views(s.id) || s.v || 0 })).sort((a, b) => b.v - a.v);
  const taken = new Set();
  for (const s of rows) {
    const k = songKey(s), others = (s.with || []).map((a) => streams(a, key(s.t)));
    s.s = taken.has(k) ? 0 : Math.max(streams(s.by, key(s.t)), ...others, 0);
    taken.add(k);
  }
  for (const s of rows) s.score = (s.s + s.v) / 2;
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  rows.forEach((s, i) => { s.o = i + 1; });
  return rows;
}

/** Every artist card with the songs of its wheel: own songs, songs it leads with somebody, songs of its bands. */
export function wheels(rows, roster) {
  const of = new Map();
  const add = (act, s) => { if (!of.has(act)) of.set(act, []); of.get(act).push(s); };
  for (const s of rows) for (const a of [s.by, ...(s.with || [])]) add(a, s);
  return roster.map((r) => {
    const own = of.get(r.name) || [], seen = new Set(own.map((s) => s.id));
    const band = r.bands.flatMap((b) => of.get(b) || []).filter((s) => !seen.has(s.id) && seen.add(s.id));
    const sum = (list) => list.reduce((t, s) => t + s.score, 0);
    const group = r.kind === 'group';
    return {
      name: r.name, weight: sum(own) + sum(band) / 3,
      nBand: group ? own.length : band.length, nSolo: group ? 0 : own.length,
      songs: [...own, ...band].sort((a, b) => a.o - b.o).map((s) => s.id),
    };
  });
}
