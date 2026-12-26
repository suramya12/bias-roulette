// Top 100: the chart, with the dial running through it. The hub picks one of the songs, a tap on a row plays that one.
// Only what the dial picks goes into the collection.
import * as G from './game.js';
import { button, byline, el, songModel } from './cards.js';
import { bare, split } from './type.js';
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
      <button class="text-btn" id="tNext" type="button"></button>
    </div>
  </div>
  <div class="chart-head">
    <div class="range" role="group" aria-label="Part of the chart">${RANGES.map((n) => `<button class="choice-btn" id="r${n}" type="button" aria-pressed="false">Top ${n}</button>`).join('')}</div>
    <label class="tick"><input id="chartAuto" type="checkbox"><span>Keep playing</span></label>
  </div>
  <ol class="chart rows" id="chart"></ol>
  <p class="method" id="chartMethod"></p>`;

let mode;
export const top100Mode = {
  id: 'top100', label: 'Top 100', level: 'list', hub: 'Pick one', markup,
  mount(section, context) { mode = createTop100(section, context); },
  stop() { mode.stop(); },
  /** '#surprise' on the home page asks for one pick. */
  resume(payload) { mode.resume(payload === 'surprise'); },
};

function createTop100(section, { config, data, win, sound, createPlayer, desk: deskOf }) {
  const $ = (s) => section.querySelector(s), desk = deskOf(section);
  const TOP = G.top100(data.songs), list = $('#chart'), result = $('#tResult');
  const away = () => !!section.closest('[hidden]');
  const modelOf = (song) => (config.songModel ?? songModel)(song, { chart: true });
  const say = (text) => { $('#topAnnounce').textContent = text; };
  let turn = 0, phase = 'rest', skip = null, current = null; // phase: rest | spin | look

  const gate = createTabGate(); // the next song waits for the visitor to look at the tab again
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
  const scoreOf = (s) => (config.score ? config.score(s) : G.score(s));
  list.replaceChildren(...TOP.map((song) => {
    const row = button('row', '', () => playRow(song)), src = videoThumbnail(song.id, 'mqdefault'), model = modelOf(song);
    const img = Object.assign(el('img'), { alt: '', width: 96, height: 54, loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
    if (src) img.src = src;
    row.append(el('span', 'row-rank', String(song.o)), img, el('span', 'row-text', el('b', '', bare(song.t)), el('span', '', model.by)),
      el('span', 'row-score', config.chartScore ? config.chartScore(song) : scoreOf(song) ? `${G.fmt(scoreOf(song))} points` : ''));
    const li = el('li', '', row);
    li.dataset.id = song.id;
    return li;
  }));
  $('#chartMethod').textContent = config.chartMethod + (data.updated ? ` Data from ${data.updated}.` : '');
  /** Mark the row the pointer stands on, and keep it in sight. */
  function follow(index, scroll = true) {
    list.querySelector('.at')?.classList.remove('at');
    const li = list.children[index];
    li.classList.add('at');
    if (!scroll) return;
    const height = section.clientHeight, y = li.offsetTop - (height - li.offsetHeight) / 2;
    section.scrollTop = Math.max(0, y);
  }

  // ---------- which part of the chart ----------
  let range = 100;
  try { const saved = Number(localStorage.getItem(rangeKey)); if (RANGES.includes(saved)) range = saved; } catch {}
  const shown = new Set(); // picked in this visit: they come back when all have had their turn
  function setRange(n) {
    range = n;
    shown.clear();
    for (const one of RANGES) $(`#r${one}`).setAttribute('aria-pressed', String(range === one));
    [...list.children].forEach((li, i) => { li.classList.toggle('outside', i >= range); });
    const count = Math.min(range, TOP.length);
    desk.engrave({
      count, label: (i) => bare(TOP[i].t), full: (i) => `No. ${TOP[i].o}, ${TOP[i].t} by ${TOP[i].by}`,
      mark: (i) => (i === 0 ? '1' : (i + 1) % (range === 10 ? 1 : range === 50 ? 5 : 10) === 0 ? String(i + 1) : null),
    }, Math.min(desk.index, count - 1), { soft: true });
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
      follow(at, !away());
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
    tick(index, speed) { if (phase !== 'rest' && speed < UNREADABLE) follow(index); },
    flick(speed) { if (phase !== 'rest') return false; pick(speed); return true; },
  });

  // ---------- the video ----------
  const nextOf = (song) => { const i = TOP.indexOf(song); return i < 0 || TOP.length < 2 ? null : TOP[(i + 1) % TOP.length]; };
  function renderStrip(song) {
    const items = (config.statStrip?.(song) ?? []).filter((x) => x && x.value != null && x.value !== ''), strip = $('#tStats');
    strip.hidden = !items.length;
    strip.replaceChildren(...items.map(({ label, value }) => el('div', '', el('dt', '', label), el('dd', '', value))));
  }
  function play(song, isNew = false) {
    phase = 'rest';
    current = song;
    const [title, note] = split(song.t), heading = result.querySelector('h2'), next = nextOf(song);
    heading.replaceChildren(title, ...(note ? [' ', el('small', '', note)] : []));
    heading.classList.toggle('long', title.length > 22);
    result.querySelector('.by').textContent = `No. ${song.o}, ${byline(modelOf(song))}`;
    result.querySelector('.new').hidden = !isNew;
    renderStrip(song);
    $('#tNext').hidden = !next;
    if (next) $('#tNext').textContent = `Next: ${bare(next.t)}`;
    result.hidden = false;
    for (const li of list.children) li.classList.toggle('playing', li.dataset.id === song.id);
    desk.hub('Pick another', press, { dark: true });
    section.scrollTop = 0;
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
    if (at < range) desk.goTo(at);
    follow(at, false);
    play(song);
  }
  $('#tNext').addEventListener('click', () => { const next = current && nextOf(current); if (next) playRow(next); });

  setRange(range);
  desk.hub('Pick one', press);
  desk.level('list');
  return {
    stop() {
      gate.cancel();
      auto.setEnabled(auto.enabled, { start: false }); // drops a pending advance, keeps the video's attempt
      player.pause();
      desk.land();
      skip?.();
    },
    resume(surprise) {
      if (!surprise) return;
      history.replaceState(null, '', '#top100'); // one pick for each visit: a refresh or the back button stays quiet
      pick();
    },
  };
}
