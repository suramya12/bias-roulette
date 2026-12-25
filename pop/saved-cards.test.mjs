import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSavedCards } from './src/saved-cards.js';

const KEY = 'kpop.collection.v1';
function storage(text = null) {
  const store = { text, getItem: () => store.text, setItem(key, value) { assert.equal(key, KEY); store.text = value; } };
  return (globalThis.localStorage = store);
}
const put = (store, value) => { store.text = JSON.stringify(value); };

test('cards stored by another tab or a backup since the page loaded are kept', () => {
  const store = storage('{"a":["IU"],"s":["one"]}');
  const here = createSavedCards(KEY), there = createSavedCards(KEY);
  assert.equal(there.add('song', 'two'), true);
  assert.equal(here.add('song', 'three'), true);
  assert.deepEqual(JSON.parse(store.text), { a: ['IU'], s: ['one', 'two', 'three'] });
  assert.equal(there.add('song', 'three'), false, 'already won in the other tab');
  put(store, { a: ['IU', 'BTS'], s: ['one'] });
  assert.equal(here.add('artist', 'IU'), false);
  assert.deepEqual(JSON.parse(store.text), { a: ['IU', 'BTS'], s: ['one', 'two', 'three'] }, 'a shorter list from an old page takes nothing away');
  assert.deepEqual(here.cards(), JSON.parse(store.text));
});

test('sync takes in new cards without writing', () => {
  const store = storage();
  const saved = createSavedCards(KEY);
  put(store, { a: ['IU'], s: [] });
  const before = store.text;
  assert.deepEqual(saved.cards(), { a: [], s: [] });
  assert.deepEqual(saved.sync(), { a: ['IU'], s: [] });
  assert.equal(store.text, before);
});

test('damaged values and blocked storage lose nothing this page knows', () => {
  for (const text of ['{', 'null', '7', '[]', '{"a":"IU","s":{"0":"x"}}']) {
    const store = storage(text);
    const saved = createSavedCards(KEY);
    assert.deepEqual(saved.cards(), { a: [], s: [] }, text);
    saved.add('song', 'one');
    store.text = text;
    saved.add('song', 'two');
    assert.deepEqual(JSON.parse(store.text), { a: [], s: ['one', 'two'] }, text);
  }
  storage('{"a":["IU",3,null],"s":["one","one"]}');
  assert.deepEqual(createSavedCards(KEY).cards(), { a: ['IU'], s: ['one'] });
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const saved = createSavedCards(KEY);
  assert.equal(saved.add('song', 'one'), true);
  assert.equal(saved.add('song', 'one'), false, 'it counts for this visit');
});
