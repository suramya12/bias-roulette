import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { keyStep, scrollFromAround } = await import('./src/scroll-keys.js');

// Stand-ins for what the focus is on: closest() finds the kind of element named in the selector.
const on = (kind) => ({ closest: (selector) => (kind && selector.split(/, (?![^(]*\))/).some((part) => part.startsWith(kind)) ? {} : null) });
const button = on('button'), field = on('input'), dialog = on(null);
const step = (key, target, mods) => keyStep({ key, target, ...mods }, 400);

test('arrow, Page, Home and End keys scroll from a button', () => {
  assert.deepEqual(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'End', 'Home'].map((key) => step(key, button)), [40, -40, 350, -350, Infinity, -Infinity]);
  for (const key of ['Enter', 'Escape', 'Tab', 'ArrowLeft', 'ArrowRight', 'a', ' ']) assert.equal(step(key, button), 0, key);
});

test('a page is a whole number of pixels', () => {
  assert.equal(keyStep({ key: 'PageDown', target: button }, 284), 249);
  assert.equal(keyStep({ key: 'PageUp', target: button }, 284), -249);
});

test('in the search field only the Page keys scroll', () => {
  assert.deepEqual(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'End', 'Home', ' '].map((key) => step(key, field)), [0, 0, 350, -350, 0, 0, 0]);
});

test('Space scrolls when no control has the focus', () => {
  assert.equal(step(' ', dialog), 350);
  assert.equal(step(' ', dialog, { shiftKey: true }), -350);
});

test('shortcuts with other keys are left alone', () => {
  for (const mod of ['ctrlKey', 'altKey', 'metaKey']) for (const key of ['PageDown', 'End', ' ']) assert.equal(step(key, dialog, { [mod]: true }), 0, `${mod} ${key}`);
  assert.equal(step('ArrowDown', button, { shiftKey: true }), 0);
});

function page() {
  const listen = (node) => { const on = {}; node.addEventListener = (type, fn) => { on[type] = fn; }; node.fire = (type, event) => on[type](event); return node; };
  const inside = on('button');
  const box = listen({ clientHeight: 400, scrollHeight: 1000, scrollTop: 0, asked: [], contains: (node) => node === inside, scrollTo({ top }) { box.asked.push(top); } });
  const around = listen({});
  scrollFromAround(around, box);
  const press = (key, { target = button, timeStamp = 0, defaultPrevented = false } = {}) => {
    const event = { key, target, timeStamp, defaultPrevented, stopped: false, preventDefault() { event.stopped = true; } };
    around.fire('keydown', event);
    return event.stopped;
  };
  return { box, press, inside };
}

test('a held key adds up while the box is still moving, and stops at the ends', () => {
  const { box, press } = page();
  for (let i = 0; i < 3; i++) press('ArrowDown', { timeStamp: i * 30 });
  assert.deepEqual(box.asked, [40, 80, 120]);
  press('End', { timeStamp: 100 });
  press('PageDown', { timeStamp: 130 });
  assert.deepEqual(box.asked.slice(3), [600, 600]);
  box.scrollTop = 200; // moved by a wheel since
  box.fire('scrollend');
  press('ArrowUp', { timeStamp: 160 });
  assert.equal(box.asked.at(-1), 160);
  press('ArrowUp', { timeStamp: 5000 }); // no scrollend came: an old goal does not count
  assert.equal(box.asked.at(-1), 160);
});

test('keys pressed inside the box, or already used, are not touched', () => {
  const { box, press, inside } = page();
  assert.equal(press('PageDown', { target: inside }), false);
  assert.equal(press('PageDown', { defaultPrevented: true }), false);
  assert.equal(press('Enter'), false);
  assert.deepEqual(box.asked, []);
  assert.equal(press('PageDown'), true);
});
