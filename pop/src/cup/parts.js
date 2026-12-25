// Pieces that the match, the bracket and the result share. All text from the data goes in with textContent.
import * as G from '../game.js';
import { artistModel, creditLine, songModel } from '../cards.js';
import { IMAGE_HOSTS, safeUrl, videoThumbnail } from '../../../src/validation.js';
import { codeOf } from './link.js';
import { drawEntrants } from './rules.js';

export function el(tag, className = '', ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child != null));
  return node;
}
export function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}
export const icon = (path) => {
  const span = el('span', 'cup-icon');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  return span;
};
export const ICONS = {
  play: '<path fill="currentColor" d="M7 4.5v15l12-7.5Z"/>',
  undo: '<path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6"/>',
  fresh: '<path d="M4 7h4c5 0 6 10 11 10h1m-3-3 3 3-3 3M4 17h4c1.6 0 2.8-1 3.8-2.4M14 9.3C15.2 8 16.6 7 19 7h1m-3-3 3 3-3 3"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1m2 5a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m4 17 5-5 4 4 3-3 4 4M15.5 8.5h.01"/>',
};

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

export function record() {
  const node = el('span', 'cup-record');
  node.setAttribute('aria-hidden', 'true');
  return node;
}

/** "Dynamite by BTS", for screen readers and labels. */
export const spoken = (who) => (who.by && who.kind === 'song' ? `${who.title} by ${who.by}` : who.title);
