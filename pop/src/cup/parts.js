// Pieces that the match, the sheet and the result share. All text from the data goes in with textContent.
import { artistModel, button, creditLine, el, makeCard, songModel } from '../cards.js';
import { FAMILY, bare, fitName, fitPoster, linesOf } from '../type.js';
import { lighten, lightPhotoOf, photoOf } from '../picture.js';
import { videoThumbnail } from '../../../src/validation.js';
import { nameOf } from '../picks/wheel.js';
import { shelves } from '../deck.js';
import { codeOf } from './link.js';
import { SIZES, drawEntrants } from './rules.js';

export { button, el };

const TOP_ARTISTS = 80;
// a wheel with more artists than this asks for every song at once, not for one file each
const FILES = 24;
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/**
 * What a cup can be drawn from, and what stands behind each code of a link.
 * An entrant: { code, kind, id, title, name: the title without its bracket, by, video, song, model: for a card,
 * still, or for a person photo, fullPhoto: the same photo as it is, portrait, and songs to stand in for them }, or { code, gone: true, title } for one that is not in
 * the deck any more.
 *
 * Songs of the Top 100 are here at once. Others, and the songs and photos of artists, have to come first: know(). What came
 * once is not asked for again.
 *
 * from: 'all', the best known ones of the side, or 'mine', the wheel that gather() found, with its songs: exactly the artists on
 * the dial of Spin. When everybody is there it is the ones the visitor marked. Which of the two wheels that was is its source,
 * and the cup keeps it: 'mine', the marked ones, or 'spin', whoever is on the dial of Spin (it was "All idols, unfinished").
 * The next cup is gathered from the same source.
 */
export function createDeck({ config, deck, top, songsOf, allSongs, wheel, portraits, early }) {
  const idOf = { song: (s) => s.id, artist: (a) => a.name }, keyOf = { song: (s) => s.by, artist: (a) => (a.group && a.group !== 'Solo' ? a.group : a.name) };
  const byCode = { song: new Map(), artist: new Map(deck.artists.map((a) => [codeOf(a.name), a])) };
  const best = { song: top, artist: [...deck.artists].sort((a, b) => b.power - a.power).slice(0, TOP_ARTISTS) };
  const noun = { song: 'song', artist: config.noun };
  // theirs: artist -> their songs, once these and the photo were asked for. lists: the same for everybody, when every song is here
  const theirs = new Map();
  let lists = null;
  const learn = (songs) => { for (const song of songs) byCode.song.set(codeOf(song.id), song); };
  learn(top);
  const lacking = (artists) => artists.filter((artist) => artist && !theirs.has(artist));
  // old: the site has another deck by now, without this artist (load.js)
  const songsNow = (artist) => songsOf(artist).catch((problem) => { if (problem.old) return []; throw problem; });
  const ask = (artists) => Promise.all(lacking(artists).map(async (artist) => { const songs = await songsNow(artist); learn(songs); theirs.set(artist, songs); }));
  async function askAll() { const songs = await allSongs(); learn(songs); lists = shelves(songs); }
  const artistsAt = (codes) => codes.map((code) => byCode.artist.get(code));
  /** Can entrant() say who all of these are, or that they are gone? */
  const knows = (kind, codes) => (kind === 'song' ? !!lists || codes.every((code) => byCode.song.has(code)) : !lacking(artistsAt(codes)).length);
  /** Fetch what is missing for that. */
  async function know(kind, codes) { if (!knows(kind, codes)) await (kind === 'song' ? askAll() : ask(artistsAt(codes))); }

  const chosen = () => wheel.on === 'mine' || !!wheel.left, sourceNow = () => (wheel.on !== 'mine' && wheel.left ? 'spin' : 'mine');
  const artistsOf = (source) => (source === 'mine' ? wheel.pool('mine') : wheel.pool());
  const songsHere = (artist) => theirs.get(artist) ?? lists?.get(artist) ?? [];
  let gathered = [], source = 'mine';
  const pool = (kind, from) => {
    if (from !== 'mine') return best[kind];
    return kind === 'artist' ? gathered : [...new Set(gathered.flatMap(songsHere))].sort((a, b) => a.o - b.o);
  };

  function entrant(kind, code) {
    const item = byCode[kind].get(code);
    if (!item || (kind === 'artist' && !theirs.get(item).length)) { const title = 'No longer in the deck'; return { code, kind, gone: true, title, name: title, by: 'Left after this cup was drawn', model: { kind, title } }; }
    if (kind === 'song') {
      const model = (config.songModel ?? songModel)(item, {});
      // Where it comes from and who sings it: not a film that has the name of its song, and not all five singers.
      const from = item.show ?? item.film ?? '', { singers = [] } = item, singer = singers.length > 2 ? `${singers[0]} and ${singers.length - 1} more` : short(item.by?.replaceAll(' \u00B7 ', ', '));
      const by = [bare(from) === bare(model.title) ? '' : from, singer].filter(Boolean).join(', ');
      return { code, kind, id: model.id, title: model.title, name: bare(model.title), by, video: item.id, song: item, model, still: videoThumbnail(item.id, 'mqdefault') };
    }
    const songs = theirs.get(item), portrait = portraits[item.name], [song] = songs;
    // Before the first video a photo comes in a light size, or the songs stand there. A picture to send is drawn from the photo as it is.
    const light = early(), own = (config.artistModel ?? artistModel)(item, portrait, songs), model = light ? lighten(own, portrait) : own;
    const fullPhoto = photoOf(portrait), photo = light ? lightPhotoOf(portrait) : fullPhoto;
    return {
      code, kind, id: model.id, title: model.title, name: bare(model.title), model, video: song.id, song,
      // a kind ("Star", "Solo artist") says nothing here; the song that plays does
      by: item.group ? model.by : bare(song.t),
      ...(config.photos === false ? { still: videoThumbnail(song.id, 'mqdefault') } : { photo, fullPhoto, portrait: fullPhoto ? portrait : null, songs: songs.map((s) => bare(s.t).toUpperCase()) }),
    };
  }
  return {
    entrant, knows, know,
    plural: (kind) => `${noun[kind]}s`,
    label: (kind) => capital(`${noun[kind]}s`),
    people: (kind) => kind === 'artist' && config.photos !== false,
    has: (kind, code) => byCode[kind].has(code),
    /** My wheel: is there one, does the dial of Spin have it, what it is called there, and its songs. */
    get mine() { return { any: artistsOf(sourceNow()).length > 0, on: chosen() }; },
    get wheelName() { return chosen() ? nameOf(wheel, config.noun) : 'My wheel'; },
    get marked() { return wheel.mine().length > 0; },
    /** "Unfinished only", and nobody is left on the dial of Spin because everything is won. */
    get allWon() { return !!wheel.left && !wheel.pool().length && (wheel.on !== 'mine' || wheel.mine().length > 0); },
    /** Where the wheel that was gathered last comes from. */
    get source() { return source; },
    async gather(from = sourceNow()) {
      await wheel.settle();
      const artists = artistsOf(from), found = from === 'spin' && wheel.on === 'mine' ? 'mine' : from;
      if (!lists) await (lacking(artists).length > FILES ? askAll() : ask(artists));
      gathered = artists.filter((artist) => songsHere(artist).length);
      source = found;
    },
    /** How many a cup of this kind can be drawn from, and the largest cup that is not larger than `size`, or null. */
    count: (kind, from) => pool(kind, from).length,
    fits: (kind, size = Infinity, from = 'all') => { const n = pool(kind, from).length; return SIZES.findLast((one) => one <= size && one <= n) ?? null; },
    draw: (kind, size, from) => drawEntrants(pool(kind, from), size, keyOf[kind]).map((item) => codeOf(idOf[kind](item))),
  };
}

// ---------- pictures ----------
/** The words of a black sleeve: the titles of an artist, or one name, as large as they go. */
function words(box, titles, { w, h }) {
  const pad = Math.min(w, h) < 180 ? 8 : 16, { size, more, blocks } = fitPoster(titles, { w: w - pad * 2, h: h - pad * 2 });
  const list = el('span', size ? 'poster running' : 'poster', ...blocks.flatMap(({ at, size: own, lines }) => {
    const line = el('span', '', ...lines.flatMap((part, i) => (i && !size ? [el('br'), part] : [part])));
    if (own) line.style.fontSize = `${own}px`;
    line.classList.toggle('dim', !!size && at % 2 === 1);
    return size ? [line, ' '] : [line];
  }));
  list.classList.toggle('more', !!more);
  if (size) list.style.fontSize = `${size}px`;
  box.classList.add('words');
  box.style.padding = `${pad}px`;
  box.replaceChildren(list);
}
const pictureOf = (who) => who.still ?? who.photo;
const image = () => Object.assign(new Image(), { alt: '', decoding: 'async', referrerPolicy: 'no-referrer', draggable: false });
/** Half of the screens show more pixels than the small still has. The large one is there for nine videos in ten. */
function sharpen(img, who, w) {
  if (!who.still || w * devicePixelRatio < 400 || navigator.connection?.saveData) return;
  const large = image();
  // Only the same picture: where there is no large one YouTube sends a grey stand-in, and an old video may have another shape.
  large.addEventListener('load', () => { if (large.naturalWidth >= 640 && Math.abs(large.naturalWidth / large.naturalHeight - 16 / 9) < 0.02) large.decode().then(() => img.isConnected && img.replaceWith(large), () => {}); }, { once: true });
  large.src = who.still.replace('mqdefault', 'maxresdefault');
}
/** Put the picture of an entrant into a box of this size: a still, whole and untouched, a photo, or the words. */
export function fill(box, who, size) {
  const src = pictureOf(who), plain = () => words(box, who.songs ?? [who.name.toUpperCase()], size);
  box.classList.remove('words');
  box.classList.toggle('left', !!who.gone);
  box.style.fontSize = '';
  box.classList.toggle('photo', !!who.photo);
  box.style.padding = '';
  if (who.gone) { box.style.fontSize = `${Math.round(Math.min(72, size.w * 0.2))}px`; box.replaceChildren('Gone'); return; }
  if (!src) { plain(); return; }
  const img = image();
  img.addEventListener('error', () => { if (img.isConnected) plain(); }, { once: true });
  img.addEventListener('load', () => sharpen(img, who, size.w), { once: true });
  img.src = src;
  box.replaceChildren(img);
}
/** Ask for a picture before it is needed. */
export const preload = (who) => { if (pictureOf(who)) image().src = pictureOf(who); };

/** Who took the photo and under which licence, in two parts: on a phone each has a line of its own, and only a long name is cut. */
export function creditOf(who) {
  if (!who.photo) return null;
  const line = creditLine(who.portrait), from = el('span', 'cup-from'), rest = el('span'), licence = line.querySelector('.licence'), link = line.querySelector('a');
  if (link) link.title = link.textContent;
  let part = from;
  for (const node of [...line.childNodes]) { if (node === licence) part = rest; part.append(node); }
  line.append(from, rest);
  return line;
}
export function card(who) {
  const node = makeCard(who.model);
  if (who.gone) {
    const box = node.firstChild;
    box.className = `pic cup-pic left ${who.kind === 'song' ? 'still' : ''}`;
    box.textContent = 'Gone';
  }
  return node;
}
/** "Dynamite by BTS", for screen readers and labels. */
export const spoken = (who) => (who.kind === 'song' && who.song?.by ? `${who.title} by ${who.song.by}` : who.title);

// ---------- text that is measured before it is on the page ----------
const pen = document.createElement('canvas').getContext('2d');
/** A whole cast does not fit beside a title: without who speaks the roles, and then the first one "and 5 more". */
export function short(by, most = 60) {
  if (!by || by.length <= most) return by;
  const cast = by.replace(/ \([^()]*\)$/, ''), names = cast.split(/, | & /);
  return cast.length > most && names.length > 2 ? `${names[0]} and ${names.length - 1} more` : cast;
}
/** How many lines this text takes. Infinity: one of its words is wider than a line. */
export function linesIn(text, w, font) {
  pen.font = `${font} ${FAMILY}`;
  const lines = linesOf(text, w, (part) => pen.measureText(part).width);
  return lines.some((line) => pen.measureText(line).width > w) ? Infinity : lines.length;
}
/** Lengths in pixels for the styles: { pw: 120 } -> --pw. Rounded down, so that two that fit side by side still do. */
export const setSizes = (node, sizes) => { for (const [name, value] of Object.entries(sizes)) node.style.setProperty(`--${name}`, `${Math.floor(value * 10) / 10}px`); };
/** What the button beside a video says. */
export function setPlay(node, on, who) {
  node.textContent = on ? 'Close' : 'Play';
  node.setAttribute('aria-label', `${node.textContent} ${spoken(who)}`);
}
/** From here to its place. For animate(). */
export const slide = (from) => [{ transform: from, opacity: 0 }, { transform: 'none', opacity: 1 }];
export const EASE = 'cubic-bezier(.2,.8,.3,1)';
/** The title of an entrant in a column: one line when it fits at the size of a phone, two when it is large. -> as fitName() */
export const titleIn = (who, w, top) => fitName(who.name, { w, h: top * (top < 40 ? 1.1 : 2.1), top });
/** Lines as they were measured, for an element whose text does not wrap by itself. */
export function writeLines(node, { size, lines, long }) {
  node.classList.toggle('long', long);
  node.style.fontSize = `${size}px`;
  node.replaceChildren(...lines.flatMap((line, i) => [...(i ? [' '] : []), el('span', '', line)]));
}
