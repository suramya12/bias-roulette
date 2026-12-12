// The page shell every music page shares: header, Roulette and Top 100 sections, credits, collection dialog.
// Static markup is a template string; everything that comes from the side's config goes in with textContent.
// No inline scripts or handlers: the pages have a strict CSP.
import { VERSION } from '../../src/version.js';

const SIDES = [
  { id: 'kpop', label: 'K-pop', modes: true },
  { id: 'pop', label: 'Pop & Latin', modes: true },
  { id: 'anime', label: 'Anime', modes: true },
  { id: 'bollywood', label: 'Bollywood', modes: true },
];

const markup = (config) => `
  <header class="top">
    <a class="brand home-link" href="../" aria-label="Bias Roulette home"><img width="32" height="32" src="../favicon.svg" alt=""><span class="long">Bias Roulette</span></a>
    <details class="genre" id="genre">
      <summary id="genreSummary"><span id="genreFirst"></span><span class="long" id="genreRest"></span> <span aria-hidden="true">▾</span></summary>
      <div class="genre-menu">${SIDES.map((side) => (side.id === config.side
        ? `<a aria-current="page" href="#" data-side="${side.id}"></a>`
        : `<a ${side.modes ? `data-mode-link="${side.id}" ` : ''}href="../${side.id}/${side.modes ? '#roulette' : ''}" data-side="${side.id}"></a>`)).join('')}</div>
    </details>
    <div class="toggle" role="tablist" aria-label="Game mode">
      <button role="tab" id="tab-roulette" aria-selected="true" aria-controls="roulette" data-mode="roulette">Roulette</button>
      <button role="tab" id="tab-top100" aria-selected="false" aria-controls="top100" tabindex="-1" data-mode="top100">Top 100</button>
    </div>
    <button class="binder-btn" id="openBinder" aria-haspopup="dialog" aria-label="Collection"><span class="long">Collection</span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="4" width="13" height="17" rx="2"/><path d="M5 19 2 5l3-1"/></svg> <b id="binderCount">0</b></button>
    <button class="ghost sound-btn" id="sound" type="button" aria-pressed="true"><svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="M11 4 5 9H2v6h3l6 5Z"/><path class="waves" d="M15 8q4 4 0 8m3-11q7 7 0 14"/><path class="mute" d="m16 9 6 6m0-6-6 6"/></svg><span>Sound on</span></button>
  </header>

  <main>
    <h1 class="title" id="title"><span id="titleLabel"></span> <span class="title-accent" id="titleAccent">Roulette</span></h1>

    <section id="roulette" class="mode" role="tabpanel" aria-labelledby="tab-roulette">
      <p class="deck-note" id="deckNote"></p>
      <div class="deck" id="deck-${config.deck}"></div>
    </section>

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
          <div class="lineup"><span>Finalists</span><span class="tally"></span></div>
          <div class="hand"></div>
          <div class="row-btns">
            <button class="ghost another" hidden>Another song</button>
            <button class="ghost auto">Choose for me</button>
            <button class="ghost restart" hidden>Start over</button>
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
      <div class="result" hidden>
        <div class="big-slot"></div>
        <div class="player-slot">
          <div class="player"></div>
          <p class="now"></p>
        </div>
      </div>
    </template>

    <section id="top100" class="mode" role="tabpanel" aria-labelledby="tab-top100" hidden>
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
      </details>
    </section>

    <footer class="credits">
      <p id="creditText"></p>
      <details id="credits">
        <summary>Photo credits</summary>
        <ul id="creditList"></ul>
      </details>
    </footer>
  </main>

  <dialog id="binder" aria-labelledby="binderTitle">
    <div class="binder-head">
      <h2 id="binderTitle">Collection</h2>
      <div class="toggle small" role="tablist">
        <button role="tab" aria-selected="true" data-bt="a"><span id="bAName"></span> <b id="bA"></b></button>
        <button role="tab" aria-selected="false" data-bt="s">Songs <b id="bS"></b></button>
      </div>
      <button class="close" id="closeBinder" type="button">Close <span aria-hidden="true">✕</span></button>
      <div class="binder-tools">
        <input type="search" id="binderSearch" placeholder="Search collected cards" aria-label="Search your collection" autocomplete="off" spellcheck="false">
        <button class="chip-btn" id="binderOwned" type="button" aria-pressed="false">Collected only</button>
      </div>
    </div>
    <p class="binder-empty" id="binderEmpty" hidden></p>
    <div class="grid" id="binderGrid"></div>
    <button class="ghost" id="moreCards" hidden>Show more cards</button>
  </dialog>

  <div class="toast-stack" id="toastStack" role="status" aria-live="polite"></div>
  <div id="fx" aria-hidden="true"></div>`;

export function renderShell(config) {
  document.querySelector('.stage-bg').insertAdjacentHTML('afterend', markup(config));
  const $ = (selector) => document.querySelector(selector);
  const [first, ...rest] = config.label.split(' ');
  $('#genreFirst').textContent = first;
  $('#genreRest').textContent = rest.length ? ' ' + rest.join(' ') : '';
  $('#genreSummary').setAttribute('aria-label', `Music: ${config.label}. Switch music`);
  for (const link of document.querySelectorAll('.genre-menu a')) {
    link.textContent = SIDES.find((side) => side.id === link.dataset.side).label;
  }
  $('#titleLabel').textContent = config.label;
  $('#deckNote').textContent = config.deckNote;
  $('#chartName').textContent = `The all-time ${config.label} Top 100`;
  $('#chartMethod').textContent = config.chartMethod;
  const noun = config.noun[0].toUpperCase() + config.noun.slice(1);
  $('#bAName').textContent = `${noun}s`;
  const credit = $('#creditText');
  credit.append('Fan project, not affiliated with any artist or label. ');
  if (config.source) {
    const link = Object.assign(document.createElement('a'), {
      href: config.source.href, target: '_blank', rel: 'noopener noreferrer', textContent: config.source.name,
    });
    credit.append('Stream and view counts: ', link, '. ');
  }
  const photos = config.photos !== false; // anime cards use video stills, so no photo credits
  credit.append(`Videos play from YouTube.${photos ? ` ${noun} photos: Wikimedia Commons, each under its own licence.` : ''}`);
  credit.append(Object.assign(document.createElement('span'), { className: 'version', textContent: ` v${VERSION}` }));
  $('#credits').hidden = !photos;
  paintInitialState(config);
}

/**
 * Before the data loads, show the screen the URL asks for (#top100 or #roulette) and the saved
 * card count, so nothing flashes from Roulette / 0 to the real state once the game starts.
 */
function paintInitialState(config) {
  const $ = (selector) => document.querySelector(selector);
  const h = location.hash.slice(1);
  const mode = h === 'top100' || h === 'top' || h === 'surprise' ? 'top100' : 'roulette';
  $('#roulette').hidden = mode !== 'roulette';
  $('#top100').hidden = mode !== 'top100';
  for (const tab of document.querySelectorAll('.top .toggle button')) {
    const selected = tab.dataset.mode === mode;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  $('#titleAccent').textContent = mode === 'top100' ? 'Top 100' : 'Roulette';
  try {
    const saved = JSON.parse(localStorage.getItem(config.storage + '.collection.v1')) || {};
    const n = (Array.isArray(saved.a) ? saved.a.length : 0) + (Array.isArray(saved.s) ? saved.s.length : 0);
    $('#binderCount').textContent = String(n);
  } catch { /* private mode or a damaged value: the game fixes the count once it loads */ }
}
