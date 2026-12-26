// Scrolls a box from the keyboard while the focus is next to it, not in it. A browser scrolls only what is
// around the focus, so from a header that stays put the scrolling keys would do nothing.
import { reduced } from './cards.js';

const LINE = 40, PAGE = .875; // the steps of the browser's own scrolling
const WRITES = 'input:not([type=checkbox], [type=radio], [type=button]), textarea, select, [contenteditable]';
const PRESSES = 'button, a, summary, input';

/** What a key press means for a box of this height: pixels to move, ±Infinity for an end, 0 for "not a scrolling key here". */
export function keyStep({ key, target, shiftKey, ctrlKey, altKey, metaKey }, height) {
  if (ctrlKey || altKey || metaKey) return 0;
  const page = Math.max(Math.round(height * PAGE), LINE); // whole pixels, so that Page Up undoes Page Down
  if (key === ' ') return target.closest(`${WRITES}, ${PRESSES}`) ? 0 : shiftKey ? -page : page;
  if (shiftKey) return 0;
  if (key === 'PageDown') return page;
  if (key === 'PageUp') return -page;
  if (target.closest(WRITES)) return 0; // there the other keys move the text cursor
  return { ArrowDown: LINE, ArrowUp: -LINE, End: Infinity, Home: -Infinity }[key] ?? 0;
}

/** around: what holds the box and the controls next to it, such as the document. A box that is hidden does nothing. */
export function scrollFromAround(around, box) {
  let goal = null, at = 0; // where a smooth scroll is going: a held key adds to that, not to the place it has reached
  box.addEventListener('scrollend', () => { goal = null; });
  around.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || !box.clientHeight || box.contains(event.target) || event.target.closest?.('dialog')) return; // inside, the browser scrolls
    const step = keyStep(event, box.clientHeight);
    if (!step) return;
    event.preventDefault();
    const from = goal != null && event.timeStamp - at < 1000 ? goal : box.scrollTop;
    goal = Math.min(Math.max(from + step, 0), box.scrollHeight - box.clientHeight);
    at = event.timeStamp;
    box.scrollTo({ top: goal, behavior: reduced.matches ? 'instant' : 'smooth' });
    if (Math.abs(goal - box.scrollTop) < 1) goal = null; // already there
  });
}
