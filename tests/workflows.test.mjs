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
  assert.match(pages, /deploy:\n    needs: \[checks, build\]\n(?:    #.*\n)?    if: \$\{\{ !cancelled\(\) && needs\.checks\.result == 'success' && needs\.build\.result == 'success' && github\.ref == 'refs\/heads\/main' \}\}\n/);
  assert.match(pages, /path: \.cache\/site/);
  assert.match(release, /draft:\n    needs: \[checks, build\]/);
});

test('the rule of the main branch asks for one result, and that one waits for every job', () => {
  const ci = workflows.find(([file]) => file === 'ci.yml')[1], jobs = [...ci.slice(ci.indexOf('\njobs:')).matchAll(/^  ([\w-]+):$/gm)].map((match) => match[1]);
  const [, waits] = ci.match(/^  all:\n    name: All checks\n    if: always\(\)\n    needs: \[(.+)\]$/m);
  assert.deepEqual([...waits.split(', '), 'all'], jobs);
  // It looks at each of them. Only the companion may be left out, and only for the site.
  const asked = ci.slice(ci.indexOf('\n  all:'));
  for (const job of waits.split(', ')) assert.ok(asked.includes(`needs.${job}.result`), job);
  assert.deepEqual([...ci.matchAll(/^  ([\w-]+):\n    if: \$\{\{ !inputs\.site-only \}\}$/gm)].map((match) => match[1]), ['companion', 'companion-browser']);
  assert.deepEqual(workflows.filter(([, text]) => /site-only: true/.test(text)).map(([file]) => file), ['pages.yml'], 'a release has the companion in it');
});

test('every check of the repository runs before anything is published', () => {
  const ci = workflows.find(([file]) => file === 'ci.yml')[1];
  assert.ok(scripts['test:offline'], 'the browser check goes around the offline worker, so the worker needs its own');
  const run = [...ci.matchAll(/npm (?:run )?(test[\w:-]*)/g)].map((match) => match[1]);
  assert.deepEqual(Object.keys(scripts).filter((name) => /^test\b/.test(name) && !run.includes(name)), [], 'never run by ci.yml');
  // A check is a program with assertions. node --test finds *.test.mjs, tests/browser/ belongs to test:browser; any other needs a command.
  const commands = [ci, ...run.map((name) => scripts[name])].join('\n');
  const checks = readdirSync(root, { recursive: true }).map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.mjs') && !/\.test\.mjs$|^tests\/browser\/|(^|\/)(node_modules|\.\w+)\//.test(file))
    .filter((file) => /from 'node:assert/.test(readFileSync(new URL(file, root), 'utf8')));
  assert.ok(checks.includes('tests/browser-hangout.mjs'));
  assert.deepEqual(checks.filter((file) => !commands.includes(file)), [], 'a check that ci.yml never runs');
});

test('every job has a limit of time, and the shares of the browser check are all run', () => {
  for (const [name, text] of workflows) for (const [, job, body] of text.matchAll(/^  ([\w-]+):\n((?:    .*\n|\n|  #.*\n)+)/gm)) {
    if (/^    runs-on:/m.test(body)) assert.match(body, /^    timeout-minutes: \d+/m, `${name}: ${job}`);
  }
  const ci = workflows.find(([file]) => file === 'ci.yml')[1];
  const shares = ci.match(/share: \[([\d, ]+)\]/)[1].split(', ').map(Number), [, of] = ci.match(/SHARE: \$\{\{ matrix\.share \}\}\/(\d)/);
  assert.deepEqual(shares, Array.from({ length: Number(of) }, (_, i) => i + 1));
});

test('every command in a workflow exists', () => {
  for (const [name, text] of workflows) {
    for (const [, script] of text.matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts[script], `${name}: npm run ${script}`);
    for (const [, file] of text.matchAll(/\bnode ([\w./-]+\.mjs)/g)) assert.ok(existsSync(fileURLToPath(new URL(file, root))), `${name}: ${file}`);
  }
});
