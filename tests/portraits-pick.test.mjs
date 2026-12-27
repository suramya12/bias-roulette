import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhoto, pick, split } from '../scripts/portraits.mjs';

const page = (title, extract, more = {}) => ({ title, extract, ...more });

test('a group entry takes the article of the group, never one of a member or of a namesake', () => {
  const pentagon = { label: 'PENTAGON', act: 'PENTAGON' };
  const pages = [
    page('Pentagon Papers', 'The Pentagon Papers are a history of the United States and Vietnam.'),
    page('Hui (singer)', 'Hui is a South Korean singer and leader of the boy group Pentagon.'),
    page('Pentagon (South Korean band)', 'Pentagon is a South Korean boy band formed by Cube Entertainment.'),
  ];
  assert.equal(pick(pages, { name: 'PENTAGON' }, pentagon, false).title, 'Pentagon (South Korean band)');
  assert.equal(pick(pages.slice(0, 2), { name: 'PENTAGON' }, pentagon, false), undefined);
});

test('a member takes the own article, never a list, the group or a missing page', () => {
  const treasure = { label: 'TREASURE', act: 'TREASURE' };
  const pages = [
    page('List of awards and nominations received by Treasure', 'Treasure is a South Korean boy group: Choi Hyun-suk, Junkyu.'),
    page('Treasure (band)', 'Treasure is a South Korean boy group with Junkyu.'),
    page('Junkyu', undefined, { missing: '' }),
  ];
  assert.equal(pick(pages, { name: 'Junkyu' }, treasure, false), undefined);
  pages.push(page('Junkyu', 'Kim Jun-kyu, known as Junkyu, is a South Korean singer and a member of Treasure.'));
  assert.equal(pick(pages, { name: 'Junkyu' }, treasure, false), pages[3]);
});

test('a soloist is not mixed up with a singer of another country', () => {
  const solo = { label: 'Solo' };
  const pages = [page('Olivia Dean', 'Olivia Dean is an English singer.'), page('Dean (South Korean singer)', 'Dean is a South Korean singer.')];
  assert.equal(pick(pages, { name: 'DEAN' }, solo, false), pages[1]);
});

test('one answer for many titles is cut up by title, through spelling changes and redirects', () => {
  const json = { query: {
    normalized: [{ from: 'g.o.d (band)', to: 'G.o.d (band)' }],
    redirects: [{ from: 'BB Girls', to: 'Brave Girls' }],
    pages: { 7: { pageid: 7, title: 'G.o.d (band)' }, 9: { pageid: 9, title: 'Brave Girls' }, '-1': { title: 'Nobody', missing: '' } },
  } };
  const [god, brave, nobody, lost] = split(json, ['g.o.d (band)', 'BB Girls', 'Nobody', 'Never answered']);
  assert.equal(god.query.pages[7].title, 'G.o.d (band)');
  assert.equal(brave.query.pages[9].title, 'Brave Girls');
  assert.equal(nobody.query.pages[-1].missing, '');
  assert.equal(lost, undefined);
});

test('a logo or a signature is no photo', () => {
  for (const file of ['X1_Logo.svg', "Peniel_Shin's_Signature.png", "Luhan's signature.png"]) assert.equal(isPhoto(file), false, file);
  for (const file of ['PSY_EMTV_logo_27_(8198008711).jpg', 'Hyuk_at_WFMF_concert_in_September_2016_02.jpg']) assert.equal(isPhoto(file), true, file);
});
