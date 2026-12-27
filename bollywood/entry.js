import './new-videos.js';
import { start } from '../pop/src/app.js';
import { DECKS } from '../pop/src/deck.js';
import { videoThumbnail } from '../src/validation.js';

start({
  side: 'bollywood', label: 'Bollywood', noun: 'star', storage: 'bolly',
  chartMethod: 'Ranked by official video views.',
  pool: DECKS.bollywood.pool,
  prepare: (song) => { song.by = (song.singers || []).join(' · ') || song.by || ''; },
  songModel: (s) => ({
    kind: 'song', id: s.id, title: s.t, by: [s.film, s.year].filter(Boolean).join(' \u00B7 '), detail: s.by, img: videoThumbnail(s.id), yt: true,
  }),
  artistModel: (a, portrait, songs) => ({
    kind: 'artist', id: a.name, title: a.name, by: 'Star', portrait,
    img: portrait?.img || (songs?.[0] ? videoThumbnail(songs[0].id) : undefined), yt: portrait ? !!portrait.mv : !!songs?.[0],
  }),
});
