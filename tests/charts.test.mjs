// The Top 100 says it is ordered by the average of streams and views: hold the data to that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async (f) => JSON.parse(await readFile(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const [charts, videos, views] = await Promise.all([read('charts.json'), read('videos.json'), read('kpop-views.json')]);
const key = (artist, title) => `${artist} ${title}`.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

test('the Top 100 is ordered by the average of streams and views', () => {
  assert.equal(charts.top.length, 100);
  for (const list of [charts.top, charts.newbie]) {
    list.forEach((e, i) => {
      assert.equal(e.rank, i + 1);
      assert.ok(e.streams > 0 && e.views > 0, `${e.title} has both figures`);
      assert.equal(e.score, Math.round((e.views + e.streams) / 2), e.title);
      assert.ok(!i || list[i - 1].score >= e.score, `${e.title} stands in order`);
    });
  }
});

test('a song with enough views for a place has one, or the data says why not', () => {
  const last = charts.top.at(-1).score;
  const placed = new Set(charts.top.flatMap((e) => [e.videoId, key(e.artist, e.title)]));
  const reason = new Map(charts.leftOut.map((e) => [e.videoId, e.why]));
  for (const [k, v] of Object.entries(videos)) {
    const [artist, title] = k.split(' | ');
    if ((views.views[v.id] || 0) / 2 <= last || placed.has(v.id) || placed.has(key(artist, title))) continue;
    assert.ok(reason.get(v.id), `${k} would rank`);
  }
});
