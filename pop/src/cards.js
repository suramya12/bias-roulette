// A card: the picture and the name of an artist or a song. Collection, chart and cup show the same data the same way.
import { CREDIT_HOSTS, IMAGE_HOSTS, safeUrl, videoThumbnail } from '../../src/validation.js';
import { bare, fitCard } from './type.js';

export { reduced } from './dial.js';

export function el(tag, className = '', ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child != null));
  return node;
}
export function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

/** Is all of it on screen, in the box that scrolls it? */
export function inSight(node, box) {
  const at = node.getBoundingClientRect(), view = box.getBoundingClientRect();
  return at.height > 0 && at.top >= view.top - 1 && at.bottom <= view.bottom + 1;
}

/** What a card shows for a song. A side can bring its own (config.songModel). yt: the picture is a video still. */
export const songModel = (s) => ({ kind: 'song', id: s.id, title: s.t, by: s.by, img: videoThumbnail(s.id), yt: true });

/** What a card shows for an artist. */
export function artistModel(a, portrait, songs) {
  return {
    kind: 'artist', id: a.name, title: a.name,
    by: a.kind === 'group' ? 'Group' : a.bands.length ? `of ${a.bands.join(' · ')}` : 'Solo artist',
    img: portrait?.img || (songs?.[0] ? videoThumbnail(songs[0].id) : undefined), yt: portrait ? !!portrait.mv : !!songs?.[0], portrait,
  };
}

/** Wikimedia thumbs come at 500 or 960 px; a small card needs 330. Originals are left alone. */
const smaller = (url) => url.replace(/\/(?:500|960)px-/, '/330px-');

/** Give a card its picture, or a better one that arrived later. Without one the title stands in its place. */
export function setCardImage(card, model) {
  const box = card.querySelector('.pic'), src = safeUrl(model.img, IMAGE_HOSTS);
  const word = () => {
    const name = bare(model.title), { size, whole } = fitCard(name), text = el('span', whole ? '' : 'cut', name);
    text.style.fontSize = `clamp(14px, ${(size / 0.88).toFixed(2)}cqw, 20px)`; // of the 88px inside the smallest card: a larger one has larger letters
    box.className = 'pic word';
    box.replaceChildren(text);
  };
  if (!src || (model.yt && model.kind === 'artist')) { word(); return; } // a still says nothing about a person
  const img = el('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', word, { once: true });
  // mqdefault is the one size that is always the whole 16:9 picture; hqdefault adds black bars.
  img.src = model.yt ? src.replace(/\/hq(default|\d)\./, '/mq$1.') : smaller(src);
  box.className = model.yt ? 'pic still' : 'pic';
  box.replaceChildren(img);
}

/** A card. Its name is text, so the picture needs no description, and the name in its place is not read a second time. */
export function makeCard(model) {
  const card = el('span', 'card', el('span', 'pic'), el('strong', '', model.title), model.by && model.kind === 'song' ? el('small', '', model.by) : null);
  card.firstChild.setAttribute('aria-hidden', 'true');
  card.dataset.kind = model.kind;
  card.dataset.id = model.id;
  setCardImage(card, model);
  return card;
}

/** Photographer and licence of a photo, linked to its page. */
export function creditLine(portrait) {
  const p = el('p', 'credit');
  if (!portrait) return p;
  const href = safeUrl(portrait.page, CREDIT_HOSTS), text = portrait.author;
  if (!portrait.mv) p.append('Photo: ');
  p.append(href ? Object.assign(el('a', '', text), { href, target: '_blank', rel: 'noopener noreferrer' }) : text);
  if (!portrait.mv) p.append(', ', el('span', 'licence', portrait.license), ', cropped');
  return p;
}

/** "Rosé by BLACKPINK": what is said of a song. A film song names its film first, an anime song its anime last. */
export const byline = (model) => [model.by, model.detail].filter(Boolean).join(', ');
