// Short messages. YouTube allows nothing over a player, so a message goes where every player is clear of it, and the lines
// under the video and the word on the hub too: at the bottom, on the dial above that word, under the header, or in a corner beside the player.
// When no place is free it waits until one is.

/** What no message may cover: the video players, what stands under them, and the hub's word, as far as they are on screen, in window coordinates. */
function takenRects() {
  return [...document.querySelectorAll('.player, .watch-text, #hubLabel')].map((host) => host.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth);
}

const SHOW_MS = 3200, RETRY_MS = 250;
const PLACES = ['bottom', 'dial', 'top', 'right', 'left']; // styled in look.css
// held: there was no room for those that wait beside those that are shown
let waiting = [], shown = [], running = false, held = false;

/** Move the stack to a place where no message touches any of these. The current place wins, so it does not jump. */
function findPlace(host) {
  const taken = takenRects();
  return [host.dataset.at, ...PLACES].some((at) => {
    host.dataset.at = at;
    return !shown.some(({ node }) => {
      const box = node.getBoundingClientRect();
      return taken.some((r) => box.left < r.right && r.left < box.right && box.top < r.bottom && r.top < box.bottom);
    });
  });
}

function step() {
  const now = performance.now();
  shown = shown.filter((message) => now < message.until || message.node.remove());
  if (!shown.length) held = false;
  if (!held) {
    for (const { text, host } of waiting) {
      if (!shown.length) host.dataset.at = PLACES[0];
      const node = Object.assign(document.createElement('div'), { className: 'toast', textContent: text });
      host.append(node);
      shown.push({ text, host, node, until: now + SHOW_MS });
    }
    waiting = [];
  }
  // Before anything is painted. Where there is no room for all of them the last ones wait until the others are gone.
  const at = shown[0]?.host.dataset.at, back = [];
  while (shown.length && !findPlace(shown[0].host)) {
    const { text, host, node, until } = shown.pop();
    node.remove();
    host.dataset.at = at;
    // A message that was on screen for most of its time has been read.
    if (until - now > SHOW_MS / 2) back.unshift({ text, host });
  }
  waiting.unshift(...back);
  if (back.length && shown.length) held = true;
  if (shown.length) requestAnimationFrame(step); // the page may scroll a player under it
  else if (waiting.length) setTimeout(step, RETRY_MS);
  else running = false;
}

export function showToast(text, hostId = 'toastStack') {
  const host = document.getElementById(hostId);
  if (!host) return;
  waiting.push({ text, host });
  if (running) return;
  running = true;
  step();
}
