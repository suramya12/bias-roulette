// Top 100: the chart, with the dial running through it. The list and the dial are one thing: scroll the list and the dial
// turns with it, turn the dial and the list scrolls. The hub picks one of the songs, a tap on a row plays that one.
// Only what the dial picks goes into the collection.
import * as G from './game.js';
import { button, byline, el, inSight, songModel } from './cards.js';
import { bare, split } from './type.js';
import { placeOf, topFor } from './run-along.js';
import { giveRoom, sameAsBefore, shortBy, shrink } from './watch.js';
import { decoded } from './deck.js';
import { createTabGate } from './player.js';
import { createAutoAdvance } from '../../src/auto-advance.js';
import { videoThumbnail } from '../../src/validation.js';

const RANGES = [10, 50, 100];
const LOOK = 900, UNREADABLE = 26;

const markup = () => `
  <p class="sr-only" id="topAnnounce" role="status"></p>
  <div class="watch" id="tResult" hidden>
    <div class="player-slot"><div class="player" id="tPlayer"></div></div>
    <div class="watch-text">
      <h2></h2>
      <p class="by"></p>
      <p class="new" hidden>New in your collection</p>
      <dl class="stats" id="tStats" hidden></dl>
      <div class="after"><button class="text-btn" id="tNext" type="button"></button><label class="tick"><input id="chartAuto" type="checkbox"><span>Keep playing</span></label></div>
    </div>
  </div>
  <div class="range chart-head" role="group" aria-label="Part of the chart">${RANGES.map((n) => `<button class="choice-btn" id="r${n}" type="button" aria-pressed="false">Top ${n}</button>`).join('')}</div>
  <ol class="chart rows" id="chart"></ol>
  <p class="method" id="chartMethod"></p>`;

let mode;
export const top100Mode = {
  id: 'top100', label: 'Top 100', level: 'list', hub: 'Pick one', markup,
  mount(section, context) { mode = createTop100(section, context); },
  stop() { mode.stop(); },
  /** '#surprise' on the home page asks for one pick. From the Collection: '#top100=s.<song id>' turns the dial and the list to a song. */
  resume(payload) { mode.resume(payload && decoded(payload)); },
};

function createTop100(section, { config, top: TOP, updated, win, sound, createPlayer, desk: deskOf }) {
  const $ = (s) => section.querySelector(s), desk = deskOf(section);
  const list = $('#chart'), result = $('#tResult');
  const away = () => !!section.closest('[hidden]');
  const modelOf = (song) => (config.songModel ?? songModel)(song, { chart: true });
  const say = (text) => { $('#topAnnounce').textContent = text; };
  // phase: rest | spin | look.
  let turn = 0, phase = 'rest', skip = null, current = null;

  // The next song waits for the visitor to look at the tab again.
  const gate = createTabGate();
  const player = createPlayer($('#tPlayer'), {
    onEnd: (token) => auto.end(token), onFail: (token) => auto.fail(token), onPlay: (token) => auto.play(token), onBlocked: (token) => auto.blocked(token),
  });
  const autoKey = config.storage + '.chartAuto', rangeKey = config.storage + '.range', autoInput = $('#chartAuto');
  try { autoInput.checked = localStorage.getItem(autoKey) === 'on'; } catch {}
  const auto = createAutoAdvance({
    enabled: autoInput.checked, isActive: () => !away(), advance: () => gate.run(() => pick()),
    onPause: (paused) => (paused ? player.showAutoPaused(() => auto.resume()) : player.clearAutoPaused()),
  });
  autoInput.addEventListener('change', () => {
    try { localStorage.setItem(autoKey, autoInput.checked ? 'on' : 'off'); } catch {}
    auto.setEnabled(autoInput.checked, { start: phase === 'rest' });
  });

  // ---------- the rows ----------
  /** What the rank is made of. A number that nobody has counted is left out. */
  const numbers = (song) => [['Spotify streams', song.s], ['Video views', song.v]].filter(([, n]) => n > 0).map(([what, n]) => [what, G.fmt(n)]);
  function fill(li, song) {
    const row = button('row', '', () => playRow(song)), src = videoThumbnail(song.id, 'mqdefault'), model = modelOf(song);
    const img = Object.assign(el('img'), { alt: '', width: 128, height: 72, loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
    if (src) img.src = src;
    row.append(el('span', 'row-rank', String(song.o)), img, el('span', 'row-text', el('b', '', bare(song.t)), el('span', '', model.by)),
      el('span', 'row-numbers', ...numbers(song).map(([what, n]) => el('span', '', el('b', '', n), ' ', el('small', '', what)))));
    li.append(row);
  }
  list.replaceChildren(...TOP.map((song) => { const li = el('li'); li.dataset.id = song.id; return li; }));
  // The first rows at once, the others a few at a time: all of them together keep a slow phone busy for a quarter of a second.
  let filled = 0;
  (function some() {
    for (const end = Math.min(filled + 10, TOP.length); filled < end; filled++) fill(list.children[filled], TOP[filled]);
    if (filled < TOP.length) setTimeout(some);
  })();
  $('#chartMethod').textContent = config.chartMethod + (updated ? ` Data from ${updated}.` : '');
  /** Mark the row the pointer stands on. */
  function mark(index) {
    list.querySelector('.at')?.classList.remove('at');
    list.children[index]?.classList.add('at');
  }
  // Where this page scrolled to by itself.
  let mine = 0;
  /** Mark it and bring it to the height of the pointer. */
  function follow(index) {
    mark(index);
    const li = list.children[index];
    section.scrollTop = topFor(li.offsetTop + li.offsetHeight / 2, section.clientHeight, section.scrollHeight);
    mine = section.scrollTop;
  }
  /** The visitor scrolls: the dial turns to the row at the height of the pointer. Above the list it stands on the song that plays. */
  function scrolled() {
    if (phase !== 'rest' || away() || Math.abs(section.scrollTop - mine) < 2) return;
    mine = -9;
    const place = placeOf(section.scrollTop, section.clientHeight, section.scrollHeight);
    let low = 0, high = Math.min(range, TOP.length) - 1;
    if (place < list.offsetTop && current) low = high = Math.min(TOP.indexOf(current), high);
    while (low < high) { const mid = (low + high + 1) >> 1; if (list.children[mid].offsetTop <= place) low = mid; else high = mid - 1; }
    mark(low);
    desk.follow(low);
  }
  section.addEventListener('scroll', scrolled, { passive: true });

  // ---------- which part of the chart ----------
  let range = 100;
  try { const saved = Number(localStorage.getItem(rangeKey)); if (RANGES.includes(saved)) range = saved; } catch {}
  // Picked in this visit: they come back when all have had their turn.
  const shown = new Set();
  function setRange(n, at = desk.index) {
    range = n;
    shown.clear();
    for (const one of RANGES) $(`#r${one}`).setAttribute('aria-pressed', String(range === one));
    [...list.children].forEach((li, i) => { li.hidden = i >= range; });
    const count = Math.min(range, TOP.length);
    desk.engrave({
      count, label: (i) => bare(TOP[i].t), full: (i) => `No. ${TOP[i].o}, ${TOP[i].t} by ${TOP[i].by}`,
      mark: (i) => (i === 0 ? '1' : (i + 1) % (range === 10 ? 1 : range === 50 ? 5 : 10) === 0 ? String(i + 1) : null),
    }, Math.min(at, count - 1), { soft: true });
    mark(Math.min(at, count - 1));
    if (current) nameNext();
  }
  for (const n of RANGES) $(`#r${n}`).addEventListener('click', () => {
    if (phase !== 'rest' || range === n) return;
    try { localStorage.setItem(rangeKey, String(n)); } catch {}
    setRange(n);
    say(`Top ${n}`);
  });

  // ---------- pick one ----------
  function press() {
    if (phase === 'spin') desk.brake(); else if (phase === 'look') skip?.(); else pick();
  }
  async function pick(flick = 0) {
    const song = G.deal(TOP.slice(0, range), 1, shown)[0], mine = ++turn;
    if (!song) return;
    shown.add(song.id);
    gate.cancel(); auto.invalidate(); player.pause(); player.clearAutoPaused();
    if (result.contains(document.activeElement)) desk.focusHub();
    result.hidden = true;
    phase = 'spin';
    desk.busy = true;
    desk.level('list');
    desk.hub('Stop', press);
    try {
      const at = await desk.spinTo(TOP.indexOf(song), { least: Math.max(30, range === 100 ? 60 : 40), seconds: 2.8, flick });
      if (at === null || mine !== turn) return;
      if (away()) mark(at); else follow(at);
      const isNew = win('song', song.id);
      if (!away()) { desk.flood(); sound.chime(); }
      if (!away() && !document.hidden) {
        phase = 'look';
        desk.hub('Skip', press);
        await new Promise((done) => { const timer = setTimeout(end, LOOK); function end() { clearTimeout(timer); skip = null; done(); } skip = end; });
        if (mine !== turn) return;
      }
      play(song, isNew);
    } finally { if (mine === turn) desk.busy = false; }
  }
  Object.assign(desk.on, {
    // A spin that slows down, or a hand.
    tick(index, speed) { if (speed < UNREADABLE && !away()) follow(index); },
    turned(index) { follow(index); },
    flick(speed) { if (phase !== 'rest') return false; pick(speed); return true; },
  });

  // ---------- the video ----------
  /** The row below, round again after the last one on show. */
  const nextOf = (song) => { const i = TOP.indexOf(song), count = Math.min(i < range ? range : 100, TOP.length); return i < 0 || count < 2 ? null : TOP[(i + 1) % count]; };
  function nameNext() {
    const next = nextOf(current);
    $('#tNext').hidden = !next;
    if (next) $('#tNext').replaceChildren('Next', el('span', '', `: ${bare(next.t)}`));
  }
  function renderStrip(song) {
    const items = [...numbers(song), ...(config.moreStats?.(song) ?? [])], strip = $('#tStats');
    strip.hidden = !items.length;
    strip.replaceChildren(...items.map(([what, n]) => el('div', '', el('dt', '', what), el('dd', '', n))));
  }
  /**
   * The number, the credit and "Next" in sight, with the first row of the list below them or not. As in Spin (watch.js): the
   * lines stand closer, then a long list of singers is counted, then the type gets smaller, then a show is left out, and on
   * the lowest phones the numbers, which stand in the row of the song as well where there is room, then the title of the next
   * song, and "New in your collection".
   */
  function fit() {
    if (result.hidden || !current) return;
    const model = modelOf(current), long = byline(model), short = shortBy(current, model), counted = current.singers ? short : long;
    const from = (node, side = 'bottom') => node.getBoundingClientRect()[side] - result.getBoundingClientRect().top - section.clientHeight;
    const after = result.querySelector('.after'), over = () => from(after);
    result.style.marginBottom = '';
    for (const [step, credit] of [long, counted, counted, counted, counted, counted, short, short, short, short].entries()) {
      if (sameAsBefore(step - 1)) continue;
      result.querySelector('.by').textContent = `No. ${current.o}, ${credit}`;
      shrink(result, step - 1);
      result.classList.toggle('low', step > 7);
      result.classList.toggle('lowest', step > 8);
      $('#tStats').hidden = step > 6 || !$('#tStats').children.length;
      if (giveRoom(result, over, step > 0)) break;
    }
    // "Top 10, Top 50, Top 100" are words of 15px in a button of 44, and a line under one of them. The edge does not go through
    // them: they come up whole when the space above can be closer still, else they begin below it. Beside the dial, where the
    // video can give a little, they come up whenever that is enough: the chart goes on there, and nothing else says so.
    const tab = $('#r10'), begin = () => from(tab, 'top') + 10, below = begin() >= 0;
    if (from(tab) - 8 <= 0 || (below && !desk.area?.side)) return;
    const { cssText } = result.style;
    if (giveRoom(result, () => Math.max(over(), from(tab)))) return;
    result.style.cssText = cssText;
    if (!below) result.style.marginBottom = `${Math.ceil(-begin())}px`;
  }
  desk.on.place = fit;
  function play(song, isNew = false) {
    phase = 'rest';
    current = song;
    const [title, note] = split(song.t), heading = result.querySelector('h2');
    heading.replaceChildren(title, ...(note ? [' ', el('small', '', note)] : []));
    heading.classList.toggle('long', title.length > 22);
    result.querySelector('.new').hidden = !isNew;
    renderStrip(song);
    nameNext();
    result.hidden = false;
    fit();
    for (const li of list.children) li.classList.toggle('playing', li.dataset.id === song.id);
    desk.hub('Pick another', press, { dark: true });
    section.scrollTop = mine = 0;
    const held = document.activeElement, on = $('#tNext'); // the row that was pressed may be far below now
    if (list.contains(held) && !inSight(held, section)) { if (inSight(on, section)) on.focus({ preventScroll: true }); else desk.focusHub(); }
    const token = auto.begin();
    if (away()) player.cue(song.id, token); else player.play(song.id, token);
    say(`No. ${song.o}, ${song.t} by ${song.by}${isNew ? '. New in your collection' : ''}`);
  }
  /** A row, or Next. */
  function playRow(song) {
    turn++;
    gate.cancel();
    desk.cancel();
    skip?.();
    desk.busy = false;
    const at = TOP.indexOf(song);
    if (at < range) desk.follow(at);
    mark(at);
    play(song);
  }
  $('#tNext').addEventListener('click', () => { const next = current && nextOf(current); if (next) playRow(next); });

  /** The dial and the list on this song. A video that is there stays, above the list. */
  function show(song) {
    const at = TOP.indexOf(song);
    // For this visit only: which part the visitor chose stays saved.
    if (at >= range) setRange(RANGES.find((n) => at < n), at);
    desk.follow(at);
    follow(at);
    say(`No. ${song.o}, ${song.t} by ${song.by}`);
  }

  setRange(range);
  desk.hub('Pick one', press);
  desk.level('list');
  return {
    stop() {
      gate.cancel();
      // Drops a pending advance, keeps the video's attempt.
      auto.setEnabled(auto.enabled, { start: false });
      player.pause();
      desk.land();
      skip?.();
    },
    resume(payload) {
      if (!payload) return;
      // Once for each press: a refresh or the back button stays quiet.
      history.replaceState(null, '', '#top100');
      if (payload === 'surprise') { pick(); return; }
      const song = TOP.find(({ id }) => payload === `s.${id}`);
      if (song && phase === 'rest') show(song);
    },
  };
}
