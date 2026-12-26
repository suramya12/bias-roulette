// The list of game modes. The header tabs, the page sections and the address (#roulette) come from it.
//
// FROZEN INTERFACE (pop/modes.test.mjs). To add a mode: write its module, import it here, and add
// one register() line at the end of this file. app.js, shell.js and the genre menu need no change.
//
//   register({ id, label, mount, stop, resume, markup?, level?, hub?, refresh? })
//     id      The address and the section: #cup, <section id="cup">. Lower-case letters and digits.
//     label   The tab, and the page title after the genre: "K-pop Cup".
//     level, hub
//             Optional. Where the dial stands (LEVELS in stage.js, 'list' without it) and what the hub says
//             while the data loads.
//     mount(section, context)
//             Build the mode in its own <section>. Called once, when the mode is opened for the first
//             time, with the game data loaded. The section is on screen and its header is drawn.
//             mount must not start sound or video.
//     resume(payload)
//             The mode is on screen: after mount, on every return to it, and when its address changes.
//             payload is what follows "=" in the address (#cup=1.s.AbC -> '1.s.AbC'), or null. The address
//             keeps it until the mode or the next tab click changes it.
//             Nothing may start by itself here, unless the payload asks for it.
//     stop()  The visitor goes to another mode or leaves the page. Stop timers, sound and motion.
//             Keep the round, the result and the video: they must be there on the next resume.
//             player.pause() does this for a video. The section is hidden already when stop() runs,
//             except when the page itself is left.
//     markup(config)
//             Optional. An HTML string for the section, drawn before the data arrives so that nothing
//             jumps. Only fixed words and ids: put data in with textContent, in mount.
//     refresh()
//             Optional. The saved cards have changed in another tab while this mode is on screen.
//
//   context (one frozen object, the same for every mode)
//     side        'kpop' | 'pop' | 'anime' | 'bollywood'
//     config      What the side's entry file passed to start(): label, noun, storage, chartMethod ...
//
//     Not every song is in memory (load.js): what is here at the start is ready, the rest comes when it is asked for.
//     Each of these promises can fail, without a connection. Then say so in a plain line, with one way to go on, and ask again.
//     deck.artists    The artists on the dial. n: how many songs they have.
//     top             The Top 100, in rank order. The songs have all their numbers.
//     counts          { artists, songs }: how many can be won here.
//     updated         The date of the data.
//     songsOf(artist) -> promise of their songs, best-known first. Their photo, if they have one, is in `portraits` then.
//                     An error with `old`: the site has other songs since this page was opened. Offer a reload, not another try.
//     allSongs()      -> promise of every song that can be won here, best-known first. For a search or a list of songs.
//     songById(id)    -> promise of one song, or of undefined when it is not in the deck (any more).
//     photos()        -> promise that all of `portraits` is here. For a list of artists.
//     portraits       { artist name: portrait }, filled in place.
//     early()         True until the first video, and for a visitor who saves data: only what is light comes from other sites.
//     A song has `of`: its artists on the dial. ownerOf() in deck.js picks the one it belongs to.
//
//     settings    { round, keep, sound, on(name, fn), set(name, value) }: what the visitor chose (settings.js).
//     round       'one' | 'quick' | 'full': settings.round when the page opened.
//     desk(section) -> the dial and the hub of this mode. stage.js describes it.
//     win(kind, id) -> true if new
//                 Put a card in the Collection and save it. kind is 'artist' (id: its name) or 'song'.
//     owns(kind, id) -> boolean
//     cards() -> { a: [artist names], s: [song ids] }: what is won and still in the deck.
//     wheel       Which artists the visitor wants on the dial (picks/wheel.js): all, pool(), mine(), has(name), mark(name, on),
//                 on, left, use({ on, left }), onChange(fn). Spin and the Cup draw from pool().
//     sound       The shared Sound: tick(), clack(), chime(), fanfare(tier), unlock(). Silent when off.
//     songCard(song), artistCard(artist) -> element
//                 Picture and name, as in the Collection.
//     share({ name, song, by }) -> what to tell the visitor
//                 The result as a picture to send (src/share-card.js), handed to the device or saved.
//     createPlayer(host, { onPlay, onEnd, onFail, onBlocked }) -> { play, cue, pause, stop, ... }
//                 The only way to show a video. player.js keeps YouTube's rules for every caller.
//                 host is an element with the class "player". Never put anything over it.
//                 When it calls onBlocked, "Tap to play" stands right after host. A mode may move it.
//
// A mode may keep its own state in the address with history.replaceState(null, '', '#id=payload').
import { rouletteMode } from './roulette.js';
import { top100Mode } from './top100.js';
import { cupMode } from './cup/mode.js';
import { collectionMode } from './collection.js';

const modes = new Map();

export function register(mode) {
  const { id, label } = mode ?? {};
  if (typeof id !== 'string' || !/^[a-z][a-z0-9]*$/.test(id)) throw new Error(`A mode needs a simple id, got ${id}`);
  if (modes.has(id)) throw new Error(`There is already a mode called ${id}`);
  if (typeof label !== 'string' || !label) throw new Error(`Mode ${id} needs a label`);
  for (const name of ['mount', 'stop', 'resume']) {
    if (typeof mode[name] !== 'function') throw new Error(`Mode ${id} needs ${name}()`);
  }
  modes.set(id, mode);
}

/** Every mode, in the order of the tabs. The first one is where a visitor starts. */
export const listModes = () => [...modes.values()];
export const getMode = (id) => modes.get(id);

// Older links that must keep working. #surprise is the landing page's "Surprise me".
const OLD_LINKS = { top: 'top100', surprise: 'top100=surprise' };

/** '#cup=1.s.AbC' -> { id: 'cup', payload: '1.s.AbC' }. Anything unknown is the first mode. */
export function parseHash(hash) {
  const text = String(hash ?? '').replace(/^#/, '');
  const [, id, payload] = (Object.hasOwn(OLD_LINKS, text) ? OLD_LINKS[text] : text).match(/^([^=]*)(?:=(.*))?$/s) ?? [];
  return modes.has(id) ? { id, payload: payload || null } : { id: listModes()[0].id, payload: null };
}

register(rouletteMode);
register(cupMode);
register(top100Mode);
register(collectionMode);
