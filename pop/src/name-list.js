// A long running list of names: only what is near the window is in the page, the rest is added as the visitor gets there.
// A few hundred names at a time cost a slow phone less than one frame can be late without being noticed; 1,800 at once do not.
import { el } from './cards.js';

// Names at a time, and how many pixels before the end the next ones come.
const CHUNK = 120, AHEAD = 1200;

/**
 * box: the element the names go into. root: what scrolls. press(item) runs when a name is pressed.
 * -> show(items): items are { text, by, under, on, ...whatever press needs }. under: a letter or a word the names after it stand under.
 * on: true or false for a name that is switched on and off.
 */
export function createNameList(box, root, press) {
  let items = [], drawn = 0, group = null, under = null;
  const end = el('i', 'names-end');
  function more() {
    const next = document.createDocumentFragment();
    for (const item of items.slice(drawn, drawn + CHUNK)) {
      if (!group || (item.under ?? null) !== under) {
        under = item.under ?? null;
        group = el('div', under === null ? 'names' : under.length > 1 ? 'names word' : 'names letter');
        if (under !== null) group.append(el('b', '', under));
        next.append(group);
      }
      const node = el('button', 'name-btn', item.text, item.by ? el('small', '', ` ${item.by}`) : null);
      node.type = 'button';
      node.dataset.at = drawn++;
      if (item.on !== undefined) node.setAttribute('aria-pressed', String(item.on));
      group.append(node);
    }
    if (end.isConnected) end.before(next); else box.append(next, end);
  }
  /** What is not drawn yet has about its height, so that the scroll bar is right and the End key reaches the end. */
  function stretch() {
    end.style.height = `${Math.round((end.getBoundingClientRect().top - box.getBoundingClientRect().top) / drawn * (items.length - drawn))}px`;
  }
  // The End key: the height changes a little on the way there, so the end is where it is when the scroll arrives.
  let toEnd = false;
  for (const type of ['keydown', 'wheel', 'pointerdown', 'touchstart']) addEventListener(type, ({ key }) => { toEnd = key === 'End'; }, { passive: true, capture: true });
  root.addEventListener('scrollend', () => { if (toEnd) root.scrollTop = root.scrollHeight; });
  const watch = new IntersectionObserver((seen) => {
    if (drawn >= items.length) return;
    const atEnd = root.scrollTop > 0 && root.scrollHeight - root.clientHeight - root.scrollTop < 2, near = seen.at(-1).isIntersecting;
    if (near) more();
    stretch();
    if (atEnd) root.scrollTop = root.scrollHeight;
    if (!near) return;
    // Told again when the end is still near.
    watch.unobserve(end);
    if (drawn < items.length) watch.observe(end);
  }, { root, rootMargin: `0px 0px ${AHEAD}px` });
  box.addEventListener('click', ({ target }) => { const node = target.closest('.name-btn'); if (node) press(items[node.dataset.at], node); });
  return (list) => {
    watch.disconnect();
    box.replaceChildren();
    end.style.height = '';
    items = list; drawn = 0; group = under = null;
    more();
    if (drawn < items.length) watch.observe(end);
  };
}
