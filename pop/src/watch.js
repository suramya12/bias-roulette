// The lines under the video in Spin: whom the dial stood on, title, who it is by, "New in your collection", another song,
// Share, "Add to my wheel" and the word that opens the sheet of the wheel (roulette.js puts it there). All of them are in
// sight when the video starts, on a small phone too. When they do not fit they first stand closer, then the title is small,
// then "New" stands for "New in your collection", so that the last line stays one line, then a long list of names is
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
function dress(section, step) {
  const { whose, by, short, least, another } = written.get(section);
  const { classList } = section.querySelector('.watch');
  for (const [i, name] of [[1, 'near'], [2, 'close'], [6, 'low'], [7, 'lowest']]) classList.toggle(name, step >= i);
  section.querySelector('.another').textContent = step ? 'Another song' : another;
  section.querySelector('.new').textContent = step > 2 ? 'New' : 'New in your collection';
  const joined = !!whose && step > 4, credit = joined && step > 7 ? least : step > 3 ? short : by;
  section.querySelector('.whose').hidden = !whose || joined;
  section.querySelector('.by').replaceChildren(...(joined ? [el('b', '', whose), credit && ', '] : []), credit);
}
/** Make it fit into the section as it is now. For a video on screen: the page is laid out for it. */
export function fitWatch(section) {
  if (!written.has(section)) return;
  for (let step = 0; step < 9; step++) {
    dress(section, step);
    if (section.scrollHeight <= section.clientHeight + 1) break;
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
