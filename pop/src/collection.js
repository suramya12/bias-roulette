// The Collection: the whole dial, small, with what you have won in colour; then those, then the names still missing.
// One card opens in place of the list, with its video or, for an artist, the songs of theirs you have.
import { button, el } from './cards.js';
import { createSmallDial } from './dial.js';
import { songRarity, wheelSongs } from './game.js';
import { bare, byLetter } from './type.js';

const PAGE = 60; // cards at a time: a large collection must not block the page or the search on a slow phone

/** Accent-free, case-free text for searching. */
const fold = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

const markup = () => `
  <div class="col-list">
    <div class="col-dial"><p><b id="colCount"></b> <span id="colOf"></span></p></div>
    <div class="col-tools">
      <div class="range" role="group" aria-label="Show"><button class="choice-btn" type="button" data-show="a" aria-pressed="true"></button><button class="choice-btn" type="button" data-show="s" aria-pressed="false">Songs</button></div>
      <input type="search" id="colSearch" placeholder="Search" aria-label="Search the collection" autocomplete="off" spellcheck="false">
    </div>
    <p class="hint" id="colNote" role="status" hidden></p>
    <ul class="won-cards" id="colWon"></ul>
    <button class="text-btn" id="colMore" type="button" hidden>Show more</button>
    <h2 id="colMissingTitle">Not yet</h2>
    <p class="missing" id="colMissing"></p>
  </div>
  <div class="watch col-item" id="colItem" hidden>
    <button class="text-btn" id="colBack" type="button">Back to the collection</button>
    <div id="colSlot" class="player-slot"><div class="player" id="colPlayer"></div></div>
    <div class="watch-text"><h2></h2><p class="by"></p></div>
    <ol class="rows" id="colSongs"></ol>
  </div>`;

let mode;
export const collectionMode = {
  id: 'collection', label: 'Collection', level: 'away', markup,
  mount(section, context) { mode = createCollection(section, context); },
  stop() { mode.stop(); },
  resume() { mode.render(); },
  refresh() { mode.render(); },
};

function createCollection(section, { config, deck, songsById, artistCard, songCard, createPlayer, cards, desk: deskOf }) {
  const $ = (s) => section.querySelector(s), desk = deskOf(section);
  const artists = byLetter(deck.artists, (a) => a.name), search = $('#colSearch'), more = $('#colMore'), grid = $('#colWon');
  const player = createPlayer($('#colPlayer')), dial = createSmallDial();
  $('.col-dial').prepend(dial.node);
  $('[data-show=a]').textContent = `${config.noun[0].toUpperCase()}${config.noun.slice(1)}s`;
  desk.level('away');
  let show = 'a', opened = null; // opened: the id of the card on show

  const idOf = (x) => (show === 'a' ? x.name : x.id), titleOf = (x) => (show === 'a' ? x.name : x.t);
  const haystack = (x) => fold(show === 'a' ? `${x.name} ${x.group ?? ''}` : [x.t, x.by, x.film, x.show].join(' '));

  function render() {
    const have = new Set(cards()[show]), all = show === 'a' ? artists : deck.songs;
    const query = fold(search.value.trim()), found = query ? all.filter((x) => haystack(x).includes(query)) : all;
    const won = found.filter((x) => have.has(idOf(x))), missing = found.filter((x) => !have.has(idOf(x)));
    const what = show === 'a' ? `${config.noun}s` : 'songs';
    $('#colCount').textContent = have.size.toLocaleString('en');
    $('#colOf').textContent = `of ${all.length.toLocaleString('en')} ${what}`;
    dial.draw({ count: all.length, won: (i) => have.has(idOf(all[i])) });
    for (const node of section.querySelectorAll('[data-show]')) node.setAttribute('aria-pressed', String(node.dataset.show === show));
    const note = $('#colNote');
    note.hidden = have.size > 0 && !(query && !found.length);
    note.textContent = query && !found.length ? `Nothing here is called “${search.value.trim()}”.` : `Every ${show === 'a' ? config.noun : 'song'} you land on is kept here.`;

    let cursor = 0;
    const page = () => {
      grid.append(...won.slice(cursor, cursor += PAGE).map(openable));
      more.hidden = cursor >= won.length;
    };
    grid.replaceChildren();
    grid.hidden = !won.length;
    more.onclick = () => { const next = cursor; page(); grid.children[next]?.firstElementChild.focus(); };
    page();
    $('#colMissingTitle').hidden = $('#colMissing').hidden = !missing.length;
    $('#colMissing').textContent = missing.map((x) => bare(titleOf(x))).join(', ');
  }
  function openable(x) {
    const node = button('card-open', '', () => (show === 'a' ? openArtist(x) : openSong(x)));
    node.append((show === 'a' ? artistCard : songCard)(x));
    node.dataset.open = idOf(x);
    return el('li', '', node);
  }

  // ---------- one card ----------
  let scrolled = 0;
  function open(id, title, by) {
    scrolled = section.scrollTop;
    opened = id;
    $('.col-list').hidden = true;
    $('#colItem').hidden = false;
    $('#colItem h2').textContent = title;
    $('#colItem .by').textContent = by;
    section.scrollTop = 0;
    $('#colBack').focus({ preventScroll: true });
  }
  function play(song) {
    $('#colSlot').hidden = false;
    for (const li of $('#colSongs').children) li.classList.toggle('playing', li.dataset.id === song.id);
    player.play(song.id);
  }
  function openSong(song) {
    $('#colSongs').replaceChildren();
    open(song.id, song.t, `${song.by}. No. ${song.o}, ${songRarity(song.o).label.toLowerCase()}`);
    play(song);
  }
  function openArtist(artist) {
    const all = wheelSongs(artist, songsById, Infinity), have = new Set(cards().s), mine = all.filter((song) => have.has(song.id));
    player.stop();
    $('#colSlot').hidden = true;
    open(artist.name, artist.name, mine.length ? `${mine.length} of ${all.length} ${all.length === 1 ? 'song' : 'songs'}` : 'None of their songs yet');
    $('#colSongs').replaceChildren(...mine.map((song) => {
      const row = button('row', '', () => { play(song); section.scrollTop = 0; });
      row.append(el('span', 'row-rank', String(song.o)), el('span', 'row-text', el('b', '', song.t), el('span', '', song.by)));
      const li = el('li', '', row);
      li.dataset.id = song.id;
      return li;
    }));
  }
  function close() {
    if (opened === null) return;
    const id = opened;
    opened = null;
    player.stop();
    $('#colItem').hidden = true;
    $('.col-list').hidden = false;
    section.scrollTop = scrolled;
    [...grid.querySelectorAll('.card-open')].find((node) => node.dataset.open === id)?.focus({ preventScroll: true });
  }
  $('#colBack').addEventListener('click', close);
  // Escape goes back one step: from a card to the list, from a search to everything.
  section.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (opened !== null) { event.preventDefault(); close(); } else if (event.target === search && search.value) { event.preventDefault(); search.value = ''; render(); }
  });
  for (const node of section.querySelectorAll('[data-show]')) node.addEventListener('click', () => { show = node.dataset.show; render(); });
  let timer = 0;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 120); });

  return {
    render() { if (opened === null) render(); },
    stop() { player.pause(); },
  };
}
