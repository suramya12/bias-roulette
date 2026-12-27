// The button that puts an artist on the visitor's own wheel, and takes them off again. It stands after a spin and on the
// page of an artist in the Collection.
import { bare } from '../type.js';

/** -> show(artist), or show(null) when there is nobody to mark here. */
export function createMark(node, wheel) {
  let artist = null;
  function draw() {
    node.hidden = !artist || !wheel.all.includes(artist);
    if (node.hidden) return;
    const on = wheel.has(artist.name);
    node.textContent = on ? 'On my wheel' : 'Add to my wheel';
    node.setAttribute('aria-label', on ? `On my wheel: ${bare(artist.name)}. Take off` : `Add to my wheel: ${bare(artist.name)}`);
    node.classList.toggle('on', on);
  }
  node.addEventListener('click', () => wheel.mark(artist.name, !wheel.has(artist.name)));
  wheel.onChange(draw);
  return (next) => { artist = next; draw(); };
}
