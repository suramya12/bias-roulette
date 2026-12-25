// Copy just the browser runtime and the published data. Run from any directory.
import { cp, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] || join(root, '.cache/site'));
// site-files.json is the one list of what gets published. The local companion reads it too.
const files = JSON.parse(await readFile(join(root, 'site-files.json'), 'utf8'));
await mkdir(output, { recursive: true });
for (const file of files) await cp(join(root, file), join(output, file), { recursive: true });
console.log('Built Bias Roulette in', output);
