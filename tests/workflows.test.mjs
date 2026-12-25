// The workflows can only run on GitHub, so what can go wrong in the text is checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const folder = new URL('.github/workflows/', root);
const workflows = readdirSync(folder).map((name) => [name, readFileSync(new URL(name, folder), 'utf8')]);
const { scripts } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));

test('every action is pinned to a full commit, with its version beside it', () => {
  const pins = new Map();
  for (const [name, text] of workflows) for (const [, action] of text.matchAll(/^\s*(?:- )?uses: (.+)$/gm)) {
    if (action.startsWith('./')) { assert.ok(existsSync(new URL(action, root)), `${name}: ${action}`); continue; }
    const [, repository, commit] = action.match(/^([\w-]+\/[\w-]+)@([0-9a-f]{40}) # v\d+\.\d+\.\d+$/) ?? [];
    assert.ok(commit, `${name}: ${action}`);
    assert.equal(pins.get(repository) ?? commit, commit, `${repository} has two versions`);
    pins.set(repository, commit);
  }
  assert.ok(pins.size > 3);
});

test('workflows start with read access, use no stored secret, and never run a stranger\'s code with rights', () => {
  for (const [name, text] of workflows) {
    assert.match(text, /^permissions:\n  contents: read\n\n/m, `${name}: read-only by default`);
    assert.doesNotMatch(text, /pull_request_target|workflow_run|secrets\.|secrets:|write-all/, name);
    assert.equal(text.match(/actions\/checkout@/g)?.length ?? 0, text.match(/persist-credentials: false/g)?.length ?? 0, `${name}: no checkout keeps its token`);
    // Text from outside (a branch or tag name, a title) goes to a command as a variable, never into the command itself.
    for (const [, command] of text.matchAll(/run: (.+)$/gm)) assert.doesNotMatch(command, /\$\{\{/, `${name}: ${command}`);
  }
});

test('publishing waits for the checks', () => {
  const [pages, release] = ['pages.yml', 'release.yml'].map((name) => workflows.find(([file]) => file === name)[1]);
  assert.match(pages, /deploy:\n    needs: \[checks, build\]\n    if: github\.ref == 'refs\/heads\/main'/);
  assert.match(pages, /path: \.cache\/site/);
  assert.match(release, /draft:\n    needs: \[checks, build\]/);
});

test('every check of the repository runs before anything is published', () => {
  const ci = workflows.find(([file]) => file === 'ci.yml')[1];
  assert.ok(scripts['test:offline'], 'the browser check goes around the offline worker, so the worker needs its own');
  const run = [...ci.matchAll(/npm (?:run )?(test[\w:-]*)/g)].map((match) => match[1]);
  assert.deepEqual(Object.keys(scripts).filter((name) => /^test\b/.test(name) && !run.includes(name)), [], 'never run by ci.yml');
});

test('every command in a workflow exists', () => {
  for (const [name, text] of workflows) {
    for (const [, script] of text.matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts[script], `${name}: npm run ${script}`);
    for (const [, file] of text.matchAll(/\bnode ([\w./-]+\.mjs)/g)) assert.ok(existsSync(fileURLToPath(new URL(file, root))), `${name}: ${file}`);
  }
});
