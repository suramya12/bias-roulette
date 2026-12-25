// Top 100: pull a card from the ring, or tap a song in the chart. The card, the video and its numbers
// appear under the ring. The ring itself is src/pull-machine.js.
import * as G from './game.js';
import { reveal, reduced } from './cards.js';
import { createTabGate } from './player.js';
import { PullMachine } from '../../src/pull-machine.js';
import { createAutoAdvance } from '../../src/auto-advance.js';
import { videoThumbnail } from '../../src/validation.js';

const RANGES = [10, 50, 100];

const markup = () => `
  <p class="announce" id="topAnnounce" role="status" aria-live="polite">Loading…</p>
  <div class="ring-stage">
    <div class="ring" id="ring" aria-hidden="true"></div>
    <button class="ring-hit" id="ringBtn" type="button" aria-label="Pull a card"></button>
    <div class="floor" aria-hidden="true"></div>
  </div>
  <div class="range" role="group" aria-label="Pull from">
    <span>Pull from</span>
    <button class="chip-btn" id="r10" type="button" aria-pressed="false">Top 10</button>
    <button class="chip-btn" id="r50" type="button" aria-pressed="false">Top 50</button>
    <button class="chip-btn" id="r100" type="button" aria-pressed="true">Top 100</button>
  </div>
  <div class="row-btns center chart-actions">
    <button class="pull" id="pull" type="button">Pull a card</button>
    <label class="ghost switch chart-auto"><input id="chartAuto" type="checkbox"> Auto <span class="auto-state">off</span></label>
  </div>
  <div class="result" id="tResult" hidden>
    <div class="big-slot" id="tCard"></div>
    <div class="player-slot">
      <div class="player" id="tPlayer"></div>
      <dl class="stats" id="tStats" hidden></dl>
      <div class="row-btns result-actions">
        <button class="pull" id="tAgain" type="button">Pull again</button>
        <button class="ghost" id="tNext" type="button">Next</button>
        <button class="ghost" id="tJump" type="button">Full chart</button>
      </div>
    </div>
  </div>
  <details class="chart-box" id="chartBox">
    <summary><span id="chartName"></span> <small>tap a song to play it · only pulls add cards to your collection</small></summary>
    <p class="method" id="chartMethod"></p>
    <ol class="chart" id="chart"></ol>
  </details>`;

let mode;
export const top100Mode = {
  id: 'top100',
  label: 'Top 100',
  markup,
  mount(section, context) { mode = createTop100(section, context); },
  stop() { mode.stop(); },
  /** '#surprise' on the landing page asks for one pull. */
  resume(payload) { mode.resume(payload === 'surprise'); },
};

function createTop100(section, { config, data, win, songCard, sound, createPlayer }) {
  const $ = (s) => section.querySelector(s);
  const TOP = G.top100(data.songs);
  const away = () => !!section.closest('[hidden]');
  const gate = createTabGate();     // the next Auto pull waits for the visitor to look at the tab again
  const viewGate = createTabGate(); // and so does scrolling to a result
  const scrollTo = (node, block) => node.scrollIntoView({ block, behavior: reduced.matches ? 'auto' : 'smooth' });
  $('#chartName').textContent = `The all-time ${config.label} Top 100`;

  const player = createPlayer($('#tPlayer'), {
    onEnd: (token) => auto.end(token),
    onFail: (token) => { showNow(false); auto.fail(token); },
    onPlay: (token) => { showNow(true); auto.play(token); },
    onBlocked: (token) => auto.blocked(token),
  });
  let autoOn = false;
  try { autoOn = localStorage.getItem(config.storage + '.chartAuto') === 'on'; } catch {}
  const autoInput = $('#chartAuto');
  const autoState = (text) => { autoInput.nextElementSibling.textContent = text; };
  const auto = createAutoAdvance({
    enabled: autoOn, isActive: () => !away(),
    advance: () => gate.run(() => machine.pull({ short: true })),
    onPause: (paused) => {
      autoState(paused ? 'paused' : auto.enabled ? 'on' : 'off');
      if (paused) player.showAutoPaused(() => auto.resume()); else player.clearAutoPaused();
    },
  });
  autoInput.checked = autoOn;
  autoState(autoOn ? 'on' : 'off');
  autoInput.addEventListener('change', () => {
    try { localStorage.setItem(config.storage + '.chartAuto', autoInput.checked ? 'on' : 'off'); } catch {}
    autoState(autoInput.checked ? 'on' : 'off');
    auto.setEnabled(autoInput.checked);
  });

  const say = (text) => { $('#topAnnounce').textContent = text; };
  let status = ''; // the line above the ring when no pull is running
  const settle = (text) => { status = text; say(text); };

  // "Pull from": the top 10, 50 or 100, remembered per side.
  let range = 100;
  try { const saved = Number(localStorage.getItem(config.storage + '.range')); if (RANGES.includes(saved)) range = saved; } catch {}
  const pool = () => TOP.slice(0, range);
  const intro = () => `Top ${range}: pull a card to play its video.`;
  const renderRange = () => { for (const n of RANGES) $(`#r${n}`).setAttribute('aria-pressed', String(range === n)); };

  const shown = new Set();
  const pick = () => {
    const song = G.dealRing(pool(), 1, shown)[0];
    if (song) shown.add(song.id);
    return song;
  };
  let quiet = false; // resetting the ring for another reason than a pull must not cancel Auto
  function quietly(fn) { quiet = true; try { fn(); } finally { quiet = false; } }
  const machine = new PullMachine({
    ring: $('#ring'), hit: $('#ringBtn'), buttons: [$('#pull')], slots: () => (matchMedia('(max-width: 519.98px)').matches ? 10 : 12),
    radius: (width, n) => Math.round((width / 2) / Math.tan(Math.PI / n) + 18),
    renderSlot: (slot, song) => {
      slot.classList.add('slot');
      // The ring only needs a sleeve. Build the full collectible once, on reveal.
      const cover = document.createElement('div');
      cover.className = 'card sleeve';
      const src = videoThumbnail(song.id, 'mqdefault');
      if (src) {
        const img = Object.assign(document.createElement('img'), { alt: '', decoding: 'async', referrerPolicy: 'no-referrer' });
        img.addEventListener('error', () => img.remove(), { once: true });
        img.src = src;
        cover.append(img);
      }
      cover.append(Object.assign(document.createElement('strong'), { textContent: song.t }));
      cover.append(Object.assign(document.createElement('small'), { textContent: song.by }));
      slot.replaceChildren(cover);
    },
    sound, tierOf: (song) => G.songRarity(song.o).id,
    // The last video stays until the new card is there, but it goes quiet: the ring has its own sound.
    onPull: () => { gate.cancel(); viewGate.cancel(); auto.invalidate(); player.pause(); player.clearAutoPaused(); },
    onCancel: () => { if (!quiet) auto.invalidate(); },
    say,
    onLand: (song) => { say(`#${song.o} ${song.t} by ${song.by}!`); },
    onReveal: (song, { short } = {}) => {
      const token = machine.generation;
      const isNew = win('song', song.id);
      if (isNew) say(`#${song.o} ${song.t} by ${song.by}! New in your collection.`);
      play(song, { pulled: !short, isNew, short, valid: () => machine.generation === token && machine.active });
    },
  });
  machine.setPool(pool(), pick);
  renderRange();
  settle(intro());
  for (const n of RANGES) $(`#r${n}`).addEventListener('click', () => {
    if (['spinning', 'landing', 'revealing'].includes(machine.state) || range === n) return;
    range = n;
    try { localStorage.setItem(config.storage + '.range', String(n)); } catch {}
    shown.clear();
    quietly(() => machine.setPool(pool(), pick));
    renderRange();
    settle(intro());
  });

  /** Stats strip under the player: whatever config.statStrip(song) returns, nothing otherwise. */
  function renderStrip(song) {
    const items = (config.statStrip?.(song) ?? []).filter((x) => x && x.value != null && x.value !== '');
    const strip = $('#tStats');
    strip.hidden = !items.length;
    strip.replaceChildren(...items.map(({ label, value }) => {
      const cell = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = label;
      dd.textContent = value;
      cell.append(dt, dd);
      return cell;
    }));
  }
  const nextOf = (song) => {
    const i = TOP.findIndex((s) => s.id === song.id);
    return i < 0 || TOP.length < 2 ? null : TOP[(i + 1) % TOP.length];
  };
  /** Auto leaves the page where it is while the player can be seen. YouTube allows no start off screen. */
  function playerInView() {
    const r = $('#tPlayer').getBoundingClientRect();
    const top = Math.max(0, document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0); // it may have scrolled away
    return Math.min(r.bottom, innerHeight) - Math.max(r.top, top) > r.height * 0.7;
  }

  let current = null;
  /** The line above the ring says "Now playing" only as long as that can be true. A pull that is running keeps its own words. */
  function showNow(playing) {
    const text = `${playing ? 'Now playing ' : ''}#${current.o}: ${current.t} by ${current.by}.`;
    if (text === status) return;
    const free = $('#topAnnounce').textContent === status;
    status = text;
    if (free) say(text);
  }
  function play(song, { pulled = false, isNew = false, short = false, valid = () => true } = {}) {
    current = song;
    const card = songCard(song, { size: 'big', chart: true });
    const extra = [];
    if (pulled) {
      const stamp = document.createElement('div');
      stamp.className = `stamp ${card.classList[1]}`;
      stamp.textContent = `#${song.o} ${G.songRarity(song.o).label}${isNew ? ' · New' : ''}`;
      extra.push(stamp);
    }
    $('#tResult').hidden = false;
    $('#tCard').replaceChildren(card, ...extra);
    const turn = () => { if (valid()) reveal(card); };
    if (document.hidden) turn(); else requestAnimationFrame(turn);
    renderStrip(song);
    const next = nextOf(song);
    $('#tNext').hidden = !next;
    if (next) $('#tNext').textContent = `Next: #${next.o} ${next.t}`;
    player.play(song.id, auto.begin());
    settle(`Now playing #${song.o}: ${song.t} by ${song.by}.`);
    section.querySelectorAll('#chart li').forEach((li) => li.classList.toggle('playing', li.dataset.id === song.id));
    viewGate.run(() => { if (!away() && !(short && playerInView())) scrollTo($('#tResult'), 'start'); });
  }
  /** Play a chart song in the result block (a row tap or "Next"). */
  function playFromChart(song) {
    gate.cancel();
    machine.cancel();
    const token = machine.generation;
    play(song, { valid: () => machine.generation === token && machine.active });
  }
  $('#tAgain').addEventListener('click', () => {
    scrollTo($('.ring-stage'), 'center');
    if (machine.state === 'spinning') machine.slamStop(); else machine.pull();
  });
  $('#tNext').addEventListener('click', () => { const next = current && nextOf(current); if (next) playFromChart(next); });
  $('#tJump').addEventListener('click', () => {
    $('#chartBox').open = true;
    scrollTo($('#chartBox'), 'start');
  });

  function renderChart() {
    const scoreOf = (s) => (config.score ? config.score(s) : G.score(s));
    const topScore = Math.max(1, ...TOP.map(scoreOf));
    const frag = document.createDocumentFragment();
    for (const s of TOP) {
      const li = document.createElement('li');
      const tier = G.songRarity(s.o).id;
      li.className = s.id === current?.id ? 'playing' : '';
      if (typeof s.id === 'string') li.dataset.id = s.id;
      li.innerHTML = `<button class="row" type="button"><span class="row-rank"></span><img class="row-thumb" alt="" width="64" height="36" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="row-text"><b></b><span></span></span><span class="row-score"><span class="bar"></span><small></small></span></button>`;
      const rank = li.querySelector('.row-rank');
      rank.textContent = s.o;
      rank.classList.add(tier);
      const src = videoThumbnail(s.id, 'mqdefault');
      li.querySelector('img').addEventListener('error', e => { e.target.hidden = true; }, { once: true });
      if (src) li.querySelector('img').src = src;
      li.querySelector('.row-text b').textContent = s.t;
      li.querySelector('.row-text span').textContent = s.by;
      const bar = li.querySelector('.bar');
      bar.classList.add(tier);
      bar.style.setProperty('--w', `${Math.min(100, (scoreOf(s) / topScore) * 100).toFixed(1)}%`);
      li.querySelector('small').textContent = config.chartScore ? config.chartScore(s) : (scoreOf(s) ? G.fmt(scoreOf(s)) + ' pts' : '');
      li.querySelector('button').addEventListener('click', () => playFromChart(s));
      frag.append(li);
    }
    $('#chart').replaceChildren(frag);
  }
  $('#chartMethod').textContent = config.chartMethod + (data.updated ? ` Data from ${data.updated}.` : '');
  // A hundred rows, closed at first: build them when the ring is up and the page has a moment.
  requestAnimationFrame(() => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(renderChart, { timeout: 1500 });
    else setTimeout(renderChart, 1);
  });

  return {
    stop() {
      gate.cancel();
      viewGate.cancel();
      auto.setEnabled(auto.enabled, { start: false }); // drops a pending advance, keeps the video's attempt
      quietly(() => machine.deactivate());
      player.pause();
    },
    resume(surprise) {
      machine.activate();
      say(status);
      if (!surprise) return;
      // One pull per visit: a refresh or the back button must stay quiet.
      history.replaceState(null, '', '#top100');
      machine.pull();
    },
  };
}
