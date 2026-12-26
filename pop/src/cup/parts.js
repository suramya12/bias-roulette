// Pieces that the match, the sheet and the result share. All text from the data goes in with textContent.
import { artistModel, button, creditLine, el, makeCard, songModel } from '../cards.js';
import { FAMILY, bare, fitName, fitPoster } from '../type.js';
import { linesOf } from '../dial.js';
import { lighten, lightPhotoOf, photoOf } from '../picture.js';
import { videoThumbnail } from '../../../src/validation.js';
import { codeOf } from './link.js';
import { SIZES, drawEntrants } from './rules.js';

export { button, el };

const TOP_ARTISTS = 80;
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/**
 * What a cup can be drawn from, and what stands behind each code of a link.
 * An entrant: { code, kind, id, title, name: the title without its bracket, by, video, song, model: for a card,
 * still, or for a person photo, fullPhoto: the same photo as it is, portrait, and songs to stand in for them }, or { code, gone: true, title } for one that is not in
 * the deck any more.
 * Songs of the Top 100 are here at once. Others, and the songs and photos of artists, have to come first: know().
 */
export function createDeck({ config, deck, top, portraits, songsOf, allSongs, early }) {
  const pools = {
    song: { items: top, id: (s) => s.id, best: top, key: (s) => s.by },
    artist: {
      items: deck.artists, id: (a) => a.name,
      best: [...deck.artists].sort((a, b) => b.power - a.power).slice(0, TOP_ARTISTS),
      key: (a) => (a.group && a.group !== 'Solo' ? a.group : a.name),
    },
  };
  const byCode = Object.fromEntries(Object.entries(pools).map(([kind, { items, id }]) => [kind, new Map(items.map((item) => [codeOf(id(item)), item]))]));
  const noun = { song: 'song', artist: config.noun };
  const lists = new Map(); // artist -> their songs
  let whole = false;       // every song is in byCode
  const artistOf = (code) => byCode.artist.get(code);
  /** Can entrant() say who all of these are, or that they are gone? */
  const knows = (kind, codes) => (kind === 'song' ? whole || codes.every((code) => byCode.song.has(code)) : codes.every((code) => !artistOf(code) || lists.has(artistOf(code))));
  /** Fetch what is missing for that. */
  async function know(kind, codes) {
    if (knows(kind, codes)) return;
    if (kind === 'song') { for (const song of await allSongs()) byCode.song.set(codeOf(song.id), song); whole = true; return; }
    await Promise.all(codes.map(artistOf).filter((artist) => artist && !lists.has(artist)).map(async (artist) => { lists.set(artist, await songsOf(artist).catch((problem) => { if (problem.old) return []; throw problem; })); }));
  }

  function entrant(kind, code) {
    const item = byCode[kind].get(code);
    if (!item || (kind === 'artist' && !lists.get(item).length)) { const title = 'No longer in the deck'; return { code, kind, gone: true, title, name: title, model: { kind, title } }; }
    if (kind === 'song') {
      const model = (config.songModel ?? songModel)(item, {});
      // Where it comes from and who sings it: not a film that has the name of its song, and not all five singers.
      const from = item.show ?? item.film ?? '', { singers = [] } = item, singer = singers.length > 2 ? `${singers[0]} and ${singers.length - 1} more` : item.by?.replaceAll(' \u00B7 ', ', ');
      const by = [bare(from) === bare(model.title) ? '' : from, singer].filter(Boolean).join(', ');
      return { code, kind, id: model.id, title: model.title, name: bare(model.title), by, video: item.id, song: item, model, still: videoThumbnail(item.id, 'mqdefault') };
    }
    const songs = lists.get(item), portrait = portraits[item.name], [song] = songs;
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
    /** How many a cup of this kind can be drawn from, and the largest cup that is not larger than `size`, or null. */
    count: (kind) => pools[kind].best.length,
    fits: (kind, size = Infinity) => SIZES.findLast((n) => n <= size && n <= pools[kind].best.length) ?? null,
    draw: (kind, size, rand) => drawEntrants(pools[kind].best, size, pools[kind].key, rand).map((item) => codeOf(pools[kind].id(item))),
  };
}

// ---------- pictures ----------
/** The words of a black sleeve: the titles of an artist, or one name, as large as they go. */
function words(box, titles, { w, h }) {
  const pad = Math.min(w, h) < 180 ? 8 : 16, { size, blocks } = fitPoster(titles, { w: w - pad * 2, h: h - pad * 2 });
  const list = el('span', size ? 'poster running' : 'poster', ...blocks.flatMap(({ at, size: own, lines }) => {
    const line = el('span', '', ...lines.flatMap((part, i) => (i && !size ? [el('br'), part] : [part])));
    if (own) line.style.fontSize = `${own}px`;
    line.classList.toggle('dim', !!size && at % 2 === 1);
    return size ? [line, ' '] : [line];
  }));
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
  box.classList.toggle('photo', !!who.photo);
  box.style.padding = '';
  // the words are below already
  if (who.gone) { box.replaceChildren(); return; }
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
export const card = (who) => makeCard(who.model);
/** "Dynamite by BTS", for screen readers and labels. */
export const spoken = (who) => (who.kind === 'song' && who.song?.by ? `${who.title} by ${who.song.by}` : who.title);

// ---------- text that is measured before it is on the page ----------
const pen = document.createElement('canvas').getContext('2d');
/** How many lines this text takes. Infinity: one of its words is wider than a line. */
export function linesIn(text, w, font) {
  pen.font = `${font} ${FAMILY}`;
  const lines = linesOf(pen, text, w);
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
