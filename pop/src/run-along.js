// Scrolling and the pointer of the dial. The row at the pointer is in the middle of the window, except near the two ends:
// there the place moves up to the first row and down to the last one, so that every row of a list can be reached.
// All numbers are pixels. view: the height of the window. total: the height of what is scrolled in it.

/** How far from an end the middle is reached. */
const zone = (view, total) => Math.max(0, Math.min(view, total - view) / 2);

/** The place in the content that the pointer means, for a window scrolled to `top`. */
export function placeOf(top, view, total) {
  const most = total - view, near = zone(view, total);
  if (most <= 0) return 0;
  if (top < near) return top * (near + view / 2) / near;
  if (top > most - near) return total - (most - top) * (near + view / 2) / near;
  return top + view / 2;
}

/** Where to scroll so that the pointer means this place. The other way round. */
export function topFor(place, view, total) {
  const most = total - view, near = zone(view, total), reach = near + view / 2;
  if (most <= 0) return 0;
  if (place < reach) return place * near / reach;
  if (place > total - reach) return most - (total - place) * near / reach;
  return place - view / 2;
}
