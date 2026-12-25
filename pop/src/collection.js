// The Collection: a dialog with every card of this side. Cards you have open and play; the others show their backs.
// Its content lives in <dialog id="binder"> (shell.js).
import { makeCard, creditLine, reveal } from './cards.js';
import { wheelSongs } from './game.js';
import { scrollFromAround } from './scroll-keys.js';

const PAGE = 60; // cards per page: a large catalogue must not block the dialog or search on a slow phone

/** Accent-free, case-free text for searching. */
const fold = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** cards: () => ({ a: [artist names], s: [song ids] }), everything collected on this side. */
export function createCollection({ context, cards }) {
  const { config, deck, songsById, portraits, artistCard, songCard, createPlayer } = context;
  const $ = (s) => document.querySelector(s);
  const dialog = $('#binder'), body = $('#binderBody'), grid = $('#binderGrid'), more = $('#moreCards'), search = $('#binderSearch');
  let sorted; // made when the dialog first opens: the first comparison of names alone takes a phone 60 ms
  const byStrength = () => (sorted ??= [...deck.artists].sort((a, b) => b.power - a.power || a.name.localeCompare(b.name)));
  const player = createPlayer($('#binderPlayer'));
  let tab = 'a', ownedOnly = false, opened = null; // opened: the id of the card on show, else null

  const idOf = (x) => (tab === 'a' ? x.name : x.id);
  const haystack = (x) => fold(tab === 'a' ? x.name : [x.t, x.by, x.film].join(' '));
  const byline = (song) => (song.by ? `${song.t} by ${song.by}` : song.t);

  function render() {
    const { a, s } = cards();
    const have = new Set(tab === 'a' ? a : s), artists = byStrength();
    const all = tab === 'a' ? artists : deck.songs;
    $('#bA').textContent = `${artists.filter((x) => a.includes(x.name)).length}/${artists.length}`;
    $('#bS').textContent = `${deck.songs.filter((x) => s.includes(x.id)).length}/${deck.songs.length}`;
    $('#binderOwned').setAttribute('aria-pressed', String(ownedOnly));
    for (const button of dialog.querySelectorAll('[data-bt]')) button.setAttribute('aria-pressed', String(button.dataset.bt === tab));
    // Searching only looks through collected cards: an uncollected card is a face-down back.
    const query = fold(search.value.trim());
    const owned = all.filter((x) => have.has(idOf(x)));
    const list = query ? owned.filter((x) => haystack(x).includes(query)) : ownedOnly ? owned : all;
    const what = tab === 'a' ? `${config.noun}s` : 'songs';
    const note = $('#binderEmpty');
    note.hidden = !!owned.length && !!list.length;
    if (query && owned.length) note.textContent = `No collected ${what} match “${search.value.trim()}”.`;
    else note.textContent = `No ${what} collected yet. ${tab === 'a' ? 'Win a Roulette round' : 'Pull a Top 100 card or finish a Roulette round'} to add one.`;

    let cursor = 0;
    function appendPage() {
      const frag = document.createDocumentFragment();
      for (const end = Math.min(cursor + PAGE, list.length); cursor < end; cursor++) {
        const x = list[cursor];
        frag.append(have.has(idOf(x)) ? ownedCard(x) : cardBack());
      }
      grid.append(frag);
      more.hidden = cursor === list.length;
    }
    grid.replaceChildren();
    more.onclick = appendPage;
    appendPage();
  }

  /** The back needs no picture, no numbers and no name. Its count is in the buttons above the grid. */
  function cardBack() {
    const card = makeCard({ kind: tab === 'a' ? 'artist' : 'song', tier: { id: 'locked' } }, { size: 'mini', faceDown: true, locked: true });
    card.setAttribute('aria-hidden', 'true');
    return card;
  }
  function ownedCard(x) {
    const card = (tab === 'a' ? artistCard : songCard)(x, { size: 'mini' });
    card.querySelector('.card-inner').setAttribute('aria-hidden', 'true'); // the button says it
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'card-open' });
    button.setAttribute('aria-label', tab === 'a' ? `Open ${x.name}` : `Play ${byline(x)}`);
    button.dataset.open = idOf(x);
    button.addEventListener('click', () => { if (tab === 'a') openArtist(x); else openSong(x); });
    card.append(button);
    return card;
  }

  // ---------- one card ----------
  let scrolled = 0;
  function show(id, card, extra) {
    if (opened == null) scrolled = body.scrollTop;
    opened = id;
    dialog.classList.add('item-open');
    $('#binderItem').hidden = false;
    $('#binderCard').replaceChildren(card, ...extra);
    body.scrollTop = 0;
    reveal(card);
    $('#binderBack').focus({ preventScroll: true });
  }
  function play(song) {
    $('#binderSlot').hidden = false;
    $('#binderNow').replaceChildren(Object.assign(document.createElement('b'), { textContent: song.t }), ` · ${song.by} · #${song.o}`);
    for (const row of $('#binderSongs').children) row.classList.toggle('playing', row.dataset.id === song.id);
    player.play(song.id);
  }
  /** After a tap far down the list: bring the player back, its top first when it does not fit whole. */
  function showSlot() {
    const slot = $('#binderSlot'), at = slot.getBoundingClientRect(), view = body.getBoundingClientRect();
    if (at.top < view.top || at.bottom > view.bottom) slot.scrollIntoView({ block: 'start' });
  }
  function openSong(song) {
    $('#binderSongs').hidden = true;
    $('#binderSongs').replaceChildren();
    $('#binderNote').hidden = true;
    show(song.id, songCard(song, { size: 'big' }), []);
    play(song);
  }
  function openArtist(artist) {
    const all = wheelSongs(artist, songsById, Infinity);
    const have = new Set(cards().s);
    const songs = all.filter((song) => have.has(song.id));
    player.stop();
    $('#binderSlot').hidden = true;
    const note = $('#binderNote');
    note.hidden = false;
    note.textContent = songs.length
      ? `${songs.length} of ${all.length} ${all.length === 1 ? 'song' : 'songs'} collected. Choose one to play it.`
      : `No songs by ${artist.name} collected yet. Finish a Roulette round with this ${config.noun} to add one.`;
    $('#binderSongs').hidden = !songs.length;
    $('#binderSongs').replaceChildren(...songs.map((song) => {
      const li = document.createElement('li');
      li.dataset.id = song.id;
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'row' });
      const rank = Object.assign(document.createElement('span'), { className: 'row-rank', textContent: song.o });
      const text = Object.assign(document.createElement('span'), { className: 'row-text' });
      text.append(Object.assign(document.createElement('b'), { textContent: song.t }), Object.assign(document.createElement('span'), { textContent: song.by }));
      button.append(rank, text);
      button.addEventListener('click', () => { play(song); showSlot(); });
      li.append(button);
      return li;
    }));
    show(artist.name, artistCard(artist, { size: 'big' }), [creditLine(portraits[artist.name])]);
  }
  /** Back to the grid, at the same place and on the same card. */
  function closeItem() {
    if (opened == null) return;
    const id = opened;
    opened = null;
    player.stop();
    dialog.classList.remove('item-open');
    $('#binderItem').hidden = true;
    $('#binderCard').replaceChildren();
    body.scrollTop = scrolled;
    [...grid.querySelectorAll('.card-open')].find((button) => button.dataset.open === id)?.focus({ preventScroll: true });
  }
  $('#binderBack').addEventListener('click', closeItem);

  // ---------- the dialog ----------
  $('#openBinder').addEventListener('click', () => { render(); dialog.showModal(); });
  $('#closeBinder').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  dialog.addEventListener('close', closeItem);
  scrollFromAround(dialog, body);
  // Escape goes back one step: from a card to the grid, from a search to all cards, then out.
  dialog.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (opened != null) { e.preventDefault(); closeItem(); }
    else if (e.target === search && search.value) { e.preventDefault(); search.value = ''; render(); }
  });
  for (const button of dialog.querySelectorAll('[data-bt]')) button.addEventListener('click', () => { tab = button.dataset.bt; render(); });
  $('#binderOwned').addEventListener('click', () => { ownedOnly = !ownedOnly; render(); });
  let timer = 0;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 120); });

  return { stop: () => player.pause() };
}
