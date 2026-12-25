// Roulette, in three steps:
//  1. every artist is on the wheel; spin to draw the finalists,
//  2. showdown: the wheel holds only the finalists, the first to enough hits wins,
//  3. the winner's songs go on the wheel, the same way, and the MV plays.
// round.js has the two round lengths. One deck per side.
import * as G from './game.js';
import { reveal, creditLine, reduced } from './cards.js';
import { createWheel } from './wheel.js';
import { createTabGate } from './player.js';
import { ROUNDS, saveRound } from './round.js';
import { createAutoAdvance } from '../../src/auto-advance.js';

const wait = (ms) => new Promise((r) => setTimeout(r, reduced.matches ? Math.min(ms, 60) : ms));
// A wheel stays readable up to about 24 slices (15° each). Bigger decks still draw from every
// entry; the wheel shows a fresh random 24 that always includes the one the draw picked.
export const MAX_SLICES = 24;
// The second half of a double click or double tap, not a wish to stop the wheel.
const DOUBLE = 450;

// Autoplay, kept in the browser. on: when the MV ends, the next round
// plays by itself. same: keep the artist and draw another of their songs.
export function normalizeAutoplay(value) {
  const saved = value ?? {};
  return {
    on: Object.hasOwn(saved, 'on') && saved.on === true,
    same: Object.hasOwn(saved, 'same') && saved.same === true,
  };
}
function loadAutoplay(key) {
  try { return normalizeAutoplay(JSON.parse(localStorage.getItem(key))); } catch { return normalizeAutoplay(); }
}

const markup = (config) => `
  <p class="deck-note" id="deckNote"></p>
  <div class="deck" id="deck-${config.deck}"></div>
  <template id="rouletteTpl">
    <ol class="steps" aria-label="Progress">
      <li data-step="artist" class="on">Artist</li>
      <li data-step="song">Song</li>
      <li data-step="mv">MV</li>
    </ol>
    <div class="wheel-zone">
      <div class="wheel-wrap">
        <div class="pointer" aria-hidden="true"></div>
        <canvas class="wheel-canvas" width="640" height="640" role="img" aria-label="Wheel"></canvas>
        <div class="sector" aria-hidden="true"></div>
        <div class="wheel-peek" aria-hidden="true" hidden></div>
        <button class="spin" type="button">SPIN</button>
      </div>
      <div class="wheel-side">
        <p class="readout" aria-hidden="true"></p>
        <p class="hint" role="status">Loading…</p>
        <div class="lineup">
          <span>Finalists <span class="tally"></span></span>
          <span class="rounds" role="group" aria-label="Round length">
            <span aria-hidden="true">Round</span>
            <button class="chip-btn" type="button" data-round="quick" aria-pressed="false"></button>
            <button class="chip-btn" type="button" data-round="full" aria-pressed="false"></button>
          </span>
        </div>
        <div class="hand"></div>
        <div class="row-btns">
          <button class="ghost another" type="button" hidden>Another song</button>
          <button class="ghost auto" type="button">Choose for me</button>
          <button class="ghost restart" type="button" hidden>Start over</button>
          <details class="autoplay">
            <summary class="ghost">Auto <span class="auto-state">off</span></summary>
            <div class="auto-menu">
              <label class="switch"><input type="checkbox" data-auto="on"><span>Autoplay<small>When the MV ends, the next round starts by itself</small></span></label>
              <label class="switch"><input type="checkbox" data-auto="same"><span>Same artist<small>Keep this artist and draw another of their songs</small></span></label>
            </div>
          </details>
        </div>
      </div>
    </div>
    <div class="result" role="group" tabindex="-1" hidden>
      <div class="big-slot"></div>
      <div class="player-slot">
        <div class="player"></div>
        <p class="now"></p>
      </div>
    </div>
  </template>`;

let game;
export const rouletteMode = {
  id: 'roulette',
  label: 'Roulette',
  markup,
  mount(section, context) {
    section.querySelector('#deckNote').textContent = context.config.deckNote;
    game = createRoulette(section.querySelector('.deck'), section.querySelector('template'), context);
  },
  stop() { game.stop(); },
  resume() {},
};

function createRoulette(section, template, { config, deck, songsById, portraits, round, win, artistCard, songCard, sound, createPlayer }) {
  const pool = deck.artists, noun = config.noun, autoKey = config.storage + '.autoplay';
  section.append(template.content.cloneNode(true));
  const $ = (s) => section.querySelector(s);
  if (noun !== 'artist') {
    $('[data-step=artist]').textContent = noun[0].toUpperCase() + noun.slice(1);
    const same = $('[data-auto=same]').parentElement.querySelector('span');
    same.firstChild.textContent = `Same ${noun}`;
    same.querySelector('small').textContent = `Keep this ${noun} and draw another of their songs`;
  }
  if (!pool.length) {
    $('.spin').disabled = true;
    $('.auto').disabled = true;
    $('.autoplay').hidden = $('.rounds').hidden = true;
    $('.hint').textContent = `No ${noun}s are available in this deck yet.`;
    return { stop() {} };
  }
  const away = () => !!section.closest('[hidden]'); // another mode is on screen
  const gate = createTabGate();     // the next Auto round waits for the visitor to look at the tab again
  const viewGate = createTabGate(); // and so does scrolling to a result
  const wheel = createWheel($('.wheel-canvas'));
  const player = createPlayer($('.player'), {
    onEnd: (token) => autoplay.end(token),
    onFail: (token) => { showNow('Your song: '); autoplay.fail(token); },
    onPlay: (token) => { showNow('Now playing: '); autoplay.play(token); },
    onBlocked: (token) => autoplay.blocked(token),
  });
  const auto = loadAutoplay(autoKey);
  let roundGeneration = 0;
  let chain = 0; // raised when a run of automatic spins has to end after the current one
  const autoplay = createAutoAdvance({
    enabled: auto.on, isActive: () => !away(),
    advance: () => gate.run(autoNext),
    onPause: (paused) => paused ? player.showAutoPaused(() => autoplay.resume()) : player.clearAutoPaused(),
  });
  function invalidate(stopPlayback = true) {
    roundGeneration++;
    gate.cancel();
    viewGate.cancel();
    autoplay.invalidate();
    if (stopPlayback) player.stop();
  }
  const hear = (name, ...args) => { if (!away()) sound[name](...args); };
  // stage: 'artist' | 'song' | 'done'. items: what the current stage spins over. duel: its rules.
  let stage = 'artist', items = [], duel = null, chosen = null, busy = false, slots = [];

  const label = (it) => (stage === 'artist' ? it.name : it.t);
  const plural = () => (stage === 'artist' ? `${noun}s` : 'songs');
  const make = (it, opts) => (stage === 'artist' ? artistCard : songCard)(it, opts);
  const hint = (t) => { $('.hint').textContent = t; };
  /** Hide or show a control. The keyboard moves on to `next` when it was on a control that goes away. */
  function setHidden(node, hidden, next = $('.spin')) {
    const focused = hidden && node.contains(document.activeElement);
    node.hidden = hidden;
    if (focused) next.focus({ preventScroll: true });
  }
  const setBusy = (node, busyNow) => node.setAttribute('aria-disabled', String(busyNow)); // `disabled` would drop the focus
  const scrollTo = (node, block) => node.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block });

  const steps = (on) => section.querySelectorAll('.steps li').forEach((li, i) => {
    const idx = ['artist', 'song', 'mv'].indexOf(on);
    li.classList.toggle('on', i === idx);
    li.classList.toggle('done', i < idx);
  });

  /** Big draw: more open entries than the wheel can show legibly. */
  const windowed = () => duel.phase === 'draw' && duel.n - duel.fin.length > MAX_SLICES;
  let view = null; // item indexes on the wheel while windowed, else null

  function drawWheel() {
    if (windowed()) { showWindow(null); return; }
    view = null;
    const w = duel.wheel();
    wheel.set(w.map((s) => label(items[s.index])), w.map((s) => s.taken), duel.phase === 'duel'
      ? `Wheel with the ${duel.fin.length} finalists` : `Wheel with ${items.length} ${plural()}`);
  }

  /** A random MAX_SLICES of the entries not drawn yet, with `target` (the draw's pick) among them. */
  function showWindow(target) {
    const open = [];
    for (let i = 0; i < items.length; i++) if (i !== target && !duel.fin.includes(i)) open.push(i);
    view = G.shuffle(open).slice(0, MAX_SLICES - (target == null ? 0 : 1));
    if (target != null) view.splice(Math.floor(Math.random() * (view.length + 1)), 0, target);
    wheel.set(view.map((i) => label(items[i])), view.map(() => false), `Wheel with ${view.length} of ${items.length} ${plural()}`);
  }

  function pips(f) {
    const n = duel.hits[f];
    return '●'.repeat(n) + '○'.repeat(Math.max(0, duel.target - n));
  }

  /** Put a stage's pool on the wheel: every artist, or every song of the chosen artist. */
  function startStage(next, list) {
    stage = next; items = list; duel = new G.Duel(list.length, ROUNDS[round]); slots = [];
    $('.hand').replaceChildren(...Array.from({ length: duel.needed }, () => {
      const empty = document.createElement('div');
      empty.className = 'fin empty';
      empty.setAttribute('aria-hidden', 'true');
      return empty;
    }));
    $('.tally').textContent = '0 / ' + duel.needed;
    $('.readout').textContent = stage === 'artist' ? 'Draw your finalists' : chosen.name;
    drawWheel();
    hint(view
      ? `Spin to draw ${duel.needed} of ${list.length} ${plural()}. The wheel shows ${MAX_SLICES} at a time.`
      : `Spin to draw ${duel.needed} finalists from ${list.length} ${plural()}.`);
  }

  /** keepResult: after a finished round the MV keeps playing below; otherwise clear the old result. */
  function newGame(keepResult = false) {
    if (!keepResult) { player.stop(); setHidden($('.result'), true); }
    chosen = null;
    $('.spin').textContent = 'SPIN';
    $('.auto').hidden = false;
    setHidden($('.another'), true);
    setHidden($('.restart'), true);
    steps('artist');
    startStage('artist', G.shuffle(pool));
  }

  async function addFinalist(ev, fast) {
    const box = document.createElement('div');
    box.className = 'fin';
    const card = make(items[ev.index], { size: 'mini', faceDown: true });
    const p = Object.assign(document.createElement('span'), { className: 'pips', textContent: '' });
    box.append(card, p);
    $('.hand .empty').replaceWith(box);
    $('.tally').textContent = ev.count + ' / ' + ev.needed;
    slots.push({ card, p });
    if (!fast) await wait(80);
    reveal(card);
  }

  function showBig(card, extra = []) {
    $('.big-slot').replaceChildren(card, ...extra);
    if (document.hidden) reveal(card); else requestAnimationFrame(() => reveal(card));
  }

  async function finishArtist(fast = false) {
    const generation = roundGeneration;
    chosen = items[duel.winner];
    $('.result').hidden = false;
    $('.result').setAttribute('aria-label', `Your ${noun}: ${chosen.name}`);
    player.stop();
    $('.player-slot').hidden = true;
    showBig(artistCard(chosen, { size: 'big' }), [creditLine(portraits[chosen.name])]);
    const isNew = win('artist', chosen.name);
    hear('chime');
    $('.restart').hidden = false;
    steps('song');
    const songs = G.wheelSongs(chosen, songsById, Infinity);
    if (songs.length === 1) {
      // One song: no wheel to spin. Let the winner's card land, then reveal that song and play it.
      stage = 'song'; items = songs; duel = new G.Duel(1); slots = [];
      $('.hand').replaceChildren();
      $('.readout').textContent = chosen.name;
      $('.tally').textContent = '1 / 1';
      hint(`${chosen.name} wins${isNew ? ' and joins your collection' : ''}! Its only song plays next.`);
      if (!document.hidden) await wait(fast ? 500 : 1100);
      if (generation !== roundGeneration) return;
      await finishSong();
      return;
    }
    startStage('song', songs);
    hint(`${chosen.name} wins${isNew ? ' and joins your collection' : ''}! ${$('.hint').textContent}`);
  }

  /** The line under the player. It says "Now playing" only as long as that can be true. */
  let shown = null;
  function showNow(lead, song = shown) {
    shown = song;
    $('.now').replaceChildren(lead, Object.assign(document.createElement('b'), { textContent: song.t }), ` · ${song.by} · #${song.o}`);
  }

  async function finishSong() {
    const song = items[duel.winner];
    // The winner of round one stays named next to its song instead of vanishing.
    const drawnFor = Object.assign(document.createElement('p'), { className: 'drawn-for' });
    drawnFor.append('♥ Drawn for ', Object.assign(document.createElement('b'), { textContent: chosen.name }));
    showBig(songCard(song, { size: 'big' }), [drawnFor]);
    hear('fanfare', song.o <= 10 ? 'legendary' : undefined);
    const isNew = win('song', song.id);
    $('.player-slot').hidden = false;
    // The visitor may have gone to another mode during the spin: never start sound in a hidden section.
    const token = autoplay.begin();
    if (away()) player.cue(song.id, token); else player.play(song.id, token);
    showNow('Now playing: ', song);
    // The hint is a status message, so this is also how a screen reader hears the result.
    hint(`${song.t} by ${song.by} wins${isNew ? ' and joins your collection' : '. You already have this card'}. Spin again?`);
    $('.result').setAttribute('aria-label', `Your song: ${song.t} by ${song.by}`);
    stage = 'done';
    $('.spin').textContent = 'AGAIN';
    $('.readout').textContent = song.t;
    setHidden($('.auto'), true, $('.result'));
    $('.another').hidden = G.wheelSongs(chosen, songsById, Infinity).length < 2; // one song: nothing to redo
    $('.another').textContent = `Another ${chosen.name} song`;
    steps('mv');
    // Land with the result's top just under the sticky header (html scroll-padding-top), never behind it.
    viewGate.run(() => { if (!away()) scrollTo($('.result'), 'start'); });
  }

  /** One spin of the current stage. */
  async function step(fast = false) {
    const generation = roundGeneration;
    const wasWindowed = windowed();
    const ev = duel.spin();
    hint(fast ? 'Spinning…' : 'Tap again to stop early.'); // the old result never sits beside a new spin
    const name = label(items[ev.index]);
    let segment = ev.segment;
    if (wasWindowed) { showWindow(ev.index); segment = view.indexOf(ev.index); }
    const readout = $('.readout');
    const onTick = (t) => {
      readout.textContent = t;
      hear('tick');
    };
    // Hidden tab: no animation, but the wheel and title still land on the result so they never disagree with the hint.
    if (!document.hidden) {
      if (!fast && !reduced.matches) $('.spin').textContent = 'STOP';
      await wheel.spin(segment, onTick, fast);
      if (generation === roundGeneration && !fast) $('.spin').textContent = '…';
    }
    else { wheel.spin(segment, null, true); $('.readout').textContent = name; }
    if (generation !== roundGeneration) return;
    if (!document.hidden && !reduced.matches) {
      hear('clack');
      readout.animate([{ transform: 'translateY(5px)', opacity: .65 }, { transform: 'none', opacity: 1 }],
        { duration: 240, easing: 'ease-out' });
      if (!fast) await wait(320);
      if (generation !== roundGeneration) return;
    }
    if (ev.kind === 'draw') {
      await addFinalist(ev, fast);
      if (generation !== roundGeneration) return;
      if (duel.phase === 'duel') {
        // Keep the last name under the pin through its card reveal.
        if (!fast && !document.hidden) await wait(460);
        if (generation !== roundGeneration) return;
        drawWheel();
        slots.forEach((s, f) => { s.p.textContent = pips(f); });
        hint(`Showdown! First to ${duel.target} hits wins.`);
      } else hint(`${name} drawn (${ev.count} of ${ev.needed}). Spin again.`);
      return;
    }
    slots.forEach((s, f) => { s.card.classList.toggle('lit', f === ev.finalist); s.p.textContent = pips(f); });
    if (!ev.won) { hint(`${name}: ${ev.hits} of ${ev.target}. Spin again.`); return; }
    slots.forEach((s, f) => s.card.classList.toggle('lose', f !== ev.finalist));
    if (!document.hidden) await wait(fast ? 160 : 480);
    if (generation !== roundGeneration) return;
    if (stage === 'artist') await finishArtist(fast); else await finishSong();
  }

  async function run(fn, automatic = true) {
    if (busy) return;
    busy = true;
    sound.unlock();
    for (const button of ['.auto', '.restart', '.another']) setBusy($(button), true);
    setBusy($('.spin'), automatic);
    try { await fn(); } finally {
      if (stage !== 'done') $('.spin').textContent = 'SPIN';
      for (const button of ['.spin', '.auto', '.restart', '.another']) setBusy($(button), false);
      busy = false;
    }
  }

  let spunAt = -Infinity;
  /** The Spin button and the wheel face do the same thing. A press during a spin stops it early. */
  function press(event) {
    const now = event.timeStamp; // when it was pressed: a slow computer may get here much later
    if (busy) {
      const second = event.detail !== 1 || event.pointerType === 'touch';
      if (!second || now - spunAt > DOUBLE) wheel.brake();
      return;
    }
    spunAt = now;
    run(async () => {
      invalidate(false);
      if (stage === 'done') { newGame(true); return; }
      await step();
    }, false);
  }
  $('.spin').addEventListener('click', press);
  $('.spin').addEventListener('keydown', (event) => { if (event.repeat && event.key !== 'Tab') event.preventDefault(); });
  $('.wheel-canvas').addEventListener('click', press);
  document.addEventListener('keydown', event => {
    if (event.code !== 'Space' || event.target !== document.body || away()) return;
    event.preventDefault();
    if (!event.repeat) $('.spin').click();
  });
  /** Play every remaining spin of the round quickly, until it is done or the visitor leaves. */
  async function finishRound() {
    const generation = roundGeneration, mine = ++chain;
    while (stage !== 'done' && generation === roundGeneration && mine === chain) await step(true);
  }
  // Keeps whatever has been drawn so far.
  $('.auto').addEventListener('click', () => run(async () => { invalidate(false); await finishRound(); }));
  $('.restart').addEventListener('click', () => { if (!busy) { invalidate(); newGame(); } });

  /** Same artist, new song: redo the song draw and showdown. skipId leaves that song off the wheel. */
  function againSameArtist(skipId) {
    $('.spin').textContent = 'SPIN';
    $('.auto').hidden = false;
    setHidden($('.another'), true);
    steps('song');
    const songs = G.wheelSongs(chosen, songsById, Infinity);
    startStage('song', skipId ? songs.filter((s) => s.id !== skipId) : songs);
    hint(`Still ${chosen.name}. ${$('.hint').textContent}`);
  }
  // The current MV keeps playing until a new song wins.
  $('.another').addEventListener('click', () => {
    if (busy || !chosen) return;
    invalidate(false);
    againSameArtist();
    scrollTo($('.wheel-zone'), 'nearest');
  });

  /** After the MV ends: play the next round quickly, like Choose for me. Only in the deck on screen. */
  function autoNext() {
    if (away()) return;
    run(async () => {
      if (stage === 'done' && auto.same && chosen && G.wheelSongs(chosen, songsById, Infinity).length > 1) {
        againSameArtist(items[duel.winner].id); // never the song that just played
        if (duel.phase === 'done') { await finishSong(); return; } // one song left: nothing to spin
      } else if (stage === 'done') newGame(true);
      await finishRound();
    });
  }

  function renderRound() {
    for (const [id, { label: name, finalists, target }] of Object.entries(ROUNDS)) {
      const button = $(`[data-round=${id}]`);
      button.textContent = name;
      button.title = `${finalists} finalists, first to ${target} hits`;
      button.setAttribute('aria-pressed', String(id === round));
    }
  }
  $('.rounds').addEventListener('click', (event) => {
    const next = event.target.closest('[data-round]')?.dataset.round;
    if (!next || next === round) return;
    round = next;
    saveRound(round);
    renderRound();
    const { label: name, finalists, target } = ROUNDS[round];
    const rules = `${name} round: ${finalists} finalists, first to ${target} hits.`;
    // Nothing drawn yet: it counts at once. Otherwise the draw on the table keeps its rules.
    if (!busy && stage !== 'done' && !duel.fin.length) { startStage(stage, items); hint(`${rules} ${$('.hint').textContent}`); }
    else hint(`${rules} It starts with the next draw.`);
  });

  const menu = $('.autoplay');
  function renderAuto() {
    const [on, same] = menu.querySelectorAll('input');
    on.checked = auto.on;
    same.checked = auto.same;
    same.disabled = !auto.on;
    menu.classList.toggle('is-on', auto.on);
    menu.querySelector('.auto-state').textContent = !auto.on ? 'off' : auto.same ? `same ${noun}` : 'on';
  }
  menu.querySelectorAll('input').forEach((input) => input.addEventListener('change', () => {
    auto[input.dataset.auto] = input.checked;
    try { localStorage.setItem(autoKey, JSON.stringify(auto)); } catch {}
    if (input.dataset.auto === 'on') autoplay.setEnabled(auto.on);
    renderAuto();
  }));
  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  renderAuto();
  renderRound();
  newGame();
  return {
    /** Off screen: the spin on the wheel lands, its finalist stays, and nothing else starts. */
    stop() {
      chain++;
      gate.cancel();
      viewGate.cancel();
      autoplay.setEnabled(auto.on, { start: false }); // drops a pending advance, keeps the video's attempt
      player.pause();
      wheel.finish();
    },
  };
}
