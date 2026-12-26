// Starts a side: opens its catalogue (load.js), builds the context every mode gets, and switches between the modes.
// The modes are in modes.js, with the interface they share. The dial and the hub they stand on are in stage.js.
import { artistModel, button, el, makeCard, setCardImage, songModel } from './cards.js';
import { createPlayer } from './player.js';
import { getMode, listModes, parseHash } from './modes.js';
import { lighten } from './picture.js';
import { closeSheets, renderShell, showMode } from './shell.js';
import { createStage, measure } from './stage.js';
import { buildSettings, createSettings } from './settings.js';
import { openCatalogue } from './load.js';
import { createSavedCards } from './saved-cards.js';
import { scrollFromAround } from './scroll-keys.js';
import { createWheel } from './picks/wheel.js';
import { byLetter } from './type.js';
import { Sound } from '../../src/sound.js';
import { isVideoId } from '../../src/validation.js';
import * as passport from '../../src/passport.js';
import { showToast } from '../../src/toast.js';

const $ = (s) => document.querySelector(s);
let config, stage, sound, settings, catalogue;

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
  buildSettings($('#settingsBody'), { config, settings, photos: () => catalogue?.photos().then(() => catalogue.portraits) });
  stage = createStage({ canvas: $('#dial'), hub: $('#hub'), tuner: $('#tuner') }, { sound, view });
  // The dial stands where the mode wants it, before there is anything to put on it.
  for (const { id, level = 'list', hub = '' } of listModes()) { const desk = stage.desk({ id }); desk.level(level); desk.hub(hub, null, { off: true }); }
  stage.show({ id: parseHash(location.hash).id });
  await boot();
}

async function boot() {
  const tabs = [...document.querySelectorAll('.top .toggle button')];
  tabs.forEach((tab) => { tab.disabled = true; });
  const loading = el('p', 'notice loading', 'Loading');
  $('main').append(loading);
  const whole = { reached() {} }; // what happens when every song is here: init() says it
  try {
    catalogue = await openCatalogue({ pool: config.pool, prepare: config.prepare, onWhole: () => whole.reached() });
    await config.carryOver?.(catalogue);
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
  await init(whole);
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

/** ms: the first video has the connection to itself for a moment. */
const AFTER_VIDEO = 2500;

async function init(whole) {
  // What can be won here (deck.js): the artists on the dial and every song a mode can award.
  // The Collection and the Passport count against this, like the home page does.
  const { artists, portraits, counts, songsOf, allSongs, songById } = catalogue;

  // ---------- collected cards (localStorage) ----------
  const KEY = config.storage + '.collection.v1';
  const saved = createSavedCards(KEY);
  // A card whose song or artist left the catalogue stays saved, and is not counted:
  // it comes back when a later data update brings the song back.
  // Which songs left is known when all of them are here (null until then). Nearly all are still there, so until then they count.
  const names = new Set(artists.map((a) => a.name));
  const cards = () => {
    const { a, s } = saved.cards();
    return { a: a.filter((n) => names.has(n)), s: s.filter((id) => catalogue.has(id) !== false) };
  };
  function reportPassport() {
    const { a, s } = cards();
    passport.report(config.side, { owned: a.length + s.length, total: counts.artists + counts.songs, ids: saved.cards().s.filter(isVideoId) });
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
  const wheel = createWheel({ key: wheelKey, artists: byLetter(artists, (a) => a.name), cards, known: catalogue.known, allSongs });
  /** Cards from another tab, or from before this page went into the back/forward cache. */
  function refresh() {
    saved.sync();
    wheel.sync();
    getMode(current).refresh?.();
  }
  addEventListener('storage', (e) => { if (e.key === KEY) refresh(); else if (e.key === wheelKey) wheel.sync(); });

  // ---------- cards ----------
  const onCard = (model, portrait) => (sparing() ? lighten(model, portrait) : model);
  const artistCard = (a) => makeCard(onCard((config.artistModel ?? artistModel)(a, portraits[a.name], []), portraits[a.name]));
  const songCard = (s) => makeCard((config.songModel ?? songModel)(s, {}));

  /** Every photo. Cards drawn before the photos were there show a name: they get their photo now. */
  const photos = () => catalogue.photos().then(() => {
    document.querySelectorAll('.card[data-kind="artist"]').forEach((card) => {
      const portrait = portraits[card.dataset.id];
      if (portrait?.img && !portrait.mv && !card.querySelector('.pic img')) setCardImage(card, onCard({ kind: 'artist', title: card.dataset.id, img: portrait.img }, portrait));
    });
  });

  let current = null; // the mode on screen
  // ---------- the rest of the catalogue ----------
  // It comes by itself once a video plays: until then the connection is for what the visitor waits for. Also when the video
  // failed, or somebody without YouTube would never have a Collection for the train. Who saves data gets it only on a press.
  let asked = false;
  const rest = () => {
    if (asked) return;
    asked = true;
    Promise.all([allSongs(), photos()]).then(
      () => { dispatchEvent(new Event('catalogue')); }, // for the offline copy (scripts/pwa/client.js)
      () => { asked = false; }, // the next video tries again, and so does whoever needs it
    );
  };
  const saving = () => !!navigator.connection?.saveData;
  let played = false, kept = false; // kept: an earlier visit has left every song and photo list in this browser
  const early = () => !played || saving();
  /** For the cards of what is won. Whoever comes back has them as they were, with their photos. */
  const sparing = () => saving() || (!played && !kept);
  const afterVideo = () => {
    const first = !played;
    played = true;
    if (saving()) return;
    if (!asked) setTimeout(rest, AFTER_VIDEO); else if (first) photos().catch(() => {}); // cards that waited for it
  };
  whole.reached = () => {
    reportPassport();
    if (current) getMode(current).refresh?.();
    if (!saving()) rest(); // the photos too
  };

  await pause();
  // ---------- modes ----------
  reportPassport();
  const context = Object.freeze({
    side: config.side, config, deck: Object.freeze({ artists }), top: catalogue.top, counts, updated: catalogue.updated,
    songsOf, allSongs, songById, portraits, photos, early, settings, round: settings.round, win, cards, wheel,
    owns: (kind, id) => saved.cards()[kind === 'artist' ? 'a' : 's'].includes(id),
    sound, songCard, artistCard, desk: (section) => stage.desk(section),
    createPlayer: (host, on) => createPlayer(host, {
      ...on, onStart: () => stage.clear(), onGone: keepFocus,
      onPlay: (...of) => { afterVideo(); on?.onPlay?.(...of); }, onFail: (...of) => { afterVideo(); on?.onFail?.(...of); },
    }),
    /** What a spin came to, as a picture to send: { name, song, by }. Its code comes when it is asked for. -> what to tell the visitor */
    share: async (result) => (await import('../../src/share-card.js')).shareResult({ side: config.side, ...result }),
  });
  const mounted = new Set();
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

  // ---------- start ----------
  // nothing below may be cut in two: a listener that is there needs a mode that is there
  await pause();
  addEventListener('hashchange', () => {
    closeSheets();
    setMode(parseHash(location.hash));
    // the browser drops the focus when the address changes, with Back too
    const { activeElement: held } = document;
    if (held === document.body || !held.checkVisibility()) keepFocus();
  });
  addEventListener('pagehide', () => getMode(current).stop());
  addEventListener('pageshow', (e) => { if (e.persisted) { refresh(); setMode(parseHash(location.hash)); } });
  setMode(parseHash(location.hash));
  // What is here from an earlier visit costs nothing, so then every song is known from the start.
  // Nobody waits for this look: the tabs answer once init() is done.
  catalogue.stored().then((copied) => { kept = copied; if (copied) ('requestIdleCallback' in globalThis ? requestIdleCallback : setTimeout)(rest); }, () => {});
}
