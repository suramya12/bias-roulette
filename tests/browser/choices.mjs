// Finished cups of 16 songs, as a side keeps them: what a visitor's ranking is made of.
import { codeOf } from '../../pop/src/cup/link.js';
import { choose, createCup, isDone } from '../../pop/src/cup/rules.js';
import { writeCups } from '../../pop/src/cup/store.js';

/** songs: 24 or so. The same n gives the same choices. -> the text for <side>.cup */
export const cupsOf = (songs, n) => writeCups(Array.from({ length: n }, (_, k) => {
  const list = songs.map((_, i) => songs[(i * 5 + k * 7) % songs.length]).slice(0, 16);
  let cup = createCup(list.map((song) => codeOf(song.id)));
  while (!isDone(cup)) cup = choose(cup, (cup.picks.length * 3 + k) % 2);
  return { kind: 'song', cup };
}));
