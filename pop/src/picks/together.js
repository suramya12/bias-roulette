// Decide together, before the spin: the phone goes round, and each person picks a song or an artist. What the picks are
// worth on the dial is in votes.js; the spin itself is the one of Spin (../roulette.js).
import { button, el, songModel } from '../cards.js';
import { bare } from '../type.js';
import { createSearch } from './search.js';
import { LEAST, MOST, given, personOf } from './votes.js';

let sheet = null;
/**
 * picks: a place for each person, as onChange gave them. onChange(picks): after every pick, so that closing the sheet loses
 * nothing. onClose(): the sheet is gone. onDone(): to the dial. onLeave(): back to the wheel, or null when there is nothing to leave.
 */
export function openTogether(context, options) { (sheet ??= build(context))(options); }

const LOADING = 'Getting the songs', LOST = 'The songs did not load. Check the connection.', SLOW = 300;
const any = (list) => list[Math.floor(Math.random() * list.length)];

function build({ config, wheel, allSongs, songsOf }) {
  const { noun } = config, a = /^[aeiou]/.test(noun) ? 'an' : 'a', its = noun === 'title' ? 'A song from it' : 'One of their songs';
  const node = el('dialog', 'sheet together-sheet'), title = el('h2');
  title.id = 'togetherTitle';
  title.tabIndex = -1;
  node.setAttribute('aria-labelledby', title.id);
  const lead = el('p', 'together-lead', `Each of you picks a song or ${a} ${noun}, then the dial decides.`);
  const field = Object.assign(el('input', 'pick-search'), { type: 'search', placeholder: `Song or ${noun}`, autocomplete: 'off', spellcheck: false, enterKeyHint: 'search' });
  field.setAttribute('aria-label', `Search a song or ${a} ${noun}`);
  const surprise = button('text-btn', 'Surprise me', async () => {
    const mine = ++turn, here = () => mine === turn && node.open;
    const slow = setTimeout(() => { if (here()) note(LOADING); }, SLOW);
    try {
      const songs = await songsOf(any(wheel.pool().length ? wheel.pool() : wheel.all));
      if (here()) pick(ofSong(any(songs)));
    } catch { if (here()) note(LOST, () => surprise.click(), surprise); } finally { clearTimeout(slow); }
  });
  const found = el('ul', 'rows pick-found'), none = el('p', 'pick-none'), picked = el('ol', 'rows picked');
  none.setAttribute('role', 'status');
  const done = button('text-btn together-done', '', () => { node.close(); options.onDone(); });
  const leave = button('text-btn', 'Back to the wheel', () => { node.close(); options.onLeave(); });
  const choose = el('div', 'together-choose', field, surprise), foot = el('p', 'pairs together-foot', done, leave);
  node.append(el('div', 'sheet-head', title, button('text-btn', 'Close', () => node.close())), lead, choose, none, found, picked, foot);
  node.addEventListener('click', ({ target }) => { if (target === node) node.close(); });
  node.addEventListener('close', () => options.onClose());
  document.body.append(node);

  // picks: one place for each person. A pick that was taken back leaves its place empty, and it is that person's turn again.
  let picks = [], options = null, turn = 0;
  // Artists are found at once, songs when they are here. lost: they did not come
  let find = createSearch({ artists: wheel.all, songs: [] }), whole = false, lost = false, asking = false;
  function getSongs() {
    if (whole || asking) return;
    asking = true;
    lost = false;
    allSongs().then((songs) => { find = createSearch({ artists: wheel.all, songs }); whole = true; }, () => { lost = true; }).then(() => { asking = false; if (node.open && field.value.trim()) search(); });
  }
  const nextUp = () => { const empty = picks.findIndex((one) => one.id === undefined); return empty < 0 ? picks.length : empty; };
  const ofSong = (song) => ({ kind: 'song', id: song.id, title: bare(song.t), by: (config.songModel ?? songModel)(song, {}).by });
  const ofArtist = (artist) => ({ kind: 'artist', id: artist.name, title: bare(artist.name), by: its });
  /** A line under the search. again: with a way to try once more. */
  function note(words, again = null, focus = field) {
    none.hidden = !words;
    none.textContent = words;
    if (again) none.append(' ', button('text-btn', 'Try again', () => { focus.focus({ preventScroll: true }); again(); }));
  }

  function draw() {
    const at = nextUp(), count = given(picks).length, who = personOf(picks[at] ?? {}, at).replace(/^Person/, 'person');
    title.textContent = at >= MOST ? `All ${MOST} have picked` : !count && !picks.length ? 'Decide together' : at < picks.length ? `${who[0].toUpperCase()}${who.slice(1)} picks again` : `Pass the phone to ${who}`;
    lead.hidden = picks.length > 0;
    choose.hidden = at >= MOST;
    done.hidden = count < LEAST;
    done.textContent = `Everybody has picked`;
    leave.hidden = !options.onLeave;
    foot.hidden = done.hidden && leave.hidden;
    picked.replaceChildren(...picks.map((one, i) => {
      const name = Object.assign(el('input', 'pick-name'), { type: 'text', value: one.name ?? '', placeholder: `Person ${i + 1}`, maxLength: 24, autocomplete: 'off', spellcheck: false });
      name.setAttribute('aria-label', `Name of person ${i + 1}, if you like`);
      name.addEventListener('input', () => { one.name = name.value; tell(); });
      const back = one.id === undefined ? null : button('text-btn', 'Take back', () => { picks[i] = { name: one.name }; if (i === picks.length - 1 && !one.name) picks.pop(); turn++; tell(); draw(); toField(); });
      back?.setAttribute('aria-label', `Take back ${one.title}`);
      return el('li', '', el('div', 'row', name, el('span', 'row-text', el('b', '', one.title ?? 'Picks again'), one.by ? el('span', '', one.by) : null), back));
    }));
    picked.hidden = !picks.length;
    search();
  }
  const tell = () => options.onChange(picks);
  /** On a phone the keyboard would cover what the next person has to read first. */
  function toField() { (document.documentElement.classList.contains('side') && !choose.hidden ? field : title).focus({ preventScroll: true }); }

  function pick(what) {
    const at = nextUp();
    if (at >= MOST) return;
    picks[at] = { ...what, ...(picks[at]?.name ? { name: picks[at].name } : {}) };
    turn++;
    field.value = '';
    tell();
    draw();
    node.scrollTop = 0;
    toField();
  }

  let results = [];
  function search() {
    const query = field.value.trim(), { artists, songs, more } = find(query, 30);
    results = [...artists.map(ofArtist), ...songs.map(ofSong)];
    found.hidden = !results.length;
    picked.hidden = !!query || !picks.length;
    foot.classList.toggle('sr-only', !!query);
    found.replaceChildren(...results.map((one) => { const row = button('row', '', () => pick(one)); row.append(el('span', 'row-text', el('b', '', one.title), el('span', '', one.by))); return el('li', '', row); }));
    const words = !query ? '' : !whole ? (lost ? LOST : LOADING) : !results.length ? `Nothing here is called “${query}”.` : more ? `And ${more} more. Type more of the name.` : '';
    note(words, query && lost ? () => { getSongs(); search(); } : null);
    if (words && results.length) found.after(none); else found.before(none);
  }
  let timer = 0;
  field.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 120); });
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && field.value.trim()) { event.preventDefault(); clearTimeout(timer); search(); if (results.length && (whole || lost)) pick(results[0]); }
    if (event.key === 'Escape' && field.value) { event.preventDefault(); field.value = ''; search(); }
  });

  return (next) => {
    options = next;
    picks = next.picks.map((one) => ({ ...one }));
    field.value = '';
    draw();
    node.showModal();
    node.scrollTop = 0;
    toField();
    getSongs();
  };
}
