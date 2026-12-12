// Draw the record once per deck/size change. Only its transform moves during a spin.
import * as G from './game.js';
import { reduced } from './cards.js';

export function createWheel(canvas) {
  const ctx = canvas.getContext('2d');
  const theme = getComputedStyle(canvas);
  const tint = theme.getPropertyValue('--tint').trim();
  const wash = theme.getPropertyValue('--wash').trim();
  let labels = [], taken = [], rotation = 0, lastSize = 0;
  let finish = () => {};

  function draw(force = false) {
    const size = canvas.clientWidth;
    const n = labels.length;
    const px = Math.round(size * Math.min(devicePixelRatio || 1, 2.5));
    if (!size || !n || (!force && px === lastSize)) return;
    lastSize = px;
    if (canvas.width !== px) canvas.width = canvas.height = px;
    const r = size / 2;
    const step = 2 * Math.PI / n;
    ctx.setTransform(px / size, 0, 0, px / size, px / 2, px / 2);
    ctx.clearRect(-r, -r, size, size);
    const shades = [0.22, 0.53, 0.87, 0.42].map(alpha => {
      const g = ctx.createRadialGradient(0, 0, r * .21, 0, 0, r);
      g.addColorStop(0, '#13121b');
      g.addColorStop(1, wash + Math.round(alpha * 255).toString(16).padStart(2, '0'));
      return g;
    });
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.fillStyle = '#171620';
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const base = Math.min(18, r * .075, r * step * .37);
    for (let i = 0; i < n; i++) {
      ctx.save();
      ctx.rotate(-Math.PI / 2 + (i + .5) * step);
      ctx.globalAlpha = taken[i] ? .32 : 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r - 1, -step / 2, step / 2);
      ctx.closePath();
      ctx.fillStyle = shades[i % shades.length];
      ctx.fill();
      ctx.strokeStyle = '#ffffff35';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = tint;
      ctx.fillRect(r - 10, -1.5, 6, 3);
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

  new ResizeObserver(() => draw()).observe(canvas);
  addEventListener('resize', () => draw());
  document.fonts.ready.then(() => draw(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });

  return {
    set(list, flags = []) {
      labels = list;
      taken = flags;
      draw(true);
      canvas.setAttribute('aria-label', 'Wheel: ' + list.join(', '));
    },
    finish: () => finish(),
    spin(index, onTick, fast = false) {
      const start = rotation;
      rotation = G.spinAngle(start, index, labels.length, fast ? 1 : 4, Math.random() * 2 - 1);
      const transform = 'rotate(' + rotation + 'deg)';
      canvas.style.transform = transform;
      if (!onTick || reduced.matches || document.hidden) {
        onTick?.(labels[index]);
        return Promise.resolve();
      }
      const duration = fast ? 190 : 2450;
      const motion = canvas.animate([{ transform: 'rotate(' + start + 'deg)' }, { transform }],
        { duration, easing: 'cubic-bezier(.18,.69,.12,1)' });
      return new Promise(resolve => {
        let frame, last = -1;
        const report = i => {
          if (i !== last) onTick(labels[i]);
          last = i;
        };
        // Sample the animation clock with no computed-style or matrix read per frame.
        function tick() {
          const p = motion.effect.getComputedTiming().progress;
          if (p != null) report(G.segmentAt(start + (rotation - start) * p, labels.length));
          frame = requestAnimationFrame(tick);
        }
        finish = () => {
          finish = () => {};
          motion.onfinish = null;
          motion.cancel();
          cancelAnimationFrame(frame);
          report(index);
          resolve();
        };
        motion.onfinish = finish;
        if (!fast) frame = requestAnimationFrame(tick);
      });
    },
  };
}
