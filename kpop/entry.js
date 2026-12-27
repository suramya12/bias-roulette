import { start } from '../pop/src/app.js';
import { DECKS } from '../pop/src/deck.js';
import { renew } from '../pop/src/saved-cards.js';
import { videoThumbnail } from '../src/validation.js';

// The old K-pop page kept its cards under one shared key: { idol: { name: n }, song: { 'artist | title': n } }.
// Carry those over once, for the idols and songs that still exist.
async function carryOver({ artists, allSongs }) {
  const key = 'kpop.collection.v1';
  let old = null;
  try { old = !localStorage.getItem(key) && JSON.parse(localStorage.getItem('bias-roulette.collection')); } catch {}
  if (!old || typeof old !== 'object') return;
  const songs = await allSongs(); // without them the page does not start: the first new card would end the way back to the old ones
  try {
    const names = new Set(artists.map((a) => a.name));
    const bySong = new Map(songs.map((s) => [`${s.by} | ${s.t}`, s.id]));
    const a = Object.keys(old.idol ?? {}).filter((name) => old.idol[name] > 0 && names.has(name));
    const s = Object.keys(old.song ?? {}).filter((k) => old.song[k] > 0 && bySong.has(k)).map((k) => bySong.get(k));
    if (a.length || s.length) localStorage.setItem(key, JSON.stringify({ a, s }));
  } catch {}
}

// "Takedown" had the video with three singers of TWICE in 1.2.0 and has the one by HUNTR/X now. Whoever won it keeps it.
renew('kpop.collection.v1', { l8Dr7vzMSVE: 'Ve_a9CXjlQc' });

start({
  side: 'kpop', label: 'K-pop', noun: 'idol', storage: 'kpop',
  chartMethod: 'Ranked by the average of Spotify streams and official video views. Versions of a song share one place.',
  source: { name: 'kworb.net', href: 'https://kworb.net/' },
  pool: DECKS.kpop.pool,
  carryOver,
  artistModel: (a, portrait, songs) => ({
    kind: 'artist', id: a.name, title: a.name, by: a.group || 'Soloist', portrait,
    img: portrait?.img || (songs?.[0] ? videoThumbnail(songs[0].id) : undefined), yt: portrait ? !!portrait.mv : !!songs?.[0],
  }),
});
