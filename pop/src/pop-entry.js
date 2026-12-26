import { start } from './app.js';
import { DECKS } from './deck.js';
import * as G from './game.js';

start({
  side: 'pop', label: 'Pop & Latin', noun: 'artist', storage: 'encore',
  chartMethod: 'Ranked by the average of Spotify streams and official video views.',
  source: { name: 'kworb.net', href: 'https://kworb.net/' },
  pool: DECKS.pop.pool,
  statStrip: (s) => [
    { label: 'Spotify streams', value: s.s > 0 ? G.fmt(s.s) : '' },
    { label: 'Video views', value: s.v > 0 ? G.fmt(s.v) : '' },
  ],
});
