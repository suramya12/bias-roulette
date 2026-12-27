// What stands for an artist: a large photo or, where there is none, their song titles set as a poster.
// The dial picks one of exactly these titles next, so light(i) can follow it.
import { IMAGE_HOSTS, photoAt, safeUrl } from '../../src/validation.js';
import { creditLine, el } from './cards.js';
import { bare, fitPoster } from './type.js';

/** A photo of the artist. A still from a video (mv) is not one: it may not be cropped, and half of them show no face. */
export const photoOf = (portrait) => (portrait?.mv ? null : safeUrl(portrait?.img, IMAGE_HOSTS));
/**
 * The same photo in a size that the first video can wait for. The build knows how much each one weighs and writes down
 * `light`: a width, 0 for the photo as it is, or null when none is light enough. A plain copy of the repository has no such note.
 */
export function lightPhotoOf(portrait) {
  if (portrait?.light === null) return null;
  return photoOf(portrait?.light ? { ...portrait, img: photoAt(portrait.img, portrait.light) } : portrait);
}

/** The same for a card: what it shows (cards.js), with the light photo or with none. */
export const lighten = (model, portrait) => (photoOf(portrait) ? { ...model, img: lightPhotoOf(portrait) } : model);

export function createPicture() {
  const box = el('div', 'picture-box'), caption = el('figcaption');
  const node = el('figure', 'picture', box, caption);
  node.hidden = true;
  let titles = null, lit = -1, picked = false; // titles: what the poster says, or null when there is a photo. picked: one song of several

  function poster() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const style = getComputedStyle(box), pad = parseFloat(style.paddingLeft);
    const { size, more, blocks } = fitPoster(titles, { w: w - pad * 2, h: h - pad * 2 });
    const list = el('ul', size ? 'poster running' : 'poster');
    list.classList.toggle('more', !!more);
    if (size) list.style.fontSize = `${size}px`;
    else if (blocks.reduce((sum, one) => sum + one.size * one.lines.length, 0) < (h - pad * 2) * 0.72) {
      // Too few words to fill it: they stand at the bottom, like the title on a sleeve.
      list.classList.add('low');
      if (!picked) list.dataset.count = `${blocks.length} ${blocks.length === 1 ? 'song' : 'songs'}`;
    }
    list.append(...blocks.flatMap(({ at, size: own, lines }) => {
      const li = el('li', '', ...lines.flatMap((line, i) => (i && !size ? [el('br'), line] : [line])));
      if (own) li.style.fontSize = `${own}px`;
      li.classList.toggle('lit', at === lit);
      return size ? [li, ' '] : [li];
    }));
    list.classList.toggle('picking', lit >= 0);
    box.replaceChildren(list);
    reach(list);
  }
  /** The song at the pointer is in sight, also when the poster has more songs than room. */
  function reach(list) {
    if (list.classList.contains('more')) list.scrollTop = lit < 0 ? 0 : Math.max(0, list.children[lit].offsetTop - list.clientHeight / 3);
  }
  function words(songs, one = false) {
    picked = one;
    titles = songs.map((song) => bare(song.t).toUpperCase());
    lit = -1;
    node.className = 'picture words';
    caption.replaceChildren();
    poster();
  }
  return {
    node,
    /** Show the artist. The element must be on screen and have its size. light: with a photo that weighs little, or without. */
    show(artist, portrait, songs, { light = false } = {}) {
      const src = light ? lightPhotoOf(portrait) : photoOf(portrait);
      node.hidden = false;
      lit = -1;
      titles = null;
      if (!src) { words(songs); return; }
      node.className = 'picture photo';
      const img = el('img');
      Object.assign(img, { alt: `Photo of ${artist.name}`, decoding: 'async', referrerPolicy: 'no-referrer', draggable: false });
      img.addEventListener('error', () => { if (img.isConnected) words(songs); }, { once: true });
      img.addEventListener('load', () => img.classList.add('ready'), { once: true });
      img.src = src;
      box.replaceChildren(img);
      caption.replaceChildren(...creditLine(portrait).childNodes);
    },
    /** The title at the pointer, by its place in the songs. -1: all of them again. */
    light(index) {
      if (!titles || lit === index) return;
      lit = index;
      const list = box.firstElementChild;
      list?.classList.toggle('picking', index >= 0);
      [...list?.children ?? []].forEach((li, i) => li.classList.toggle('lit', i === index));
      if (list) reach(list);
    },
    get words() { return !!titles; },
    /** The one that was picked, as large as it goes. */
    only(song) { words([song], picked || titles?.length > 1); },
    hide() { node.hidden = true; box.replaceChildren(); titles = null; },
    /** The box has another size now. */
    refit() { if (!node.hidden && titles) poster(); },
  };
}
