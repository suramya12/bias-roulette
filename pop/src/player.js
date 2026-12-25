// The video player. One rule set for every mode, so no mode can break YouTube's rules by accident:
//   - play() asks for playback. It starts only when the tab is on screen, more than half of the player is
//     visible below the header, and nothing is open over it. Until then the video waits, ready.
//   - A dialog or menu that opens over the player pauses it; closing it goes on where it was.
//   - pause() keeps the video (for leaving a mode). Only stop() and the next video remove it.
//   - One player at a time: a video that starts pauses the others.
//   - Nothing is ever drawn over the player. Its messages and buttons go under it, and the page header
//     stops being sticky while a video passes its place. (The Collection scrolls below its own header.)
// Each attempt owns its iframe and callbacks, so late YouTube events cannot affect its replacement.
import { loadApi } from '../../src/youtube-api.js';
import { isVideoId } from '../../src/validation.js';
import { announceVideo } from '../../src/events.js';

/** Certainly no connection. `true` promises nothing: a cable is not yet the internet. */
const offline = () => navigator.onLine === false;
const VISIBLE = 0.6; // YouTube asks for more than half
const ENDED = 0, PLAYING = 1, PAUSED = 2, BUFFERING = 3;
const players = new Set();
const recheck = () => { freeHeader(); for (const player of players) player.check(); };

/**
 * The page header stays on top while the page scrolls, except where it would lie over a video:
 * there it scrolls with the page, and it is back as soon as the video is past it. No layout moves.
 */
function freeHeader() {
  const header = document.querySelector('.top');
  if (!header) return;
  const { height } = header.getBoundingClientRect();
  header.classList.toggle('yield', [...players].some((player) => player.reaches(height)));
}

let watching = false;
/** Dialogs and menus say that they opened or closed through their `open` attribute, whoever made them. */
function watchPage() {
  if (watching) return;
  watching = true;
  document.addEventListener('visibilitychange', recheck);
  document.addEventListener('scroll', recheck, { capture: true, passive: true });
  document.addEventListener('focusin', followFocus);
  new MutationObserver(recheck).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
}

function overlaps(a, b) {
  return a.width > 0 && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
function covered(host) {
  for (const dialog of document.querySelectorAll('dialog[open]')) if (!dialog.contains(host)) return true;
  const box = host.getBoundingClientRect();
  return [...document.querySelectorAll('details[open] > .genre-menu, details[open] > .auto-menu')]
    .some((menu) => overlaps(menu.getBoundingClientRect(), box));
}

/**
 * The keyboard reaches the header. The browser scrolls a little for that, which can bring a video to the
 * header's place, and then the header leaves with the focus. Go to its own place at the top of the page.
 */
function followFocus({ target }) {
  if (!target.closest?.('.top')) return;
  requestAnimationFrame(() => { if (target.closest('.top').matches('.yield')) scrollTo({ top: 0, behavior: 'instant' }); });
}

/**
 * Run fn now, or when the tab is on screen again. The newest call replaces one that still waits.
 * Used for everything that must not happen behind the visitor's back: the next Auto round, scrolling.
 */
export function createTabGate() {
  let waiting = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !waiting) return;
    const fn = waiting;
    waiting = null;
    fn();
  });
  return {
    run(fn) { waiting = null; if (document.hidden) waiting = fn; else fn(); },
    cancel() { waiting = null; },
  };
}

export function createPlayer(host, { onEnd, onFail, onPlay, onBlocked } = {}) {
  let player = null, generation = 0, pauseMessage = null, tapButton = null, observer = null;
  let ready = false;
  let share = 0;       // how much of the player is on screen, 0 to 1
  let wanted = false;  // play() was asked and has not started
  let asked = false;   // YouTube was told to play, and not told to pause since
  let held = false;    // paused here because something opened over it
  const visible = () => share > VISIBLE - 0.01 && !document.hidden && !host.closest('[hidden]');

  function clearAutoPaused() { pauseMessage?.remove(); pauseMessage = null; }
  function clearTap() {
    // The keyboard goes on in the player, not back at the top of the page.
    if (tapButton && document.activeElement === tapButton) host.querySelector('iframe')?.focus();
    tapButton?.remove(); tapButton = null;
  }
  function hush() {
    wanted = false;
    if (asked) { asked = false; try { player?.pauseVideo?.(); } catch {} }
  }
  function start() {
    wanted = held = false;
    asked = true;
    for (const other of players) if (other !== self) other.pause();
    player.playVideo();
  }
  function check() {
    if (!ready) return;
    if (asked && covered(host)) { hush(); held = true; return; }
    if ((wanted || held) && visible() && !covered(host)) start();
  }
  /** Is there a video in the top `height` pixels of the window? A player in a dialog is never under the page header. */
  function reaches(height) {
    if (!player || host.closest('dialog')) return false;
    const box = host.getBoundingClientRect();
    return box.height > 0 && box.top < height && box.bottom > 0;
  }
  const self = { check, reaches, pause() { held = false; hush(); } };
  players.add(self);
  watchPage();

  function observe() {
    observer?.disconnect();
    share = 0;
    // The place of the header does not count as visible, although it makes room. A dialog clips its own content.
    const header = host.closest('dialog') ? 0 : document.querySelector('.top')?.getBoundingClientRect().height ?? 0;
    observer = new IntersectionObserver((entries) => { share = entries.at(-1).intersectionRatio; freeHeader(); check(); },
      { rootMargin: `-${Math.ceil(header)}px 0px 0px 0px`, threshold: [0, 0.25, 0.5, VISIBLE, 0.75, 1] });
    observer.observe(host);
  }

  function stop() {
    const had = !!player;
    generation++;
    ready = wanted = asked = held = false;
    observer?.disconnect(); observer = null;
    clearTap();
    try { player?.destroy?.(); } catch {}
    player = null;
    if (had) freeHeader();
  }
  async function load(id, token, autoplay) {
    stop(); clearAutoPaused();
    const mine = generation;
    let failed = false;
    const playable = isVideoId(id);
    if (playable) announceVideo(host, id);
    const valid = () => mine === generation;
    const fail = (code) => {
      if (!valid() || failed) return;
      failed = true;
      stop();
      generation = mine; // still this attempt: only its iframe is gone
      const box = document.createElement('div');
      box.className = 'fallback';
      const text = document.createElement('p');
      const cut = playable && offline();
      text.textContent = cut ? 'No connection. Videos need one.'
        : playable ? "This video can't play here." : 'This video link looks broken.';
      box.append(text);
      if (cut) {
        // Once there is a connection, the video takes this place and waits for the visitor to start it.
        addEventListener('online', () => { if (valid()) load(id, token, false); }, { once: true });
      } else if (playable) {
        const link = document.createElement('a');
        link.href = `https://www.youtube.com/watch?v=${id}`;
        link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = '▶ Watch on YouTube';
        box.append(link);
      }
      host.replaceChildren(box);
      onFail?.(token, { code });
    };
    if (!playable) return Promise.resolve().then(() => fail(2));
    if (offline()) return Promise.resolve().then(() => fail('offline')); // YouTube's frame would stay empty and say nothing
    wanted = autoplay;
    let YT;
    try { YT = await loadApi(); } catch { fail('api'); return; }
    if (!valid()) return;
    try {
      host.replaceChildren();
      const mount = document.createElement('div'); host.append(mount);
      observe();
      player = new YT.Player(mount, {
        videoId: id,
        playerVars: { autoplay: 0, playsinline: 1, rel: 0 },
        events: {
          onReady: (e) => {
            if (!valid() || failed) return;
            player = e.target; ready = true;
            check();
          },
          onStateChange: (e) => {
            if (!valid() || failed) return;
            if (e.data === ENDED || e.data === PAUSED) asked = false;
            if (e.data === ENDED) onEnd?.(token);
            if (e.data === PLAYING || e.data === BUFFERING) asked = true; // also when started in the player itself
            if (e.data !== PLAYING) return;
            clearTap();
            wanted = held = false;
            // It started after the visitor went to another mode, or opened something over it: stay quiet.
            if (host.closest('[hidden]')) { hush(); return; }
            if (covered(host)) { hush(); held = true; return; }
            for (const other of players) if (other !== self) other.pause();
            onPlay?.(token);
          },
          onError: (e) => { if ([2, 5, 100, 101, 150, 153].includes(e.data)) fail(e.data); },
          onAutoplayBlocked: (e) => {
            if (!valid() || failed) return;
            clearTap();
            asked = false;
            tapButton = document.createElement('button');
            tapButton.className = 'tap-to-play'; tapButton.type = 'button'; tapButton.textContent = 'Tap to play';
            tapButton.addEventListener('click', () => { if (valid()) { asked = true; e.target.playVideo(); } });
            host.after(tapButton); onBlocked?.(token);
          },
        },
      });
    } catch { fail(); }
  }
  return {
    /** Load a video and start it as soon as the rules above allow. token comes back in every callback. */
    play: (id, token) => load(id, token, true),
    /** Load a video and leave the start to the visitor. */
    cue: (id, token) => load(id, token, false),
    /** Keep the video, stop the sound. For leaving a mode. */
    pause: self.pause,
    /** Remove the video. */
    stop,
    /** Remove the video and forget the player. For a host that leaves the page. */
    destroy() { stop(); players.delete(self); },
    showAutoPaused(resume) {
      clearAutoPaused();
      pauseMessage = document.createElement('p'); pauseMessage.className = 'auto-paused';
      pauseMessage.setAttribute('role', 'status');
      pauseMessage.append("3 videos in a row wouldn't play here. Auto paused. ");
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Resume';
      button.addEventListener('click', resume); pauseMessage.append(button);
      host.after(pauseMessage);
    },
    clearAutoPaused,
  };
}
