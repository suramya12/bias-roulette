// Facts about videos that were already checked elsewhere, so that a large update does not ask
// YouTube again for every one of them:
//   node scripts/resolve.mjs --checked facts.json
//   node scripts/kpop-views.mjs --checked facts.json
//
// The file maps a video id to what its watch page said:
//   { "Y8JFxS1HlDo": { "title": "...", "channel": "...", "views": 123, "ok": true } }
// `ok` is false for a video that is gone or may not play on other sites. An entry without a
// title or without `ok` is not used; that video is looked up as usual.

import { readFile } from 'node:fs/promises';
import { isVideoId } from '../src/validation.js';

export function readFacts(value) {
  const facts = new Map();
  for (const [id, fact] of Object.entries(value || {})) {
    if (!isVideoId(id) || typeof fact?.title !== 'string' || !fact.title || typeof fact.ok !== 'boolean') continue;
    facts.set(id, {
      title: fact.title,
      channel: typeof fact.channel === 'string' ? fact.channel : '',
      views: Number.isSafeInteger(fact.views) && fact.views > 0 ? fact.views : 0,
      ok: fact.ok,
    });
  }
  return facts;
}

/** The facts named by `--checked <file>` on the command line; none without the option. */
export async function checkedFacts(args) {
  const at = args.indexOf('--checked');
  if (at < 0) return new Map();
  if (!args[at + 1]) throw new Error('--checked needs a file');
  return readFacts(JSON.parse(await readFile(args[at + 1], 'utf8')));
}
