// Runs in the page before the game's own scripts (as text, see harness.mjs): a stand-in for YouTube's
// player, timers the test can fire by hand, and the measurements the parts ask for.
(() => {
  if (location.hostname !== 'localhost') return;
  localStorage.setItem('bias-roulette.chart.auto', 'off'); localStorage.setItem('encore.chartAuto', 'off'); localStorage.setItem('bolly.chartAuto', 'off');
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (event) => __csp.push([event.effectiveDirective, event.blockedURI]));
  // A player: its size, the part of it on screen, and how many pixels a header lies over it.
  window.__view = (host) => {
    const r = host.getBoundingClientRect();
    let top = 0, bottom = innerHeight;
    for (let n = host.parentElement; n && n !== document.body; n = n.parentElement) {
      if (getComputedStyle(n).overflowY === 'visible') continue;
      const clip = n.getBoundingClientRect(); // a scroller cuts the player off at its edges
      top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom);
    }
    top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom);
    const header = document.querySelector('.top').getBoundingClientRect();
    const covered = Math.max(0, Math.min(bottom, header.bottom) - Math.max(top, header.top));
    return { width: r.width, height: r.height, part: (bottom - top - covered) / r.height, covered };
  };
  // Whatever is in front of a player or touches the part of it on screen: messages, buttons, the hub, and the dial's drawing.
  window.__front = (host) => {
    const r = host.getBoundingClientRect(), section = host.closest('.mode')?.getBoundingClientRect() ?? r, over = [];
    const box = { left: Math.max(0, r.left), right: Math.min(innerWidth, r.right), top: Math.max(section.top, r.top, 0), bottom: Math.min(section.bottom, r.bottom, innerHeight) };
    if (box.bottom - box.top < 1 || box.right - box.left < 1) return over;
    for (const node of document.querySelectorAll('.toast, .tap-to-play, .auto-paused, .top, #hub, #tuner, dialog[open]')) {
      const o = node.getBoundingClientRect();
      if (o.width > 0 && o.left < box.right - 1 && o.right > box.left + 1 && o.top < box.bottom - 1 && o.bottom > box.top + 1) over.push(node.id || node.className);
    }
    const canvas = document.querySelector('#dial');
    if (canvas) {
      const k = canvas.width / innerWidth, x = Math.ceil(box.left * k), y = Math.ceil(box.top * k);
      const { data } = canvas.getContext('2d').getImageData(x, y, Math.max(1, Math.floor(box.right * k) - x), Math.max(1, Math.floor(box.bottom * k) - y));
      for (let i = 3; i < data.length; i += 4) if (data[i]) { over.push('the dial'); break; }
    }
    return over;
  };
  // Every control on screen that a press does not reach everywhere, or that leaves a thumb less than 44 x 44 pixels.
  // One that is partly scrolled away is left out, and so are links inside a text.
  window.__targets = () => {
    const wrong = [], dialog = document.querySelector('dialog[open]');
    for (const node of (dialog ?? document).querySelectorAll('button, input, summary, .text-btn, .opt, .tick, .sides a')) {
      if (!node.checkVisibility() || node.disabled || node.matches('#hub, .sr-only, .opt input, .tick input')) continue; // the hub is a circle larger than the window
      const r = node.getBoundingClientRect(), box = node.closest('.mode, dialog')?.getBoundingClientRect();
      if (r.top < Math.max(0, box?.top ?? 0) - 1 || r.bottom > Math.min(innerHeight, box?.bottom ?? innerHeight) + 1) continue;
      const hits = (x, y) => node.contains(document.elementFromPoint(x, y)), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const reach = (dx, dy) => { let n = 0; while (n < 30 && hits(x + dx * (n + 1), y + dy * (n + 1))) n++; return n; };
      const name = (node.textContent.trim() || node.getAttribute('aria-label')).slice(0, 40), wide = reach(-1, 0) + reach(1, 0) + 1, high = reach(0, -1) + reach(0, 1) + 1;
      let dead = 0;
      for (let i = 1; i < 14; i += 2) for (let k = 1; k < 14; k += 2) dead += !hits(r.left + r.width * i / 14, r.top + r.height * k / 14);
      if (dead) wrong.push(`${name}: ${dead} of 49 points are under something else`);
      else if (wide < 43 || high < 43) wrong.push(`${name}: ${wide} x ${high}`);
    }
    return wrong;
  };
  window.__yt = []; window.__advances = new Map();
  const timeout = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window);
  let serial = -1;
  window.setTimeout = (fn, ms, ...args) => {
    if (ms === 1200 || ms === 4000) { const id = serial--; __advances.set(id, { fn, ms }); return id; }
    return timeout(fn, ms, ...args);
  };
  window.clearTimeout = (id) => { __advances.delete(id); clear(id); };
  window.__due = () => { const pending = [...__advances.values()]; __advances.clear(); pending.forEach(({ fn }) => fn()); };
  // Like the real one, it puts an iframe in the place of the element it gets, and takes it away again.
  window.YT = { Player: class {
    constructor(mount, options) {
      this.events = options.events; this.videoId = options.videoId; this.plays = 0; this.pauses = 0; this.state = -1;
      this.host = mount.parentElement; this.frame = document.createElement('iframe'); this.frame.title = 'Video';
      mount.replaceWith(this.frame); __yt.push(this);
      queueMicrotask(() => this.events.onReady({ target: this }));
    }
    // What the visitor sees of the player when playback is asked for, below the sticky header.
    playVideo() { this.plays++; this.shown = { ...__view(this.host), hidden: document.hidden, front: __front(this.host) }; }
    pauseVideo() { this.pauses++; this.state = 2; this.events.onStateChange({ target: this, data: 2 }); }
    stopVideo() {}
    destroy() { this.destroyed = true; this.frame.remove(); }
    getPlayerState() { return this.state; }
  } };
  window.__tab = (hidden) => { Object.defineProperty(document, 'hidden', { configurable: true, value: hidden }); document.dispatchEvent(new Event('visibilitychange')); };
  window.__emit = (name, data) => { const p = __yt.at(-1); if (name === 'onStateChange') p.state = data; p.events[name]({ target: p, data }); };
  const scenario = new URLSearchParams(location.search).get('scenario');
  if (scenario === 'network-check' || scenario === 'live-youtube') delete window.YT;
  if (scenario === 'live-youtube') {
    window.__playing = new Set();
    addEventListener('message', (event) => {
      if (event.origin !== 'https://www.youtube.com' || typeof event.data !== 'string') return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!(message.event === 'onStateChange' && message.info === 1) &&
          !(message.event === 'infoDelivery' && message.info?.playerState === 1)) return;
      const frame = [...document.querySelectorAll('iframe')].find((iframe) => iframe.contentWindow === event.source);
      if (frame) __playing.add(frame.src);
    });
  }
  if (scenario === 'data-retry') {
    const realFetch = window.fetch.bind(window);
    const failed = new Set(); // the first request for the catalogue of a side: its plain file, or the first part of the built site
    window.fetch = (url, options) => {
      const path = new URL(url, location.href).pathname;
      const first = /\/data\/(?:data|start\.\w+)\.json$/.test(path) && !failed.has(path);
      if (first) failed.add(path);
      if (first) return Promise.resolve(new Response('{}', { status: 503 }));
      if (/^\/pop\/data\/(?:portraits|photos\.\w+)\.json$/.test(path)) return new Promise((resolve) => {
        window.__releasePortraits = () => resolve(realFetch(url, options));
      });
      return realFetch(url, options);
    };
  }
})();
