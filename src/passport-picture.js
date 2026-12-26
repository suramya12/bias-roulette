// The Passport as a picture: the dials of all four sides, one tick for each artist, the ones you have won long and in
// colour. Drawn when it is asked for. Only a side with a card needs its list of names, to know where the ticks stand.
import { DECKS } from '../pop/src/deck.js';
import { drawWhole } from '../pop/src/dial.js';
import { FAMILY, byLetter } from '../pop/src/type.js';
import { ACCENTS, COLORS, PAD, W, hand, newPage, toPng } from './share-picture.js';

const SIDES = [['kpop', 'K-pop', 'kpop'], ['pop', 'Pop & Latin', 'encore'], ['anime', 'Anime', 'anime'], ['bollywood', 'Bollywood', 'bolly']]
  .map(([id, label, storage]) => ({ id, label, storage, color: ACCENTS[id] }));

async function load(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response;
}
const json = async (path) => (await load(path)).json();
/** Who is on the dial of a side. Its page says where the first part of its catalogue is (pop/src/load.js); a plain copy has one file. */
async function artistsOf({ id }) {
  const page = new DOMParser().parseFromString(await (await load(`../${id}/`)).text(), 'text/html');
  const start = page.querySelector('#catalogue')?.getAttribute('href');
  if (start) return (await json(`../${id}/${start}`)).artists;
  return DECKS[id].pool((await json(`../${id}/data/data.json`)).artists.filter((a) => a.songs.length));
}
const saved = (storage) => {
  let cards = null;
  try { cards = JSON.parse(localStorage.getItem(`${storage}.collection.v1`)); } catch { /* a damaged value is no card */ }
  const list = (key) => new Set(Array.isArray(cards?.[key]) ? cards[key] : []);
  return { artists: list('a'), songs: list('s').size };
};

/** -> for each side { label, color, noun, count, won: [true for each artist that is won, in the order of the dial], owned, songs } */
export async function dials() {
  const counts = await json('../data/landing.json');
  return Promise.all(SIDES.map(async (side) => {
    const { artists: mine, songs } = saved(side.storage), { noun } = DECKS[side.id];
    if (!mine.size) return { ...side, noun, count: parseInt(counts[side.id].stats[0].replace(/\D/g, ''), 10), won: [], owned: 0, songs };
    const won = byLetter(await artistsOf(side), (a) => a.name).map((a) => mine.has(a.name));
    return { ...side, noun, count: won.length, won, owned: won.filter(Boolean).length, songs };
  }));
}

export async function drawPassport() {
  const [sides, ctx] = await Promise.all([dials(), newPage()]);
  const write = (text, x, y, size, weight, color, align = 'left', spacing = -0.02) => {
    Object.assign(ctx, { fillStyle: color, font: `${weight} ${size}px ${FAMILY}`, textAlign: align, textBaseline: 'alphabetic', letterSpacing: `${size * spacing}px` });
    ctx.fillText(text, x, y);
  };
  const cards = sides.reduce((sum, side) => sum + side.owned + side.songs, 0);
  write('Bias Roulette', PAD, 112, 56, 600, COLORS.ink);
  write(`${cards.toLocaleString('en')} ${cards === 1 ? 'card' : 'cards'} won`, W - PAD, 112, 38, 500, COLORS.mid, 'right');
  sides.forEach((side, i) => {
    const R = 224, x = i % 2 ? W - PAD - R : PAD + R, y = 200 + R + Math.floor(i / 2) * 576;
    drawWhole(ctx, { x, y, R, colors: { face: COLORS.face, ink: COLORS.ink, accent: side.color }, count: side.count, won: (at) => side.won[at] });
    write(side.owned.toLocaleString('en'), x, y + 26, 104, 600, COLORS.ink, 'center', -0.04);
    write(`of ${side.count.toLocaleString('en')} ${side.noun}s`, x, y + 74, 30, 500, COLORS.mid, 'center');
    write(side.label, x, y + R + 56, 36, 600, COLORS.ink, 'center');
  });
  return toPng(ctx);
}

/** Share it where the device can, else save it as a file. */
export const savePassport = async () => hand(await drawPassport(), 'bias-roulette-passport.png');
