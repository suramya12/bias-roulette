// Short messages. YouTube allows nothing over a player, so a message goes where every player is clear of it:
// at the bottom, under the header, or in a corner beside the player. When no place is free it waits until one is.

/** The video players on screen, in window coordinates. */
function playerRects() {
  return [...document.querySelectorAll('.player')].map((host) => host.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth);
}

const SHOW_MS = 3200, RETRY_MS = 250;
const PLACES = ['bottom', 'top', 'right', 'left']; // styled in look.css
let waiting = [], shown = [], running = false;

/** Move the stack to a place where no message touches a player. The current place wins, so it does not jump. */
function findPlace(host) {
  const players = playerRects();
  return [host.dataset.at, ...PLACES].some((at) => {
    host.dataset.at = at;
    return !shown.some(({ node }) => {
      const box = node.getBoundingClientRect();
      return players.some((r) => box.left < r.right && r.left < box.right && box.top < r.bottom && r.top < box.bottom);
    });
  });
}

function step() {
  const now = performance.now();
  shown = shown.filter((message) => now < message.until || message.node.remove());
  for (const { text, host } of waiting) {
    if (!shown.length) host.dataset.at = PLACES[0];
    const node = Object.assign(document.createElement('div'), { className: 'toast', textContent: text });
    host.append(node);
    shown.push({ text, host, node, until: now + SHOW_MS });
  }
  waiting = [];
  if (shown.length && !findPlace(shown[0].host)) {
    // Before anything is painted. A message that was on screen for most of its time has been read.
    for (const { text, host, node, until } of shown) {
      node.remove();
      if (until - now > SHOW_MS / 2) waiting.push({ text, host });
    }
    shown = [];
  }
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
