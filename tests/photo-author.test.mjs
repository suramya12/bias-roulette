import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { photoAuthor } from '../scripts/photo-author.mjs';

// Left: what Wikimedia Commons answered for photos of this game.
const SEEN = {
  'https://www.bollywoodhungama.com/': 'Bollywood Hungama',
  'https://www.youtube.com/@_TV10': '@_TV10 on YouTube',
  '티비텐 https://www.youtube.com/@_TV10': '티비텐 @_TV10 on YouTube',
  'https://youtube.com/shorts/7RQASLKTI64?si=UPrjU-ojiCKKWvic': 'a video on YouTube',
  'https://www.youtube.com/channel/UCoHq_YXYcZGObsCqvymQpEA (EL BARBAS PRODUCTION)': 'EL BARBAS PRODUCTION on YouTube',
  'https://www.flickr.com/people/51458030@N08 digboston, Ben Stas': 'digboston, Ben Stas',
  'Justin Higuchi, Lunchbox LP, Eva Rinaldi, flickr./com/photos/amanda_munoz': 'Justin Higuchi, Lunchbox LP, Eva Rinaldi, amanda_munoz',
  'http://gamzatti55.tistory.com': 'gamzatti55.tistory.com',
  'http://tojooheon.tistory.com/': 'tojooheon.tistory.com',
  'PR WIRE Silverscreen Media Inc. (https://silverscreen.in)': 'PR WIRE Silverscreen Media Inc.',
  'Nicolas Lacoste. Daniela Girón. Luis Fonsi. 💍💋👩‍❤️‍💋‍👨🥰': 'Nicolas Lacoste. Daniela Girón. Luis Fonsi.',
  'Mariah_Carey_1990.jpg: Redhoopoe at Flickr derivative work: Truu (talk)': 'Redhoopoe at Flickr, edited by Truu',
  'ThaliaSodi.jpg: Thalia.com (copyright holder) derivative work: Truu (talk)': 'Thalia.com (copyright holder), edited by Truu',
  'File:Taeyang - MADE THE MOVIE Premiere.jpg: GOM derivative work: Alexataylor07 (talk)': 'GOM, edited by Alexataylor07',
  'Georges Biard → Derivative work: Steffen Schmitz (Carschten)': 'Georges Biard, edited by Steffen Schmitz (Carschten)',
  'Crop/edit: User:SR5 Original: dispatchsns': 'dispatchsns, edited by SR5',
  'Raph_PH (Archived link)': 'Raph_PH',
  'Unknown authorUnknown author': 'Unknown author',
  Unknown: 'Unknown author',
  '': 'Unknown author',
  'Korea.net / Korean Culture and Information Service (Jeon Han)': 'Korea.net / Korean Culture and Information Service (Jeon Han)',
  'B E R R Y _ J I S U N G': 'B E R R Y _ J I S U N G',
  'Gage Skidmore from Peoria, AZ, United States of America': 'Gage Skidmore from Peoria, AZ, United States of America',
};

test('a photo credit is a name: no address, file name, talk page or emoji', () => {
  for (const [raw, name] of Object.entries(SEEN)) assert.equal(photoAuthor(raw), name);
});

test('every photo of the game has such a credit', async () => {
  for (const side of ['kpop', 'pop', 'anime', 'bollywood']) {
    const photos = JSON.parse(await readFile(new URL(`../${side}/data/portraits.json`, import.meta.url), 'utf8'));
    for (const [name, photo] of Object.entries(photos)) assert.equal(photo.author, photoAuthor(photo.author), `${side}: ${name}`);
  }
});
