// The lines under the video in Spin: whom the dial stood on, title, who it is by, "New in your collection", another song,
// Share, "Add to my wheel" and the word that opens the sheet of the wheel (roulette.js puts it there). All of them are in
// sight when the video starts, on a small phone too. When they do not fit they first stand closer, as far as it takes, and a
// video beside the dial gets a little lower. Then the button is "Another song", then the type gets smaller in three steps, then
// "New" stands for "New in your collection", so that the last line stays one line, then a long list of names is
// counted ("and 3 more"), then whom the dial stood on shares a line with that. On the lowest phones "Add to my wheel" goes,
// because the sheet can do that too, the way to it is called "Wheel", then "New" goes, and at last, under a very long title,
// who sings. In a window that is still too low the last line fades out: the page goes on below.
import { byline, el } from './cards.js';
import { bare, split } from './type.js';

export const watchMarkup = `
  <div class="watch" hidden>
    <div class="player-slot"><div class="player"></div></div>
    <div class="watch-text">
      <p class="whose" hidden></p>
      <h2></h2>
      <p class="by"></p>
      <div class="after"><p class="new" hidden></p><button class="text-btn another" type="button"></button> <button class="text-btn share" type="button">Share</button> <button class="text-btn mark" type="button" hidden></button></div>
    </div>
  </div>`;

/** Who a song is by, in short: of many singers the first. A song from a show without the show. */
export function shortBy(song, model) {
  const { singers = [] } = song;
  return singers.length > 2 ? byline({ by: model.by, detail: `${singers[0]} and ${singers.length - 1} more` }) : singers.length ? byline(model) : model.by;
}

const written = new WeakMap(); // section -> what it says
const named = (text, name) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text ?? '');
/**
 * Whom the dial stood on, and in a round of friends who picked it. A name that the line under the title begins with is not
 * said twice. -> { whose, model: without the show, when `whose` has it }
 */
function whoseOf({ song, star = '', picked = '', model }) {
  const name = named(model.by, star) ? '' : star, whose = picked ? `${name}${name ? ', p' : 'P'}icked by ${picked}` : name;
  const show = name && song.show && bare(song.show) === name ? `${song.show} · ` : null;
  return { whose, model: show && model.detail?.startsWith(show) ? { ...model, detail: model.detail.slice(show.length) } : model };
}
/**
 * model: of the song (cards.js). star: the artist, title or star the dial stood on. picked: which friends named it.
 * another: the words on the button, or null when there is no other song.
 */
export function writeWatch(section, { song, model: whole, isNew, another, star, picked }) {
  const { whose, model } = whoseOf({ song, star, picked, model: whole });
  const $ = (s) => section.querySelector(`.watch ${s}`), [title, note] = split(model.title), heading = $('h2');
  heading.replaceChildren(title, ...(note ? [' ', el('small', '', note)] : []));
  heading.classList.toggle('long', title.length > 22);
  $('.whose').textContent = whose;
  $('.new').hidden = !isNew;
  $('.another').hidden = !another;
  $('.share').textContent = 'Share';
  written.set(section, { whose, by: byline(model), short: shortBy(song, model), least: !model.detail || song.singers ? model.by : '', another });
  dress(section, 0);
}
/** The first two steps change nothing where the type is small from the beginning (styles.css). */
export const sameAsBefore = (step) => (step === 1 || step === 2) && document.documentElement.matches('.tight, .short');
/** How small the type is: 0 as it is meant, 1 to 4 a step smaller each. */
export function shrink(watch, step) {
  for (const [i, name] of ['modest', 'lesser', 'near', 'close'].entries()) watch.classList.toggle(name, step > i);
}
/**
 * Space first: the margins under the video come closer, as far as it takes, then a video beside the dial gets lower, by an
 * eighth at most. On a phone it is as wide as the window and stays so. over(): how many pixels too much there are now.
 * full: it did not fit with larger type, so all of the space is tried first. -> whether it fits
 */
export function giveRoom(watch, over, full = false) {
  const set = (give, wide = null) => {
    watch.style.setProperty('--give', give);
    if (wide) watch.style.setProperty('--wide', `${wide}px`); else watch.style.removeProperty('--wide');
  };
  let all = Infinity, left = Infinity;
  if (!full) { set(0); all = over(); if (all <= 1) return true; }
  set(1);
  left = over();
  if (left <= 1) {
    if (full) { set(0); all = over(); if (all <= 1) return true; }
    set(Math.min(1, Math.ceil(20 * all / (all - left)) / 20));
    if (over() > 1) set(1);
    return true;
  }
  if (!document.documentElement.matches('.side:not(.short)')) return false;
  const high = watch.querySelector('.player').offsetHeight, least = Math.max(200, high * 7 / 8);
  // Narrower lines may need one more.
  for (let now = high - left; now >= least; now -= left) {
    set(1, Math.floor(now * 16 / 9));
    left = over();
    if (left <= 1) return true;
  }
  set(1);
  return false;
}
function dress(section, step) {
  const { whose, by, short, least, another } = written.get(section), watch = section.querySelector('.watch');
  shrink(watch, step - 1);
  watch.classList.toggle('low', step > 8);
  watch.classList.toggle('lowest', step > 9);
  section.querySelector('.another').textContent = step ? 'Another song' : another;
  section.querySelector('.new').textContent = step > 5 ? 'New' : 'New in your collection';
  const joined = !!whose && step > 7, credit = joined && step > 10 ? least : step > 6 ? short : by;
  section.querySelector('.whose').hidden = !whose || joined;
  section.querySelector('.by').replaceChildren(...(joined ? [el('b', '', whose), credit && ', '] : []), credit);
}
/** Make it fit into the section as it is now. For a video on screen: the page is laid out for it. */
export function fitWatch(section) {
  if (!written.has(section)) return;
  const watch = section.querySelector('.watch'), over = () => section.scrollHeight - section.clientHeight;
  for (let step = 0; step < 12; step++) {
    if (sameAsBefore(step - 1)) continue;
    dress(section, step);
    if (giveRoom(watch, over, step > 0)) break;
  }
  hint(section);
}
/** Is there more below? */
function hint(section) {
  section.classList.toggle('more', section.scrollHeight - section.clientHeight - section.scrollTop > 4);
}
/** Once: the hint follows the scrolling, and what the player writes under itself. */
export function followWatch(section) {
  section.addEventListener('scroll', () => hint(section), { passive: true });
  new ResizeObserver(() => hint(section)).observe(section.querySelector('.watch'));
}
