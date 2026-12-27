// The page every side shares: header, dial, hub, one section for each mode (modes.js), and the two sheets.
// Static markup is a template string; everything that comes from the side's config goes in with textContent.
// No inline scripts or handlers: the pages have a strict CSP.
import { listModes, parseHash } from './modes.js';

const SIDES = [
  { id: 'kpop', label: 'K-pop' },
  { id: 'pop', label: 'Pop & Latin' },
  { id: 'anime', label: 'Anime' },
  { id: 'bollywood', label: 'Bollywood' },
];

const sheet = (id, title, body) => `
  <dialog class="sheet" id="${id}" aria-labelledby="${id}Title">
    <div class="sheet-head"><h2 id="${id}Title">${title}</h2><button class="text-btn" type="button" data-close>Close</button></div>
    ${body}
  </dialog>`;

// The canvas comes first and the sections after it: they lie over the part of the page the dial leaves free.
const markup = (config) => `
  <canvas id="dial" aria-hidden="true"></canvas>
  <header class="top">
    <button class="side-switch" id="musicOpen" type="button" aria-haspopup="dialog"><span id="sideName"></span><svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="m1 1.5 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>
    <div class="toggle" role="tablist" aria-label="Main">
      ${listModes().map(({ id, label }) => `<button role="tab" type="button" id="tab-${id}" aria-selected="false" aria-controls="${id}" tabindex="-1" data-mode="${id}">${label}</button>`).join('')}
    </div>
    <button class="settings-open" id="settingsOpen" type="button" aria-haspopup="dialog">Settings</button>
  </header>

  <main>
    <h1 class="sr-only" id="title"><span id="titleLabel"></span> <span id="titleAccent"></span></h1>
    ${listModes().map(({ id, markup: content }) => `<section id="${id}" class="mode" role="tabpanel" aria-labelledby="tab-${id}" hidden>${content?.(config) ?? ''}</section>`).join('\n    ')}
    <div id="tuner" role="slider" tabindex="0" aria-label="Dial" aria-valuemin="1" aria-valuemax="1" aria-valuenow="1" hidden></div>
    <button id="hub" type="button"><span id="hubLabel"></span></button>
  </main>
  ${sheet('music', 'Music', `<nav class="sides" aria-label="Music">${SIDES.map((side) => (side.id === config.side
    ? `<a aria-current="page" href="#" data-side="${side.id}"></a>`
    : `<a data-mode-link="${side.id}" href="../${side.id}/" data-side="${side.id}"></a>`)).join('')}</nav><a class="text-btn" href="../">All music on one page</a>`)}
  ${sheet('settings', 'Settings', '<div id="settingsBody"></div>')}
  <div class="toast-stack" id="toastStack" role="status" aria-live="polite"></div>`;

export function renderShell(config) {
  document.body.insertAdjacentHTML('afterbegin', markup(config));
  const $ = (selector) => document.querySelector(selector);
  $('#sideName').textContent = $('#titleLabel').textContent = config.label;
  $('#musicOpen').setAttribute('aria-label', `Music: ${config.label}. Change`);
  for (const link of document.querySelectorAll('.sides a')) link.textContent = SIDES.find((side) => side.id === link.dataset.side).label;
  for (const [button, dialog] of [['#musicOpen', '#music'], ['#settingsOpen', '#settings']]) {
    const node = $(dialog);
    $(button).addEventListener('click', () => { node.showModal(); node.scrollTop = 0; });
    node.addEventListener('click', (event) => { if (event.target === node || event.target.closest('[data-close]')) node.close(); });
  }
  // The browser may keep this page as it is and bring it back with Back: without what was open over it.
  addEventListener('pagehide', closeSheets);
  // The side you are on: close the sheet and stay in this mode.
  $('.sides [aria-current=page]').addEventListener('click', (event) => { event.preventDefault(); $('#music').close(); });
  showMode(parseHash(location.hash).id); // before the data is there: nothing flashes from Spin to the real mode
}

/** Whoever goes to another address, with Back too, finds that page and not the sheet of the one before. */
export function closeSheets() { for (const open of document.querySelectorAll('dialog[open]')) open.close(); }

/** Put one mode on screen: its section, its tab, the title, and the same mode behind the links to other music. */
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
