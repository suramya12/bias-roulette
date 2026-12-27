// Finds a freely licensed portrait for every idol: data/portraits.json.
//   npm run portraits            (cached in .cache/wiki)
//   npm run portraits -- --fresh
//
// For each idol: search English Wikipedia, accept the first article whose intro names
// both the idol and their group (or says singer/rapper for soloists), take its lead image,
// and keep it only if it is hosted on Wikimedia Commons (free licence). Author and licence
// are stored so the cards can credit the photo. Idols with no verified photo are listed;
// the app falls back to a music video still for them.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { safeFetch } from './safe-fetch.mjs';
import { photoAuthor } from './photo-author.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = path.join(root, '.cache', 'wiki');
const fresh = process.argv.includes('--fresh');
const UA = 'BiasRoulette-portraits/1.0 (static fan site; contact via repository)';
const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
// How group names appear in article text, when it differs from the roster label.
const GROUP_TEXT = { '(G)I-DLE': ['idle', 'gidle'], TXT: ['tomorrowxtogether'], 'NCT / WayV': ['nct', 'wayv'], VIVIZ: ['viviz', 'gfriend'], LOONA: ['loona', 'loona'], "Girls' Generation": ['girlsgeneration'] };
// Search hints for names that are ambiguous on their own.
const HINT = {};
// Exact articles, checked by hand, where search finds the wrong person or misses:
// "Jihoon" is TREASURE's Park Jihoon, not the Wanna One soloist.
const TITLE = {
  'Park Jihoon': 'Park Ji-hoon', Hanni: 'Hanni (singer)', Haerin: 'Haerin', Miyeon: 'Miyeon',
  Mingyu: 'Mingyu', Eunkwang: 'Seo Eun-kwang', Woojin: 'Park Woo-jin',
  // Soloists whose name is also a word or another artist's name.
  DEAN: 'Dean (South Korean singer)', Jessi: 'Jessi (musician)', 'K.Will': 'K.Will', Loco: 'Loco (rapper)',
  Crush: 'Crush (singer)', PSY: 'Psy', Punch: 'Punch (singer)', Yoonmirae: 'Yoon Mi-rae',
  'CHO JUNG SEOK': 'Jo Jung-suk', Naul: 'Naul (singer)', Henry: 'Henry Lau',
  // Members whose article has another spelling, or leaves the group out of its first lines.
  Joshua: 'Joshua (American singer)', Jeonghan: 'Jeonghan', Wonwoo: 'Wonwoo', 'S.Coups': 'S.Coups',
  Xiaojun: 'Xiaojun', Winwin: 'Winwin', Chenle: 'Chenle', 'Kang Min Hyuk': 'Kang Min-hyuk', Chanmi: 'Im Do-hwa',
  Hyejeong: 'Shin Hye-jeong', Yoseob: 'Yang Yo-seob', 'Park Kyung': 'Park Kyung', 'Yoon Dujun': 'Yoon Doo-joon',
  Sulli: 'Sulli', 'Jimin (AOA)': 'Shin Ji-min', 'Yuna (AOA)': 'Yuna (singer, born 1992)', 'Min (miss A)': 'Min (South Korean singer)',
  'Soyeon (T-ARA)': 'Park So-yeon (singer)', 'Yeeun (Wonder Girls)': 'Park Ye-eun', 'Taeil (Block B)': 'Lee Tae-il',
  'Yoo Yeonjung': 'Yoo Yeon-jung', Kangin: 'Kangin', 'Park Yu Chun': 'Park Yoo-chun', 'Audrey Nuna': 'Audrey Nuna',
  'Rei Ami': 'Rei Ami', 'Lee Sung Jong': 'Lee Seong-jong', Sungyeol: 'Lee Sung-yeol', 'Jang Dong Woo': 'Jang Dong-woo',
  Hyerin: 'Seo Hye-lin', Jeonghwa: 'Park Jeong-hwa', Minah: 'Bang Min-ah', 'Nam Woo Hyun': 'Nam Woo-hyun', Eunjung: 'Hahm Eun-jung',
  Huta: 'Lee Min-hyuk (singer, born 1990)', Donghyun: 'Kim Dong-hyun (singer, born 1998)', Junkyu: 'Junkyu', Kun: 'Kun (singer)',
};
// Entries that are a whole group and whose article has another name than the roster's label.
const ACT_TITLE = {
  KARA: 'Kara (South Korean group)', 'Brave Girls': 'BB Girls', PENTAGON: 'Pentagon (South Korean band)', KARD: 'Kard (group)',
  LUCY: 'Lucy (band)', TWS: 'TWS (group)', fromis_9: 'Fromis 9', EVERGLOW: 'Everglow (group)', CLC: 'CLC (group)', '&TEAM': '&Team',
  UNIS: 'Unis (group)', BESTie: 'Bestie (group)', CIX: 'CIX (band)', 'The Rose': 'The Rose (band)', 'KISS OF LIFE': 'Kiss of Life (group)',
  'FIFTY FIFTY': 'Fifty Fifty (group)', izna: 'Izna (group)', 'f(x)': 'F(x) (group)', BEAST: 'Highlight (band)', INFINITE: 'Infinite (group)',
  'THE BOYZ': 'The Boyz (South Korean band)', X1: 'X1 (band)', XG: 'XG (group)', 'HUNTR/X': 'Huntrix', 'As One': 'As One (duo)',
  'g.o.d': 'G.o.d (band)', "Girl's Day": "Girl's Day", 'Baby DONT Cry': "Baby Don't Cry (group)",
};

const cacheFile = (key) => path.join(cacheDir, key.replace(/[^\w.-]+/g, '_').slice(0, 120) + '.json');
const asked = new Set(); // answers of this run: good even with --fresh

async function saved(key) {
  if (fresh && !asked.has(key)) return null;
  try { const kept = JSON.parse(await readFile(cacheFile(key), 'utf8')); return kept.error ? null : kept; } catch { return null; }
}
async function save(key, json) {
  await writeFile(cacheFile(key), JSON.stringify(json));
  asked.add(key);
}

async function getJson(url, key) {
  const kept = key && await saved(key);
  if (kept) return kept;
  for (let attempt = 0; ; attempt++) {
    await new Promise((r) => setTimeout(r, 1100)); // stay well under Wikimedia's rate limits
    const res = await safeFetch(url, {
      hosts: ['en.wikipedia.org', 'commons.wikimedia.org'], headers: { 'User-Agent': UA },
    });
    if (res.status === 429 && attempt < 5) { await new Promise((r) => setTimeout(r, 8000 * (attempt + 1))); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    // "Search is currently too busy" comes with status 200: it is no answer, so it is asked again and never kept.
    if (json.error) {
      if (attempt < 5) { await new Promise((r) => setTimeout(r, 8000 * (attempt + 1))); continue; }
      throw new Error(json.error.code || 'the wiki answered with an error');
    }
    if (key) await save(key, json);
    return json;
  }
}

const strip = (html) => String(html || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

/** An article without a photo often shows a logo or a signature. Oh Hyuk's shows his whole band. */
export const isPhoto = (file) => !/\.svg$|\b(?:signature|autograph|wordmark)\b/i.test(file.replace(/_/g, ' ')) && file.replace(/_/g, ' ') !== '180110 혁오밴드.jpg';

// Which of the articles found is this entry's own? An entry that is a whole group takes the group's
// article and never one member's; a person takes the person's article and never a list or the group's.
export function pick(pages, idol, group, exact) {
  const solo = group.label === 'Solo';
  const name = norm(idol.name);
  const act = !solo && !TITLE[idol.name] && [group.label, group.act].some((x) => x && norm(x) === name);
  const groupWords = solo ? [] : (GROUP_TEXT[group.label] || [norm(group.label)]);
  return pages.find((p) => {
    if (p.missing !== undefined || /^List of /.test(p.title)) return false;
    const extract = p.extract || '';
    const title = norm(p.title.replace(/\(.*\)/, ''));
    const pop = /Korea|K-pop|Japan/.test(extract);
    if (act) return pop && /\b(group|band|duo|trio|supergroup)\b/.test(extract) && (exact || title === name);
    const text = norm(extract);
    // The article must be about the person, not their group.
    const lead = norm(extract.split(/[.(]/)[0] + ' ' + extract.slice(0, 220));
    const isGroupPage = groupWords.some((g) => title === g) || /\((?:[\w ]*group|[\w ]*band)\)/i.test(p.title);
    if (isGroupPage) return false;
    if (exact) return pop || groupWords.some((g) => text.includes(g));
    const nameOk = title.includes(name) || name.includes(title) || lead.includes(name);
    return nameOk && (solo ? pop && /singer|rapper|entertainer/.test(extract) : groupWords.some((g) => text.includes(g)));
  });
}

const WIKI = 'https://en.wikipedia.org/w/api.php?';
const COMMONS = 'https://commons.wikimedia.org/w/api.php?';
const ARTICLE = {
  action: 'query', format: 'json', prop: 'pageimages|extracts|info', inprop: 'url', piprop: 'name',
  exintro: '1', explaintext: '1', exsentences: '4', exlimit: 'max', redirects: '1',
};
const FILE = { action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '480' };

const exactTitle = (idol, group) => {
  const act = group.label !== 'Solo' && !TITLE[idol.name] && [group.label, group.act].some((x) => x && norm(x) === norm(idol.name));
  return act ? ACT_TITLE[idol.name] || idol.name : TITLE[idol.name];
};

// One answer for many titles, cut into the answers that single questions would have given.
export function split(json, titles) {
  const follow = (t) => {
    for (const list of [json.query?.normalized, json.query?.redirects]) t = list?.find((r) => r.from === t)?.to ?? t;
    return t;
  };
  const pages = Object.values(json.query?.pages || {});
  return titles.map((t) => {
    const page = pages.find((p) => p.title === follow(t));
    return page && { query: { pages: { [page.pageid ?? -1]: page } } };
  });
}

// Asks for up to twenty titles in one request, so that a long roster stays a short visit.
async function ahead(base, query, names, prefix, title) {
  const todo = [];
  for (const n of new Set(names)) if (!await saved(prefix + n)) todo.push(n);
  for (let i = 0; i < todo.length; i += 20) {
    const part = todo.slice(i, i + 20);
    const json = await getJson(base + new URLSearchParams({ ...query, titles: part.map(title).join('|') }), null);
    const answers = split(json, part.map(title));
    for (const [k, a] of answers.entries()) if (a) await save(prefix + part[k], a);
  }
}

async function article(idol, group) {
  const exact = exactTitle(idol, group);
  const q = HINT[idol.name] || `${idol.name} ${group.label === 'Solo' ? '' : group.label} singer`;
  const data = await getJson(WIKI + new URLSearchParams({
    ...ARTICLE, ...(exact ? { titles: exact } : { generator: 'search', gsrsearch: q, gsrlimit: '5' }),
  }), exact ? `t_${exact}` : `s_${q}`);
  const pages = Object.values(data.query?.pages || {}).sort((a, b) => a.index - b.index);
  return { pages, p: pick(pages, idol, group, Boolean(exact)) };
}

async function find(idol, group) {
  const { pages, p } = await article(idol, group);
  if (!p) return { why: `no article matched (${pages.map((x) => x.title).join(', ') || 'no results'})` };
  if (!p.pageimage || !isPhoto(p.pageimage)) return { page: p.fullurl, why: 'article has no photo' };
  const info = await getJson(COMMONS + new URLSearchParams({ ...FILE, titles: `File:${p.pageimage}` }), `f_${p.pageimage}`);
  const ii = Object.values(info.query?.pages || {})[0]?.imageinfo?.[0];
  if (!ii) return { page: p.fullurl, why: 'image is not on Commons' };
  const meta = ii.extmetadata || {};
  return {
    src: ii.thumburl || ii.url,
    page: p.fullurl,
    file: ii.descriptionurl,
    author: photoAuthor(strip(meta.Artist?.value)),
    license: strip(meta.LicenseShortName?.value) || 'see file page',
    article: p.title,
  };
}

async function main() {
  await mkdir(cacheDir, { recursive: true });
  const roster = JSON.parse(await readFile(path.join(root, 'data', 'roster.json'), 'utf8'));
  const out = {};
  const misses = [];
  const seen = new Map();
  const groupOf = (idol) => roster.groups.find((g) => g.id === idol.group);
  await ahead(WIKI, ARTICLE, roster.idols.map((i) => exactTitle(i, groupOf(i))).filter(Boolean), 't_', (t) => t);
  const images = [];
  for (const idol of roster.idols) {
    try { const { p } = await article(idol, groupOf(idol)); if (p?.pageimage) images.push(p.pageimage); } catch { /* reported below */ }
  }
  await ahead(COMMONS, FILE, images, 'f_', (f) => `File:${f}`);
  for (const idol of roster.idols) {
    const group = groupOf(idol);
    let r;
    try { r = await find(idol, group); } catch (e) { r = { why: e.message }; }
    if (r.src) {
      if (seen.has(r.src)) { misses.push(`${idol.name}: same photo as ${seen.get(r.src)} (${r.article})`); continue; }
      seen.set(r.src, idol.name);
      out[idol.name] = r;
    } else misses.push(`${idol.name} (${group.label}): ${r.why}`);
  }
  await writeFile(path.join(root, 'data', 'portraits.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(`Portraits: ${Object.keys(out).length} of ${roster.idols.length}.`);
  console.log('  ' + Object.entries(out).map(([n, r]) => `${n}=${r.article}`).join(' | '));
  if (misses.length) console.log(`\nNo photo (${misses.length}):\n  ` + misses.join('\n  '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exit(1); });
