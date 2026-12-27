import './new-videos.js';
import { start } from './app.js';
import { DECKS } from './deck.js';

start({
  side: 'pop', label: 'Pop & Latin', noun: 'artist', storage: 'encore',
  chartMethod: 'Ranked by the average of Spotify streams and official video views.',
  source: { name: 'kworb.net', href: 'https://kworb.net/' },
  pool: DECKS.pop.pool,
});
