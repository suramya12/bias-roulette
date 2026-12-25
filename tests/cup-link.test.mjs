import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { codeOf, decodeCup, encodeCup, isBy, linkTo, newBy } from '../pop/src/cup/link.js';
import { SIZES, createCup } from '../pop/src/cup/rules.js';

const codes = (n) => Array.from({ length: n }, (_, i) => codeOf(`song ${i}`));
const picks = (n) => Array.from({ length: n - 1 }, (_, i) => (i * 7 % 5 > 2 ? 1 : 0));

test('a link gives back the same cup, for every size, with and without choices', () => {
  for (const size of SIZES) for (const kind of ['song', 'artist']) {
    const blank = createCup(codes(size)), done = createCup(codes(size), picks(size));
    assert.deepEqual(decodeCup(encodeCup(kind, blank)), { ok: true, kind, cup: blank });
    assert.deepEqual(decodeCup(encodeCup(kind, done)), { ok: true, kind, cup: done });
    const half = createCup(codes(size), picks(size).slice(0, 3));
    assert.equal(encodeCup(kind, half), encodeCup(kind, blank), 'an unfinished cup gives no choices away');
  }
  assert.equal(encodeCup('song', createCup(codes(16), picks(16)), newBy()).length, 92);
});

test('a finished cup says in its link who made it, and an unfinished one does not', () => {
  const done = createCup(codes(32), picks(32)), blank = createCup(codes(32));
  assert.deepEqual(decodeCup(encodeCup('song', done, 'a_9')), { ok: true, kind: 'song', cup: done, by: 'a_9' });
  assert.equal(encodeCup('song', blank, 'a_9'), encodeCup('song', blank));
  const marks = Array.from({ length: 200 }, newBy);
  assert.ok(marks.every(isBy));
  assert.ok(new Set(marks).size > 190, 'made at random');
});

test('no two songs and no two artists of a side have the same code', () => {
  for (const side of ['kpop', 'pop', 'anime', 'bollywood']) {
    const data = JSON.parse(readFileSync(new URL(`../${side}/data/data.json`, import.meta.url), 'utf8'));
    for (const ids of [data.songs.map((s) => s.id), data.artists.map((a) => a.name)]) {
      const unique = new Set(ids.filter(Boolean));
      assert.ok(unique.size > 50, `${side}: the catalogue was read`);
      assert.equal(new Set([...unique].map(codeOf)).size, unique.size, `${side}: two entries share a code`);
    }
  }
});

test('every damaged, foreign or oversized link is refused with a sentence, and nothing throws', () => {
  const good = encodeCup('song', createCup(codes(16), picks(16)));
  const [, , body, choices] = good.split('.');
  const bad = [
    null, undefined, 5, {}, [], '', ' ', '1', '1.', '1.s', '1.s.', '1.s..', good.slice(0, -1), good.slice(0, 40), good + 'A', good + '.A', good + '.AAAA', good + '.<b>', good + '.', good + '.AAA.AAA',
    `1.x.${body}.${choices}`, `2.s.${body}.${choices}`, `999.s.${body}`, `1.s.${body.slice(0, 5)}${body.slice(0, 5)}${body.slice(10)}`,
    `1.s.${body.slice(0, -1)}!`, `1.s.${body}.${'_'.repeat(3)}`, `1.s.${body}\n`, `<img src=x onerror=alert(1)>`, `1.s.${encodeURIComponent('<script>')}`,
    'A'.repeat(1e6), `1.s.${'A'.repeat(1e6)}`, '%', '__proto__', '1.s.constructor',
  ];
  for (const payload of bad) {
    const got = decodeCup(payload);
    assert.equal(got.ok, false, String(payload).slice(0, 60));
    assert.match(got.reason, /^[A-Z][^<>]{12,110}\.$/);
    assert.ok(typeof payload !== 'string' || payload.length < 8 || !got.reason.includes(payload), 'the sentence never repeats the link');
  }
  assert.match(decodeCup(`2.s.${body}`).reason, /newer version/);
});

test('any single changed character is either refused or still a valid cup', () => {
  const good = encodeCup('artist', createCup(codes(8), picks(8)));
  for (let i = 0; i < good.length; i++) for (const c of 'Az9-_.<% ') {
    const got = decodeCup(good.slice(0, i) + c + good.slice(i + 1));
    if (got.ok) assert.equal(got.cup.entrants.length, 8); else assert.ok(got.reason);
  }
});

test('the link to send works for a friend, also when the page runs on your own computer', () => {
  const published = 'https://example.org/bias/kpop/';
  assert.equal(linkTo('X', { page: { href: 'https://example.org/bias/kpop/index.html?a=1#cup' }, published }), 'https://example.org/bias/kpop/index.html#cup=X');
  for (const host of ['localhost:5174', '127.0.0.1:80', '[::1]:9', '192.168.0.7:5173']) assert.equal(linkTo('X', { page: { href: `http://${host}/kpop/` }, published }), `${published}#cup=X`);
  assert.equal(linkTo('X', { page: { href: 'http://localhost:5174/kpop/' }, published: undefined }), 'http://localhost:5174/kpop/#cup=X');
});
