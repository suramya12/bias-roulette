// On every page of the public site: keeps the offline copy, and says so when there is no connection.
// The build adds this file; `npm start` serves the pages without it.
const site = new URL('../', import.meta.url);
let note, again;

function show(on) {
  clearTimeout(again);
  if (on) again = setTimeout(check, 30_000);
  if (!on && !note) return;
  if (!note) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = new URL('./client.css', import.meta.url).href;
    document.head.append(style);
    note = document.createElement('p');
    note.className = 'offline-note';
    note.setAttribute('role', 'status');
    document.body.prepend(note);
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--note', `${note.offsetHeight}px`);
      dispatchEvent(new Event('resize')); // the page lays itself out again, in the room that is left
    }).observe(note);
  }
  note.hidden = !on;
  note.textContent = on ? 'No connection. Videos need one.' : '';
}

/** Is the site itself reachable? navigator.onLine only knows about the network cable. */
async function check() {
  if (!navigator.onLine) return show(true);
  try {
    await fetch(new URL('build.json', site), { cache: 'no-store' });
    show(false);
  } catch { show(true); }
}

addEventListener('offline', () => show(true));
addEventListener('online', check);
if (!navigator.onLine || 'offline' in document.documentElement.dataset) check();

// The copy waits until the page is done, and is not made for visitors who asked their browser to save data.
if ('serviceWorker' in navigator && !navigator.connection?.saveData) {
  // Once every song of a side is there, the page says so (pop/src/app.js), and the worker keeps those too.
  let whole = false;
  addEventListener('catalogue', () => { whole = true; keep(); });
  let copy;
  // Asks the worker to keep the page this visitor is on. A page that was opened in the moment the worker began has none that
  // answers for it (controller). The worker hears it all the same, and takes the page over then.
  const keep = () => {
    const worker = navigator.serviceWorker.controller ?? copy?.active;
    worker?.postMessage('keep this page');
    if (whole) worker?.postMessage('keep the rest');
  };
  const start = () => {
    navigator.serviceWorker.addEventListener('controllerchange', keep);
    return navigator.serviceWorker.register(new URL('sw.js', site), { updateViaCache: 'none' })
      .then((registration) => { copy = registration; keep(); }).catch(() => {}); // blocked storage, private windows: the site works without a copy
  };
  const whenQuiet = () => ('requestIdleCallback' in globalThis ? requestIdleCallback(start, { timeout: 5000 }) : setTimeout(start, 2000));
  if (document.readyState === 'complete') whenQuiet(); else addEventListener('load', whenQuiet, { once: true });
}
