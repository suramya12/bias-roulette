// Spin. One spin picks an artist and then one of their songs, and the video is there. A showdown (settings) takes the
// same way with finalists: draw them, then spin between them until one has enough hits, for the artist and for the song.
//
// One round is a chain of steps, each waiting for the dial or for a short look at a result. `turn` is raised whenever
// something else begins; a step that finds another turn than its own stops there. What is drawn is drawn before the dial
// moves (stage.js), so leaving the page or the mode in the middle never changes a result: the round ends unseen, and its
// video waits, silent, for the visitor to come back.
//
// Who is on the dial comes from the visitor's wheel (picks/wheel.js): everybody, or the artists they marked. When friends
// decide together (picks/votes.js), what they picked stands there instead, until they go back to the wheel.
import * as G from './game.js';
import { el, reduced, songModel } from './cards.js';
import { bare, fitName, initial } from './type.js';
import { createPicture, lightPhotoOf, photoOf } from './picture.js';
import { createTabGate } from './player.js';
import { ROUNDS } from './round.js';
import { fitWatch, followWatch, watchMarkup, writeWatch } from './watch.js';
import { decoded, ownerOf } from './deck.js';
import { showToast } from '../../src/toast.js';
import { LEAST, bandOf as votesOf, drawTick, given, namedBy, slicesOf } from './picks/votes.js';
import { nameOf as wheelName } from './picks/wheel.js';
import { createMark } from './picks/mark.js';
import { openTogether, openWheel } from './picks/open.js';
import { createAutoAdvance } from '../../src/auto-advance.js';
import { videoThumbnail } from '../../src/validation.js';

// ms: how long a result stands before it goes on by itself
const LOOK = 1250, LOOK_SONG = 750;
// ms: only when something takes longer than this, the page says that it is on its way
const SLOW = 400;
// names a second
const UNREADABLE = 26;

const markup = () => `
  <div class="readout">
    <ul class="finalists" hidden></ul>
    <p class="over"></p>
    <div class="base"><p class="hint"></p><button class="text-btn which" type="button" aria-haspopup="dialog" hidden><span></span><svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="m1 1.5 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2"/></svg></button></div>
    <button class="text-btn take" type="button" hidden></button>
    <p class="name"></p>
    <p class="pairs aside" hidden><button class="text-btn rest" type="button">Can’t choose</button><button class="text-btn restart" type="button">Start over</button></p>
    <p class="pairs aside group-aside" hidden><button class="text-btn change" type="button">Change picks</button><button class="text-btn leave" type="button">Back to the wheel</button></p>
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
   * From Settings: 'wheel' opens the sheet that says who is on the dial.
   * What is under way or plays here is dropped only after a yes.
   */
  resume(payload) { game.resume(payload); },
};

const any = (list) => list[Math.floor(Math.random() * list.length)];

function createRoulette(section, context) {
  const { config, portraits, early, settings, win, cards, wheel, songsOf, songById, sound, createPlayer, share, desk: deskOf } = context;
  const { noun } = config, desk = deskOf(section), $ = (s) => section.querySelector(s);
  // another mode is on screen
  const away = () => !!section.closest('[hidden]');
  const unseen = () => away() || document.hidden;
  const readout = $('.readout'), nameNode = $('.name'), hint = $('.hint'), over = $('.over'), take = $('.take'), which = $('.which');
  const picture = createPicture();
  readout.prepend(picture.node);
  followWatch(section);
  if (!wheel.all.length) {
    hint.textContent = `There are no ${noun}s here yet.`;
    return { stop() {}, resume() {} };
  }

  // goes up whenever a round begins or is dropped: what still waits for an older one stops there
  let turn = 0;
  // idle | spin | look (a result stands) | next (a showdown waits for a press) | lost (songs did not come: retry asks again) | watch
  let phase = 'idle', retry = null;
  // ends a look
  let skip = null;
  let artist = null, song = null;
  // the songs of the artist, once they are here
  let theirs = [];
  // friends decide together: { from, picks, slices, each, at }. draft: a place for each of them, as the sheet has it. from: the draft that is on the dial
  let group = null, draft = [];
  // the showdown: its rules, what it spins over, and which half it is
  let duel = null, items = null, stage = 'artist';
  let band = null;
  // the hub chooses the name that the visitor came for (show)
  let aimed = false;

  // ---------- keep playing ----------
  // the next round waits for the visitor to look at the tab again, and to close a sheet
  const gate = createTabGate();
  const player = createPlayer($('.player'), {
    onEnd: (token) => auto.end(token), onFail: (token) => auto.fail(token), onPlay: (token) => auto.play(token), onBlocked: (token) => auto.blocked(token),
  });
  const auto = createAutoAdvance({
    enabled: settings.keep.on, isActive: () => !away(), advance: () => gate.run(playOn),
    onPause: (paused) => (paused ? player.showAutoPaused(() => auto.resume()) : player.clearAutoPaused()),
  });
  settings.on('keep', ({ on }) => { if (!on) gate.cancel(); if (on !== auto.enabled) auto.setEnabled(on, { start: phase === 'watch' }); });
  settings.on('round', () => { if (phase === 'idle' && !group) idle(); });
  const mark = createMark($('.mark'), wheel);
  wheel.onChange(() => {
    if (group) return;
    // also while it waits for songs: what it asked for may not be needed any more
    if (phase === 'idle' || (phase === 'lost' && !artist)) { if (desk.busy || phase === 'lost') restart(); else idle(); }
    // the video stays, and the next spin is with this wheel
    if (phase === 'watch') { showWhich(); fitWatch(section); if (wheel.pool().includes(artist)) behind(); }
  });

  // ---------- what is written large ----------
  // block: on a phone, the height that the name has under the picture
  let shown = { text: '', at: 0 }, block = 0;
  function room() {
    const { side, short, tight, wide, head, nameW, nameB } = desk.area;
    if (!side) {
      // with the two buttons under it
      const landed = desk.state.level === 'landed', list = $('.finalists').hidden ? 0 : $('.finalists').offsetHeight + 60 + (over.textContent ? 28 : 0);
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
    // the spaces are for a reader
    nameNode.replaceChildren(...lines.flatMap((line, i) => [i ? ' ' : '', el('span', '', line)]), ...(note ? [' ', el('span', 'note', note)] : []));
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
    artists: (list) => ({
      kind: 'artists', list, count: list.length, label: (i) => bare(list[i].name), full: (i) => list[i].name,
      mark: (i) => { const letter = initial(list[i].name); return i === 0 || letter !== initial(list[i - 1].name) ? letter : null; },
    }),
    songs: (list) => ({ kind: 'songs', list, count: list.length, label: (i) => bare(list[i].t), full: (i) => list[i].t }),
    few: (list, nameOf) => ({ kind: 'few', count: list.length, label: (i) => bare(nameOf(list[i])), full: (i) => nameOf(list[i]) }),
    votes: (slices, each) => { const { count, slices: drawn, of } = votesOf(slices, each), name = (i) => of(i).pick.title; return { kind: 'votes', count, slices: drawn, of, label: name, full: name, mark: () => null }; },
    nobody: () => ({ kind: 'nobody', count: 1, label: () => '' }),
  };
  const idOf = (one) => one.id ?? one.name;
  const has = (kind, list) => band?.kind === kind && band.list.length === list.length && band.list.every((one, i) => idOf(one) === idOf(list[i]));
  /** The artists on the dial. An artist who is not on the visitor's wheel came from the Collection: then everybody is there. */
  const around = (next) => { const pool = wheel.pool(); return !next || pool.includes(next) ? pool : wheel.all; };
  function engrave(next, at, options) { band = next; return desk.engrave(next, at, options); }
  const nameOf = (item) => (stage === 'artist' ? item.name : item.t);

  Object.assign(desk.on, {
    tick(index, speed) {
      if (phase === 'watch') return;
      if (aimed && !desk.busy) { aimed = false; setHint(''); desk.hub('Spin', press); }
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
      const level = desk.area.side ? 'idle' : 'landed';
      // turned on its side
      if (stage === 'votes' && phase !== 'watch' && desk.state.level !== level) { if (phase === 'idle' && !desk.busy) gathered(); else desk.level(level); return; }
      if (aimed) aim();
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
    setName(band.full(index));
    take.textContent = chooseOf(index);
    take.hidden = false;
  }
  /** The hub chooses the name at the pointer. On a phone on its side it has room for short words only. */
  function aim() {
    const { index } = desk, next = band.list[index];
    aimed = true;
    desk.hub(chooseOf(index, desk.area.short ? 10 : 14), () => choose(next));
  }
  const chooseOf = (index, word = 20, name = band.label(index)) => (name.length > 20 || name.split(/[\s-]/).some((one) => one.length > word) ? 'Choose this one' : `Choose ${name}`);

  // ---------- the screens ----------
  function screen(watching) {
    if (watching) hide(readout); else { player.stop(); hide($('.watch')); }
    (watching ? $('.watch') : readout).hidden = false;
  }
  function reset() {
    aimed = false; // whatever comes next has a hub of its own
    hide(take);
    hide($('.finalists'));
    for (const node of section.querySelectorAll('.aside')) hide(node);
    hide(which);
    picture.hide();
    over.textContent = '';
    setHint('');
    readout.className = 'readout';
  }
  const NUMBER = ['', 'One', 'Two', 'Three', 'Four', 'Five'];
  /** What a spin does. A small wheel has fewer finalists. */
  function rules(count) {
    const { finalists, target } = ROUNDS[settings.round];
    return finalists ? `${NUMBER[Math.min(finalists, count)]} finalists. The first to ${NUMBER[target].toLowerCase()} wins, then ${of} songs.` : `Spin picks ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}, then ${noun === 'title' ? 'a song from it' : 'one of their songs'}.`;
  }
  const of = noun === 'title' ? 'its' : 'their';
  function idle() {
    phase = 'idle';
    stage = 'artist';
    duel = artist = song = null;
    screen(false);
    reset();
    const pool = wheel.pool(), one = pool.length === 1 ? pool[0] : null;
    if (one) alone(one); else if (!pool.length) engrave(bandOf.nobody()); else if (!has('artists', pool)) engrave(bandOf.artists(pool), 0);
    desk.on.turned = pool.length > 1 ? turned : null;
    desk.level('idle');
    showWhich();
    if (!pool.length) {
      const empty = wheel.on === 'mine' && !wheel.mine().length;
      desk.hub(empty ? `Choose ${noun}s` : 'Change the wheel', () => { openSheet(); });
      setHint(empty ? `Your wheel is empty. Choose the ${noun}s you want on it.` : `You have won everything of the ${noun}s on this wheel.`);
      setName(empty ? (noun === 'title' ? 'Nothing yet' : 'Nobody yet') : 'All won');
      return;
    }
    desk.hub('Spin', press);
    setHint(one ? `The one ${noun} on your wheel. Spin picks one of ${of} songs.` : rules(pool.length));
    // Somebody may be finished with a song that is not here yet: then no number is told before it comes, and the spin waits for it (begin).
    const { doubt } = wheel;
    setName(one ? one.name : doubt ? `${noun[0].toUpperCase()}${noun.slice(1)}s` : `${pool.length} ${noun}s`);
    if (doubt) wheel.settle().then(() => { if (phase === 'idle' && !group && !desk.busy) idle(); }, () => {});
  }
  /**
   * Which wheel is on, and the way to change it. Before the first spin there is nothing to choose from yet: the screen has
   * Spin. With a video it stands under it. The picks of friends have a way of their own.
   */
  function showWhich() {
    const { a, s } = cards(), known = a.length || s.length || wheel.on === 'mine' || wheel.left || wheel.mine().length;
    const place = $(phase === 'watch' ? '.after' : '.base');
    if (which.parentNode !== place) place.append(which);
    which.firstElementChild.textContent = wheelName(wheel, noun);
    which.hidden = !known || !!group;
  }
  const openSheet = () => openWheel(context, { onTogether: gather });
  which.addEventListener('click', openSheet);
  /** One artist on the wheel: their songs stand on the dial. */
  async function alone(one) {
    const mine = turn;
    if (band?.kind === 'songs' && band.artist === one) return;
    engrave(bandOf.nobody());
    try {
      const list = await songsOf(one);
      if (mine === turn && phase === 'idle' && around().length === 1 && around()[0] === one) engrave({ ...bandOf.songs(list), artist: one }, 0, { soft: true });
    } catch { /* the spin asks again, and says it when they do not come */ }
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
    else if (phase === 'lost') retry();
    else go();
  }
  /** The next step of the round, or a new one. speed: the dial was thrown by hand. */
  function go(speed = 0) {
    if (phase === 'next') return run((mine) => step(mine, { flick: speed }));
    return run((mine) => begin(mine, speed));
  }
  async function run(work) {
    const mine = ++turn;
    aimed = false;
    gate.cancel();
    auto.invalidate();
    player.clearAutoPaused();
    desk.busy = true;
    // only at rest can a name be chosen by hand
    desk.on.turned = null;
    try { await work(mine); } catch (error) {
      if (mine !== turn) return;
      console.warn('The round could not go on.', error);
      if (group) gathered(); else idle();
      setHint('The songs did not load. Check the connection, then spin again.');
    } finally { if (mine === turn) desk.busy = false; }
  }

  async function begin(mine, flick = 0, fast = false) {
    if (group) { await decide(mine, flick); return; }
    if (wheel.doubt) {
      idle();
      desk.on.turned = null;
      if (!await arrived(wheel.settle(), mine, () => go())) return;
    }
    const pool = wheel.pool();
    if (!pool.length) { idle(); return; }
    stage = 'artist';
    song = null;
    screen(false);
    reset();
    // nothing to draw: straight to their songs
    if (pool.length === 1) {
      const [one] = pool;
      if (await meet(one, mine, { ms: settings.round === 'one' ? 0 : LOOK })) await afterArtist(mine);
      return;
    }
    if (settings.round !== 'one') {
      artist = null;
      startDuel(pool);
      if (fast) await rest(mine); else await step(mine, { flick });
      return;
    }
    duel = null;
    if (!has('artists', pool)) await engrave(bandOf.artists(pool), Math.max(0, pool.indexOf(artist)), { soft: true });
    if (mine !== turn) return;
    desk.level('idle', 420);
    setName(band.full(desk.index), UNREADABLE + 1);
    say('Spinning');
    const next = any(pool), coming = fetchSongs(next);
    if (!await spin(pool.indexOf(next), mine, { least: 60, seconds: 3.4, flick })) return;
    if (!await meet(next, mine, { coming })) return;
    await songSpin(mine);
  }

  // keeps a picture that is on its way
  const pictures = new Map();
  function preload(next) {
    const portrait = portraits[next.name], src = early() ? lightPhotoOf(portrait) : photoOf(portrait);
    if (!src || pictures.has(src)) return;
    pictures.set(src, Object.assign(new Image(), { referrerPolicy: 'no-referrer', src }));
  }

  /** Ask for the songs of an artist, and then for the photo. The dial turns for three seconds: they are here when it stops. */
  function fetchSongs(next) {
    const coming = songsOf(next).then((list) => { preload(next); return list; });
    // arrived() says it, if anybody waits
    coming.catch(() => {});
    return coming;
  }
  /** What was asked for. Or null, when another turn began, or when it did not come: then the screen stays, and the hub asks again(). */
  async function arrived(coming, mine, again) {
    const slow = setTimeout(() => {
      if (mine !== turn) return;
      over.textContent = 'Getting the songs';
      desk.hub('Loading', null, { off: true });
    }, SLOW);
    try {
      const what = await coming;
      if (mine !== turn) return null;
      over.textContent = artist ? subtitle(artist) : '';
      return what;
    } catch ({ old }) {
      if (mine !== turn) return null;
      phase = 'lost';
      retry = again;
      over.textContent = old ? 'The songs have changed since you opened this page.' : 'The songs did not load. Check the connection.';
      say(over.textContent);
      if (old) desk.hub('Reload', () => location.reload()); else desk.hub('Try again', press, { retry: true });
      // friends can still name something else
      $('.group-aside').hidden = !group;
      return null;
    } finally { clearTimeout(slow); }
  }

  /**
   * The artist is there: the name, the colour, the photo or the songs. won: false when the visitor chose the name.
   * ms: how long they are looked at. again(): when their songs did not come and the visitor asks for them once more.
   */
  async function meet(next, mine, { won = true, coming = fetchSongs(next), ms = LOOK, again = () => choose(next) } = {}) {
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
    const list = await arrived(coming, mine, again);
    if (!list) return false;
    theirs = list;
    if (!away()) picture.show(artist, portraits[artist.name], theirs, { light: early() });
    if (ms) await look(ms);
    return mine === turn;
  }
  const subtitle = (a) => (a.group && a.group !== bare(a.name) ? a.group : a.bands?.length ? a.bands.join(', ') : '');

  /** One of the artist's songs. not: the song that just played. */
  async function songSpin(mine, not = null) {
    stage = 'song';
    const list = theirs, drawn = list.length > 1 ? any(list.filter((s) => s !== not)) : list[0];
    if (list.length > 1) {
      if (!has('songs', list) || not) await engrave(bandOf.songs(list), Math.max(0, list.indexOf(not)), { soft: true });
      if (mine !== turn) return;
      if (!picture.words) { over.textContent = bare(artist.name); setName(band.full(desk.index)); }
      if (!await spin(list.indexOf(drawn), mine, { least: 16, seconds: 2.4 })) return;
    }
    await finish(drawn, mine);
  }

  /** given: friends named this song, and the dial chose between them. It was not won. */
  async function finish(winner, mine, { given = false } = {}) {
    song = winner;
    // a song of nobody on the wheel can be named too
    const singer = artist ? bare(artist.name) : song.by;
    try { localStorage.setItem(config.storage + '.last', JSON.stringify({ song: bare(song.t), artist: singer })); } catch { /* the home page says how many there are instead */ }
    const isNew = !given && win('song', song.id), list = theirs.length, model = (config.songModel ?? songModel)(song, {});
    // it stands there, with who named it
    if (given) await look(LOOK);
    else if (picture.words) picture.only(song); else { over.textContent = singer; setName(song.t); }
    // a poster of one title has been there for a while
    if (!given && (list > 1 || !picture.words)) {
      if (!away()) { desk.flood(); sound.chime(); }
      await look(LOOK_SONG);
    }
    if (mine !== turn) return;
    phase = 'watch';
    screen(true);
    const another = noun === 'title' ? 'Another song from it' : singer.length > 16 ? 'Another of their songs' : `Another ${artist?.name} song`;
    writeWatch(section, { song, model, isNew, star: artist && !given ? bare(artist.name) : '', picked: group?.by, another: group ? 'Change picks' : list > 1 ? another : null });
    mark(artist);
    showWhich();
    desk.hub('Spin again', press, { dark: true });
    desk.level('watch');
    section.scrollTop = 0;
    fitWatch(section);
    if (group) engrave(bandOf.votes(group.slices, group.each), group.at, { soft: true });
    else behind();
    say(`${song.t} by ${song.by}${isNew ? '. New in your collection' : ''}`);
    // The visitor may have gone to another mode during the round: never start sound in a hidden section.
    const token = auto.begin();
    if (away()) player.cue(song.id, token); else player.play(song.id, token);
  }

  /** The wheel turns to the artist whose video plays. */
  function behind() { const list = around(artist); if (list.length > 1) engrave(bandOf.artists(list), list.indexOf(artist), { soft: true }); }

  /** The visitor chose the name: one of their songs. */
  function choose(next) {
    run(async (mine) => { if (await meet(next, mine, { won: false })) await afterArtist(mine); });
  }
  take.addEventListener('click', () => { const next = band.list[desk.index]; desk.focusHub(); choose(next); });
  const afterArtist = (mine) => { if (settings.round === 'one') return songSpin(mine); stage = 'song'; startDuel(theirs); return waitOrFinish(mine); };
  $('.share').addEventListener('click', async ({ currentTarget: button }) => {
    const singers = noun === 'title' ? song.singers?.join(', ') : '';
    button.disabled = true;
    try { say(await share({ name: artist?.name ?? song.by, song: song.t, by: singers })); button.textContent = 'Share'; }
    // no connection, and it was never asked for before
    catch { say('The picture did not come out.'); button.textContent = 'Try again'; }
    button.disabled = false;
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
  });
  $('.another').addEventListener('click', () => {
    if (group) { gather(); return; }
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
    $('.finalists').classList.remove('votes');
    renderDuel();
    engrave(stage === 'artist' ? bandOf.artists(items) : bandOf.few(items, nameOf), 0, { soft: true });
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
    // the room it has depends on the list
    setName(name);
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
  // ---------- friends decide together ----------
  const fromDraft = () => { const picks = given(draft); return { from: draft, picks, slices: slicesOf(picks) }; };
  /** The sheet in which everybody picks. What was changed in it counts, however it is closed. */
  function gather() {
    openTogether(context, {
      picks: draft, onChange: (picks) => { draft = picks.map((one) => ({ ...one })); }, onDone: () => { restart(true); desk.focusHub(); }, onLeave: group ? leave : null,
      onClose() {
        if (!group || group.from === draft) return;
        group = { ...group, ...fromDraft() };
        // a video stays: the next spin is with the new picks
        if (phase === 'idle' || phase === 'lost') gathered();
      },
    });
  }
  function leave() { draft = []; restart(); desk.focusHub(); }
  $('.change').addEventListener('click', gather);
  $('.leave').addEventListener('click', leave);
  /** A name needs more room along the rim of a phone than one above the other beside a wide window. */
  const eachOf = (picks) => (desk.area?.side ? 4 : picks.length > 4 ? 8 : 6);
  /** Their picks are on the dial, each as wide as its votes. */
  function gathered() {
    phase = 'idle';
    stage = 'votes';
    duel = artist = song = null;
    theirs = [];
    screen(false);
    reset();
    group.each = eachOf(group.picks);
    const enough = group.picks.length >= LEAST;
    // in the middle of the first one
    group.at = enough ? Math.floor(group.slices[0].votes * group.each / 2) : 0;
    readout.classList.add('duel', 'group');
    const list = $('.finalists'), { picks, slices } = group;
    list.classList.add('votes');
    list.classList.remove('decided');
    list.classList.toggle('many', slices.length > 6);
    list.replaceChildren(...slices.map((slice) => {
      const marks = el('span', 'hits', ...Array.from({ length: slice.votes }, () => el('i', 'on')));
      marks.setAttribute('role', 'img');
      marks.setAttribute('aria-label', `${slice.votes} of ${picks.length}`);
      return el('li', '', el('b', slice.pick.title.length > 20 ? 'long' : '', slice.pick.title), marks);
    }));
    list.hidden = $('.group-aside').hidden = false;
    desk.on.turned = null;
    engrave(enough ? bandOf.votes(slices, group.each) : bandOf.nobody(), group.at, { soft: true });
    desk.hub(!enough ? 'Pick more' : slices.length > 1 ? 'Spin' : 'Play', enough ? press : gather);
    desk.level(desk.area?.side ? 'idle' : 'landed', 420);
    if (!enough) { over.textContent = 'It takes two'; setName(picks.length ? '1 pick' : 'No picks'); } else if (slices.length > 1) setName(`${picks.length} picks`); else { over.textContent = 'You all picked'; setName(slices[0].pick.title); }
  }
  /** The spin: a vote is drawn, and the slice it belongs to is the one at the pointer. */
  async function decide(mine, flick) {
    if (phase !== 'idle') gathered();
    const { slices, picks, each } = group;
    // some were taken back
    if (picks.length < LEAST) return;
    if (slices.length > 1) {
      say('Spinning');
      over.textContent = '';
      // what is drawn is among these picks: none can be changed any more
      hide($('.group-aside'));
      group.at = drawTick(slices, each);
      if (!await spin(group.at, mine, { least: 40, seconds: 3.4, flick })) return;
    }
    const won = band.of(group.at), { pick } = won;
    [...$('.finalists').children].forEach((li, i) => li.classList.toggle('lead', slices[i] === won));
    $('.finalists').classList.add('decided');
    group.by = namedBy(won, picks).replace(/^Person/, 'person');
    if (slices.length > 1) over.textContent = `Picked by ${group.by}`;
    setName(pick.title);
    say(`${pick.title}, picked by ${namedBy(won, picks)}`);
    hide($('.group-aside'));
    if (!away()) { desk.flood(); sound.chime(); }
    if (pick.kind === 'artist') {
      const next = wheel.all.find((one) => one.name === pick.id), coming = fetchSongs(next);
      const theirSong = async (now, first) => { stage = 'artist'; if (await meet(next, now, { won: false, again: () => run(theirSong), ...first })) await songSpin(now); };
      await look(LOOK_SONG);
      if (mine === turn) await theirSong(mine, { coming });
      return;
    }
    const winner = await songById(pick.id);
    artist = ownerOf(winner, wheel.all) ?? null;
    theirs = [];
    await finish(winner, mine, { given: true });
  }

  /** Drop the round that runs: the dial has the wheel again, or the picks of friends. */
  function restart(together = false) { group = together ? fromDraft() : null; turn++; gate.cancel(); auto.invalidate(); player.clearAutoPaused(); desk.cancel(); skip?.(); desk.busy = false; if (group) gathered(); else idle(); }
  $('.restart').addEventListener('click', () => { restart(); desk.focusHub(); });

  /** The video has ended: the next one, without a press. */
  function playOn() {
    if (away() || phase !== 'watch') return;
    const same = !group && settings.keep.same && theirs.length > 1, before = song;
    run((mine) => (same ? again(mine, before, true) : begin(mine, 0, true)));
  }

  // ---------- a name from the Collection, while something is here ----------
  /**
   * The dial stands on this artist, and the hub chooses them: that is what the visitor came for. Once the dial is moved to
   * another name, or after this one, the hub spins again. wanted: the song it is about.
   */
  function show(next, wanted) {
    const list = around(next), at = list.indexOf(next), count = next.n;
    engrave(bandOf.artists(list), at);
    desk.on.turned = turned;
    setHint('');
    setName(band.full(at));
    aim();
    if (wanted) setHint(`“${bare(wanted.t)}” is ${count > 1 ? 'one of ' : ''}${noun === 'title' ? 'its' : 'their'} ${count > 1 ? `${count} songs` : 'one song'}.`);
  }
  const ask = $('dialog');
  // what a yes does
  let yes = null;
  function askFirst(next, spins, act) {
    const name = bare(next.name), video = phase === 'watch', go = spins ? `spin for ${name}` : `go to ${name}`;
    $('#dropTitle').textContent = group ? 'Drop your picks?' : video ? 'Leave this video?' : 'End this showdown?';
    $('#dropWhat').textContent = group ? group.picks.length === 1 ? '1 pick is on the dial.' : `${group.picks.length} picks are on the dial.` : video ? `“${bare(song.t)}” is still here.` : stage === 'song' ? `${bare(artist.name)} is chosen, and the song is next.` : 'The finalists so far will be gone.';
    $('dialog [data-close]').textContent = group ? 'Keep the picks' : video ? 'Keep the video' : 'Keep the showdown';
    $('dialog .yes').textContent = group ? `Drop them, ${go}` : video ? `Leave it, ${go}` : `End it, ${go}`;
    yes = act;
    if (!ask.open) ask.showModal();
  }
  ask.addEventListener('click', ({ target }) => {
    const act = target.closest('.yes') && yes;
    if (target !== ask && !target.closest('button')) return;
    ask.close();
    // the dialog gives the keyboard back to what had it, which may be the tab of the Collection
    desk.focusHub();
    act?.();
  });
  // Escape comes here only
  ask.addEventListener('close', () => { yes = null; desk.focusHub(); });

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
      // once for each press: a refresh or the back button stays quiet
      history.replaceState(history.state, '', '#roulette');
      // from Settings. While picks of friends are on the dial, the way to change them
      if (payload === 'wheel') { if (group) gather(); else openSheet(); return; }
      const [, what, name] = /^(a|s|spin)\.(.*)$/s.exec(decoded(payload)) ?? [], wanted = what === 's' ? await find(name) : null;
      if (away()) return;
      const next = wanted ? ownerOf(wanted, wheel.all) : wheel.all.find((a) => a.name === name);
      // a song of nobody on the dial is won there
      if (!next) { if (wanted) location.replace(`#top100=${encodeURIComponent(`s.${wanted.id}`)}`); return; }
      const spins = what === 'spin', act = () => { restart(); if (spins) choose(next); else show(next, wanted); };
      // A spin takes the place of the video, like "Spin again" does.
      if (phase === 'watch' ? !spins || group : duel || group) askFirst(next, spins, act); else act();
    },
    /** Off screen: the dial is at rest on its result. One spin ends unseen and its video waits; a showdown waits where it is. */
    stop() {
      ask.close();
      gate.cancel();
      // drops a pending advance, keeps the video's attempt
      auto.setEnabled(settings.keep.on, { start: false });
      player.pause();
      desk.land();
      skip?.();
    },
  };
}
