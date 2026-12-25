// The page shell every music page shares: header, one section per mode (modes.js), credits, collection dialog.
// Static markup is a template string; everything that comes from the side's config goes in with textContent.
// No inline scripts or handlers: the pages have a strict CSP.
import { VERSION } from '../../src/version.js';
import { listModes, parseHash } from './modes.js';

const SIDES = [
  { id: 'kpop', label: 'K-pop' },
  { id: 'pop', label: 'Pop & Latin' },
  { id: 'anime', label: 'Anime' },
  { id: 'bollywood', label: 'Bollywood' },
];

const markup = (config) => `
  <header class="top">
    <a class="brand home-link" href="../" aria-label="Bias Roulette home"><img width="32" height="32" src="../favicon.svg" alt=""><span class="long">Bias Roulette</span></a>
    <details class="genre" id="genre">
      <summary id="genreSummary"><span id="genreFirst"></span><span class="long" id="genreRest"></span> <svg class="caret" width="12" height="5" viewBox="0 0 12 5" aria-hidden="true"><path d="M3 0h6L6 5Z" fill="currentColor"/></svg></summary>
      <div class="genre-menu">${SIDES.map((side) => (side.id === config.side
        ? `<a aria-current="page" href="#" data-side="${side.id}"></a>`
        : `<a data-mode-link="${side.id}" href="../${side.id}/" data-side="${side.id}"></a>`)).join('')}</div>
    </details>
    <div class="toggle" role="tablist" aria-label="Game mode">
      ${listModes().map(({ id, label }) => `<button role="tab" type="button" id="tab-${id}" aria-selected="false" aria-controls="${id}" tabindex="-1" data-mode="${id}">${label}</button>`).join('')}
    </div>
    <button class="binder-btn" id="openBinder" type="button" aria-haspopup="dialog" aria-label="Collection 0 cards"><span class="long">Collection</span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="4" width="13" height="17" rx="2"/><path d="M5 19 2 5l3-1"/></svg> <b id="binderCount">0</b></button>
    <button class="ghost sound-btn" id="sound" type="button" data-on="true" aria-label="Sound on"><svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="M11 4 5 9H2v6h3l6 5Z"/><path class="waves" d="M15 8q4 4 0 8m3-11q7 7 0 14"/><path class="mute" d="m16 9 6 6m0-6-6 6"/></svg><span>Sound on</span></button>
  </header>

  <main>
    <h1 class="title" id="title"><span id="titleLabel"></span> <span class="title-accent" id="titleAccent"></span></h1>

    ${listModes().map(({ id, markup: content }) => `<section id="${id}" class="mode" role="tabpanel" aria-labelledby="tab-${id}" hidden>${content?.(config) ?? ''}</section>`).join('\n    ')}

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
      <button class="ghost" id="binderBack" type="button"><span aria-hidden="true">‹</span> All cards</button>
      <div class="toggle small" role="group" aria-label="Show">
        <button type="button" aria-pressed="true" data-bt="a"><span id="bAName"></span> <b id="bA"></b></button>
        <button type="button" aria-pressed="false" data-bt="s">Songs <b id="bS"></b></button>
      </div>
      <button class="close" id="closeBinder" type="button">Close <span aria-hidden="true">✕</span></button>
      <div class="binder-tools">
        <input type="search" id="binderSearch" placeholder="Search collected cards" aria-label="Search your collection" autocomplete="off" spellcheck="false">
        <button class="chip-btn" id="binderOwned" type="button" aria-pressed="false">Collected only</button>
      </div>
    </div>
    <div id="binderBody">
      <div class="result" id="binderItem" hidden>
        <div class="big-slot" id="binderCard"></div>
        <div class="player-slot">
          <div id="binderSlot">
            <div class="player" id="binderPlayer"></div>
            <p class="now" id="binderNow" role="status"></p>
          </div>
          <p class="binder-note" id="binderNote"></p>
          <ul class="chart" id="binderSongs"></ul>
        </div>
      </div>
      <p class="binder-empty" id="binderEmpty" role="status" hidden></p>
      <div class="grid" id="binderGrid"></div>
      <button class="ghost" id="moreCards" type="button" hidden>Show more cards</button>
    </div>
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
 * Before the data loads, show the mode the address asks for and the saved card count,
 * so nothing flashes from Roulette / 0 to the real state once the game starts.
 */
function paintInitialState(config) {
  showMode(parseHash(location.hash).id);
  try {
    const saved = JSON.parse(localStorage.getItem(config.storage + '.collection.v1')) || {};
    showCount((Array.isArray(saved.a) ? saved.a.length : 0) + (Array.isArray(saved.s) ? saved.s.length : 0));
  } catch { /* private mode or a damaged value: the game fixes the count once it loads */ }
}

/** Put one mode on screen: its section, its tab, the title, and the same mode behind the genre links. */
export function showMode(id) {
  for (const mode of listModes()) {
    const selected = mode.id === id;
    document.getElementById(mode.id).hidden = !selected;
    const tab = document.getElementById(`tab-${mode.id}`);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected) document.getElementById('titleAccent').textContent = mode.label;
  }
  for (const link of document.querySelectorAll('[data-mode-link]')) link.href = `../${link.dataset.modeLink}/#${id}`;
}

export function showCount(n) {
  document.getElementById('binderCount').textContent = String(n);
  document.getElementById('openBinder').setAttribute('aria-label', `Collection ${n} ${n === 1 ? 'card' : 'cards'}`);
}
