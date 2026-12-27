// "I got ..." as a picture to send. The page it stands on, with the dial, is in share-picture.js.
// No photo and no video still: the letters are enough, and they are free.
import { bare } from '../pop/src/type.js';
import { COLORS, LOW, PAD, drawDial, hand, newPage, toPng, write, writeName } from './share-picture.js';

const LABELS = { kpop: 'K-pop', pop: 'Pop & Latin', anime: 'Anime', bollywood: 'Bollywood' };

/** name: the artist or the title, as large as it can be. song, by: under it, above the dial. address: only for the tests. -> a PNG */
export async function drawCard({ side, name, song, by = '', address }) {
  const ctx = await newPage();
  drawDial(ctx, { word: LABELS[side], address, side });
  const top = write(ctx, 'I got', PAD, { size: 38, color: COLORS.mid }) + 4;
  // From below: who sings it, the song, and all the room that is left is for the name.
  const singer = by ? 64 : 0;
  if (by) write(ctx, by, LOW - 8, { size: 44, least: 26, color: COLORS.mid, up: true });
  const high = write(ctx, bare(song), LOW - 8 - singer, { size: 84, least: 56, weight: 600, most: 2, tight: 0.035, up: true });
  writeName(ctx, bare(name), top, { low: high - 32, top: 400 });
  return toPng(ctx);
}

/** What a spin came to. name: the artist or the title. song: its name. by: the singer, when that is not the name. */
export async function shareResult({ side, name, song, by }) {
  return hand(await drawCard({ side, name, song, by }), `bias-roulette-${side}.png`, `I got ${bare(name)}: ${bare(song)}`);
}
