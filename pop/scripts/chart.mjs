// Builds data/data.json from the song list data/catalog.json: Spotify totals across versions (lead
// credits only) and YouTube views from kworb.net give the score, the rank and the artists' wheels.
//   node scripts/chart.mjs [--fresh]
// Every song of the catalog is in the result. Songs kworb knows and the catalog lacks are printed.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, getText, fold, key, cleanTitle, num, writeJSON, readJSON } from './lib.mjs';
import { decodeHtml } from '../../scripts/safe-text.mjs';
import { ALL, BIAS, BANDS, EXCLUDE, EXTRA_VIDEOS, BAD_VIDEOS } from './roster.mjs';
import { newVideos, readCatalog, readChannels, readRetired, readVideos, writeCatalog, writeVideos, problems, round3, score, songKey, wheels } from './catalog.mjs';

const K = 'https://kworb.net';
const nameKey = (s) => fold(s).replace(/[^a-z0-9]+/g, '');

// ---- 1. kworb directories: Spotify artist ids, YouTube artist slugs ----
const spIds = new Map();
for (const m of (await getText(`${K}/spotify/artists.html`)).matchAll(/artist\/([A-Za-z0-9]{22})_songs\.html">([^<]+)</g))
  if (!spIds.has(nameKey(decodeHtml(m[2])))) spIds.set(nameKey(decodeHtml(m[2])), m[1]);
const ytSlugs = new Map();
for (const m of (await getText(`${K}/youtube/archive.html`)).matchAll(/href="artist\/([^".]+)\.html">([^<]+)</g))
  ytSlugs.set(nameKey(decodeHtml(m[2])), m[1]);

// ---- 2. Acts: solo persons, groups and bands ----
const acts = [];
for (const r of ALL) acts.push({ name: r.name, spotify: r.spotify === false ? null : r.spotify || r.name, spid: r.spid, yt: r.yt, latin: r.latin, isBand: false });
for (const [name, o] of Object.entries(BANDS)) {
  const card = acts.find((a) => a.name === name); // a band that is also a group card (Fifth Harmony)
  if (card) card.isBand = true;
  else acts.push({ name, spotify: o.spotify || name, spid: o.spid, yt: o.yt, latin: false, isBand: true });
}
for (const r of ALL) for (const b of r.bands) if (r.latin) acts.find((a) => a.name === b).latin = true;
const actNames = new Set(acts.map((a) => a.name));
const catalog = await readCatalog(), channels = await readChannels(), retired = await readRetired(), videos = await readVideos();
const left = new Set(retired.map((r) => r.id)); // these videos do not come back
const bands = Object.fromEntries(ALL.map((r) => [r.name, r.bands]));
const wrong = problems(catalog, actNames, { channels, retired, bands, videos });
if (wrong.length) throw new Error(`data/catalog.json:\n  ${wrong.join('\n  ')}`);
const unknown = catalog.songs.filter((s) => !videos[s.id][1]).length;
if (unknown) console.warn(`${unknown} videos have no length in data/videos.json: nothing says they are not too short or too long`);

const REJECT = /\b(audio|lyrics?|letra|visuali[sz]er|teaser|trailer|dance practice|practice|live|en vivo|ao vivo|fan ?made|reaction|8d|karaoke|instrumental|slowed|sped up|cover|shorts|rehearsal|behind the scenes|making of|concert|tour|vertical|color coded|acoustic|official audio|animated|dance video|choreography|commentary|interview|documentary|full album|mashup|stadium|anniversary|fan edition|weekends with|unplugged|mtv|grammys?|awards|festival|glastonbury|coachella|snl|tiny desk|tiktok|compilation|speed up|sessions?|coke studio|relief|premios?|vevo presents|acustic[oa]|stripped|asl)\b/;

const FEAT = /\s+(?:ft\.?|feat\.?|featuring)\s[^-–—|]*/gi;
/** Title keys a video could stand for. Quoted title wins; otherwise split on separators. */
function videoKeys(title, actNameKeys) {
  const t = title.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  const bare = t.replace(/\s*[([][^)\]]*[)\]]/g, ' ').replace(FEAT, ' ');
  const q = bare.match(/(?:^|\s)['"]([^'"]{1,80})['"](?=$|[\s,|.!-])/);
  if (q) return [key(q[1])];
  const parts = bare.split(/\s*[-–—|:]\s+|\s+[-–—]|[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 1) return [key(parts[0])];
  const keys = parts.map((p) => key(p)).filter(Boolean);
  // A part that is just an act's name never stands for a song (unless the song shares it, checked by caller).
  return keys.filter((k) => !actNameKeys.has(k) || keys.length === 1);
}
function rejected(title, songKey) {
  let f = fold(title).replace(/official (music )?video|music video/g, '');
  for (const n of rejectNames) f = f.replace(n, ''); // "The Asteroids Galaxy Tour" is not a tour video
  const m = f.match(REJECT);
  return m && !songKey.includes(m[1].replace(/[^a-z0-9]/g, ''));
}

const allVideos = new Map(); // id -> {id, title, views}
const actNameKeys = new Set(acts.map((a) => key(a.name)));
const rejectNames = acts.map((a) => fold(a.name)).filter((n) => REJECT.test(n));
const missing = [];
for (const a of acts) {
  const id = a.spotify && (a.spid || spIds.get(nameKey(a.spotify)));
  const slug = a.yt || ytSlugs.get(nameKey(a.name)) || nameKey(a.name);
  a.songs = [];
  a.streams = new Map();
  if (!id) { if (a.spotify) missing.push(`spotify:${a.name}`); } else {
    const html = (await getText(`${K}/spotify/artist/${id}_songs.html`)) || '';
    if (!html) missing.push(`spotify page:${a.name} (${id})`);
    const groups = new Map();
    for (const m of html.matchAll(/<td class="text"><div>(\* )?<a href="https:\/\/open\.spotify\.com\/track\/[^"]+"[^>]*>([^<]+)<\/a><\/div><\/td><td>([\d,]+)</g)) {
      if (m[1]) continue; // featured only: never credit to this act
      const title = decodeHtml(m[2]), k = key(title), s = num(m[3]);
      if (!k) continue;
      a.streams.set(k, (a.streams.get(k) || 0) + s);
      if (EXCLUDE.has(`${a.name}|${k}`)) continue;
      const g = groups.get(k) || { k, title: cleanTitle(title), best: 0, s: 0 };
      g.s += s;
      if (s > g.best) { g.best = s; g.title = cleanTitle(title); }
      groups.set(k, g);
    }
    // 20M+ streams; smaller artists keep their 8 biggest songs (500K+) so they still get a wheel.
    const all = [...groups.values()].sort((x, y) => y.s - x.s);
    a.songs = all.filter((g, i) => g.s >= 20e6 || (i < 8 && g.s >= 5e5));
  }
  const yt = await getText(`${K}/youtube/artist/${slug}.html`);
  if (!yt) missing.push(`youtube:${a.name} (${slug})`);
  a.videos = [];
  for (const m of (yt || '').matchAll(/href="\.\.\/video\/([\w-]{11})\.html">([^<]+)<\/a><\/div><\/td><td>([\d,]+)</g)) {
    const v = { id: m[1], title: decodeHtml(m[2]), views: num(m[3]) };
    a.videos.push(v);
    if (!allVideos.has(v.id) || allVideos.get(v.id).views < v.views) allVideos.set(v.id, v);
  }
}
for (const m of (await getText(K + '/youtube/topvideos.html')).matchAll(/href="video\/([\w-]{11})\.html">([^<]+)<\/a><\/div><\/td><td>([\d,]+)</g))
  if (!allVideos.has(m[1])) allVideos.set(m[1], { id: m[1], title: decodeHtml(m[2]), views: num(m[3]) });
if (missing.length) console.warn('Missing pages:', missing.join(', '));

// ---- 3. Songs kworb has an MV for and the catalog lacks ----
const vids = [...allVideos.values()];
function findVideo(a, g) {
  const extra = EXTRA_VIDEOS[`${a.name}|${g.k}`];
  if (extra) return allVideos.get(extra) || { id: extra, title: '(manual)', views: 0 };
  if (!a.pool) {
    const ak = fold(a.name).replace(/[^a-z0-9]+/g, '');
    a.pool = [...new Set([...a.videos, ...vids.filter((v) => (v.f ??= fold(v.title).replace(/[^a-z0-9]+/g, '')).includes(ak))])];
  }
  return pickBest(a.pool, g, a);
}
/** "Other Artist - Song ft. This Act": this act is only featured, so the MV is not theirs. */
function featured(title, a) {
  const t = fold(title), n = fold(a.name);
  const [head, ...rest] = t.split(/\s[-|]\s/);
  if (!rest.length || head.includes(n)) return false;
  const ft = rest.join(' - ').match(/\b(?:ft|feat|featuring)\b\.?\s(.*)/);
  return !!ft && ft[1].includes(n);
}
/** Best official MV for a song: the one with the most views. */
function pickBest(pool, g, a) {
  let best = null;
  for (const v of pool) {
    if (BAD_VIDEOS.has(v.id) || left.has(v.id) || rejected(v.title, g.k) || featured(v.title, a)) continue;
    // A remix video is not the song's MV (unless the song is the remix).
    if (/\bremix\b/i.test(v.title) && !g.k.includes('remix')) continue;
    if (!(v.keys ??= videoKeys(v.title, actNameKeys)).includes(g.k)) continue;
    if (!best || v.views > best.views) best = v;
  }
  return best;
}

const byId = new Map(catalog.songs.map((s) => [s.id, s]));
const has = new Set(catalog.songs.flatMap((s) => [s.by, ...(s.with || [])].map((a) => songKey({ by: a, t: s.t }))));
const lacking = [];
for (const a of acts) for (const g of a.songs) {
  if (has.has(`${a.name}|${g.k}`)) continue;
  const v = findVideo(a, g);
  if (v && !byId.has(v.id)) lacking.push({ act: a.name, key: g.k, title: g.title, streams: g.s, id: v.id, views: v.views, video: v.title });
}
await writeJSON('.cache/lacking.json', lacking);

// ---- 3b. Newest official MV per artist (data/latest.json, written by scripts/latest.mjs) ----
// One that the catalog lacks is added to it, unless the same song is there under another video or the channel is not accepted.
/** Song title out of an MV title: the quoted part, else what is left after the act name and "Official Music Video". */
function songTitleOf(title, names) {
  const t = title.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  const bare = t.replace(/\s*[([][^)\]]*[)\]]/g, ' ').replace(FEAT, ' ');
  const dq = bare.match(/(?:^|\s)"([^"]{1,80})"(?=$|[\s,|.!-])/); // "Pa' Que Llorar": the apostrophe is not a quote
  if (dq) return cleanTitle(dq[1]);
  const q = bare.match(/(?:^|\s)['"]([^'"]{1,80})['"](?=$|[\s,|.!-])/);
  if (q) return cleanTitle(q[1]);
  const nameKeys = new Set(names.map((n) => key(n)));
  // "Artist, Other Artist - Song": the song is what follows the first spaced dash.
  const segs = bare.split(/\s+[-–—]\s+/);
  const rest = segs.length > 1 ? segs.slice(1).join(' - ') : bare;
  const parts = rest.split(/\s*[|:]\s+|\s+[-–—]|[-–—]\s+/).map((p) => p.trim()).filter(Boolean)
    .filter((p) => !nameKeys.has(key(p)) && !/^(official )?(music )?video$|^official mv$/i.test(p));
  return cleanTitle(parts[0] || rest.trim() || title);
}
const accepted = new Set(channels.map((c) => c.at));
const latest = await readJSON('data/latest.json').catch(() => ({}));
let added = 0;
for (const r of ALL) {
  const l = latest[r.name];
  if (!l?.id || byId.has(l.id) || left.has(l.id)) continue;
  const said = await getText(`https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D${l.id}`, { json: true }).catch(() => null);
  const at = said && decodeURIComponent(JSON.parse(said).author_url).replace(/^https?:\/\/www\.youtube\.com\//, '');
  if (!accepted.has(at)) { console.warn(`latest MV ${l.id} (${r.name}) skipped: "${l.channel}" at ${at} is not in data/channels.json`); continue; }
  const song = { id: l.id, t: songTitleOf(l.title, [r.name]), by: r.name, y: Number(l.published?.slice(0, 4)), up: l.published, kind: 'mv', ch: l.channel, v: l.views };
  if ([r.name, ...r.bands].some((by) => has.has(songKey({ by, t: song.t })))) { console.warn(`latest MV ${l.id} "${song.t}" (${r.name}) skipped: the catalog has the song`); continue; }
  videos[l.id] = [l.title, null, at];
  catalog.songs.push(song); byId.set(l.id, song); has.add(songKey(song)); added++;
  console.log(`latest MV added: ${r.name} | ${song.t} | ${l.published} | ${l.id}`);
}
if (added) { await writeCatalog(catalog); await writeVideos(videos); }
await writeFile(join(ROOT, 'src/new-videos.js'), newVideos(retired));

// ---- 4. Score, rank, and write what the game needs ----
const byName = new Map(acts.map((a) => [a.name, a]));
const rows = score(catalog.songs, {
  streams: (act, k) => byName.get(act).streams.get(k) || 0,
  views: (id) => allVideos.get(id)?.views || 0,
});
const cards = new Map(wheels(rows, ALL).map((w) => [w.name, w]));
const artists = ALL.map((r) => {
  const { weight, nBand, nSolo, songs } = cards.get(r.name);
  return { name: r.name, kind: r.kind, latin: r.latin, bands: r.bands, main: true, bias: BIAS.indexOf(r.name) + 1, nBand, nSolo, weight, songs };
});
// Power 1-10 by rank: each step is a tenth of the artists (10 = top 10%).
const order = [...artists].sort((x, y) => x.weight - y.weight);
order.forEach((a, i) => { a.power = Math.min(10, 1 + Math.floor((10 * i) / order.length)); });
artists.forEach((a) => delete a.weight);

// `latin` and `band` are written only when true, numbers with three figures: the page shows no more.
const songs = rows.map(({ id, t, by, s, v, o }) => {
  const a = byName.get(by);
  return { id, t, by, s: round3(s), v: round3(v), o, ...(a.latin && { latin: true }), ...(a.isBand && { band: true }) };
});
const file = await writeJSON('data/data.json', { updated: new Date().toISOString().slice(0, 10), scored: songs.length, artists, songs });

console.log(`${songs.length} songs, ${artists.length} artists -> ${file}`);
const empty = artists.filter((a) => a.songs.length < 3).map((a) => `${a.name}(${a.songs.length})`);
if (empty.length) console.warn('Artists with < 3 songs:', empty.join(', '));
if (lacking.length) console.warn(`\n${lacking.length} songs with an MV on kworb that the catalog lacks (all in .cache/lacking.json), the biggest:\n  ${lacking.sort((x, y) => y.streams - x.streams).slice(0, 40).map((x) => `${x.act} | ${x.title} | ${x.id} | ${x.video}`).join('\n  ')}`);
