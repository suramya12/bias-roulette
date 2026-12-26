// Starts a side: loads its data, builds the context every mode gets, and switches between the modes.
// The modes are in modes.js, with the interface they share. The dial and the hub they stand on are in stage.js.
import * as G from './game.js';
import { artistModel, button, el, makeCard, setCardImage, songModel } from './cards.js';
import { createPlayer } from './player.js';
import { getMode, listModes, parseHash } from './modes.js';
import { renderShell, showMode } from './shell.js';
import { createStage, measure } from './stage.js';
import { buildSettings, createSettings } from './settings.js';
import { collectible } from './deck.js';
import { createSavedCards } from './saved-cards.js';
import { scrollFromAround } from './scroll-keys.js';
import { createWheel } from './picks/wheel.js';
import { byLetter } from './type.js';
import { Sound } from '../../src/sound.js';
import { isVideoId } from '../../src/validation.js';
import * as passport from '../../src/passport.js';
import { showToast } from '../../src/toast.js';

const $ = (s) => document.querySelector(s);
let config, stage, sound, settings;
const portraits = Object.create(null);

/** What had the keyboard goes away: the keyboard goes on at the hub or, where there is none, at the tab of the mode. */
function keepFocus() {
  const next = [$('#hub'), $('.top [aria-selected=true]'), $('#musicOpen')].find((node) => node.checkVisibility() && !node.disabled);
  next.focus({ preventScroll: true });
}

export async function start(options) {
  config = options;
  try { localStorage.setItem('bias-roulette.lastSide', config.side); } catch {}
  await ownFont();
  // the shell and its first layout are a task of their own, apart from the scripts
  await pause();
  const view = measure();
  renderShell(config);
  settings = createSettings(config);
  sound = new Sound(settings.sound);
  settings.on('sound', (on) => { sound.enabled = on; if (on) sound.unlock(); });
  buildSettings($('#settingsBody'), { config, settings, portraits });
  stage = createStage({ canvas: $('#dial'), hub: $('#hub'), tuner: $('#tuner') }, { sound, view });
  // The dial stands where the mode wants it, before there is anything to put on it.
  for (const { id, level = 'list', hub = '' } of listModes()) { const desk = stage.desk({ id }); desk.level(level); desk.hub(hub, null, { off: true }); }
  stage.show({ id: parseHash(location.hash).id });
  await boot();
}

async function loadJson(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
}

let portraitsReady;
async function boot() {
  const tabs = [...document.querySelectorAll('.top .toggle button')];
  portraitsReady = loadJson('data/portraits.json').catch(() => null);
  tabs.forEach((tab) => { tab.disabled = true; });
  const loading = el('p', 'notice loading', 'Loading');
  $('main').append(loading);
  let data;
  try {
    data = await loadJson('data/data.json');
    if (!Array.isArray(data?.artists) || !Array.isArray(data?.songs)) throw new Error('Invalid game data');
    config.prepare?.(data);
  } catch (error) {
    console.warn(`Could not load ${config.label ?? 'Pop'} game data.`, error);
    loading.remove();
    const notice = el('p', 'notice', el('strong', '', 'The names did not load.'), ' Check the connection, then ');
    notice.setAttribute('role', 'status');
    const retry = button('text-btn', 'Retry', () => { keepFocus(); notice.remove(); boot(); });
    notice.append(retry);
    $('main').append(notice);
    return;
  }
  await pause();
  loading.remove();
  await init(data);
  tabs.forEach((tab) => { tab.disabled = false; });
}

/** Let the browser draw and answer: the start is several short tasks, not one long one. */
const pause = () => new Promise((resolve) => { setTimeout(resolve); });

/**
 * Wait for the site's font, but not for long. Text laid out before it is there makes the browser open a system font
 * for every weight on the page, all inside the first layout, and then lay the page out again.
 */
const FONT_WAIT = 300;
const ownFont = () => Promise.race([
  Promise.resolve(document.fonts?.load('1rem "Instrument Sans"')).catch(() => {}),
  new Promise((resolve) => { setTimeout(resolve, FONT_WAIT); }),
]);

async function init(data) {
  const songsById = new Map(data.songs.map((s) => [s.id, s]));
  const songsOf = (a) => G.wheelSongs(a, songsById, 99);
  // What can be won here (deck.js): the artists on the dial and every song a mode can award.
  // The Collection and the Passport count against this, like the home page does.
  const deck = collectible(data, config.pool);

  // ---------- collected cards (localStorage) ----------
  const KEY = config.storage + '.collection.v1';
  const saved = createSavedCards(KEY);
  // A card whose song or artist left the catalogue stays saved, and is not counted:
  // it comes back when a later data update brings the song back.
  const inDeck = { artist: new Set(deck.artists.map((a) => a.name)), song: new Set(deck.songs.map((s) => s.id)) };
  const cards = () => {
    const { a, s } = saved.cards();
    return { a: a.filter((n) => inDeck.artist.has(n)), s: s.filter((id) => inDeck.song.has(id)) };
  };
  function reportPassport() {
    const { a, s } = cards();
    passport.report(config.side, { owned: a.length + s.length, total: deck.artists.length + deck.songs.length, ids: saved.cards().s.filter(isVideoId) });
    passport.loadSets().then((sets) => {
      for (const set of passport.checkSets(sets).completed) showToast(`Set complete: ${set.name}`);
    });
  }
  function win(kind, id) {
    const isNew = saved.add(kind, id);
    reportPassport();
    return isNew;
  }
  // ---------- which artists the dial has (picks/wheel.js) ----------
  const wheelKey = config.storage + '.wheel.v1';
  const wheel = createWheel({ key: wheelKey, artists: byLetter(deck.artists, (a) => a.name), cards });
  /** Cards from another tab, or from before this page went into the back/forward cache. */
  function refresh() {
    saved.sync();
    wheel.sync();
    getMode(current).refresh?.();
  }
  addEventListener('storage', (e) => { if (e.key === KEY) refresh(); else if (e.key === wheelKey) wheel.sync(); });

  // ---------- cards ----------
  const artistCard = (a) => makeCard((config.artistModel ?? artistModel)(a, portraits[a.name], songsOf(a)));
  const songCard = (s) => makeCard((config.songModel ?? songModel)(s, {}));

  await pause();
  // ---------- modes ----------
  reportPassport();
  const context = Object.freeze({
    // How a mode asks for songs. Not every song has to be in memory: wait for the answer, and look nothing up in `data` yourself.
    //   top: the Top 100, in rank order. songsOf(artist): the songs of one artist. allSongs(): every song that can be won here.
    top: Object.freeze(G.top100(data.songs)), songsOf: async (artist) => songsOf(artist), allSongs: async () => deck.songs,
    side: config.side, config, data, deck, songsById, portraits, settings, round: settings.round, win, cards, wheel,
    owns: (kind, id) => saved.cards()[kind === 'artist' ? 'a' : 's'].includes(id),
    sound, songCard, artistCard, createPlayer: (host, on) => createPlayer(host, { ...on, onStart: () => stage.clear(), onGone: keepFocus }), desk: (section) => stage.desk(section),
    /** What a spin came to, as a picture to send: { name, song, by }. Its code comes when it is asked for. -> what to tell the visitor */
    share: async (result) => (await import('../../src/share-card.js')).shareResult({ side: config.side, ...result }),
  });
  const mounted = new Set();
  let current = null;
  function setMode({ id, payload = null }) {
    const previous = current;
    current = id;
    showMode(id);
    if (previous && previous !== id) getMode(previous).stop();
    stage.show({ id });
    if (payload == null) history.replaceState(null, '', '#' + id);
    if (!mounted.has(id)) {
      mounted.add(id);
      const section = document.getElementById(id);
      getMode(id).mount(section, context);
      // the header and the hub do not scroll: their scrolling keys go to the section
      scrollFromAround(document, section);
    }
    getMode(id).resume(payload);
  }
  const tabs = [...document.querySelectorAll('.top .toggle button')];
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => { if (tab.dataset.mode !== current) setMode({ id: tab.dataset.mode }); });
    tab.addEventListener('keydown', (event) => {
      const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next == null) return;
      event.preventDefault();
      const target = tabs[(next + tabs.length) % tabs.length];
      target.click();
      target.focus();
    });
  });

  portraitsReady.then((index) => {
    if (!index || typeof index !== 'object' || Array.isArray(index)) return;
    Object.assign(portraits, index);
    // Cards drawn before the photos were there show a name: give them their photo.
    document.querySelectorAll('.card[data-kind="artist"]').forEach((card) => {
      const portrait = portraits[card.dataset.id];
      if (portrait?.img && !portrait.mv) setCardImage(card, { kind: 'artist', title: card.dataset.id, img: portrait.img });
    });
  });

  // ---------- start ----------
  // nothing below may be cut in two: a listener that is there needs a mode that is there
  await pause();
  addEventListener('hashchange', () => {
    setMode(parseHash(location.hash));
    // the browser drops the focus when the address changes, with Back too
    const { activeElement: held } = document;
    if (held === document.body || !held.checkVisibility()) keepFocus();
  });
  addEventListener('pagehide', () => getMode(current).stop());
  addEventListener('pageshow', (e) => { if (e.persisted) { refresh(); setMode(parseHash(location.hash)); } });
  setMode(parseHash(location.hash));
}
