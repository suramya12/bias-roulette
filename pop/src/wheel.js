// Draw the record once per deck/size change. Only its transform moves during a spin.
import { spinPath, brakePath } from './spin-motion.js';
import * as G from './game.js';
import { reduced } from './cards.js';

const FONT = '620 16px Outfit';

export function createWheel(canvas) {
  const ctx = canvas.getContext('2d');
  // Styles and sizes are read once the browser has laid out the page by itself. To ask earlier makes it do that work
  // twice, and on a phone each time is a tenth of a second in which nothing answers.
  let wash, fontAsked = false, drawn = false;
  let labels = [], taken = [], rotation = 0, lastSize = 0;
  const wrap = canvas.parentElement;
  const pin = wrap.querySelector('.pointer');
  const sector = wrap.querySelector('.sector');
  const peek = wrap.querySelector('.wheel-peek');
  const button = wrap.querySelector('.spin');
  let finish = () => {}, brake = null, landed = -1;
  let pinMotion, hoverFrame, nameFrame;

  function illuminate(index, angle) {
    sector.hidden = index < 0;
    if (index >= 0) sector.style.transform = 'rotate(' + (angle + index * 360 / labels.length) + 'deg)';
  }
  function clearPeek() {
    cancelAnimationFrame(hoverFrame);
    peek.hidden = true;
    if (!wrap.classList.contains('rolling')) illuminate(landed, rotation);
  }
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || wrap.classList.contains('rolling') || !labels.length) return;
    cancelAnimationFrame(hoverFrame);
    hoverFrame = requestAnimationFrame(() => {
      // Measure the stationary housing, never the rotated canvas's bounding box.
      const rect = wrap.getBoundingClientRect();
      const x = event.clientX - rect.left, y = event.clientY - rect.top;
      const angle = Math.atan2(x - rect.width / 2, rect.height / 2 - y) * 180 / Math.PI;
      const index = G.segmentAt(rotation - angle, labels.length);
      illuminate(index, rotation);
      peek.textContent = labels[index];
      peek.style.left = Math.max(25, Math.min(75, 100 * x / rect.width)) + '%';
      peek.style.top = (y < 55 ? y + 24 : y - 51) + 'px';
      peek.hidden = false;
    });
  });
  canvas.addEventListener('pointerleave', clearPeek);
  wrap.addEventListener('pointercancel', clearPeek);
  sector.hidden = true;

  function draw(force = false) {
    const size = canvas.clientWidth;
    const n = labels.length;
    const px = Math.round(size * Math.min(devicePixelRatio || 1, 2.5));
    if (!size) lastSize = 0; // off screen: draw again when it is back, the names may have changed
    if (!size || !n || (!force && px === lastSize)) return;
    lastSize = px;
    cancelAnimationFrame(nameFrame);
    wash ??= getComputedStyle(canvas).getPropertyValue('--wash').trim();
    if (!fontAsked && !document.fonts.check(FONT)) document.fonts.load(FONT).then(() => requestAnimationFrame(() => draw(true)), () => {});
    fontAsked = true;
    if (canvas.width !== px) canvas.width = canvas.height = px;
    const r = size / 2;
    const step = 2 * Math.PI / n;
    ctx.setTransform(px / size, 0, 0, px / size, px / 2, px / 2);
    ctx.clearRect(-r, -r, size, size);
    const shades = [0.15, 0.72, 0.34, 1].map(alpha => {
      const g = ctx.createRadialGradient(0, 0, r * .21, 0, 0, r);
      g.addColorStop(0, '#100e19');
      g.addColorStop(1, wash + Math.round(alpha * 255).toString(16).padStart(2, '0'));
      return g;
    });
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.fillStyle = '#171620';
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      ctx.save();
      ctx.rotate(-Math.PI / 2 + (i + .5) * step);
      ctx.globalAlpha = taken[i] ? .32 : 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r - 1, -step / 2, step / 2);
      ctx.closePath();
      ctx.fillStyle = shades[i === n - 1 && n > 1 && i % shades.length === 0 ? 2 : i % shades.length];
      ctx.fill();
      ctx.strokeStyle = '#ffffff35';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.save();
      ctx.rotate(-step / 2);
      ctx.beginPath();
      ctx.arc(r - 5, 0, r * .012, 0, Math.PI * 2);
      ctx.fillStyle = '#fff6e0';
      ctx.fill();
      ctx.restore();
      ctx.restore();
    }
    // The first time the names come one frame after the slices: both at once keep a phone busy for too long.
    if (drawn) drawNames(r, step);
    else nameFrame = requestAnimationFrame(() => drawNames(r, step));
    drawn = true;
  }

  function drawNames(r, step) {
    const base = Math.min(18, r * .075, r * step * .37);
    for (let i = 0; i < labels.length; i++) {
      ctx.save();
      ctx.rotate(-Math.PI / 2 + (i + .5) * step);
      ctx.globalAlpha = taken[i] ? .32 : 1;
      let text = labels[i];
      const width = r * .59;
      ctx.font = '620 ' + base + 'px Outfit, system-ui, sans-serif';
      if (ctx.measureText(text).width > width) {
        ctx.font = '600 ' + Math.max(11, base * .84) + 'px Outfit, system-ui, sans-serif';
        const chars = Array.from(text);
        while (chars.length > 2 && ctx.measureText(text).width > width) {
          chars.pop();
          text = chars.join('').trimEnd() + '…';
        }
      }
      ctx.fillStyle = '#fff';
      ctx.fillText(text, r - 15, 0, width);
      ctx.restore();
    }
  }

  // The first drawing gets a frame of its own: together with the first layout it keeps a phone busy for too long.
  const seen = new ResizeObserver(() => { if (lastSize) draw(); else requestAnimationFrame(() => draw()); });
  seen.observe(canvas);
  addEventListener('resize', () => { if (lastSize) draw(); }); // zoom: other pixels, same size on the page
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });

  reduced.addEventListener('change', () => { if (reduced.matches) finish(); });

  return {
    /** name: what a screen reader calls the wheel. The names on it are not read out one by one. */
    set(list, flags = [], name = 'Wheel') {
      labels = list;
      taken = flags;
      landed = -1;
      wrap.classList.remove('landed');
      clearPeek();
      sector.style.setProperty('--arc', 360 / labels.length + 'deg');
      if (lastSize) draw(true);
      else { seen.unobserve(canvas); seen.observe(canvas); } // the first time: called after the next layout
      canvas.setAttribute('aria-label', name);
    },
    finish: () => finish(),
    brake: () => brake?.(),
    spin(index, onTick, fast = false) {
      landed = -1;
      clearPeek();
      wrap.classList.remove('landed');
      const start = rotation;
      rotation = G.spinAngle(start, index, labels.length, fast ? 2 : 5, Math.random() * 2 - 1);
      canvas.style.transform = 'rotate(' + rotation + 'deg)';
      if (!onTick || reduced.matches || document.hidden) {
        landed = index;
        illuminate(index, rotation);
        onTick?.(labels[index]);
        return Promise.resolve();
      }
      const duration = fast ? 560 : 5150 + Math.random() * 550;
      let path = spinPath(start, rotation, labels.length, fast);
      const frames = () => path.angles.map(angle => ({ transform: 'rotate(' + angle + 'deg)' }));
      const motion = canvas.animate(frames(), { duration, easing: 'linear', fill: 'backwards' });
      wrap.classList.add('rolling');
      return new Promise(resolve => {
        let frame, last = -1, lastKnock = -Infinity;
        const report = i => {
          if (i !== last) onTick?.(labels[i]);
          last = i;
        };
        function tick(now) {
          const p = motion.effect.getComputedTiming().progress ?? 0;
          const angle = path.angleAt(p);
          const i = G.segmentAt(angle, labels.length);
          if (i !== last && now - lastKnock > 55) {
            lastKnock = now;
            pinMotion?.cancel();
            pinMotion = pin.animate([
              { rotate: '-19deg' }, { rotate: '5deg', offset: .65 }, { rotate: '0deg' },
            ], { duration: 116, easing: 'ease-out' });
          }
          report(i);
          illuminate(i, angle);
          frame = requestAnimationFrame(tick);
        }
        // A second tap shortens the run-out without changing the draw or jumping the pointer.
        brake = () => {
          brake = null;
          const p = motion.effect.getComputedTiming().progress ?? 0;
          if (duration * (1 - p) > 1100) {
            const angle = path.angleAt(p);
            const speed = (path.angleAt(p + .01) - angle) / (.01 * duration);
            path = brakePath(angle, rotation, speed, 1050);
            motion.effect.setKeyframes(frames());
            motion.effect.updateTiming({ duration: 1050 });
            motion.currentTime = 0;
          }
          button.textContent = '…';
        };
        finish = () => {
          finish = () => {};
          brake = null;
          motion.onfinish = null;
          motion.cancel();
          cancelAnimationFrame(frame);
          pinMotion?.cancel();
          wrap.classList.remove('rolling');
          wrap.classList.add('landed');
          landed = index;
          illuminate(index, rotation);
          report(index);
          resolve();
        };
        motion.onfinish = finish;
        frame = requestAnimationFrame(tick);
      });
    },
  };
}
