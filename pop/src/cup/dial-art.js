// The dial as it stands on a picture to send: the rim with its ticks and names, the pointer, and the hub with two lines.
// Drawn like dial.js draws it, only without anything that moves.
import { FAMILY } from '../type.js';

/**
 * ctx: a canvas w x h. top: where the rim is in the middle. depth: from the rim to the hub. R: how large the circle is.
 * names: round the rim, the first one at the pointer. word, sub: what the hub says, large and small.
 * colors: { face, ink, accent, on }
 */
export function drawDial(ctx, { w, h, top, depth = 104, R = 1300, names = [], word = '', sub = '', colors }) {
  const cx = w / 2, cy = top + R, zone = 0.2, per = 8, seen = Math.asin(Math.min(1, w / 2 / R)) + 0.05;
  const disc = (r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); };
  ctx.save();
  ctx.letterSpacing = '0px';
  disc(R, colors.face);
  ctx.strokeStyle = colors.ink;
  for (let i = Math.ceil(-seen / zone * per); i <= seen / zone * per; i++) {
    const border = (i - per / 2) % per === 0, a = i * zone / per - Math.PI / 2, length = border ? 40 : 24;
    ctx.globalAlpha = border ? 1 : 0.55;
    ctx.lineWidth = border ? 4 : 3;
    ctx.beginPath();
    ctx.moveTo(cx + R * Math.cos(a), cy + R * Math.sin(a));
    ctx.lineTo(cx + (R - length) * Math.cos(a), cy + (R - length) * Math.sin(a));
    ctx.stroke();
  }
  ctx.fillStyle = colors.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const room = zone * R - 32;
  for (let z = Math.ceil(-seen / zone); names.length && z <= seen / zone; z++) {
    const name = names[((z % names.length) + names.length) % names.length], a = z * zone;
    ctx.font = `600 30px ${FAMILY}`;
    if (ctx.measureText(name).width > room) ctx.font = `600 condensed 30px ${FAMILY}`;
    let text = name;
    while (text.length > 2 && ctx.measureText(text).width > room) text = `${text.slice(0, -2).trimEnd()}…`;
    ctx.save();
    ctx.globalAlpha = z ? 0.4 : 1;
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.fillText(text, 0, -R + 66);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  disc(R - depth, colors.accent);
  ctx.fillStyle = colors.accent;
  ctx.fillRect(cx - 5, top - 28, 10, 76);
  ctx.fillStyle = colors.on;
  const middle = (top + depth + h) / 2;
  ctx.font = `600 52px ${FAMILY}`;
  ctx.letterSpacing = '-1.5px';
  ctx.fillText(word, cx, middle - (sub ? 20 : 0));
  ctx.letterSpacing = '0px';
  for (let size = 30; size > 16; size--) { ctx.font = `500 ${size}px ${FAMILY}`; if (ctx.measureText(sub).width < w * 0.78) break; }
  if (sub) ctx.fillText(sub, cx, middle + 32);
  ctx.restore();
}
