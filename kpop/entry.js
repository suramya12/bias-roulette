import { start } from '../pop/src/app.js';
import { DECKS } from '../pop/src/deck.js';
import * as G from '../pop/src/game.js';
import { videoThumbnail } from '../src/validation.js';

// The old K-pop page kept its cards under one shared key: { idol: { name: n }, song: { 'artist | title': n } }.
// Carry those over once, for the idols and songs that still exist.
function migrateCollection(data, key) {
  try {
    if (localStorage.getItem(key)) return;
    const old = JSON.parse(localStorage.getItem('bias-roulette.collection'));
    if (!old || typeof old !== 'object') return;
    const names = new Set(data.artists.map((a) => a.name));
    const bySong = new Map(data.songs.map((s) => [`${s.by} | ${s.t}`, s.id]));
    const a = Object.keys(old.idol ?? {}).filter((name) => old.idol[name] > 0 && names.has(name));
    const s = Object.keys(old.song ?? {}).filter((k) => old.song[k] > 0 && bySong.has(k)).map((k) => bySong.get(k));
    if (a.length || s.length) localStorage.setItem(key, JSON.stringify({ a, s }));
  } catch {}
}

start({
  side: 'kpop', label: 'K-pop', noun: 'idol', storage: 'kpop',
  chartMethod: 'Score = (Spotify streams + official music video views) / 2.',
  source: { name: 'kworb.net', href: 'https://kworb.net/' },
  pool: DECKS.kpop.pool,
  prepare: (data) => migrateCollection(data, 'kpop.collection.v1'),
  artistModel: (a, portrait, songs) => ({
    kind: 'artist', id: a.name, title: a.name, by: a.group || 'Soloist', portrait,
    img: portrait?.img || (songs?.[0] ? videoThumbnail(songs[0].id) : undefined), yt: portrait ? !!portrait.mv : !!songs?.[0],
  }),
  statStrip: (s) => [
    { label: 'Spotify streams', value: s.s > 0 ? G.fmt(s.s) : '' },
    { label: 'MV views', value: s.v > 0 ? G.fmt(s.v) : '' },
    { label: 'Score', value: G.score(s) > 0 ? G.fmt(G.score(s)) : '' },
  ],
});
