// The Collection. Three lists: the artists, the songs and the sets; and a fourth, your ranking, as soon as your choices in
// cups say enough (src/ranking.js). First comes the whole dial, small, with what is won in
// colour, then what is won as pictures, then the names that are not won yet. A name leads to Spin, with the dial on it.
//
// Each card and each set has a page and an address of its own, so that Back in the browser returns to the same place:
//   #collection=songs, =sets, =ranking    one of the lists
//   #collection=a.IU              an artist: their picture, their songs
//   #collection=s.<song id>       a song: the same page, with the video in the place of the picture
//   #collection=t.<set id>        a set: its songs, whichever side they are from
import { button, byline, el, inSight, songModel } from './cards.js';
import { videoThumbnail } from '../../src/validation.js';
import { createSmallDial } from './dial.js';
import { decoded, ownerOf } from './deck.js';
import { wheelSongs } from './game.js';
import { createNameList } from './name-list.js';
import { createPicture } from './picture.js';
import { bare, byLetter, initial, split } from './type.js';
import * as passport from '../../src/passport.js';
import { showToast } from '../../src/toast.js';

// Cards at a time, and how many of the first ones at once: a large collection must not block the page or the search on a slow phone.
const PAGE = 60, FIRST = 24;
const LISTS = { a: '', s: '=songs', t: '=sets', r: '=ranking' };
const LABELS = { kpop: 'K-pop', pop: 'Pop & Latin', anime: 'Anime', bollywood: 'Bollywood' };

/** Accent-free, case-free text for searching. */
const fold = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
// toLocaleString takes 80 ms on a slow phone the first time.
const count = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

const markup = () => `
  <div class="col-list">
    <div class="col-dial"><div class="col-face"><p><b id="colCount"></b> <span id="colOf"></span></p></div><button class="text-btn" id="colPicture" type="button" hidden>Save as a picture</button></div>
    <div class="col-tools">
      <div class="range" role="group" aria-label="Show"><button class="choice-btn" type="button" data-show="a" aria-pressed="true"></button><button class="choice-btn" type="button" data-show="s" aria-pressed="false">Songs</button><button class="choice-btn" type="button" data-show="t" aria-pressed="false">Sets</button><button class="choice-btn" type="button" data-show="r" aria-pressed="false" hidden>Ranking</button></div>
      <input type="search" id="colSearch" placeholder="Search" aria-label="Search the collection" autocomplete="off" spellcheck="false">
    </div>
    <p class="hint" id="colNote" role="status" hidden></p>
    <ul class="won-cards" id="colWon"></ul>
    <ol class="rows" id="colRanking" hidden></ol>
    <button class="text-btn" id="colMore" type="button" hidden>Show more</button>
    <h2 id="colMissingTitle">Not won yet</h2>
    <div id="colMissing"></div>
    <ul class="rows sets" id="colSets" hidden></ul>
  </div>
  <div class="col-item" id="colItem" hidden>
    <button class="text-btn" id="colBack" type="button">Back to the collection</button>
    <div class="col-show"><div class="col-face" id="colSet"><p><b></b> <span></span></p></div><div id="colSlot" class="player-slot"><div class="player" id="colPlayer"></div></div></div>
    <div class="watch-text">
      <h2></h2><p class="by"></p>
      <ol class="rows" id="colSongs"></ol>
      <h3 id="colRestTitle">Not won yet</h3>
      <div id="colRest"></div>
    </div>
  </div>`;

let mode;
export const collectionMode = {
  id: 'collection', label: 'Collection', level: 'away', markup,
  mount(section, context) { mode = createCollection(section, context); },
  stop() { mode.stop(); },
  resume(payload) { mode.resume(payload && decoded(payload)); },
  refresh() { mode.refresh(); },
};

function createCollection(section, { side, config, deck, songsById, portraits, artistCard, songCard, createPlayer, cards, allSongs, desk: deskOf }) {
  const $ = (s) => section.querySelector(s), desk = deskOf(section);
  const { noun } = config, artists = byLetter(deck.artists, (a) => a.name), search = $('#colSearch'), more = $('#colMore'), grid = $('#colWon');
  const modelOf = (song) => (config.songModel ?? songModel)(song, {}), songsOf = (artist) => wheelSongs(artist, songsById, Infinity);
  const player = createPlayer($('#colPlayer')), dial = createSmallDial(), setDial = createSmallDial(), picture = createPicture();
  $('.col-face').prepend(dial.node);
  $('#colSet').prepend(setDial.node);
  $('.col-show').prepend(picture.node);
  const plural = `${noun[0].toUpperCase()}${noun.slice(1)}s`;
  $('[data-show=a]').textContent = plural;
  /** To Spin, with the dial on this name. In the address, so that Back comes here again. */
  const toSpin = (what) => { location.hash = `roulette=${encodeURIComponent(what)}`; };
  /** To the Top 100, with the dial and the list on this song. */
  const toChart = (song) => { location.hash = `top100=${encodeURIComponent(`s.${song.id}`)}`; };
  /** A name that is not won yet. away: a song of another side is won there. A song of nobody on the dial comes from the Top 100. */
  const spinFor = ({ artist, song, away }) => {
    const owner = song && ownerOf(song, artists);
    if (away) location.assign(away); else if (song && owner && owner === (artist ?? owner)) toSpin(`s.${song.id}`); else if (artist) toSpin(`a.${artist.name}`); else toChart(song);
  };
  const missing = createNameList($('#colMissing'), section, spinFor), rest = createNameList($('#colRest'), section, spinFor);

  // Which list: a, s, t or r.
  let show = 'a';
  // The address of the page on show: 'a.IU'.
  let opened = null;
  // The visitor went to another mode with this page open.
  let left = false;
  // What the list shows: nothing is drawn again without a reason.
  let drawn = null;
  let sets = [], later = 0;
  passport.loadSets().then((all) => { sets = all.filter((set) => set.side === side || set.side === 'bridge'); if (show === 't') { drawn = null; refresh(); } });

  // ---------- your ranking ----------
  // -> { choices, once, rows: [{ place, song }] }, or null. It is worked out again when a cup moved on.
  let ranking = null, cupsThen = null;
  async function readRanking() {
    let text = null;
    try { text = localStorage.getItem(`${config.storage}.cup`); } catch { /* storage is blocked: no choices */ }
    if (text === cupsThen) return;
    cupsThen = text;
    let next = null;
    if (text) {
      const [{ rank }, { readCups }, { codeOf }, songs] = await Promise.all([import('../../src/ranking.js'), import('./cup/store.js'), import('./cup/link.js'), allSongs()]);
      const byCode = new Map(songs.map((song) => [codeOf(song.id), song])), found = rank(readCups(text), (code) => byCode.has(code));
      if (text !== cupsThen) return; // asked again in the meantime
      if (found.rows.length) next = { ...found, rows: found.rows.map((row) => ({ ...row, song: byCode.get(row.code) })) };
    }
    if (!next && !ranking) return;
    ranking = next;
    $('[data-show=r]').hidden = !ranking;
    if (!ranking && show === 'r') { show = 'a'; address(); }
    if (show === 'r') drawn = null;
    if (opened === null) render();
  }
  /** What the list is made of, in one sentence, and what its numbers do not say. */
  function sayRanking(say) {
    const { choices, once, rows } = ranking, shared = rows.some(({ place }, i) => i && place === rows[i - 1].place);
    say([`Made from your ${choices} choices in cups: a win counts more against a song that often wins.`, shared ? 'The same number means too close to call.' : '',
      once ? `${count(once)} ${once === 1 ? 'song' : 'songs'} asked about only once ${once === 1 ? 'is' : 'are'} left out.` : ''].filter(Boolean).join(' '));
  }
  function rankRow({ place, song }) {
    const node = button('row', '', () => go(`s.${song.id}`, node)), img = Object.assign(el('img'), { alt: '', width: 96, height: 54, loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer', src: videoThumbnail(song.id, 'mqdefault') });
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
    node.append(el('span', 'row-rank', String(place)), img, el('span', 'row-text', el('b', '', bare(song.t)), el('span', '', modelOf(song).by)));
    node.dataset.open = song.id;
    return el('li', '', node);
  }

  // ---------- the lists ----------
  const haystack = new Map();
  const found = (kind, x, query) => {
    if (!haystack.has(x)) haystack.set(x, fold(kind === 'a' ? `${x.name} ${x.group ?? ''}` : [x.t, x.by, x.film, x.show].join(' ')));
    return haystack.get(x).includes(query);
  };
  function render() {
    const mine = cards(), have = { a: new Set(mine.a), s: new Set(mine.s) }, query = fold(search.value.trim());
    const none = !mine.a.length && !mine.s.length, progress = passport.setProgress(sets);
    // Nothing is won yet: the page is an invitation, and the hub leads to Spin.
    if (opened === null) hub(none ? { label: 'Spin', press: () => { location.hash = 'roulette'; } } : null);
    section.classList.toggle('empty', none && opened === null);
    const now = JSON.stringify([show, query, mine.a.length, mine.s.length, show === 't' && progress.map((set) => set.ownedCount)]);
    if (now === drawn) return;
    const isRanking = show === 'r' && !query, list = isRanking ? $('#colRanking') : grid;
    const same = drawn && JSON.parse(drawn), keep = same?.[0] === show && same[1] === query ? list.children.length : 0;
    drawn = now;

    if (none) desk.engrave({ count: artists.length, label: (i) => bare(artists[i].name), mark: (i) => (i && initial(artists[i].name) === initial(artists[i - 1].name) ? null : initial(artists[i].name)) });
    const ranked = new Set(show === 'r' ? ranking.rows.map(({ song }) => song.id) : []);
    const all = { a: artists, s: deck.songs, t: progress, r: deck.songs }[show], own = { a: (x) => have.a.has(x.name), s: (x) => have.s.has(x.id), t: (set) => set.complete, r: (x) => ranked.has(x.id) }[show];
    const won = all.filter(own).length;
    $('#colCount').textContent = count(won);
    $('#colOf').textContent = `of ${count(all.length)} ${show === 'a' ? `${noun}s` : show === 't' ? 'sets' : 'songs'}`;
    dial.draw({ count: Math.max(1, all.length), won: (i) => !!all[i] && own(all[i]) });
    $('#colPicture').hidden = none && !passport.summary().totalOwned; // it shows all four sides
    for (const node of section.querySelectorAll('[data-show]')) node.setAttribute('aria-pressed', String(!query && node.dataset.show === show));

    // A search goes through artists and songs alike, won or not.
    const lists = query ? { a: artists.filter((x) => found('a', x, query)), s: deck.songs.filter((x) => found('s', x, query)) }
      : { a: show === 'a' ? artists : [], s: show === 's' ? deck.songs : [] };
    const cardsOf = [...lists.a.filter((x) => have.a.has(x.name)).map((artist) => ({ artist })), ...lists.s.filter((x) => have.s.has(x.id)).map((song) => ({ song }))];
    const names = [
      ...lists.a.filter((x) => !have.a.has(x.name)).map((artist) => ({ artist, text: bare(artist.name), under: query ? plural : initial(artist.name) })),
      ...lists.s.filter((x) => !have.s.has(x.id)).map((song) => ({ song, text: bare(song.t), by: modelOf(song).by, under: query ? 'Songs' : null })),
    ];
    const isSets = show === 't' && !query, note = $('#colNote');
    note.hidden = true;
    note.classList.toggle('about', isRanking);
    const say = (text) => { note.hidden = false; note.textContent = text; };
    if (isRanking) sayRanking(say);
    else if (query && !cardsOf.length && !names.length) say(`Nothing here is called “${search.value.trim()}”.`);
    else if (!query && none) say(show === 't' ? 'Win every song of a set to finish it.' : `Each ${noun} and song that Spin lands on is kept here.`);
    else if (!query && !cardsOf.length && !isSets) say(`No ${show === 'a' ? noun : 'song'} won yet.`);

    let cursor = 0;
    const inList = isRanking ? ranking.rows : cardsOf, nodeOf = isRanking ? rankRow : openable;
    const page = (size) => { list.append(...inList.slice(cursor, cursor += size).map(nodeOf)); more.hidden = cursor < PAGE || cursor >= inList.length; };
    clearTimeout(later);
    for (const one of [grid, $('#colRanking')]) { one.replaceChildren(); one.hidden = one !== list || !inList.length; }
    more.onclick = () => { const next = cursor; page(PAGE); list.children[next]?.firstElementChild.focus(); };
    if (keep) page(Math.max(PAGE, keep)); else { page(FIRST); later = setTimeout(page, 0, PAGE - FIRST); }
    $('#colMissingTitle').hidden = $('#colMissing').hidden = !names.length;
    missing(names);
    $('#colSets').hidden = !isSets;
    $('#colSets').replaceChildren(...(isSets ? progress.map(setRow) : []));
    if (isSets && !sets.length) say('The sets did not load. Check the connection, then open this page again.');
  }
  function openable({ artist, song }) {
    const id = artist ? `a.${artist.name}` : `s.${song.id}`, node = button('card-open', '', () => go(id, node));
    node.append(artist ? artistCard(artist) : songCard(song));
    node.dataset.open = artist ? artist.name : song.id;
    return el('li', '', node);
  }
  function ticks(set) {
    const node = el('span', 'hits', ...set.items.map((item, i) => el('i', i < set.ownedCount ? 'on' : '')));
    node.setAttribute('aria-hidden', 'true');
    return node;
  }
  function setRow(set) {
    const node = button('row', '', () => go(`t.${set.id}`, node));
    node.dataset.open = set.id;
    node.append(el('span', 'row-text', el('b', '', set.name), set.blurb ? el('span', '', set.blurb) : null), el('span', 'set-count', `${set.ownedCount} of ${set.totalCount}`), ticks(set));
    return el('li', set.complete ? 'complete' : '', node);
  }

  // ---------- the page of one artist, song or set ----------
  const wonNow = () => { const { a, s } = cards(); return a.length + s.length; };
  // How many cards there were when the page was drawn.
  let won = 0;
  // Where the list was, which button opened this page, and how high that stood.
  let scrolled = 0, height = 0, from = null;
  const heightOf = (node) => node.getBoundingClientRect().top;
  function hub(what) {
    desk.hub(what?.label ?? '', what?.press ?? null, { dark: !!what?.dark });
    const level = what ? 'list' : 'away';
    if (desk.state.level !== level) desk.level(level);
  }
  /** A step into a page. The list before it stays in the history. */
  function go(address, node) {
    from = node;
    height = heightOf(node);
    history.pushState({ list: true }, '', `#collection=${encodeURIComponent(address)}`);
    open(address);
  }
  /** again: the page is there, and something was won since. -> false when there is no such page */
  function open(address, again = false) {
    const [, kind, id] = /^([ast])\.(.*)$/s.exec(address) ?? [];
    const what = kind === 'a' ? { artist: artists.find((a) => a.name === id) } : kind === 's' ? { song: deck.songs.find((s) => s.id === id) } : { set: passport.setProgress(sets).find((set) => set.id === id) };
    if (kind === 's' && what.song) what.artist = ownerOf(what.song, artists);
    if (!what[{ a: 'artist', s: 'song', t: 'set' }[kind]]) return false;
    won = wonNow();
    if (again) { if (what.set) openSet(what.set, true); else openArtist(what, true); return true; }
    if (opened === null) scrolled = section.scrollTop;
    opened = address;
    player.stop();
    $('.col-list').hidden = true;
    $('#colItem').hidden = false;
    section.classList.remove('empty');
    if (what.set) openSet(what.set); else openArtist(what);
    section.scrollTop = 0;
    if (from) $('#colBack').focus({ preventScroll: true });
    return true;
  }
  /** What stands large: a name with what is said of it. */
  function head(title, by) {
    const [name, note] = split(title), h2 = $('#colItem h2');
    h2.replaceChildren(name, ...(note ? [' ', el('small', '', note)] : []));
    h2.classList.toggle('long', name.length > 22);
    $('#colItem .by').textContent = by;
  }
  // The hub of this page, which goes dark while a video is there.
  let hubOf = null;
  let current = null;
  const markPlaying = () => { for (const li of $('#colSongs').children) li.classList.toggle('playing', li.dataset.id === current.id); };
  function play(song) {
    current = song;
    picture.hide();
    $('#colSet').hidden = true;
    $('#colSlot').hidden = false;
    head(song.t, `${byline(modelOf(song))}. No. ${count(song.o)}`);
    markPlaying();
    if (hubOf) hub({ ...hubOf, dark: true });
    section.scrollTop = 0;
    const held = document.activeElement; // the row that was pressed may be far below now
    if ($('#colSongs').contains(held) && !inSight(held, section)) $('#colBack').focus({ preventScroll: true });
    player.play(song.id);
  }
  function rows(list) {
    $('#colSongs').hidden = !list.length;
    $('#colSongs').replaceChildren(...list.map(({ id, song, title, by, press, href }) => {
      const row = href ? Object.assign(el('a', 'row'), { href }) : button('row', '', press);
      const img = Object.assign(el('img'), { alt: '', width: 96, height: 54, loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer', src: videoThumbnail(id, 'mqdefault') });
      img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
      row.append(img, el('span', 'row-text', el('b', '', bare(title)), by ? el('span', '', by) : null));
      const li = el('li', '', row);
      if (song) li.dataset.id = song.id;
      return li;
    }));
  }
  function names(list) {
    $('#colRestTitle').hidden = $('#colRest').hidden = !list.length;
    rest(list);
  }
  function face(artist, songs) {
    $('#colSlot').hidden = true;
    $('#colSet').hidden = !!artist;
    $('#colItem').classList.toggle('of-set', !artist);
    if (artist) picture.show(artist, portraits[artist.name], songs); else picture.hide();
  }

  function openArtist({ artist, song }, again = false) {
    const all = artist ? songsOf(artist) : [song], have = new Set(cards().s), mine = all.filter((x) => have.has(x.id));
    const its = noun === 'title' ? 'its' : 'their';
    hubOf = artist ? { label: all.length === 1 ? `Spin for ${its} song` : `Spin for one of ${its === 'its' ? 'its songs' : 'theirs'}`, press: () => toSpin(`spin.${artist.name}`) }
      : { label: 'Top 100', press: () => toChart(song) }; // a song of nobody on the dial comes from there
    desk.engrave({ count: all.length, label: (i) => bare(all[i].t), won: (i) => have.has(all[i].id) }, Math.max(0, all.indexOf(song)));
    hub({ ...hubOf, dark: again && !$('#colSlot').hidden });
    rows(mine.map((one) => ({ id: one.id, song: one, title: one.t, by: one.by === artist?.name ? '' : one.by, press: () => play(one) })));
    names(all.filter((x) => !have.has(x.id)).map((one) => ({ artist, song: one, text: bare(one.t) })));
    if (again && !$('#colSlot').hidden) { markPlaying(); return; }
    if (song) { $('#colItem').classList.remove('of-set'); play(song); return; }
    face(artist, all);
    head(artist.name, mine.length ? `${mine.length} of ${all.length} ${all.length === 1 ? 'song' : 'songs'}` : `None of ${its} ${all.length === 1 ? '1 song' : `${all.length} songs`} yet`);
  }
  function openSet(set, again = false) {
    hubOf = null;
    hub(null);
    const watching = again && !$('#colSlot').hidden;
    if (!watching) face(null);
    if (!watching) head(set.name, set.blurb ?? '');
    $('#colSet b').textContent = set.ownedCount;
    $('#colSet span').textContent = `of ${set.totalCount} songs`;
    setDial.draw({ count: set.items.length, won: (i) => i < set.ownedCount });
    const mixed = set.side === 'bridge', nameOf = (item) => { const song = item.side === side ? songsById.get(item.id) : null; return { song, title: song?.t ?? item.t ?? 'A song', by: [song?.by ?? item.by, mixed ? LABELS[item.side] : ''].filter(Boolean).join(', ') }; };
    // Songs of another side are there, not here: a link leads to them.
    rows(set.items.filter((item) => item.owned).map((item) => { const one = nameOf(item); return { ...one, id: item.id, press: () => play(one.song), href: one.song ? null : `../${item.side}/#collection=s.${item.id}` }; }));
    names(set.items.filter((item) => !item.owned).map((item) => { const one = nameOf(item); return { ...one, text: bare(one.title), away: one.song ? null : `../${item.side}/#roulette=s.${item.id}` }; }));
    if (watching) markPlaying();
  }

  function close() {
    if (opened === null) return;
    const id = opened.slice(2);
    opened = null;
    player.stop();
    picture.hide();
    $('#colItem').hidden = true;
    $('.col-list').hidden = false;
    render();
    section.scrollTop = scrolled;
    const back = from?.isConnected ? from : [...section.querySelectorAll('.col-list [data-open]')].find((node) => node.dataset.open === id);
    // Cards out of sight have an estimated height, so the number alone is not the place.
    if (from && back) section.scrollTop += heightOf(back) - height;
    from = null;
    (back ?? $('[data-show][aria-pressed=true]') ?? search).focus({ preventScroll: true });
  }
  // What has the keyboard then: the browser moves it to the section, because the address names it.
  let came = null;
  /** Out of the page: the same as Back in the browser, when that leads to the list. */
  function back() {
    const listed = history.state?.list;
    close();
    came = document.activeElement;
    if (listed) history.back(); else history.replaceState(null, '', '#collection');
  }
  $('#colBack').addEventListener('click', back);
  // Escape goes back one step: from a page to the list, from a search to everything.
  section.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (opened !== null) { event.preventDefault(); back(); } else if (event.target === search && search.value) { event.preventDefault(); search.value = ''; render(); }
  });
  function choose(list) {
    show = list;
    search.value = '';
    render();
  }
  /** The address says which list is there now, not the one the visitor came for: Back leads to what they chose last. */
  const address = () => { if (opened === null) history.replaceState(history.state, '', `#collection${LISTS[show]}`); };
  for (const node of section.querySelectorAll('[data-show]')) node.addEventListener('click', () => { choose(node.dataset.show); address(); });
  let timer = 0;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 120); });
  $('#colPicture').addEventListener('click', async ({ currentTarget: node }) => {
    if (node.getAttribute('aria-disabled') === 'true') return;
    node.setAttribute('aria-disabled', 'true');
    try { await (await import('../../src/passport-picture.js')).savePassport(); } catch { showToast('The picture could not be made. Check the connection, then try again.'); } finally { node.removeAttribute('aria-disabled'); }
  });

  function refresh() {
    readRanking();
    if (opened === null) render(); else if (won !== wonNow()) open(opened, true);
  }
  return {
    refresh,
    resume(payload) {
      const back = left, was = show, worked = readRanking();
      left = false;
      if (came && document.activeElement === section) came.focus({ preventScroll: true });
      came = null;
      // From another mode the page is there as it was, with what was won meanwhile.
      if (!payload && opened !== null && back) { history.replaceState(null, '', `#collection=${encodeURIComponent(opened)}`); refresh(); return; }
      if (payload && payload === opened) { refresh(); return; }
      const list = { songs: 's', sets: 't', ranking: 'r' }[payload];
      if (payload && !list && open(payload)) return;
      if (payload && !list && payload.startsWith('t.') && !sets.length) { passport.loadSets().then(() => { if (opened === null && !section.closest('[hidden]')) open(payload); }); }
      if (list === 'r' && !ranking) {
        // The first time it takes a moment. Without enough choices there is none, and the artists are there.
        worked.then(() => { if (ranking && show === was && !search.value && !section.closest('[hidden]')) choose('r'); });
      }
      if (opened !== null) close(); else if (list && list !== show && (list !== 'r' || ranking)) choose(list); else render();
    },
    stop() { left = opened !== null; player.pause(); },
  };
}
