// The lines under the video in Spin: title, who it is by, "New in your collection", another song, Share, "Add to my wheel"
// and the word that opens the sheet of the wheel (roulette.js puts it there). All of them are in
// sight when the video starts, on a small phone too. When they do not fit they first stand closer, then "New" stands for
// "New in your collection", so that the last line stays one line, then a long list of names is counted ("and 3 more"), and
// the show a song is from, which was just on the dial, is left out. On the lowest phones "Add to my wheel" goes, because the
// sheet can do that too, the way to it is called "Wheel", and at last "New" goes. In a window that is still too low the last line fades out: the page goes on below.
import { byline, el } from './cards.js';
import { split } from './type.js';

export const watchMarkup = `
  <div class="watch" hidden>
    <div class="player-slot"><div class="player"></div></div>
    <div class="watch-text">
      <h2></h2>
      <p class="by"></p>
      <div class="after"><p class="new" hidden></p><button class="text-btn another" type="button"></button> <button class="text-btn share" type="button">Share</button> <button class="text-btn mark" type="button" hidden></button></div>
    </div>
  </div>`;

/** Who a song is by, in short: of many singers the first. A song from a show without the show: the dial just stood on it. */
export function shortBy(song, model) {
  const { singers = [] } = song;
  return singers.length > 2 ? byline({ by: model.by, detail: `${singers[0]} and ${singers.length - 1} more` }) : singers.length ? byline(model) : model.by;
}

const written = new WeakMap(); // section -> what it says
/** model: of the song (cards.js). another: the words on the button, or null when there is no other song. */
export function writeWatch(section, { song, model, isNew, another }) {
  const $ = (s) => section.querySelector(`.watch ${s}`), [title, note] = split(model.title), heading = $('h2');
  heading.replaceChildren(title, ...(note ? [' ', el('small', '', note)] : []));
  heading.classList.toggle('long', title.length > 22);
  $('.new').hidden = !isNew;
  $('.another').hidden = !another;
  $('.share').textContent = 'Share';
  written.set(section, { by: [byline(model), byline(model), byline(model), shortBy(song, model)], another });
  dress(section, 0);
}
function dress(section, step) {
  const { by, another } = written.get(section);
  const { classList } = section.querySelector('.watch');
  for (const [i, name] of [[1, 'close'], [4, 'low'], [5, 'lowest']]) classList.toggle(name, step >= i);
  section.querySelector('.another').textContent = step ? 'Another song' : another;
  section.querySelector('.new').textContent = step > 1 ? 'New' : 'New in your collection';
  section.querySelector('.by').textContent = by[Math.min(step, 3)];
}
/** Make it fit into the section as it is now. For a video on screen: the page is laid out for it. */
export function fitWatch(section) {
  if (!written.has(section)) return;
  for (let step = 0; step < 6; step++) {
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
