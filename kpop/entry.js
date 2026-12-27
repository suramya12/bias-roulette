import { start } from '../pop/src/app.js';
import { DECKS } from '../pop/src/deck.js';
import * as G from '../pop/src/game.js';
import { renew } from '../pop/src/saved-cards.js';
import { videoThumbnail } from '../src/validation.js';
import { SONG_IDS } from './earlier.js';

renew('kpop.collection.v1', SONG_IDS);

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
  side: 'kpop', label: 'K-pop', noun: 'idol', storage: 'kpop', deck: 'idols',
  deckNote: 'Spin for an idol, then for one of their songs.',
  chartMethod: 'Ranked by the average of Spotify streams and official video views. Versions of a song share one place. Songs led by an artist outside K-pop are not counted.',
  source: { name: 'kworb.net', href: 'https://kworb.net/' },
  pool: DECKS.kpop.pool,
  prepare: (data) => migrateCollection(data, 'kpop.collection.v1'),
  artistModel: (a, portrait, songs) => ({
    kind: 'artist', id: a.name, tier: G.artistRarity(a.power), title: a.name,
    by: a.group || 'Soloist', gem: '\u26A1' + a.power,
    img: portrait?.img || (songs?.[0] ? videoThumbnail(songs[0].id) : undefined), yt: portrait ? !!portrait.mv : !!songs?.[0],
    stats: [{ v: a.nBand, label: 'Group songs', n: true }, { v: a.nSolo, label: 'Solo songs', n: true }],
    chips: G.artistKeywords(a, songs), flavour: G.artistFlavour(a), portrait,
  }),
  statStrip: (s) => [
    { label: 'Spotify streams', value: s.s > 0 ? G.fmt(s.s) : '' },
    { label: 'MV views', value: s.v > 0 ? G.fmt(s.v) : '' },
    { label: 'Score', value: G.score(s) > 0 ? G.fmt(G.score(s)) : '' },
  ],
});
