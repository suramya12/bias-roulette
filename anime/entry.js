import { start } from '../pop/src/app.js';
import { DECKS } from '../pop/src/deck.js';
import * as G from '../pop/src/game.js';
import { videoThumbnail } from '../src/validation.js';

const USE = { OP: 'OP', ED: 'ED', IN: 'Insert', MV: 'MV' };
const useOf = (s) => USE[s.use] ?? s.use;

start({
  side: 'anime', label: 'Anime', noun: DECKS.anime.noun, storage: 'anime', photos: false,
  chartMethod: 'Ranked by official video views.',
  pool: DECKS.anime.pool,
  songModel: (s) => ({
    kind: 'song', id: s.id, title: s.t, by: s.by, detail: [s.show, useOf(s)].filter(Boolean).join(' \u00B7 '), img: videoThumbnail(s.id), yt: true,
  }),
  // Shows have no photo: where a picture is a must, it is the still of the show's most-viewed song.
  artistModel: (a, portrait, songs) => {
    const best = [...songs].sort((x, y) => (y.v || 0) - (x.v || 0))[0];
    return { kind: 'artist', id: a.name, title: a.name, by: /animated music video/i.test(a.name) ? 'Animated MV' : 'Anime', img: best && videoThumbnail(best.id), yt: true };
  },
  score: (s) => s.v,
  chartScore: (s) => (s.v > 0 ? G.fmt(s.v) + ' views' : ''),
  statStrip: (s) => [
    { label: 'MV views', value: s.v > 0 ? G.fmt(s.v) : '' },
    { label: 'Year', value: s.year ? String(s.year) : '' },
  ],
});
