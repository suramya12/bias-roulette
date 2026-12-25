import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVersion, notesFor } from '../scripts/release.mjs';

const files = (version, shown = version) => ({ packageJson: JSON.stringify({ version }), versionJs: `export const VERSION = '${shown}';\n` });

test('a release needs a version tag that package.json and the site agree with', () => {
  assert.equal(checkVersion('v2.0.0', files('2.0.0')), '2.0.0');
  assert.equal(checkVersion('v2.1.0-rc.1', files('2.1.0-rc.1')), '2.1.0-rc.1');
  for (const tag of [undefined, '', '2.0.0', 'v2', 'v2.0.0; rm', 'version-2.0.0']) assert.throws(() => checkVersion(tag, files('2.0.0')), /not a version tag/);
  assert.throws(() => checkVersion('v2.0.1', files('2.0.0')), /package\.json says 2\.0\.0/);
  assert.throws(() => checkVersion('v2.0.0', files('2.0.0', '1.2.0')), /src\/version\.js says 1\.2\.0/);
});

test('release notes are the text under the version in the changelog, and nothing else', () => {
  const changelog = '# Changelog\n\n## 2.0.0 (2027-01-02)\n\n### New\n- Cups.\n\n## 1.2.0 (2026-12-14)\n\n- Older.\n\n## 1.1.1\n';
  assert.equal(notesFor(changelog, '2.0.0'), '### New\n- Cups.\n');
  assert.equal(notesFor(changelog, '1.2.0'), '- Older.\n');
  for (const version of ['2.0', '3.0.0', '1.1.1']) assert.throws(() => notesFor(changelog, version), /has no text under/);
});
