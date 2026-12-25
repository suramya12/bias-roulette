// Starts a side: loads its data, builds the context every mode gets, and switches between the modes.
// The modes are in modes.js, with the interface they share. The Collection is in collection.js.
import * as G from './game.js';
import { makeCard, songModel, artistModel, setCardImage, creditLine } from './cards.js';
import { createPlayer } from './player.js';
import { getMode, parseHash } from './modes.js';
import { renderShell, showMode, showCount } from './shell.js';
import { createCollection } from './collection.js';
import { collectible } from './deck.js';
import { createSavedCards } from './saved-cards.js';
import { loadRound } from './round.js';
import { Sound } from '../../src/sound.js';
import { CREDIT_HOSTS, IMAGE_HOSTS, isVideoId, safeUrl } from '../../src/validation.js';
import * as passport from '../../src/passport.js';
import { showToast } from '../../src/toast.js';

const $ = (s) => document.querySelector(s);
let config;
export async function start(options) {
  config = options;
  try { localStorage.setItem('bias-roulette.lastSide', config.side); } catch {}
  await ownFont();
  await pause(); // the shell and its first layout are a task of their own, apart from the scripts
  renderShell(config);
  setupGenreMenu();
  await boot();
}

function setupGenreMenu() {
  const menu = $('#genre');
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#genre')) menu.open = false; });
  // The side you are on: close the menu and stay in this mode.
  menu.querySelector('[aria-current=page]').addEventListener('click', (e) => {
    e.preventDefault();
    menu.open = false;
    menu.querySelector('summary').focus();
  });
}

async function loadJson(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
}

let portraitsReady;
async function boot() {
  const actions = [...document.querySelectorAll('.top .toggle button'), $('#openBinder')];
  portraitsReady = loadJson('data/portraits.json').catch(() => null);
  actions.forEach((button) => { button.disabled = true; });
  let data;
  try {
    data = await loadJson('data/data.json');
    if (!Array.isArray(data?.artists) || !Array.isArray(data?.songs)) throw new Error('Invalid game data');
    config.prepare?.(data);
  } catch (error) {
    console.warn(`Could not load ${config.label ?? 'Pop'} game data.`, error);
    const p = Object.assign(document.createElement('p'), { className: 'sub', role: 'status' });
    const retry = Object.assign(document.createElement('button'), { className: 'ghost', type: 'button', textContent: 'Retry' });
    retry.addEventListener('click', () => { p.remove(); boot(); });
    p.append('Could not load the game data. ', retry);
    $('main').prepend(p);
    return;
  }
  await pause();
  await init(data);
  actions.forEach((button) => { button.disabled = false; });
}

/** Let the browser draw and answer: the start is several short tasks, not one long one. */
const pause = () => new Promise((resolve) => { setTimeout(resolve); });

/**
 * Wait for the site's font, but not for long. Text laid out before it is there makes the browser open a system font
 * for every weight on the page, all inside the first layout, and then lay the page out again.
 */
const FONT_WAIT = 300;
const ownFont = () => Promise.race([
  Promise.resolve(document.fonts?.load('1rem Outfit')).catch(() => {}),
  new Promise((resolve) => { setTimeout(resolve, FONT_WAIT); }),
]);

async function init(data) {
  const portraits = Object.create(null);
  const songsById = new Map(data.songs.map((s) => [s.id, s]));
  const songsOf = (a) => G.wheelSongs(a, songsById, 99);
  // What can be won here (deck.js): the wheel's artists and every song a mode can award.
  // The Collection, the header count and the Passport all count against this, like the hub does.
  const deck = collectible(data, config.pool);

  // ---------- collected cards (localStorage) ----------
  const KEY = config.storage + '.collection.v1';
  const saved = createSavedCards(KEY);
  // A card whose song or artist left the catalogue stays saved, and is not counted:
  // it comes back when a later data update brings the song back.
  const inDeck = { artist: new Set(deck.artists.map((a) => a.name)), song: new Set(deck.songs.map((s) => s.id)) };
  const count = () => {
    const { a, s } = saved.cards();
    return a.filter((n) => inDeck.artist.has(n)).length + s.filter((id) => inDeck.song.has(id)).length;
  };
  function reportPassport() {
    passport.report(config.side, { owned: count(), total: deck.artists.length + deck.songs.length, ids: saved.cards().s.filter(isVideoId) });
    passport.loadSets().then((sets) => {
      for (const set of passport.checkSets(sets).completed) showToast(`Set complete: ${set.name}`);
    });
  }
  function win(kind, id) {
    const isNew = saved.add(kind, id);
    showCount(count());
    reportPassport();
    return isNew;
  }
  /** Cards from another tab, or from before this page went into the back/forward cache. */
  function refresh() {
    saved.sync();
    showCount(count());
  }
  addEventListener('storage', (e) => { if (e.key === KEY) refresh(); });

  // ---------- cards ----------
  const artistCard = (a, o) => {
    const model = config.artistModel ?? artistModel;
    return makeCard(model(a, portraits[a.name], songsOf(a)), o);
  };
  const songCard = (s, o) => makeCard(config.songModel ? config.songModel(s, o) : songModel(s), o);

  // ---------- sound (header button, shared by every mode) ----------
  let soundOn = true;
  try { soundOn = localStorage.getItem(config.storage + '.sound') !== 'off'; } catch {}
  const sound = new Sound(soundOn);
  function renderSound() {
    const label = sound.enabled ? 'Sound on' : 'Sound off';
    $('#sound span').textContent = label;
    $('#sound').setAttribute('aria-label', label);
    $('#sound').dataset.on = String(sound.enabled);
  }
  $('#sound').addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    if (sound.enabled) sound.unlock();
    try { localStorage.setItem(config.storage + '.sound', sound.enabled ? 'on' : 'off'); } catch {}
    renderSound();
  });
  renderSound();

  await pause();
  // ---------- modes ----------
  // Decided before a mode can award the first card: that card must not make a new visitor look like an old one.
  reportPassport();
  const round = loadRound(passport.summary().totalOwned > 0);
  const context = Object.freeze({
    side: config.side, config, data, deck, songsById, portraits, round, win,
    owns: (kind, id) => saved.cards()[kind === 'artist' ? 'a' : 's'].includes(id),
    sound, songCard, artistCard, createPlayer,
  });
  const mounted = new Set();
  let current = null;
  function setMode({ id, payload = null }, { scroll = false } = {}) {
    const previous = current;
    current = id;
    showMode(id);
    if (previous && previous !== id) getMode(previous).stop();
    // A new mode starts at its title, not at the old mode's scroll offset (which hid it under the header).
    if (scroll && previous !== id && globalThis.scrollY > 0) globalThis.scrollTo?.({ top: 0, behavior: 'instant' });
    if (payload == null) history.replaceState(null, '', '#' + id);
    if (!mounted.has(id)) {
      mounted.add(id);
      getMode(id).mount(document.getElementById(id), context);
    }
    getMode(id).resume(payload);
  }
  const tabs = [...document.querySelectorAll('.top .toggle button')];
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => { if (tab.dataset.mode !== current) setMode({ id: tab.dataset.mode }, { scroll: true }); });
    tab.addEventListener('keydown', (event) => {
      const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next == null) return;
      event.preventDefault();
      const target = tabs[(next + tabs.length) % tabs.length];
      target.click();
      target.focus();
    });
  });

  const collection = createCollection({ context, cards: saved.sync });

  // ---------- photos and their credits (the list is built when opened) ----------
  function renderCredits() {
    if (!$('#credits').open || $('#creditList').children.length) return;
    const frag = document.createDocumentFragment();
    for (const [name, p] of Object.entries(portraits).sort(([a], [b]) => a.localeCompare(b))) {
      const li = document.createElement('li');
      if (!p) continue;
      const href = safeUrl(p.page, CREDIT_HOSTS);
      const text = p.mv ? 'still from an official music video' : `${p.author}, ${p.license}`;
      const credit = href ? Object.assign(document.createElement('a'), {
        href, target: '_blank', rel: 'noopener noreferrer', textContent: text,
      }) : text;
      li.append(`${name}: `, credit, p.mv ? '' : ' (cropped)');
      frag.append(li);
    }
    $('#creditList').replaceChildren(frag);
  }
  $('#credits').addEventListener('toggle', renderCredits);
  portraitsReady.then((index) => {
    if (!index || typeof index !== 'object' || Array.isArray(index)) return;
    Object.assign(portraits, index);
    // Cards drawn before the photos were there show a video still: give them their photo and its credit.
    document.querySelectorAll('.card[data-kind="artist"]').forEach((card) => {
      const portrait = portraits[card.dataset.id];
      const img = safeUrl(portrait?.img, IMAGE_HOSTS);
      if (!img || !card.querySelector('.art')) return;
      setCardImage(card, { kind: 'artist', title: card.dataset.id, img, yt: portrait.mv });
      if (card.nextElementSibling?.matches('.credit')) card.nextElementSibling.replaceWith(creditLine(portrait));
    });
    renderCredits();
  });

  // ---------- start ----------
  showCount(count());
  await pause(); // nothing below may be cut in two: a listener that is there needs a mode that is there
  addEventListener('hashchange', () => setMode(parseHash(location.hash)));
  addEventListener('pagehide', () => { getMode(current).stop(); collection.stop(); });
  addEventListener('pageshow', (e) => { if (e.persisted) { refresh(); setMode(parseHash(location.hash)); } });
  setMode(parseHash(location.hash));
}
