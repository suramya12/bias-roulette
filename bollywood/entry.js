import { start } from '../pop/src/app.js';
import { DECKS } from '../pop/src/deck.js';
import * as G from '../pop/src/game.js';
import { videoThumbnail } from '../src/validation.js';

start({
  side: 'bollywood', label: 'Bollywood', noun: 'star', storage: 'bolly',
  chartMethod: 'Ranked by official video views.',
  pool: DECKS.bollywood.pool,
  prepare: (data) => { for (const s of data.songs) s.by = (s.singers || []).join(' · '); },
  songModel: (s) => ({
    kind: 'song', id: s.id, title: s.t, by: [s.film, s.year].filter(Boolean).join(' \u00B7 '), detail: (s.singers || []).join(' \u00B7 '), img: videoThumbnail(s.id), yt: true,
  }),
  artistModel: (a, portrait, songs) => ({
    kind: 'artist', id: a.name, title: a.name, by: 'Star', portrait,
    img: portrait?.img || (songs?.[0] ? videoThumbnail(songs[0].id) : undefined), yt: portrait ? !!portrait.mv : !!songs?.[0],
  }),
  score: (s) => s.v,
  chartScore: (s) => (s.v > 0 ? G.fmt(s.v) + ' views' : ''),
  statStrip: (s) => [{ label: 'MV views', value: s.v > 0 ? G.fmt(s.v) : '' }],
});
