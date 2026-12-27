// "K-pop Top 100" mode: a ring of photocards on a concert stage. Pull one and it flies out,
// flips over as a holographic card, the lightstick crowd turns its colour and the MV plays.
// Data comes from data/charts.json (built by scripts/charts.mjs).

import { cryptoInt } from './game.js';
import { VideoPlayer } from './player.js';
import * as fx from './fx.js';
import { makeCard, songCard, playIn, collection, openBinder } from './card.js';
import { artNode, isArtLoaded } from './art.js';
import { PullMachine } from './pull-machine.js';
import { createAutoAdvance } from './auto-advance.js';
import { isVideoId, videoThumbnail } from './validation.js';
import * as passport from './passport.js';
import { showToast } from './toast.js';
export { showToast };

const $ = (id) => document.getElementById(id);
const CANDY = ['#ff4fa3', '#ffe45c', '#6ff2c8', '#b693ff', '#7fd0ff'];
let chartFetch = null;
/** data/charts.json, fetched once and shared by both screens. */
export const loadChartData = () => (chartFetch ??= fetch(new URL('../data/charts.json', import.meta.url), { cache: 'no-cache' })
  .then((r) => { if (!r.ok) throw new Error('charts'); return r.json(); })
  .then((data) => {
    if (!Array.isArray(data?.top) || !Array.isArray(data?.newbie)) throw new Error('Invalid chart data');
    return data;
  })
  .catch((e) => { chartFetch = null; throw e; }));

export function chartRange(value) {
  if (value === 10 || value === '10') return 10;
  if (value === 50 || value === '50') return 50;
  return 100;
}
export const short = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e10 ? 1 : 2)}B` : `${Math.round(n / 1e6)}M`);
export const tierOf = (rank) => (!rank || rank > 100 ? 'common' : rank <= 10 ? 'legend' : rank <= 30 ? 'epic' : 'rare');
const overall = (s) => s.overall ?? s.rank;
const TIER_LABEL = { legendary: 'LEGEND', epic: 'EPIC', rare: 'RARE', common: 'COMMON' };

/** A stable, bright colour per artist. */
export function colorOf(artist) {
  let h = 0;
  for (const ch of artist) h = (h * 31 + ch.codePointAt(0)) % 360;
  return hslToRgb(h, 0.95, 0.64);
}
function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}
/** "#rrggbb" or "rgb(r, g, b)" -> [r, g, b] */
export const toRgb = (c) => (c.startsWith('#') ? hexToRgb(c) : c.match(/d+/g).slice(0, 3).map(Number));
const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const css = ([r, g, b]) => `rgb(${r}, ${g}, ${b})`;
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}



// ---------- lightstick crowd ----------
export class Crowd {
  #hype = 0;

  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sticks = [];
    this.pulse = -1e9;
    this.running = false;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  get hype() { return this.#hype; }
  set hype(value) {
    const next = Number(value) || 0;
    if (next === this.#hype) return;
    this.#hype = next;
    if (next <= 0 && this.running) this.#tick();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = r.width; this.h = r.height;
    const old = this.sticks;
    this.sticks = [];
    for (let row = 0; row < 3; row++) {
      const gap = 13 + row * 7;
      for (let x = (row % 2) * gap / 2 - 4; x < this.w + 8; x += gap) {
        const i = this.sticks.length;
        const c = old[i]?.to || hexToRgb(CANDY[i % CANDY.length]);
        this.sticks.push({ x: x + (Math.random() - 0.5) * 6, row, phase: Math.random() * 6.28, from: c, to: c, at: 0, delay: 0 });
      }
    }
    if (!this.running || this.#hype > 0) this.draw(performance.now());
  }

  /** Sweep a colour across the crowd from left to right (null = mixed candy colours). */
  setColor(rgb) {
    const now = performance.now();
    this.sticks.forEach((s, i) => {
      s.from = this.colorAt(s, now);
      s.to = rgb || hexToRgb(CANDY[i % CANDY.length]);
      s.at = now;
      s.delay = (s.x / Math.max(this.w, 1)) * 700;
    });
    this.pulse = now;
    if (!this.running) this.draw(now + 2000);
  }

  colorAt(s, now) {
    const t = Math.max(0, Math.min(1, (now - s.at - s.delay) / 350));
    return t >= 1 ? s.to : mix(s.from, s.to, t);
  }

  start() {
    if (fx.prefersReducedMotion() || fx.isLite()) { this.draw(performance.now() + 2000); return; }
    this.running = true;
    if (!this.io && typeof IntersectionObserver === 'function') { // no drawing while scrolled out of view
      this.onScreen = true;
      this.io = new IntersectionObserver(([e]) => { this.onScreen = e.isIntersecting; if (this.onScreen) this.#tick(); });
      this.io.observe(this.canvas);
    }
    this.#tick();
  }

  #tick() {
    if (this.ticking || !this.running || this.onScreen === false || this.#hype > 0) return;
    this.ticking = true;
    let last = 0;
    const loop = (t) => {
      if (!this.running || this.onScreen === false || this.#hype > 0 || fx.isLite()) {
        this.ticking = false;
        if (fx.isLite()) { this.running = false; this.draw(t + 2000); }
        return;
      }
      if (t - last >= 30) { last = t; this.draw(t); } // ~30 fps is plenty for swaying light sticks
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }

  draw(now) {
    const { ctx, w, h } = this;
    if (!w) return;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const speed = 0.0022 + this.hype * 0.006;
    const amp = 4 + this.hype * 7;
    const since = now - this.pulse;
    for (const s of this.sticks) {
      const size = 2.2 + s.row * 1.5;
      const base = h * (0.3 + s.row * 0.24);
      // A "wave" ripples from left to right after each reveal.
      const wave = since < 2200 ? Math.max(0, Math.sin(Math.min(Math.PI, (since - (s.x / w) * 900) / 260))) * 16 : 0;
      const sway = Math.sin(now * speed + s.phase + s.x * 0.015) * amp;
      const x = s.x + sway * 0.6;
      const y = base - Math.abs(sway) * 0.4 - wave;
      const c = this.colorAt(s, now);
      const alpha = 0.45 + s.row * 0.22;
      ctx.strokeStyle = `rgba(255,255,255,${0.12 + s.row * 0.08})`;
      ctx.lineWidth = 1 + s.row * 0.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - sway * 0.25, y + size * 5); ctx.stroke();
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${0.12 * alpha})`;
      ctx.beginPath(); ctx.arc(x, y, size * 3.2, 0, 6.283); ctx.fill();
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${0.4 * alpha})`;
      ctx.beginPath(); ctx.arc(x, y, size * 1.7, 0, 6.283); ctx.fill();
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
      ctx.beginPath(); ctx.arc(x, y, size, 0, 6.283); ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${0.7 * alpha})`;
      ctx.beginPath(); ctx.arc(x, y, size * 0.45, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

// ---------- the mode ----------
export class Charts {
  constructor({ sound, store }) {
    this.sound = sound;
    this.store = store;
    this.data = null;
    this.list = store.get('chart.list', 'pro') === 'new' ? 'new' : 'pro';
    this.range = chartRange(store.get('chart.range', '100'));
    this.recent = [];
    this.active = false;
    this.pendingDrop = false;
    this.forcedSong = null;
    this.auto = createAutoAdvance({
      enabled: store.get('chart.auto', 'off') === 'on',
      isActive: () => this.active && !$('charts').hidden,
      advance: ({ hidden }) => this.machine.pull({ short: true, immediate: hidden }),
      onPause: (paused) => {
        if (paused) this.player.showAutoPaused(() => this.auto.resume());
        else this.player.clearAutoPaused();
        this.#renderAuto();
      },
    });
    this.player = new VideoPlayer({
      box: $('stageBox'), mountId: 'stagePlayer', overlay: $('stageOverlay'), fallback: $('stageFallback'),
      message: $('stageMsg'), link: $('stageLink'), hint: $('stageHint'),
      onEnd: (token) => this.auto.end(token),
      onFail: (token) => this.auto.fail(token),
      onPlay: (token) => this.auto.play(token),
      onBlocked: (token) => this.auto.blocked(token),
    });
    this.crowd = new Crowd($('crowd'));
    this.machine = new PullMachine({
      ring: $('ring'), hit: $('ringBtn'), buttons: [$('pullBtn')], sound,
      renderSlot: (card, song) => this.#renderSlot(card, song),
      isLoaded: (song) => isArtLoaded(songCard(song).art),
      tierOf: (song) => { const tier = tierOf(overall(song)); return tier === 'legend' ? 'legendary' : tier; },
      onPull: () => { this.crowd.hype = 1; this.auto.invalidate(); this.player.stop(); },
      onCancel: () => { this.crowd.hype = 0; this.pendingDrop = false; this.forcedSong = null; this.auto.invalidate(); this.#renderPassportButtons(); },
      say: (text) => {
        this.crowd.hype = 1;
        $('pullStamp').hidden = true;
        $('quickBtn').setAttribute('aria-disabled', 'true');
        this.#renderPassportButtons();
        this.#say(text);
      },
      onLand: (song, tier, { short }) => {
        this.crowd.hype = 0;
        const stamp = $('pullStamp');
        stamp.textContent = `${TIER_LABEL[tier]} PULL!`;
        stamp.dataset.tier = tier === 'legendary' ? 'legend' : tier;
        stamp.hidden = short;
        this.#setAccent(song);
        this.#say(`#${song.rank}: ${song.title} by ${song.artist}!`);
      },
      onReveal: (song, { short }) => {
        $('quickBtn').setAttribute('aria-disabled', 'false');
        this.reveal(song, { short });
      },
    });
    this.#bind();
    this.#renderAuto();
    this.#renderPassportButtons();
  }

  get busy() { return ['spinning', 'landing', 'revealing'].includes(this.machine.state); }

  get songs() { return this.data ? (this.list === 'new' ? this.data.newbie : this.data.top) : []; }
  get pool() { return this.songs.slice(0, this.range); }

  async load() {
    if (this.data) return true;
    const actions = ['pullBtn', 'ringBtn', 'quickBtn', 'chartAuto', 'listPro', 'listNew', 'r10', 'r50', 'r100'];
    for (const id of actions) $(id).disabled = true;
    this.#say('Loading the chart…');
    try {
      this.data = await loadChartData();
    } catch (error) {
      console.warn('Could not load chart data. Generate it with npm run charts.', error);
      this.#say('Could not load the chart. ');
      const retry = el('button', { type: 'button', class: 'btn btn-small', text: 'Retry' });
      retry.addEventListener('click', async () => {
        await this.activate();
        if (this.active && this.data) this.onListChange?.();
      });
      $('chartsAnnounce').append(retry);
      return false;
    }
    this.machine.setPool(this.pool, () => this.#pick());
    this.#renderControls();
    this.#renderList();
    this.#say(this.#intro());
    for (const id of actions) $(id).disabled = false;
    this.#renderPassportButtons();
    this.onDataReady?.();
    return true;
  }

  /** Ticker text for the header. */
  tickerItems() {
    return this.songs.slice(0, 20).map((s) => `#${s.rank} ${s.title} · ${s.artist}`);
  }

  async activate() {
    this.active = true;
    if (!(await this.load()) || !this.active) return;
    this.crowd.resize();
    this.crowd.start();
    this.machine.activate();
  }

  deactivate() {
    this.active = false;
    this.crowd.stop();
    this.machine.deactivate();
    this.crowd.hype = 0;
    $('pullStamp').hidden = true;
    $('quickBtn').setAttribute('aria-disabled', 'false');
    this.player.stop();
  }

  // ---------- rendering ----------
  #say(text) { $('chartsAnnounce').textContent = text; }

  #renderAuto() {
    $('chartAuto').checked = this.auto.enabled;
    $('chartAutoPill').classList.toggle('is-on', this.auto.enabled);
    $('chartAutoState').textContent = this.auto.paused ? 'paused' : this.auto.enabled ? 'on' : 'off';
  }

  #intro() {
    const what = this.list === 'new' ? 'Easy 100' : 'Real 100';
    return `${what} · Top ${this.range}: pull a photocard to play its music video.`;
  }

  #renderControls() {
    $('listPro').setAttribute('aria-checked', String(this.list === 'pro'));
    $('listNew').setAttribute('aria-checked', String(this.list === 'new'));
    $('listPro').tabIndex = this.list === 'pro' ? 0 : -1;
    $('listNew').tabIndex = this.list === 'new' ? 0 : -1;
    $('listNote').textContent = this.list === 'new' ? 'Hand-picked first loves.' : 'The all-time chart, by streams and views.';
    for (const n of [10, 50, 100]) $(`r${n}`).setAttribute('aria-pressed', String(this.range === n));
    $('chartName').textContent = this.list === 'new' ? 'New to K-pop: 100 easy first loves' : 'The all-time K-pop Top 100';
    $('method').textContent = this.list === 'new'
      ? 'Hand-picked entry points (English hooks, crossover hits, viral dances, soundtrack songs), ordered by the same score as the Top 100.'
      : `Ranked by the average of Spotify streams and official music video views on YouTube, for songs led by a K-pop act. Versions of a song share one place. Source: kworb.net, ${this.data.updated}.`;
  }

  #renderList() {
    const top = this.songs[0]?.score || 1;
    const rows = this.songs.map((s) => {
      const img = el('img', { class: 'row-thumb', alt: '', loading: 'lazy', width: '64', height: '36' });
      const src = videoThumbnail(s.videoId, 'mqdefault');
      if (src) img.src = src;
      const btn = el('button', { class: 'row', type: 'button', 'aria-label': `Play number ${s.rank}: ${s.title} by ${s.artist}` },
        el('span', { class: `row-rank ${tierOf(overall(s))}`, text: String(s.rank) }),
        img,
        el('span', { class: 'row-text' },
          el('b', { text: s.title }),
          el('span', { text: s.vibe ? `${s.artist} · ${s.vibe}` : s.artist })),
        el('span', { class: 'row-score' },
          el('span', { class: 'bar', style: `--w:${((s.score / top) * 100).toFixed(1)}%;--c:${css(colorOf(s.artist))}` }),
          el('small', { text: `${short(s.streams)} ▸ ${short(s.views)}` })));
      btn.addEventListener('click', () => { this.sound.unlock(); this.reveal(s, { fromList: true }); });
      return el('li', {}, btn);
    });
    $('chartList').replaceChildren(...rows);
  }

  #renderSlot(card, song) {
    card.classList.add('pc');
    if (!card.firstChild) {
      card.append(
        el('div', { class: 'pc-front' }, el('canvas', { class: 'pc-art' }),
          el('span', { class: 'pc-shine' }), el('span', { class: 'pc-rank' })),
        el('div', { class: 'pc-back' }, el('span', { text: '?' })));
    }
    artNode(card.querySelector('.pc-art'), songCard(song).art, 'ring', 'pc-art', '(max-width: 600px) 89px, 122px');
    card.querySelector('.pc-rank').textContent = `#${song.rank}`;
    card.style.setProperty('--c', css(colorOf(song.artist)));
  }

  // ---------- actions ----------
  #pick() {
    if (this.forcedSong) {
      const forced = this.forcedSong;
      this.forcedSong = null;
      return forced;
    }
    const pool = this.pool;
    let i;
    for (let tries = 0; tries < 8; tries++) {
      i = cryptoInt(pool.length);
      if (!this.recent.includes(pool[i].rank) || pool.length <= this.recent.length) break;
    }
    this.recent = [pool[i].rank, ...this.recent].slice(0, Math.min(6, pool.length - 1));
    return pool[i];
  }

  pull() {
    if (this.machine.state === 'spinning') this.machine.slamStop();
    else this.machine.pull();
  }

  quick() {
    if (this.busy || !this.data) return;
    this.sound.unlock();
    const song = this.#pick();
    this.sound.fanfare();
    this.reveal(song, { fromList: true });
  }

  #setAccent(song) {
    const rgb = colorOf(song.artist);
    document.documentElement.style.setProperty('--accent', css(rgb));
    this.crowd.setColor(rgb);
  }

  /** Show the holographic card for a song and play its video. */
  reveal(song, { fromList = false, short: shortPull = false } = {}) {
    if (!this.active) return;
    this.song = song;
    if (fromList) {
      this.machine.cancel();
      this.crowd.hype = 0;
      $('pullStamp').hidden = true;
      $('quickBtn').setAttribute('aria-disabled', 'false');
      this.#setAccent(song);
    }
    const data = songCard(song);
    const isNew = collection.add('song', data.key);
    const dust = passport.collected('kpop', { isNew, tier: data.tier });
    if (dust) showToast(`Duplicate · +${dust} ✦`);
    const card = makeCard(data, { isNew });
    this.onCollect?.();
    $('songCardSlot').replaceChildren(card);
    playIn(card, { reduced: fx.prefersReducedMotion() });

    const stat = (label, value, note) => [el('dt', { text: label }), el('dd', {}, el('b', { text: value }), note ? el('small', { text: note }) : '')];
    $('stats').replaceChildren(
      ...stat('Spotify streams', short(song.streams)),
      ...stat('MV views', short(song.views)),
      ...stat('Score', short(song.score), 'average of both'),
    );
    const next = this.songs[song.rank]; // rank is 1-based, so this is the next one down
    $('nextPull').hidden = !next;
    if (next) $('nextPull').textContent = `Next: #${next.rank} ${next.title}`;

    $('pull').hidden = false;
    const forced = new URLSearchParams(location.search).get('forceVideo');
    this.player.show(isVideoId(forced) ? forced : song.videoId, this.auto.begin());
    if (this.pendingDrop) {
      this.pendingDrop = false;
      const res = passport.claim('kpop');
      if (res.tour) showToast('World tour complete · +50 ✦');
    }
    this.#renderPassportButtons();
    this.#say(`Now playing #${song.rank}: ${song.title} by ${song.artist}.`);
    if (!shortPull && !document.hidden) $('pull').scrollIntoView({ block: 'start', behavior: fx.prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  #unownedPool() {
    return this.pool.filter((s) => !collection.has('song', songCard(s).key));
  }

  #renderPassportButtons() {
    const dropBtn = $('dailyDropBtn');
    const dropLabel = $('dailyDropLabel');
    const unseenBtn = $('unseenBtn');
    if (dropBtn && dropLabel) {
      const claimed = passport.isClaimedToday('kpop');
      dropLabel.textContent = claimed ? `Claimed · new drop in ${passport.hoursUntilMidnight()} h` : "Today's drop";
      dropBtn.disabled = claimed || this.busy || !this.data;
    }
    if (unseenBtn) {
      const canUnseen = !this.busy && !!this.data && passport.summary().dust >= passport.UNSEEN_COST && this.#unownedPool().length > 0;
      unseenBtn.disabled = !canUnseen;
    }
  }

  dailyDrop() {
    if (this.busy || !this.data || passport.isClaimedToday('kpop')) return;
    const ids = this.data.top.map((s) => s.videoId).filter(isVideoId);
    const pickId = passport.dailyPick('kpop', ids);
    const song = this.data.top.find((s) => s.videoId === pickId) || this.data.top[0];
    if (!song) return;
    this.pendingDrop = true;
    this.forcedSong = song;
    this.machine.pull();
  }

  unseenPull() {
    if (this.busy || !this.data) return;
    const unowned = this.#unownedPool();
    if (!unowned.length || !passport.spend(passport.UNSEEN_COST)) return;
    const song = unowned[cryptoInt(unowned.length)];
    this.forcedSong = song;
    this.#renderPassportButtons();
    this.machine.pull();
  }

  /** Switch list from outside (URL hash). Before the chart has loaded it only records the choice. */
  chooseList(list) {
    if (list !== 'pro' && list !== 'new') return;
    if (this.data) this.#setList(list);
    else { this.list = list; this.store.set('chart.list', list); }
  }

  /** Songs of the current list the viewer has collected. */
  collectedCount() { return this.data ? collection.count('song', this.songs.map((s) => songCard(s).key)) : 0; }

  openCollection() {
    if (!this.data) return;
    openBinder({
      title: this.list === 'new' ? 'Easy 100 cards' : 'Top 100 cards',
      kind: 'song', cards: this.songs.map(songCard), reduced: fx.prefersReducedMotion(),
    });
  }

  #setList(list) {
    if (this.busy || this.list === list) return;
    this.list = list;
    this.store.set('chart.list', list);
    this.recent = [];
    this.#renderControls();
    this.#renderList();
    this.machine.setPool(this.pool, () => this.#pick());
    this.onListChange?.();
    this.#renderPassportButtons();
    this.#say(this.#intro());
  }

  #setRange(n) {
    if (this.busy) return;
    this.range = n;
    this.store.set('chart.range', String(n));
    this.recent = [];
    this.#renderControls();
    this.machine.setPool(this.pool, () => this.#pick());
    this.#renderPassportButtons();
    this.#say(this.#intro());
  }

  #bind() {
    $('chartAuto').addEventListener('change', (e) => {
      const on = e.target.checked;
      this.store.set('chart.auto', on ? 'on' : 'off');
      this.auto.setEnabled(on);
      this.#renderAuto();
    });
    $('quickBtn').addEventListener('click', () => this.quick());
    $('dailyDropBtn')?.addEventListener('click', () => this.dailyDrop());
    $('unseenBtn')?.addEventListener('click', () => this.unseenPull());
    $('againPull').addEventListener('click', () => {
      $('stage').scrollIntoView({ block: 'center', behavior: fx.prefersReducedMotion() ? 'auto' : 'smooth' });
      this.pull();
    });
    $('nextPull').addEventListener('click', () => { const n = this.songs[this.song?.rank]; if (n) this.reveal(n, { fromList: true }); });
    $('chartJump').addEventListener('click', () => {
      $('chart').open = true;
      $('chart').scrollIntoView({ block: 'start', behavior: fx.prefersReducedMotion() ? 'auto' : 'smooth' });
    });
    $('listPro').addEventListener('click', () => this.#setList('pro'));
    $('listNew').addEventListener('click', () => this.#setList('new'));
    for (const [id, other] of [['listPro', 'new'], ['listNew', 'pro']]) {
      $(id).addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        this.#setList(other);
        $(other === 'new' ? 'listNew' : 'listPro').focus();
      });
    }
    for (const n of [10, 50, 100]) $(`r${n}`).addEventListener('click', () => this.#setRange(n));

    document.addEventListener('visibilitychange', () => {
      if (!this.active) return;
      if (document.hidden) this.crowd.stop(); else this.crowd.start();
    });
  }
}
