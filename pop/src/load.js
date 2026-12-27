// The catalogue of a side: its artists, its Top 100 and its songs. With thousands of songs a page cannot wait for all of
// them, so the published site has each side in parts (scripts/pwa/parts.mjs), and they come when they are needed:
//
//   start     Every artist with what the dial shows, the Top 100, and how many songs there are. With the page.
//   artists   One small file for each artist: their songs and their photo. When the dial begins to turn to them.
//   songs     Every song that is not in the Top 100. After the first video, or when a visitor asks for a list of songs.
//   photos    Every photo with its credit. With the songs, or when a visitor asks for a list of artists.
//
// `npm start` and any other plain copy of the repository have no such parts. There everything comes from data.json and
// portraits.json, and looks the same from outside. The build says which it is, with <link id="catalogue"> in the page.
import { shelve, shelves } from './deck.js';

// ms: how long to wait. A spin turns for three seconds and shows the artist for another one; after PART it says that nothing came.
const WHOLE = 60_000, PART = 10_000;
// Songs that are here wait no longer than this for a photo that is not.
const PHOTOS = 2000;

/** With thousands of songs each step is a piece of work of its own: a slow phone can hear a press in between. */
const pause = () => new Promise((done) => setTimeout(done, 0));

async function getJson(address, ms, options) {
  const response = await fetch(address, { ...options, signal: AbortSignal.timeout(ms) });
  if (!response.ok) throw Object.assign(new Error(`${response.status} for ${address}`), { gone: response.status === 404 });
  return response.json();
}
const within = (ms, work) => new Promise((done, fail) => {
  const timer = setTimeout(fail, ms, new Error('Nothing came'));
  work.finally(() => clearTimeout(timer)).then(done, fail);
});

/**
 * pool: who is on the dial (deck.js). prepare(song): called once for every song, before anybody sees it.
 * onWhole(): every song is here now. start: the address of the first part, or null for a plain copy.
 * It fails when the first part does not come. What fails later can be asked for again.
 */
export async function openCatalogue({ pool, prepare, onWhole, start = document.querySelector('#catalogue')?.href ?? null }) {
  const fresh = { cache: 'no-cache' }, file = (name) => (start ? new URL(name, start).href : `data/${name}`);
  const songs = new Map(); // id -> song: one object for a song, whichever part it came with
  const portraits = Object.create(null);
  const running = new Map();
  /** The same question twice is asked once. An answer that did not come is forgotten. */
  function once(key, ask) {
    if (!running.has(key)) running.set(key, ask().catch((problem) => { running.delete(key); throw problem; }));
    return running.get(key);
  }
  function take(song) {
    if (songs.has(song.id)) return songs.get(song.id);
    prepare?.(song);
    songs.set(song.id, song);
    return song;
  }

  let head, all = null, lists = new Map();
  // All of them came, whoever asked. Neither ever fails: what does not come keeps nobody from asking again.
  let gotSongs, gotPhotos, pictured = false;
  const songsHere = new Promise((done) => { gotSongs = done; }), photosHere = new Promise((done) => { gotPhotos = () => { pictured = true; done(); }; });
  // A page that the browser kept from before the last release names a part that is gone. The plain file is always there.
  if (start) head = await getJson(start, WHOLE).catch((problem) => { if (!problem.gone) throw problem; start = null; });
  if (start) { if (!Array.isArray(head?.artists) || !Array.isArray(head?.top)) throw new Error('Invalid game data'); }
  else {
    const data = await getJson(file('data.json'), WHOLE, fresh);
    if (!Array.isArray(data?.artists) || !Array.isArray(data?.songs)) throw new Error('Invalid game data');
    await pause();
    const deck = shelve(data, pool);
    await pause();
    all = Object.freeze(deck.songs.map(take));
    lists = shelves(all);
    head = { updated: data.updated, count: all.length, artists: deck.artists, top: all.filter((s) => s.o <= 100), files: { photos: 'portraits.json' } };
  }
  const { artists, files } = head;
  /** Songs as a part has them: `of` is a place in the list of artists, and a song of the Top 100 is only its id. A song without `of` is of the artist whose part it is. */
  const read = (list, artist) => list.map((one) => {
    if (typeof one === 'string') return songs.get(one);
    if (start && !songs.has(one.id)) one.of = one.of?.map((at) => artists[at]) ?? [artist];
    return take(one);
  });
  const top = Object.freeze(start ? read(head.top) : head.top);

  const photos = () => once('photos', async () => {
    if (files.photos) Object.assign(portraits, await getJson(file(files.photos), WHOLE, start ? {} : fresh));
    gotPhotos();
  });
  if (!files.photos) gotPhotos();

  /** This page is from before the last release, and its parts are gone. The plain file is always there. */
  async function fromPlain() {
    const known = new Set(top), byName = new Map(artists.map((a) => [a.name, a]));
    const now = shelve(await getJson(file('data.json'), WHOLE, fresh), pool).songs;
    for (const s of now) s.of = s.of.map((a) => byName.get(a.name)).filter(Boolean);
    return now.map(take).filter((s) => !known.has(s));
  }
  const allSongs = async () => all ?? once('songs', async () => {
    const rest = await getJson(file(files.songs), WHOLE).then(async (list) => { await pause(); return read(list); }, (problem) => { if (problem.gone) return fromPlain(); throw problem; });
    await pause();
    const every = Object.freeze([...top, ...rest]);
    lists = shelves(every);
    all = every;
    gotSongs();
    onWhole?.();
    return all;
  });

  async function songsOf(artist) {
    if (!start) await within(PHOTOS, photos()).catch(() => {});
    else if (!all || !pictured) { // with all of them here there is nothing to ask for, and nothing to wait for
      await once(artist, async () => {
        const part = getJson(file(files.artist.replaceAll('*', artists.indexOf(artist))), PART).then(({ songs: own, photo }) => {
          if (photo) portraits[artist.name] = photo;
          if (!lists.has(artist)) lists.set(artist, read(own, artist));
        });
        // Without a connection the part does not come, but the offline copy may have the whole.
        const own = part.catch(() => Promise.all([allSongs(), photos().catch(() => {})]));
        // And the whole may come first, when the first video was a moment ago. Then only the photo can still be missing.
        const whole = songsHere.then(() => within(PHOTOS, Promise.race([own, photosHere]))).catch(() => {});
        await within(PART, Promise.race([own, whole]));
      });
    }
    // With every song here and none of theirs, the page is older than the last release, in which they are gone. Asking again
    // would bring the same, and a new page does not have them on its dial.
    if (!lists.has(artist)) throw Object.assign(new Error(`No songs of ${artist.name}`), { old: !!start && !!all });
    return lists.get(artist);
  }

  return {
    artists, top, updated: head.updated, counts: Object.freeze({ artists: artists.length, songs: head.count }),
    /** { name: portrait }, filled as the parts come. photos() brings all of them. */
    portraits, photos,
    /**
     * The songs of one artist, best-known first, and never none. If they have a photo, it is in `portraits` by then.
     * It fails when they do not come. The error has `old` when only a reload helps: the site has other songs by now.
     */
    songsOf,
    /** Every song that can be won here, best-known first. */
    allSongs,
    /** One song by its id, or undefined when it is not in the deck. */
    songById: async (id) => { if (!songs.has(id)) await allSongs(); return songs.get(id); },
    /** The same without waiting: undefined also means that it is not here yet. */
    known: (id) => songs.get(id),
    /** Is this song in the deck? null: nobody can say before all of them are here. */
    has: (id) => (songs.has(id) ? true : all ? false : null),
    /** Is everything in this browser already, so that asking for it costs the visitor nothing? */
    stored: async () => !!all || !!await globalThis.caches?.match(file(files.songs)),
  };
}
