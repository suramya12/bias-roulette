import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { safeFetch } from '../../scripts/safe-fetch.mjs';
import { escapeMarkdown as cell } from '../../scripts/safe-text.mjs';
import { extractInitialData, videosFromSearch, extractPlayerResponse, playability } from '../../anime/scripts/lib.mjs';
import { actorsAmong, cleanNames, newVideos, otherFilm, parseCSV, plainFilm, readAliases, readConfirmed, readCredits, tooEarly, withOld, wrongCard } from './names.mjs';

const root = process.env.BOLLY_ROOT || fileURLToPath(new URL('../', import.meta.url));
const cache = join(root, '.cache');
await mkdir(cache, { recursive: true });
const optional = file => readFile(join(root, file), 'utf8').then(parseCSV, e => { if (e.code === 'ENOENT') return []; throw e; });
// Everybody has one name here: data/aliases.csv says which, and names.mjs takes out what is no name.
const aliases = readAliases(await optional('data/aliases.csv'));
const unique = list => [...new Set(list)];
// What a release had: somebody can have a card of it. Every release leaves its ids there.
const releases = fileURLToPath(new URL('../../tests/fixtures/', import.meta.url));
const released = new Set((await Promise.all((await readdir(releases)).filter(name => /^release-.*\.json$/.test(name)).map(name => readFile(join(releases, name), 'utf8')))).flatMap(text => JSON.parse(text).bollywood.songs.split(' ')));
const seeds = parseCSV(await readFile(join(root, 'data/seeds.csv'), 'utf8'));
const rows = seeds.map(r => ({
  ...r, film: aliases.film(r.film, r.year), name: aliases.star(r.name, r.film),
  singers: unique(cleanNames(r.singers).flatMap(n => aliases.singer(n).split(', '))).join(', '), composer: unique(cleanNames(r.composer).flatMap(n => aliases.singer(n).split(', '))).join(', '),
  picturised_on: unique(cleanNames(r.picturised_on).flatMap(n => aliases.star(n, r.film).split(', '))).join(', '),
}));
const creditRows = await optional('data/credits.csv'), sourced = new Set(creditRows.map(r => r.video));
const sungBy = readCredits(creditRows, aliases.singer, unique(rows.filter(r => r.deck === 'STARS').map(r => r.name)));
// Videos somebody checked by hand or by script: they win over a search. See readPicks.
// They have no year, so a film with two spellings is looked up in the row of the song.
const filmToday = new Map(seeds.map((r, i) => [`${foldText(r.song)}|${foldText(r.film)}`, rows[i].film]));
// Cards that look wrong to the rules below and are right by a source.
const confirmed = readConfirmed(await optional('data/confirmed.csv'));
const picks = readPicks((await optional('data/picks.csv')).map(p => ({ ...p, film: filmToday.get(`${foldText(p.song)}|${foldText(p.film)}`) ?? p.film })));
const fold = foldText;
const phonetic = s => fold(s).replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/ei/g, 'e').replace(/w/g, 'v').replace(/(.)\1+/g, '$1').split(' ').map(w => w.length > 3 ? w.replace(/n$/, '') : w).join(' ');
const contains = (hay, needle) => !!needle && (` ${phonetic(hay)} `).includes(` ${phonetic(needle)} `);
for (const r of rows) if (/^\s*#|^[^\p{L}\p{N}]*$/u.test(r.film)) throw new Error(`seeds.csv: ${r.film || 'nothing'} is no film (${r.song})`);
const names = rows.filter(r => r.deck === 'STARS').map(r => r.name).filter((v, i, a) => a.indexOf(v) === i);
const singers = [...new Set(rows.flatMap(r => r.singers.split(',').map(s => s.trim()).filter(Boolean)))];
const films = [...new Set([...rows.map(r => r.film), 'Tera Mera Saath Rahe', 'Kahan Shuru Kahan Khatam'].filter(f => f.split(/\s+/).length >= 3 && f.length >= 12))];
function searchVideos(data) {
  const result = videosFromSearch(data), seen = new Set(result.map(v => v.id)), stack = [data];
  while (stack.length) {
    const node = stack.pop(); if (!node || typeof node !== 'object') continue;
    const v = node.lockupViewModel;
    if (v?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && v.contentId && !seen.has(v.contentId)) {
      const m = v.metadata?.lockupMetadataViewModel, avatar = m?.image?.decoratedAvatarViewModel;
      const parts = (m?.metadata?.contentMetadataViewModel?.metadataRows ?? []).flatMap(r => r.metadataParts ?? []);
      const channel = avatar?.a11yLabel?.replace(/^Go to channel /, '').replace(/ and \d+ more$/, '') ?? '';
      const channelId = avatar?.rendererContext?.commandContext?.onTap?.innertubeCommand?.browseEndpoint?.browseId ?? '';
      const duration = (v.contentImage?.thumbnailViewModel?.overlays ?? []).flatMap(o => o.thumbnailBottomOverlayViewModel?.badges ?? []).map(b => b.thumbnailBadgeViewModel?.text).find(t => /^\d+(?::\d{2}){1,2}$/.test(t ?? ''));
      const seconds = duration ? duration.split(':').reduce((n, p) => n * 60 + Number(p), 0) : 0;
      const viewsText = parts.map(p => p.text?.content ?? '').find(t => /^\d[\d,.]*\s*[KMB]?\s*(?:views?)?$/i.test(t));
      const match = viewsText?.match(/^([\d,.]+)\s*([KMB])?/i);
      const views = match ? Number(match[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[match[2]?.toUpperCase()] ?? 1) : 0;
      result.push({ id: v.contentId, title: m?.title?.content ?? '', channel, channelId, seconds, views }); seen.add(v.contentId);
    }
    for (const value of Object.values(node).reverse()) if (value && typeof value === 'object') stack.push(value);
  }
  return result;
}
const groups = new Map();
for (const row of rows) { const key = `${fold(row.song)}|${fold(row.film)}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); }
const allow = /^(?:T-Series|YRF|Yash Raj Films|Saregama Music|Saregama India|Saregama GenY|Saregama Hum Bhojpuri|Saregama Music Tamil|Sony Music India|Zee Music Company|Tips Official|Tips Music|Eros Now Music|Shemaroo Filmi Gaane|Venus|Venus Movies|Ultra Bollywood|Rajshri|Goldmines Gaane Sune Ansune|Red Chillies Entertainment|Dharma Productions|Excel Entertainment|Junglee Music|Ultra Classic|Shemaroo Romantic Songs|Universal Music India|Rajshri Music|Tips Films|Eros Now|Saregama Classics|Aditya Music|Lahari Music|Sony Music South|Think Music India|Saregama Tamil|Saregama Telugu|T-Series Telugu|T-Series Tamil|Mango Music|Sun TV|Divo Music|Sony Music Kannada|Zee Music South|Speed Records|SonyMusicIndiaVEVO|SonyMusicSouthVEVO|UMusicIndiaVEVO|T-Series Bollywood Classics)$/i;
// A joint upload is listed as "Label and Other Channel": the first name is the owner.
const allowed = channel => allow.test(channel) || allow.test(channel.split(' and ')[0]);
const reject = /\b(?:audio|lyrical|lyrics?|jukebox|teaser|trailer|unplugged|covers?|8d|slowed|reverb|lo[ -]?fi|mashup|karaoke|instrumental|status|shorts|making|live|concert|revival|remix|remake)\b|\b(?:lp|original) recording\b|behind[ -]the[ -]scenes/i;
let last = 0;
async function page(url) {
  const file = join(cache, createHash('sha256').update(url).digest('hex') + '.html');
  try { return await readFile(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = 2500 - (Date.now() - last); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    try {
      last = Date.now(); const response = await safeFetch(url, { hosts: ['www.youtube.com'], headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en', Cookie: 'SOCS=CAI; CONSENT=YES+1' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      if (url.includes('/results?')) extractInitialData(html); else extractPlayerResponse(html);
      await writeFile(file, html); return html;
    } catch (e) { if (attempt === 3) throw e; console.warn(`retry ${attempt + 1}: ${e.message}`); await new Promise(r => setTimeout(r, [15000, 45000, 120000][attempt])); }
  }
}
function gate(v, seed, search = false) {
  if (!(search && !v.channel) && !allowed(v.channel)) return false;
  const hindi = /[ऀ-ॿ]/;
  if (search && hindi.test(v.title)) return !v.seconds || (v.seconds >= 90 && v.seconds <= 600); // localized title: real check on the English watch page
  if (!contains(v.title, seed.song) || reject.test(v.title)) return false;
  if (/\breprise\b/i.test(v.title) && !/\breprise\b/i.test(seed.song)) return false;
  if (/\b(?:female|male) version\b/i.test(v.title) && !/\b(?:female|male) version\b/i.test(seed.song)) return false;
  const otherFilm = films.some(f => fold(f) !== fold(seed.film) && contains(v.title, f));
  if (otherFilm && !contains(v.title, seed.film)) return false;
  const titleSingers = singers.filter(n => contains(v.title, n) && !contains(seed.composer, n));
  if (titleSingers.length && !seed.singers.split(',').some(n => contains(v.title, n.trim()))) return false;
  return ((search && !v.seconds) || (v.seconds >= 90 && v.seconds <= 600)) && (contains(v.title, seed.film) || seed.picturised_on.split(',').some(s => contains(v.title, s.trim())) || /\b(?:full video|video song)\b/i.test(v.title));
}
/** Rows of data/picks.csv by song and film. A row counts when it names a video, its channel, its title and the day it was checked. */
function readPicks(list) {
  const map = new Map();
  for (const p of list) {
    if (!/^[\w-]{11}$/.test(p.video) || !p.channel || !p.title || !/^\d{4}-\d{2}-\d{2}$/.test(p.checked)) throw new Error(`picks.csv: incomplete row for ${p.song} | ${p.film}`);
    const key = `${foldText(p.song)}|${foldText(p.film)}`;
    if (map.has(key)) throw new Error(`picks.csv: ${p.song} | ${p.film} twice`);
    map.set(key, { id: p.video, channel: p.channel, title: p.title, views: Number(p.views) || 0, backups: p.backups ? p.backups.split(' ') : [] });
  }
  return map;
}
function foldText(s) { return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
const unknown = new Map(), output = [], dropped = [], flagged = [], used = new Set();
// Incremental by default: songs already in data/data.json keep their video, and songs the last run
// dropped stay dropped, so only new seed rows are searched. --refresh searches everything again;
// --retry-dropped searches the dropped songs again (after a channel or rule change).
const REFRESH = process.argv.includes('--refresh'), RETRY = process.argv.includes('--retry-dropped');
const previous = REFRESH ? null : await readFile(join(root, 'data/data.json'), 'utf8').then(JSON.parse).catch(() => null);
const review = REFRESH ? '' : await readFile(join(root, 'REVIEW.md'), 'utf8').catch(() => '');
const section = name => (review.split(/^## /m).find(part => part.startsWith(name)) ?? '').split('\n').slice(1).filter(l => l.startsWith('- '));
const keptSongs = new Map((previous?.songs ?? []).map(song => [`${fold(song.t)}|${fold(aliases.film(song.film, String(song.year)))}`, song]));
// The lists tell two films of one name apart, the card shows the plain name: a song that is kept is there under that one.
const shown = seed => `${fold(seed.song)}|${fold(plainFilm(seed.film))}`;
const keptLines = new Map(section('Resolved').map(l => [(l.match(/: ([\w\\-]{11,}) \| /)?.[1] ?? '').replaceAll('\\', ''), l]));
const oldFlagged = section('Flagged'), oldDropped = section('Dropped songs'), oldResolved = section('Resolved');
const prefix = seed => `- ${cell(seed.song)} | ${cell(seed.film)}: `;
const starsOf = group => [...new Set(group.flatMap(r => r.picturised_on.split(',').map(s => s.trim()).filter(Boolean)))];
/** Whose song it is. Where no source names a singer, `by` says who made the music, or else who is on screen. */
function credits(group, video) {
  const seed = group[0], { composer } = seed, stars = starsOf(group);
  const singers = sungBy(video, seed.singers.split(', ').filter(Boolean), stars);
  return { singers, composer, stars, ...madeBy(singers, composer, stars) };
}
function madeBy(singers, composer, stars) {
  const by = singers.length ? '' : composer ? `${composer} (music)` : stars.length ? `${stars.slice(0, 3).join(', ')} (on screen)` : '';
  return by && { by };
}
/** An actor whom the title of a video put among the singers goes, unless a source says who sings there. */
function dropActors() {
  const actor = actorsAmong(output.map(o => o.song));
  for (const item of output) {
    const { by, ...song } = item.song, singers = song.singers.filter(name => !actor(name));
    if (sourced.has(song.id) || singers.length === song.singers.length) continue;
    item.song = { ...song, singers, ...madeBy(singers, song.composer, song.stars) };
  }
}
function entry(key, group, video) {
  const seed = group[0];
  return { key, group, song: { id: video.id, t: seed.song, film: plainFilm(seed.film), year: Number(seed.year), ...credits(group, video.id), v: video.views, backups: video.backups }, channel: video.channel, title: video.title };
}
// Two passes: everything kept or still dropped is settled first, so a run that stops early never writes a short data.json.
const todo = [];
for (const [key, group] of groups) {
  const seed = group[0];
  const kept = keptSongs.get(key) ?? keptSongs.get(shown(seed)), prior = oldDropped.find(l => l.startsWith(prefix(seed)));
  // --retry-dropped never brings back a song that was taken out by hand.
  const wasDropped = prior && (!RETRY || /Removed by hand after review\.$/.test(prior)) ? prior : null;
  // A checked video goes before what is there, so that a correction in the two lists reaches the data.
  const pick = picks.get(key);
  if (pick) {
    if (used.has(pick.id)) throw new Error(`picks.csv: ${seed.song} | ${seed.film} uses ${pick.id}, which another song has`);
    used.add(pick.id); output.push(entry(key, group, pick)); continue;
  }
  if (kept) {
    used.add(kept.id);
    const { by, ...same } = kept; // the credits are those of the seed list as it is now
    output.push({ key, group, song: { ...same, t: seed.song, film: plainFilm(seed.film), ...credits(group, kept.id) }, line: keptLines.get(kept.id) });
    for (const l of oldFlagged) if (l.startsWith(prefix(seed))) flagged.push({ seed, line: l });
    continue;
  }
  if (wasDropped) { dropped.push({ seed, line: wasDropped }); continue; }
  // Resolved last time but no longer in data.json: taken out by hand after review, so it stays out.
  if (!RETRY && oldResolved.some(l => l.startsWith(prefix(seed)))) { dropped.push({ seed, reason: 'Removed by hand after review.' }); continue; }
  todo.push([key, group]);
}
dropActors();
refuseWrong();
console.log(`${output.length} kept, ${dropped.length} still dropped, ${todo.length} to search`);
for (const [index, [key, group]] of todo.entries()) {
  const seed = group[0];
  const found = [], checkedIds = new Set();
  for (const query of [`${seed.song} ${seed.film} official video song`, `${seed.song} ${seed.film}`]) {
    const candidates = searchVideos(extractInitialData(await page(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`)));
    if (!candidates.length) { console.warn(`No videos parsed for ${query}`); continue; }
    for (const v of candidates) if (!allowed(v.channel)) unknown.set(`${v.channel}|${v.channelId}`, (unknown.get(`${v.channel}|${v.channelId}`) ?? 0) + 1);
    for (const candidate of candidates.filter(v => gate(v, seed, true)).sort((a, b) => (b.views ?? 0) - (a.views ?? 0))) {
      if (used.has(candidate.id) || checkedIds.has(candidate.id)) continue; checkedIds.add(candidate.id);
      let html = await page(`https://www.youtube.com/watch?v=${candidate.id}`);
      if (/[ऀ-ॿ]/.test(extractPlayerResponse(html).videoDetails?.title ?? '')) html = await page(`https://www.youtube.com/watch?v=${candidate.id}&hl=en&gl=US`);
      const check = playability(html), details = extractPlayerResponse(html).videoDetails ?? {};
      const actual = { ...candidate, title: details.title ?? '', channel: details.author ?? '', seconds: Number(details.lengthSeconds), views: Number(details.viewCount) || 0 };
      if (check.status === 'OK' && check.embed === true && gate(actual, seed)) found.push(actual);
      if (found.length === 3) break;
    }
    if (found.length) break;
  }
  if (!found.length) dropped.push({ seed, reason: 'No candidate passed channel, identity, duration and embed checks.' });
  else {
    found.sort((a, b) => b.views - a.views); const best = found[0]; used.add(best.id);
    const stars = starsOf(group);
    const titleStars = names.filter(n => contains(best.title, n));
    if (titleStars.length && !stars.some(n => contains(best.title, n))) flagged.push({ seed, reason: `Title names ${titleStars.join(', ')} but no listed star: ${best.title}` });
    output.push(entry(key, group, { ...best, backups: found.slice(1).map(p => p.id) }));
  }
  console.log(`${index + 1}/${todo.length}: ${seed.song} | ${seed.film}: ${found.length ? found[0].id : 'dropped'}`);
  await emit();
}
dropActors();
refuseWrong();
await emit();
/** Stops at cards that cannot be right, all of them at once, before anything is written. A new song of a search is looked at with the rest at the end. */
function refuseWrong() {
  const wheel = new Set(names), from = otherFilm(unique(rows.map(r => r.film)), aliases.film), wrong = [];
  for (const { song, title, line } of output) {
    if (confirmed.has(song.id)) continue;
    // A song that is kept has the title of its video in REVIEW.md.
    const card = { song: song.t, film: song.film, year: song.year, stars: song.stars, singers: song.singers, title: title ?? line?.replaceAll('\\', '').split(`: ${song.id} | `)[1] ?? '' };
    const why = wrongCard(card) || (from(card) && `its video is from ${from(card)}`);
    if (why) wrong.push(`${song.id} ${song.t} | ${song.film}: ${why}`);
  }
  for (const [id, star] of tooEarly(output.map(o => o.song))) if (wheel.has(star) && !confirmed.has(id)) {
    const { song } = output.find(o => o.song.id === id);
    wrong.push(`${id} ${song.t} | ${song.film}: ${star} has no other film before ${song.year + 16}`);
  }
  if (wrong.length) throw new Error(`Cards that cannot be right; correct seeds.csv and picks.csv, name the film's other name in aliases.csv, or give the source that the card is right in confirmed.csv:\n${wrong.join('\n')}`);
}
async function emit() {
  const songs = withOld(output.map(o => o.song), released).sort((a, b) => b.v - a.v || a.t.localeCompare(b.t)); songs.forEach((s, i) => { s.o = i + 1; });
  const artistMap = new Map();
  for (const item of output) for (const r of item.group) { const key = `${r.deck}|${r.name}`; if (!artistMap.has(key)) artistMap.set(key, { name: r.name, deck: r.deck.toLowerCase(), songs: [] }); const a = artistMap.get(key); if (!a.songs.includes(item.song.id)) a.songs.push(item.song.id); }
  // A song is on the wheel of every star it names, also when the list has no row of its own for one of them.
  for (const { song } of output) for (const name of song.stars) { const a = artistMap.get(`STARS|${name}`); if (a && !a.songs.includes(song.id)) a.songs.push(song.id); }
  for (const r of rows) { const key = `${r.deck}|${r.name}`; if (!artistMap.has(key)) artistMap.set(key, { name: r.name, deck: r.deck.toLowerCase(), songs: [] }); }
  const artists = [...artistMap.values()].filter(a => a.songs.length >= 3); const removed = [...artistMap.values()].filter(a => a.songs.length < 3);
  const byId = new Map(songs.map(s => [s.id, s])); const totals = artists.map(a => a.songs.reduce((n, id) => n + byId.get(id).v, 0)); const max = Math.max(1, ...totals);
  artists.forEach((a, i) => { a.power = Math.max(1, Math.min(10, Math.ceil(10 * Math.log1p(totals[i]) / Math.log1p(max)))); });
  await writeFile(join(process.env.BOLLY_OUT || root, 'data/data.json'), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), artists, songs }));
  await writeFile(join(process.env.BOLLY_OUT || root, 'new-videos.js'), newVideos(songs));
  const line = x => x.line ?? `- ${cell(x.seed.song)} | ${cell(x.seed.film)}: ${cell(x.reason)}`;
  const report = [`# Bollywood resolution review`, ``, `Processed ${output.length + dropped.length} / ${groups.size}; resolved ${output.length}; flagged ${flagged.length}; dropped ${dropped.length}.`, `Artists: stars ${artists.filter(a => a.deck === 'stars').length}; voices ${artists.filter(a => a.deck === 'voices').length}; dropped ${removed.length}.`, `Unknown channels: ${unknown.size} unique channel/name pairs${previous ? ' (this run only)' : ''}.`, '', '## Resolved', ...output.map(x => x.line ?? `- ${cell(x.song.t)} | ${cell(x.song.film)}: ${cell(x.song.id)} | ${cell(x.channel)} | ${cell(x.title)}`), '', '## Flagged', ...flagged.map(line), '', '## Dropped songs', ...dropped.map(line), '', '## Dropped artists (fewer than 3 resolved songs)', ...removed.map(a => `- ${cell(a.name)} (${cell(a.deck)}): ${a.songs.length}`), '', '## Unknown channels', ...[...unknown].sort((a, b) => b[1] - a[1]).map(([name, count]) => `- ${cell(name)}: ${count}`), ''];
  await writeFile(join(process.env.BOLLY_OUT || root, 'REVIEW.md'), report.join('\n'));
}
