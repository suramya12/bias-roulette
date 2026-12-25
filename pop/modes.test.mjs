import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { hidden: false, documentElement: { classList: { add() {}, toggle() {} } }, addEventListener() {} };
globalThis.location = { search: '?lite=0' };
globalThis.window = { matchMedia: globalThis.matchMedia, addEventListener() {} };
const { register, listModes, getMode, parseHash } = await import('./src/modes.js');
const { loadRound, saveRound } = await import('./src/round.js');

const mode = (extra) => ({ id: 'extra', label: 'Extra', mount() {}, stop() {}, resume() {}, ...extra });

test('the page has Roulette, Top 100 and Bias Cup, in this order, each with the whole interface', () => {
  assert.deepEqual(listModes().map(({ id, label }) => [id, label]), [['roulette', 'Roulette'], ['top100', 'Top 100'], ['cup', 'Bias Cup']]);
  for (const m of listModes()) {
    for (const name of ['mount', 'stop', 'resume', 'markup']) assert.equal(typeof m[name], 'function', `${m.id}.${name}`);
    if (m.id !== 'cup') assert.match(m.markup({ deck: 'all' }), /class="player"/); // a cup makes one for each match
  }
});

test('the address chooses the mode, old links included', () => {
  const at = (hash) => Object.values(parseHash(hash));
  assert.deepEqual(at('#roulette'), ['roulette', null]);
  assert.deepEqual(at('#top100'), ['top100', null]);
  assert.deepEqual(at('#top'), ['top100', null]);
  assert.deepEqual(at('#surprise'), ['top100', 'surprise']);
  for (const hash of ['', '#', undefined, '#nope', '#nope=1', '#=1', '#constructor', '#__proto__']) assert.deepEqual(at(hash), ['roulette', null], String(hash));
  assert.deepEqual(at('#cup=1.s.AbC'), ['cup', '1.s.AbC']);
  assert.deepEqual(at('#extra=1.s.AbC'), ['roulette', null], 'a mode that is not there');
});

test('a new mode needs one register() call', () => {
  register(mode());
  assert.equal(getMode('extra').label, 'Extra');
  assert.equal(listModes().at(-1).id, 'extra');
  assert.deepEqual(parseHash('#extra=1.s.Ab=C'), { id: 'extra', payload: '1.s.Ab=C' });
  assert.deepEqual(parseHash('#extra='), { id: 'extra', payload: null });
});

test('register refuses a mode that cannot work', () => {
  assert.throws(() => register(mode()), /already a mode called extra/);
  assert.throws(() => register(mode({ id: 'My Cup' })), /simple id/);
  assert.throws(() => register(mode({ id: 'x', label: '' })), /label/);
  for (const name of ['mount', 'stop', 'resume']) assert.throws(() => register(mode({ id: 'x', [name]: undefined })), new RegExp(`needs ${name}\\(\\)`));
  assert.throws(() => register(), /simple id/);
});

test('round length: new visitors start on Quick, anyone with cards keeps Full, and the choice is kept', () => {
  let stored = {};
  globalThis.localStorage = { getItem: (k) => stored[k] ?? null, setItem(k, v) { stored[k] = v; } };
  assert.equal(loadRound(false), 'quick');
  assert.equal(loadRound(true), 'quick', 'the first card does not turn Quick into Full');
  saveRound('full');
  assert.equal(loadRound(false), 'full');
  stored = {};
  assert.equal(loadRound(true), 'full');
  stored = { 'bias-roulette.round': 'constructor' };
  assert.equal(loadRound(false), 'quick', 'a damaged value');
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(loadRound(true), 'full');
});
