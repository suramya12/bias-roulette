import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkedFacts, readFacts } from '../scripts/checked.mjs';

const good = { title: 'IVE ‘LOVE DIVE’ MV', channel: 'STARSHIP', views: 5, ok: true };

test('checked facts: only complete entries are used', () => {
  const facts = readFacts({
    Y8JFxS1HlDo: good,
    pG6iaOMV46I: { ...good, ok: false },
    'F0B7HDiY-10': { ...good, title: '' },
    '6ZUIwj3FgUY': { title: 'no verdict' },
    'not an id': good,
    _Hu4GYtye5U: { title: 'odd numbers', views: -3, ok: true },
    '07EzMbVH3QE': null,
  });
  assert.deepEqual([...facts.keys()], ['Y8JFxS1HlDo', 'pG6iaOMV46I', '_Hu4GYtye5U']);
  assert.deepEqual(facts.get('Y8JFxS1HlDo'), good);
  assert.equal(facts.get('pG6iaOMV46I').ok, false);
  assert.deepEqual(facts.get('_Hu4GYtye5U'), { title: 'odd numbers', channel: '', views: 0, ok: true });
  assert.equal(readFacts(null).size, 0);
});

test('--checked reads the named file, and nothing without the option', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'checked-'));
  try {
    const file = path.join(dir, 'facts.json');
    await writeFile(file, JSON.stringify({ Y8JFxS1HlDo: good }));
    assert.equal((await checkedFacts(['--only', 'IVE'])).size, 0);
    assert.equal((await checkedFacts(['--checked', file])).get('Y8JFxS1HlDo').channel, 'STARSHIP');
    await assert.rejects(checkedFacts(['--checked']), /needs a file/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
