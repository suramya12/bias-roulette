// What cards of earlier releases stand for today. Nobody loses a card because a song got another video.
// tests/earlier.test.mjs holds every song id of every release so far against the data.

/** Song ids of releases 1.1.0 and 1.1.1 that showed the wrong video or another version -> the video of that song now. */
export const SONG_IDS = {
  '3NNLYiw0YxM': '3AoruwUKQ3I', // D.O. | Popcorn
  '6YfWrMpR7c0': '_znHIJ8rY24', // WHEE IN | In The Mood
  'Cf3daiQ4lBU': 'M9G4guYg-i8', // TXT | Angel Bite
  'MONePHBPUBo': 'pHtDaScwNjU', // KARA | Mister
  'SpSMoBp8awM': 'JESHGc9PXNg', // D.O. | Sing Along!
  'YUKKmvRB3WA': 'dNCWe_6HAM8', // LISA | MONEY
  'kiRYllgp8dI': 'ZYBY490Undc', // JOY | Je T'aime
  'r7qovpFAGrQ': 'LwJ2FsAljLc', // g.o.d | Road
  'tngDB-qo2A0': 'dE_Ro8Sac2M', // ENHYPEN | I Want You
};

/** The first K-pop page saved a song as "artist | title". The names that have changed since -> the video of that song. */
export const SONG_KEYS = {
  '(G)I-DLE | Nxde': 'fCO7f0SmrDc',
  '(G)I-DLE | Queencard': '7HDeem-JaSY',
  '(G)I-DLE | TOMBOY': 'Jh4QFaPmdss',
  'BIGBANG | FANTASTIC BABY': 'AAbokV76tkU',
  'BLACKPINK | Playing with Fire': '9pdj4iJD08s',
  'BLACKPINK | Whistle': 'dISNgvVpWlo',
  'BTS | DOPE': 'BVwAVbKYYeM',
  'BTS | Save ME': 'GZjt_sA2eso',
  'Jimin BTS | Like Crazy': 'nOI67IDlNMQ',
  'Jimin BTS | Who': 'Av9DvtlJ9_M',
  "Jin BTS | Don't Say You Love Me": 'o7BcyAd6rqg',
  'Jin | The Astronaut': 'c6ASQOwKkhk',
  'ROSÉ & Bruno Mars | APT.': 'ekr2nIex040',
  'TWICE | YES or YES': 'mAKsZ26SabQ',
  'TXT | Sugar Rush Ride': 'P9tKTxbgdkk',
  'V BTS | FRI(END)S': '62peQdQv4uo',
  'V BTS | Love Me Again': 'HYzyRHAHJl8',
  'V BTS | Slow Dancing': 'eI0iTRS0Ha8',
  'V | Winter Ahead': 'HAWYOuMGkK0',
};

/** "artist | title" -> song id, for the names of today and the earlier ones. */
export function idsByKey(songs) {
  const now = new Set(songs.map((s) => s.id));
  return new Map([...Object.entries(SONG_KEYS).filter(([, id]) => now.has(id)), ...songs.map((s) => [`${s.by} | ${s.t}`, s.id])]);
}
