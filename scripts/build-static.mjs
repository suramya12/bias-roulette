// Build the public site from the files in site-files.json. Run from any directory.
//   node scripts/build-static.mjs [output folder] [--remove-worker]
// --remove-worker is the way out if the offline copy ever misbehaves: publish that build once, and every browser
// drops its copy and its worker at the next visit.
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { buildSite } from './pwa/site.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const output = resolve(args.find((arg) => !arg.startsWith('--')) || join(root, '.cache/site'));
const unknown = args.find((arg) => arg.startsWith('--') && arg !== '--remove-worker');
if (unknown) throw new Error(`Unknown option ${unknown}`);
const { files, build } = await buildSite({ root, output, worker: !args.includes('--remove-worker') });
console.log(`Built Bias Roulette ${build}, ${files.size} files, in ${output}`);
