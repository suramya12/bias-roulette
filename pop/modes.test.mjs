import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { hidden: false, documentElement: { classList: { add() {}, toggle() {} } }, addEventListener() {} };
globalThis.location = { search: '?lite=0' };
globalThis.window = { matchMedia: globalThis.matchMedia, addEventListener() {} };
const { register, listModes, getMode, parseHash } = await import('./src/modes.js');
const { loadRound, saveRound } = await import('./src/round.js');

const mode = (extra) => ({ id: 'cup', label: 'Cup', mount() {}, stop() {}, resume() {}, ...extra });

test('the page has Roulette and Top 100, in this order, each with the whole interface', () => {
  assert.deepEqual(listModes().map(({ id, label }) => [id, label]), [['roulette', 'Roulette'], ['top100', 'Top 100']]);
  for (const m of listModes()) {
    for (const name of ['mount', 'stop', 'resume', 'markup']) assert.equal(typeof m[name], 'function', `${m.id}.${name}`);
    assert.match(m.markup({ deck: 'all' }), /class="player"/);
  }
});

test('the address chooses the mode, old links included', () => {
  const at = (hash) => Object.values(parseHash(hash));
  assert.deepEqual(at('#roulette'), ['roulette', null]);
  assert.deepEqual(at('#top100'), ['top100', null]);
  assert.deepEqual(at('#top'), ['top100', null]);
  assert.deepEqual(at('#surprise'), ['top100', 'surprise']);
  for (const hash of ['', '#', undefined, '#nope', '#nope=1', '#=1', '#constructor', '#__proto__']) assert.deepEqual(at(hash), ['roulette', null], String(hash));
  assert.deepEqual(at('#cup=1.s.AbC'), ['roulette', null], 'a mode that is not there');
});

test('a new mode needs one register() call', () => {
  register(mode());
  assert.equal(getMode('cup').label, 'Cup');
  assert.equal(listModes().at(-1).id, 'cup');
  assert.deepEqual(parseHash('#cup=1.s.Ab=C'), { id: 'cup', payload: '1.s.Ab=C' });
  assert.deepEqual(parseHash('#cup='), { id: 'cup', payload: null });
});

test('register refuses a mode that cannot work', () => {
  assert.throws(() => register(mode()), /already a mode called cup/);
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
