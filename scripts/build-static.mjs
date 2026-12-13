// Copy just the browser runtime and the published data. Run from any directory.
import { cp, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] || join(root, '.cache/site'));
const files = [
  'index.html', 'landing.css', 'landing.js', 'favicon.svg', 'og.png', 'landing-art',
  'data/landing.json', 'data/sets.json', 'pop/styles.css', 'pop/src',
  'src/outfit.woff2', 'src/outfit-LICENSE.txt', 'src/identity.css',
  ...['ambience', 'auto-advance', 'display-scale', 'fx', 'game', 'landing-redirect', 'passport', 'pull-machine',
    'share-card', 'sound', 'strikes', 'toast', 'validation', 'version', 'youtube-api']
    .map(name => 'src/' + name + '.js'),
];
for (const side of ['anime', 'bollywood', 'kpop', 'pop']) {
  files.push(side + '/index.html', side + '/data/data.json', side + '/data/portraits.json');
  if (side !== 'pop') files.push(side + '/entry.js');
}
await mkdir(output, { recursive: true });
for (const file of files) await cp(join(root, file), join(output, file), { recursive: true });
console.log('Built Bias Roulette in', output);
