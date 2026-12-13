// Event-driven pointer effects. Idle motion belongs to CSS, with no canvas loop.
import { isLite, prefersReducedMotion } from './fx.js';

function element(cls, parent) {
  const node = document.createElement('div');
  node.className = cls;
  parent.append(node);
  return node;
}

const sky = element('ambience', document.body);
const feedback = element('feedback', document.body);
sky.setAttribute('aria-hidden', 'true');
feedback.setAttribute('aria-hidden', 'true');
const glow = element('pointer-glow', feedback);
const stars = element('constellation', sky);
const record = document.querySelector('.record');
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function seed() {
  stars.replaceChildren();
  if (prefersReducedMotion()) return;
  const count = isLite() ? 8 : innerWidth < 700 ? 18 : 38;
  for (let i = 0; i < count; i++) {
    const star = element('mote', stars);
    star.style.left = Math.random() * 100 + '%';
    star.style.top = Math.random() * 100 + '%';
    star.style.animationDelay = -Math.random() * 12 + 's';
    star.style.animationDuration = (6 + Math.random() * 8) + 's';
  }
}
seed();

let frame, hovered, lastTrail = 0;
function resetHover() {
  if (!hovered) return;
  for (const key of ['--lean-x', '--lean-y', '--slide-x', '--slide-y']) hovered.style.removeProperty(key);
  hovered = null;
}
function reset() {
  cancelAnimationFrame(frame);
  frame = 0;
  resetHover();
  glow.style.opacity = '0';
  stars.style.transform = '';
}
motion.addEventListener('change', () => { reset(); seed(); });
document.documentElement.addEventListener('pointerleave', reset);
window.addEventListener('blur', reset);
window.addEventListener('pagehide', reset);

function spark(x, y, dx, dy, symbol, duration) {
  const note = element('spark-note', feedback);
  note.textContent = symbol;
  note.style.left = x + 'px';
  note.style.top = y + 'px';
  const animation = note.animate([
    { transform: 'scale(.4)', opacity: 0 },
    { opacity: 1, offset: .15 },
    { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(' + dx + 'deg) scale(1.15)', opacity: 0 },
  ], { duration, easing: 'ease-out' });
  animation.onfinish = () => note.remove();
}

let pointer;
document.addEventListener('pointermove', event => {
  if (event.pointerType === 'touch' || prefersReducedMotion()) return;
  pointer = event;
  if (frame) return;
  frame = requestAnimationFrame(now => {
    frame = 0;
    const { clientX: x, clientY: y, target } = pointer;
    const card = target.closest('.stage-card, .feature, .ring-stage');
    if (card !== hovered) resetHover();
    if (card) {
      hovered = card;
      const rect = card.getBoundingClientRect();
      const u = (x - rect.left) / rect.width - .5;
      const v = (y - rect.top) / rect.height - .5;
      card.style.setProperty('--lean-x', (-v * 14) + 'deg');
      card.style.setProperty('--lean-y', (u * 16) + 'deg');
      card.style.setProperty('--slide-x', (u * 19) + 'px');
      card.style.setProperty('--slide-y', (v * 14) + 'px');
    }
    glow.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    glow.style.opacity = '1';
    if (isLite()) return;
    stars.style.transform = 'translate(' + (x / innerWidth - .5) * 50 + 'px,' + (y / innerHeight - .5) * 35 + 'px)';
    if (now - lastTrail > 95 && !target.closest('button, a, input, summary, .wheel-wrap, .player')) {
      lastTrail = now;
      spark(x, y, Math.random() * 26 - 13, -32, '✦', 460);
    }
  });
}, { passive: true });

document.addEventListener('click', event => {
  if (prefersReducedMotion() || event.detail === 0 || event.target.closest('dialog, input, .player')) return;
  const { clientX: x, clientY: y } = event;
  const ripple = element('sound-wave', feedback);
  ripple.style.left = x + 'px';
  ripple.style.top = y + 'px';
  ripple.animate([{ transform: 'scale(.08)', opacity: .9 }, { transform: 'scale(1)', opacity: 0 }],
    { duration: 510, easing: 'ease-out' }).onfinish = () => ripple.remove();
  const count = isLite() ? 3 : 7;
  const phase = Math.random() * Math.PI;
  for (let i = 0; i < count; i++) {
    const angle = phase + i * Math.PI * 2 / count;
    const d = 38 + Math.random() * 46;
    spark(x, y, d * Math.cos(angle), d * Math.sin(angle) - 26, ['✦', '♪', '✧', '♫'][i % 4], 680 + Math.random() * 180);
  }
  if (record?.contains(event.target)) {
    const vinyl = record.querySelector('.vinyl');
    vinyl.animate([{ rotate: '0deg' }, { rotate: '720deg' }],
      { duration: 1750, easing: 'cubic-bezier(.12,.5,.24,1)' });
  }
}, { capture: true });
