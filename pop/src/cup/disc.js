// The wheel for "Can't choose": one record, two halves. A is the left half and B the right one, like the
// sleeves on both sides of it, and at rest the pointer stands on the seam between them.
// It uses the motion of the big wheel (spin-motion.js). The draw is made before the disc moves: 50 to 50.
import { segmentAt, spinAngle } from '../game.js';
import { brakePath, spinPath } from '../spin-motion.js';
import { reduced } from '../cards.js';
import { el } from './parts.js';

const HALVES = [1, 0]; // wheel segment 0 is the right half: side B
const TURNS = 4, SPIN_MS = 3000, STOP_MS = 900, PEGS = 12;

export function createDisc({ onPress }) {
  const platter = el('span', 'cup-platter', el('b', 'cup-a', 'A'), el('b', 'cup-b', 'B'));
  const pin = el('span', 'cup-pin');
  const hub = el('button', 'cup-hub', 'Can’t choose?');
  hub.type = 'button';
  for (const part of [platter, pin]) part.setAttribute('aria-hidden', 'true');
  const node = el('div', 'cup-disc', platter, pin, hub);
  let run = null; // the spin in progress

  const toRest = () => { platter.style.transform = ''; hub.textContent = 'Can’t choose?'; };
  hub.addEventListener('click', () => { if (run) run.brake(); else if (hub.getAttribute('aria-disabled') !== 'true') onPress(); });
  hub.addEventListener('keydown', (event) => { if (event.repeat && event.key !== 'Tab') event.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) run?.land(); });

  /** -> 0 (A) or 1 (B), or null when the spin was called off. onSide(side) and onPeg() follow the pointer. */
  function spin({ onSide, onPeg, rand = Math.random } = {}) {
    const side = rand() < 0.5 ? 0 : 1;
    const end = spinAngle(0, HALVES.indexOf(side), 2, TURNS, rand() * 2 - 1);
    platter.style.transform = `rotate(${end}deg)`;
    if (reduced.matches || document.hidden) { onSide?.(side); return Promise.resolve(side); }
    let path = spinPath(0, end, 2, false), duration = SPIN_MS, frame;
    const frames = () => path.angles.map((angle) => ({ transform: `rotate(${angle}deg)` }));
    const motion = platter.animate(frames(), { duration, easing: 'linear', fill: 'backwards' });
    node.classList.add('rolling');
    hub.textContent = 'Stop';
    return new Promise((resolve) => {
      let lastSide = -1, lastPeg = 0;
      const progress = () => motion.effect.getComputedTiming().progress ?? 1;
      const follow = () => {
        const angle = path.angleAt(progress());
        const now = HALVES[segmentAt(angle, 2)], peg = Math.floor(angle / (360 / PEGS));
        if (now !== lastSide) { lastSide = now; onSide?.(now); }
        if (peg !== lastPeg) {
          lastPeg = peg;
          onPeg?.();
          pin.animate([{ rotate: '-16deg' }, { rotate: '4deg', offset: 0.65 }, { rotate: '0deg' }], { duration: 110, easing: 'ease-out' });
        }
        frame = requestAnimationFrame(follow);
      };
      const settle = (value) => {
        run = null;
        cancelAnimationFrame(frame);
        motion.onfinish = null;
        motion.cancel();
        node.classList.remove('rolling');
        if (value === null) toRest(); else onSide?.(value);
        resolve(value);
      };
      run = {
        land: () => settle(side),
        cancel: () => settle(null),
        /** A second press shortens the run-out. The draw stays what it was. */
        brake() {
          const p = progress();
          if (duration * (1 - p) <= STOP_MS) return;
          const angle = path.angleAt(p), speed = (path.angleAt(p + 0.01) - angle) / (0.01 * duration);
          path = brakePath(angle, end, speed, STOP_MS);
          duration = STOP_MS;
          motion.effect.setKeyframes(frames());
          motion.effect.updateTiming({ duration });
          motion.currentTime = 0;
          hub.textContent = '…';
        },
      };
      motion.onfinish = run.land;
      frame = requestAnimationFrame(follow);
    });
  }
  return {
    node, hub, spin,
    get rolling() { return !!run; },
    /** Call the spin off. The record goes back to rest: the draw was made already, and nobody should see it. */
    cancel: () => run?.cancel(),
    /** Back to rest, seam under the pointer. off: there is nothing to decide in this match. */
    rest(off = false) {
      run?.cancel();
      toRest();
      hub.setAttribute('aria-disabled', String(off));
    },
  };
}
