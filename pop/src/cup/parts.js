// Pieces that the match, the bracket and the result share. All text from the data goes in with textContent.
import * as G from '../game.js';
import { artistModel, button, creditLine, el, songModel } from '../cards.js';
import { IMAGE_HOSTS, safeUrl, videoThumbnail } from '../../../src/validation.js';
import { codeOf } from './link.js';
import { drawEntrants } from './rules.js';

export { button, el };

const TOP_ARTISTS = 80;
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/**
 * What a cup can be drawn from, and what stands behind each code of a link.
 * An entrant: { code, kind, id, title, by, detail, video, still | photo, credit }, or { code, gone: true, title }
 * for one that is not in the deck any more.
 */
export function createDeck({ config, deck, songsById, portraits }) {
  const pools = {
    song: { items: deck.songs, id: (s) => s.id, best: deck.songs.filter((s) => s.o <= 100), key: (s) => s.by },
    artist: {
      items: deck.artists, id: (a) => a.name,
      best: [...deck.artists].sort((a, b) => b.power - a.power).slice(0, TOP_ARTISTS),
      key: (a) => (a.group && a.group !== 'Solo' ? a.group : a.name),
    },
  };
  const byCode = Object.fromEntries(Object.entries(pools).map(([kind, { items, id }]) => [kind, new Map(items.map((item) => [codeOf(id(item)), item]))]));
  const noun = { song: 'song', artist: config.noun };

  function entrant(kind, code) {
    const item = byCode[kind].get(code);
    if (!item) return { code, kind, gone: true, title: 'No longer in the deck' };
    const songs = kind === 'artist' ? G.wheelSongs(item, songsById, 99) : null;
    const portrait = kind === 'artist' ? portraits[item.name] : null;
    const m = kind === 'song' ? (config.songModel ?? songModel)(item, {}) : (config.artistModel ?? artistModel)(item, portrait, songs);
    const song = songs ? songs[0] : item;
    return {
      code, kind, id: m.id, title: m.title, detail: m.detail,
      by: songs && !item.group ? `“${song.t}”` : m.by, // a kind ("Star", "Solo artist") says nothing here; the song that plays does
      video: song.id, song,
      ...(m.yt ? { still: videoThumbnail(song.id, 'mqdefault') } : { photo: safeUrl(m.img, IMAGE_HOSTS), portrait }),
    };
  }
  return {
    entrant, noun,
    plural: (kind) => `${noun[kind]}s`,
    label: (kind) => capital(`${noun[kind]}s`),
    has: (kind, code) => byCode[kind].has(code),
    draw: (kind, size, rand) => drawEntrants(pools[kind].best, size, pools[kind].key, rand).map((item) => codeOf(pools[kind].id(item))),
    waitsForPhotos: () => config.photos !== false && !Object.keys(portraits).length,
  };
}

/** The picture of an entrant: a video still, whole and untouched, or a photo. */
export function picture(who, { small = false } = {}) {
  const box = el('span', `cup-pic${who.photo ? ' photo' : ''}`);
  const src = who.still ?? (small ? who.photo?.replace(/\/(960|500)px-/, '/330px-') : who.photo);
  if (!src) return box;
  const img = el('img');
  Object.assign(img, { alt: '', decoding: 'async', referrerPolicy: 'no-referrer', draggable: false });
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = src;
  box.append(img);
  return box;
}

/** What is printed on a sleeve: picture, title, artist. */
export function sleeveFace(who, options) {
  const text = el('span', 'cup-text', el('strong', '', who.title));
  if (who.by) text.append(el('small', '', who.by));
  if (who.detail) text.append(el('small', 'cup-detail', who.detail));
  return [picture(who, options), text];
}
export const creditOf = (who) => (who.photo && who.portrait ? creditLine(who.portrait) : null);

/** "Dynamite by BTS", for screen readers and labels. */
export const spoken = (who) => (who.by && who.kind === 'song' ? `${who.title} by ${who.by}` : who.title);
