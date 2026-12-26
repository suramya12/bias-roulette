// Spin. One spin picks an artist and then one of their songs, and the video is there. A showdown (settings) takes the
// same way with finalists: draw them, then spin between them until one has enough hits, for the artist and for the song.
//
// One round is a chain of steps, each waiting for the dial or for a short look at a result. `turn` is raised whenever
// something else begins; a step that finds another turn than its own stops there. What is drawn is drawn before the dial
// moves (stage.js), so leaving the page or the mode in the middle never changes a result: the round ends unseen, and its
// video waits, silent, for the visitor to come back.
import * as G from './game.js';
import { el, reduced, songModel } from './cards.js';
import { bare, byLetter, fitName, initial } from './type.js';
import { createPicture, lightPhotoOf, photoOf } from './picture.js';
import { createTabGate } from './player.js';
import { ROUNDS } from './round.js';
import { fitWatch, followWatch, watchMarkup, writeWatch } from './watch.js';
import { decoded, ownerOf } from './deck.js';
import { showToast } from '../../src/toast.js';
import { createAutoAdvance } from '../../src/auto-advance.js';
import { videoThumbnail } from '../../src/validation.js';

const LOOK = 1250, LOOK_SONG = 750;  // ms: how long a result stands before it goes on by itself
const SLOW = 400;                    // ms: the songs of the artist are not here yet: only then it says so
const UNREADABLE = 26;               // names a second

const markup = () => `
  <div class="readout">
    <ul class="finalists" hidden></ul>
    <p class="over"></p>
    <p class="hint"></p>
    <button class="text-btn take" type="button" hidden></button>
    <p class="name"></p>
    <p class="pairs aside" hidden><button class="text-btn rest" type="button">Can’t choose</button><button class="text-btn restart" type="button">Start over</button></p>
  </div>
  ${watchMarkup}
  <p class="sr-only said" role="status"></p>
  <dialog class="sheet ask" aria-labelledby="dropTitle" aria-describedby="dropWhat">
    <h2 id="dropTitle"></h2>
    <p id="dropWhat"></p>
    <p class="pairs"><button class="text-btn" type="button" data-close></button><button class="text-btn yes" type="button"></button></p>
  </dialog>`;

let game;
export const rouletteMode = {
  id: 'roulette', label: 'Spin', level: 'idle', hub: 'Spin', markup,
  mount(section, context) { game = createRoulette(section, context); },
  stop() { game.stop(); },
  /**
   * From the Collection: '#roulette=a.IU' turns the dial to a name, 's.<song id>' to the artist of a song, 'spin.IU' picks one of their songs.
   * What is under way or plays here is dropped only after a yes.
   */
  resume(payload) { game.resume(payload); },
};

const any = (list) => list[Math.floor(Math.random() * list.length)];

function createRoulette(section, { config, deck, songsOf, songById, portraits, early, settings, win, sound, createPlayer, share, desk: deskOf }) {
  const { noun } = config, desk = deskOf(section), $ = (s) => section.querySelector(s);
  const artists = byLetter(deck.artists, (a) => a.name);
  const away = () => !!section.closest('[hidden]'); // another mode is on screen
  const unseen = () => away() || document.hidden;
  const readout = $('.readout'), nameNode = $('.name'), hint = $('.hint'), over = $('.over'), take = $('.take');
  const picture = createPicture();
  readout.prepend(picture.node);
  followWatch(section);
  if (!artists.length) {
    hint.textContent = `There are no ${noun}s here yet.`;
    return { stop() {}, resume() {} };
  }

  let turn = 0;           // see above
  let phase = 'idle';     // idle | spin | look (a result stands) | next (a showdown waits for a press) | lost (no songs came) | watch
  let skip = null;        // ends a look
  let artist = null, song = null;
  let theirs = [];        // the songs of this artist, once they are here
  let duel = null, items = null, stage = 'artist'; // the showdown: its rules, what it spins over, and which half it is
  let band = null;

  // ---------- keep playing ----------
  const gate = createTabGate(); // the next round waits for the visitor to look at the tab again
  const player = createPlayer($('.player'), {
    onEnd: (token) => auto.end(token), onFail: (token) => auto.fail(token), onPlay: (token) => auto.play(token), onBlocked: (token) => auto.blocked(token),
  });
  const auto = createAutoAdvance({
    enabled: settings.keep.on, isActive: () => !away(), advance: () => gate.run(playOn),
    onPause: (paused) => (paused ? player.showAutoPaused(() => auto.resume()) : player.clearAutoPaused()),
  });
  settings.on('keep', ({ on }) => { if (on !== auto.enabled) auto.setEnabled(on, { start: phase === 'watch' }); });
  settings.on('round', () => { if (phase === 'idle') idle(); });

  // ---------- what is written large ----------
  let shown = { text: '', at: 0 }, block = 0; // block: on a phone, the height that the name has under the picture
  function room() {
    const { side, short, tight, wide, head, nameW, nameB } = desk.area;
    if (!side) {
      const landed = desk.state.level === 'landed', list = $('.finalists').hidden ? 0 : $('.finalists').offsetHeight + 60 + (over.textContent ? 28 : 0); // with the two buttons under it
      if (list) return { w: nameW, h: nameB - head - list, top: 100 };
      return landed ? { w: nameW, h: block || Math.max(56, Math.min(150, innerHeight * 0.17)), top: wide ? 144 : tight ? 72 : 120 } : { w: nameW, h: nameB - head - 60, top: wide ? 200 : 144 };
    }
    return { w: nameW, h: nameB - head - (short ? 36 : 56), top: short ? 88 : 200 };
  }
  function setName(text, speed = 0) {
    const now = performance.now(), fast = speed > UNREADABLE;
    if (fast && now - shown.at < 80) return;
    shown = { text, at: now };
    const { size, lines, long, note } = fitName(fast && stage === 'artist' ? initial(text) : text, room());
    nameNode.className = `name${fast ? ' fast' : ''}${long ? ' long' : ''}`;
    nameNode.style.fontSize = `${size}px`;
    nameNode.replaceChildren(...lines.flatMap((line, i) => [i ? ' ' : '', el('span', '', line)]), ...(note ? [' ', el('span', 'note', note)] : [])); // the spaces are for a reader
  }
  /** The name of the artist who was landed on. It sets the size of the picture until the video is there. */
  function setArtist() {
    block = 0;
    setName(artist.name);
    const { size, lines, long, note } = fitName(artist.name, room());
    block = Math.round(Math.max(desk.area.tight ? 64 : 92, lines.length * size * (long ? 1.02 : 0.98) + (note ? 44 : 0)));
    readout.style.setProperty('--text', `${block}px`);
  }
  const say = (text) => { $('.said').textContent = text; };
  const setHint = (text) => { hint.textContent = text; };
  /** Hide a control. The keyboard goes on at the hub when it was on it. */
  function hide(node, hidden = true) {
    const held = hidden && node.contains(document.activeElement);
    node.hidden = hidden;
    if (held) desk.focusHub();
  }

  // ---------- what is on the dial ----------
  const bandOf = {
    artists: () => ({
      kind: 'artists', count: artists.length, label: (i) => bare(artists[i].name), full: (i) => artists[i].name,
      mark: (i) => { const letter = initial(artists[i].name); return i === 0 || letter !== initial(artists[i - 1].name) ? letter : null; },
    }),
    songs: (list) => ({ kind: 'songs', count: list.length, label: (i) => bare(list[i].t), full: (i) => list[i].t }),
    few: (list, nameOf) => ({ kind: 'few', count: list.length, label: (i) => bare(nameOf(list[i])), full: (i) => nameOf(list[i]) }),
  };
  function engrave(next, at, options) { band = next; return desk.engrave(next, at, options); }
  const nameOf = (item) => (stage === 'artist' ? item.name : item.t);

  Object.assign(desk.on, {
    tick(index, speed) {
      if (phase === 'watch') return;
      // Without a photo the titles stand in the picture, and it is there that one after the other lights up.
      if (band.kind === 'songs' && picture.words) picture.light(index); else setName(band.full(index), speed);
    },
    flick(speed) {
      if (desk.busy || !['idle', 'watch', 'next'].includes(phase)) return false;
      go(speed);
      return true;
    },
    place() {
      if (phase === 'watch' && !away()) fitWatch(section);
      const { text } = shown;
      if (!text) return;
      if (artist && readout.classList.contains('landed') && !readout.classList.contains('duel')) setArtist();
      shown.at = 0;
      setName(text);
      picture.refit();
    },
  });
  /** By hand to a name: it can be chosen. */
  function turned(index) {
    if (phase !== 'idle') return;
    setHint('');
    setName(artists[index].name);
    const name = bare(artists[index].name);
    take.textContent = name.length > 20 ? 'Choose this one' : `Choose ${name}`;
    take.hidden = false;
  }

  // ---------- the screens ----------
  function screen(watching) {
    if (watching) hide(readout); else { player.stop(); hide($('.watch')); }
    (watching ? $('.watch') : readout).hidden = false;
  }
  function reset() {
    hide(take);
    hide($('.finalists'));
    hide($('.aside'));
    picture.hide();
    over.textContent = '';
    setHint('');
    readout.className = 'readout';
  }
  const RULES = { quick: 'Three finalists. The first to two wins, then their songs.', full: 'Five finalists. The first to three wins, then their songs.' };
  function idle() {
    phase = 'idle';
    stage = 'artist';
    duel = artist = song = null;
    screen(false);
    reset();
    if (band?.kind !== 'artists') engrave(bandOf.artists(), 0);
    desk.on.turned = turned;
    desk.level('idle');
    desk.hub('Spin', press);
    setHint(RULES[settings.round] ?? `Spin picks ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}, then ${noun === 'title' ? 'a song from it' : 'one of their songs'}.`);
    setName(`${artists.length} ${noun}s`);
  }

  /** Let a result stand for a moment. Skip ends it. */
  function look(ms) {
    if (unseen()) return Promise.resolve();
    phase = 'look';
    desk.hub('Skip', press);
    return new Promise((done) => {
      const timer = setTimeout(end, reduced.matches ? Math.min(ms, 700) : ms);
      function end() { clearTimeout(timer); skip = null; done(); }
      skip = end;
    });
  }
  /** Turn to a result. -> false when another turn began meanwhile */
  async function spin(index, mine, options) {
    phase = 'spin';
    desk.hub('Stop', press);
    const at = await desk.spinTo(index, options);
    return at !== null && mine === turn;
  }

  // ---------- one round ----------
  function press() {
    if (phase === 'spin') desk.brake();
    else if (phase === 'look') skip?.();
    else if (phase === 'lost') choose(artist);
    else go();
  }
  /** The next step of the round, or a new one. speed: the dial was thrown by hand. */
  function go(speed = 0) {
    if (phase === 'next') return run((mine) => step(mine, { flick: speed }));
    return run((mine) => begin(mine, speed));
  }
  async function run(work) {
    const mine = ++turn;
    gate.cancel();
    auto.invalidate();
    player.clearAutoPaused();
    desk.busy = true;
    desk.on.turned = null; // only at rest can a name be chosen by hand
    try { await work(mine); } finally { if (mine === turn) desk.busy = false; }
  }

  async function begin(mine, flick = 0, fast = false) {
    stage = 'artist';
    song = null;
    screen(false);
    reset();
    if (settings.round !== 'one') {
      artist = null;
      startDuel(artists);
      if (fast) await rest(mine); else await step(mine, { flick });
      return;
    }
    duel = null;
    if (band?.kind !== 'artists') await engrave(bandOf.artists(), Math.max(0, artists.indexOf(artist)), { soft: true });
    if (mine !== turn) return;
    desk.level('idle', 420);
    setName(band.full(desk.index), UNREADABLE + 1);
    say('Spinning');
    const next = any(artists), coming = fetchSongs(next);
    if (!await spin(artists.indexOf(next), mine, { least: 60, seconds: 3.4, flick })) return;
    if (!await meet(next, mine, { coming })) return;
    await songSpin(mine);
  }

  const pictures = new Map(); // keeps a picture that is on its way
  function preload(next) {
    const portrait = portraits[next.name], src = early() ? lightPhotoOf(portrait) : photoOf(portrait);
    if (!src || pictures.has(src)) return;
    pictures.set(src, Object.assign(new Image(), { referrerPolicy: 'no-referrer', src }));
  }

  /** Ask for the songs of an artist, and then for the photo. The dial turns for three seconds: they are here when it stops. */
  function fetchSongs(next) {
    const coming = songsOf(next).then((list) => { preload(next); return list; });
    coming.catch(() => {}); // arrived() says it, if anybody waits
    return coming;
  }
  /** The songs, or null when another turn began, or when they did not come. Then the name stays, and the hub asks again. */
  async function arrived(coming, mine) {
    const slow = setTimeout(() => {
      if (mine !== turn) return;
      over.textContent = 'Getting the songs';
      desk.hub('Loading', null, { off: true });
    }, SLOW);
    try {
      const list = await coming;
      if (mine !== turn) return null;
      over.textContent = subtitle(artist);
      return list;
    } catch ({ old }) {
      if (mine !== turn) return null;
      phase = 'lost';
      over.textContent = old ? 'The songs have changed since you opened this page.' : 'The songs did not load. Check the connection.';
      say(over.textContent);
      if (old) desk.hub('Reload', () => location.reload()); else desk.hub('Try again', press);
      return null;
    } finally { clearTimeout(slow); }
  }

  /** The artist is there: the name, the colour, the photo or the songs. won: false when the visitor chose the name. */
  async function meet(next, mine, { won = true, coming = fetchSongs(next) } = {}) {
    artist = next;
    theirs = [];
    const isNew = won && win('artist', artist.name);
    reset();
    readout.classList.add('landed');
    over.textContent = subtitle(artist);
    desk.level('landed', 460);
    setArtist();
    if (!away() && won) { desk.flood(); sound.chime(); }
    say(`${artist.name}${isNew ? '. New in your collection' : ''}`);
    const list = await arrived(coming, mine);
    if (!list) return false;
    theirs = list;
    if (!away()) picture.show(artist, portraits[artist.name], theirs, { light: early() });
    await look(LOOK);
    return mine === turn;
  }
  const subtitle = (a) => (a.group && a.group !== bare(a.name) ? a.group : a.bands?.length ? a.bands.join(', ') : '');

  /** One of the artist's songs. not: the song that just played. */
  async function songSpin(mine, not = null) {
    stage = 'song';
    const list = theirs, drawn = list.length > 1 ? any(list.filter((s) => s !== not)) : list[0];
    if (list.length > 1) {
      await engrave(bandOf.songs(list), Math.max(0, list.indexOf(not)), { soft: true });
      if (mine !== turn) return;
      if (!picture.words) { over.textContent = bare(artist.name); setName(band.full(desk.index)); }
      if (!await spin(list.indexOf(drawn), mine, { least: 16, seconds: 2.4 })) return;
    }
    await finish(drawn, mine);
  }

  async function finish(winner, mine) {
    song = winner;
    try { localStorage.setItem(config.storage + '.last', JSON.stringify({ song: bare(song.t), artist: bare(artist.name) })); } catch { /* the home page says how many there are instead */ }
    const isNew = win('song', song.id), list = theirs.length, model = (config.songModel ?? songModel)(song, {});
    if (picture.words) picture.only(song); else { over.textContent = bare(artist.name); setName(song.t); }
    if (list > 1 || !picture.words) { // a poster of one title has been there for a while
      if (!away()) { desk.flood(); sound.chime(); }
      await look(LOOK_SONG);
    }
    if (mine !== turn) return;
    phase = 'watch';
    screen(true);
    const another = noun === 'title' ? 'Another song from it' : artist.name.length > 16 ? 'Another of their songs' : `Another ${artist.name} song`;
    writeWatch(section, { song, model, isNew, another: list > 1 ? another : null });
    desk.hub('Spin again', press, { dark: true });
    desk.level('watch');
    section.scrollTop = 0;
    fitWatch(section);
    engrave(bandOf.artists(), artists.indexOf(artist), { soft: true });
    say(`${song.t} by ${song.by}${isNew ? '. New in your collection' : ''}`);
    // The visitor may have gone to another mode during the round: never start sound in a hidden section.
    const token = auto.begin();
    if (away()) player.cue(song.id, token); else player.play(song.id, token);
  }

  /** The visitor chose the name: one of their songs. */
  function choose(next) {
    run(async (mine) => { if (await meet(next, mine, { won: false })) await afterArtist(mine); });
  }
  take.addEventListener('click', () => { const next = artists[desk.index]; desk.focusHub(); choose(next); });
  const afterArtist = (mine) => { if (settings.round === 'one') return songSpin(mine); stage = 'song'; startDuel(theirs); return waitOrFinish(mine); };
  $('.share').addEventListener('click', async ({ currentTarget: button }) => {
    const singers = noun === 'title' ? song.singers?.join(', ') : '';
    button.disabled = true;
    try { say(await share({ name: artist.name, song: song.t, by: singers })); button.textContent = 'Share'; }
    catch { say('The picture did not come out.'); button.textContent = 'Try again'; } // no connection, and it was never asked for before
    button.disabled = false;
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
  });
  $('.another').addEventListener('click', () => {
    const before = song;
    desk.focusHub();
    run(async (mine) => { await again(mine, before); });
  });
  async function again(mine, before, fast = false) {
    stage = 'song';
    screen(false);
    reset();
    readout.classList.add('landed');
    desk.level('landed');
    if (settings.round === 'one') {
      setArtist();
      picture.show(artist, portraits[artist.name], theirs, { light: early() });
      await songSpin(mine, before);
      return;
    }
    startDuel(theirs.filter((s) => s !== before));
    if (duel.phase === 'done') await finish(items[0], mine);
    else if (fast) await rest(mine);
    else await step(mine);
  }

  // ---------- a showdown ----------
  function startDuel(list) {
    items = list;
    duel = new G.Duel(list.length, ROUNDS[settings.round]);
    picture.hide();
    setHint('');
    readout.classList.add('landed', 'duel');
    over.textContent = stage === 'song' ? bare(artist.name) : '';
    $('.finalists').hidden = $('.aside').hidden = duel.phase === 'done';
    renderDuel();
    engrave(stage === 'artist' ? bandOf.artists() : bandOf.few(items, nameOf), 0, { soft: true });
    desk.level('landed', 420);
    setName(stage === 'artist' ? `${items.length} ${noun}s` : `${items.length} songs`);
  }
  function renderDuel() {
    const best = Math.max(1, ...duel.hits);
    $('.finalists').replaceChildren(...Array.from({ length: duel.needed }, (_, f) => {
      if (f >= duel.fin.length) return el('li', 'empty', `Finalist ${f + 1}`);
      const words = bare(nameOf(items[duel.fin[f]])), name = el('b', words.length > 20 ? 'long' : '', words);
      const marks = el('span', 'hits', ...Array.from({ length: duel.target }, (_, k) => el('i', k < duel.hits[f] ? 'on' : '')));
      marks.setAttribute('role', 'img');
      marks.setAttribute('aria-label', `${duel.hits[f]} of ${duel.target}`);
      return el('li', duel.hits[f] === best ? 'lead' : '', name, marks);
    }));
  }
  /** One spin of the showdown. */
  async function step(mine, { fast = false, flick = 0 } = {}) {
    const drawing = duel.phase === 'draw';
    const event = duel.spin(), at = drawing ? event.index : event.finalist;
    const pace = fast ? { least: 12, seconds: 0.9 } : drawing ? { least: Math.min(40, items.length * 2), seconds: 2.6, flick } : { least: 12, seconds: 2, flick };
    if (!await spin(at, mine, pace)) return;
    const name = nameOf(items[event.index]);
    renderDuel();
    setName(name); // the room it has depends on the list
    if (!unseen()) sound.clack();
    if (event.won) {
      if (!fast) await look(LOOK_SONG);
      if (mine !== turn) return;
      if (stage === 'song') { await finish(items[duel.winner], mine); return; }
      if (await meet(items[duel.winner], mine)) await afterArtist(mine);
      return;
    }
    if (drawing && duel.phase === 'duel') {
      say(`${name}. All finalists are there. The first to ${duel.target} wins.`);
      if (!fast) await look(LOOK_SONG);
      if (mine !== turn) return;
      await engrave(bandOf.few(duel.fin.map((i) => items[i]), nameOf), duel.fin.length - 1, { soft: true });
      if (mine !== turn) return;
    } else say(drawing ? `${name}, finalist ${event.count} of ${event.needed}` : `${name}, ${event.hits} of ${event.target}`);
    waitForPress();
  }
  function waitForPress() { phase = 'next'; desk.hub('Spin', press); }
  /** After the artist: their songs. One song needs no showdown. */
  async function waitOrFinish(mine) {
    if (duel.phase === 'done') { await finish(items[0], mine); return; }
    waitForPress();
  }
  /** Every spin that is left, quickly, until the video is there or the visitor leaves. */
  async function rest(mine) {
    while (mine === turn && phase !== 'watch') { await step(mine, { fast: true }); if (away()) break; }
  }
  $('.rest').addEventListener('click', () => { if (phase === 'next') run(rest); });
  /** Drop the round that runs: the dial has every name again. */
  function restart() { turn++; gate.cancel(); auto.invalidate(); player.clearAutoPaused(); desk.cancel(); skip?.(); desk.busy = false; idle(); }
  $('.restart').addEventListener('click', () => { restart(); desk.focusHub(); });

  /** The video has ended: the next one, without a press. */
  function playOn() {
    if (away() || phase !== 'watch') return;
    const same = settings.keep.same && theirs.length > 1, before = song;
    run((mine) => (same ? again(mine, before, true) : begin(mine, 0, true)));
  }

  // ---------- a name from the Collection, while something is here ----------
  /** The dial stands on this artist, to be chosen. wanted: the song it is about. */
  function show(next, wanted) {
    const at = artists.indexOf(next), count = next.n;
    engrave(bandOf.artists(), at);
    turned(at);
    if (wanted) setHint(`“${bare(wanted.t)}” is ${count > 1 ? 'one of ' : ''}${noun === 'title' ? 'its' : 'their'} ${count > 1 ? `${count} songs` : 'one song'}.`);
  }
  const ask = $('dialog');
  let yes = null; // what a yes does
  function askFirst(next, spins, act) {
    const name = bare(next.name), video = phase === 'watch', go = spins ? `spin for ${name}` : `go to ${name}`;
    $('#dropTitle').textContent = video ? 'Leave this video?' : 'End this showdown?';
    $('#dropWhat').textContent = video ? `“${bare(song.t)}” is still here.` : stage === 'song' ? `${bare(artist.name)} is chosen, and the song is next.` : 'The finalists so far will be gone.';
    $('dialog [data-close]').textContent = video ? 'Keep the video' : 'Keep the showdown';
    $('dialog .yes').textContent = video ? `Leave it, ${go}` : `End it, ${go}`;
    yes = act;
    if (!ask.open) ask.showModal();
  }
  ask.addEventListener('click', ({ target }) => {
    const act = target.closest('.yes') && yes;
    if (target !== ask && !target.closest('button')) return;
    ask.close();
    desk.focusHub(); // the dialog gives the keyboard back to what had it, which may be the tab of the Collection
    act?.();
  });
  ask.addEventListener('close', () => { yes = null; desk.focusHub(); }); // Escape comes here only

  /** A song of the Collection. From there it is in memory; a link from another side may have to wait for every song. */
  async function find(id) {
    const mine = turn, rest = phase === 'idle' && hint.textContent;
    const slow = rest && setTimeout(() => { if (mine === turn) setHint('Looking for the song'); }, SLOW);
    try {
      const found = await songById(id);
      if (rest && mine === turn) setHint(rest);
      return mine === turn ? found : null;
    } catch {
      if (mine === turn) showToast('The song did not load. Check the connection, then try again.');
      if (rest && mine === turn) setHint(rest);
      return null;
    } finally { clearTimeout(slow); }
  }

  idle();
  return {
    async resume(payload) {
      if (!payload) return;
      history.replaceState(history.state, '', '#roulette'); // once for each press: a refresh or the back button stays quiet
      const [, what, name] = /^(a|s|spin)\.(.*)$/s.exec(decoded(payload)) ?? [], wanted = what === 's' ? await find(name) : null;
      const next = wanted ? ownerOf(wanted, artists) : artists.find((a) => a.name === name);
      if (!next) { if (wanted) location.replace(`#top100=${encodeURIComponent(`s.${wanted.id}`)}`); return; } // a song of nobody on the dial is won there
      const spins = what === 'spin', act = () => { restart(); if (spins) choose(next); else show(next, wanted); };
      // A spin takes the place of the video, like "Spin again" does.
      if (phase === 'watch' ? !spins : duel) askFirst(next, spins, act); else act();
    },
    /** Off screen: the dial is at rest on its result. One spin ends unseen and its video waits; a showdown waits where it is. */
    stop() {
      ask.close();
      gate.cancel();
      auto.setEnabled(settings.keep.on, { start: false }); // drops a pending advance, keeps the video's attempt
      player.pause();
      desk.land();
      skip?.();
    },
  };
}
