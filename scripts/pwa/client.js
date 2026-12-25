// On every page of the public site: keeps the offline copy, and says so when there is no connection.
// The build adds this file; `npm start` serves the pages without it.
const root = document.documentElement;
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
  }
  note.hidden = !on;
  note.textContent = on ? 'No connection. You can still play; videos and photos need one.' : '';
}

/** Is the site itself reachable? navigator.onLine only knows about the network cable. */
async function check() {
  if (!navigator.onLine) return show(true);
  try {
    await fetch(new URL('../build.json', import.meta.url), { cache: 'no-store' });
    show(false);
  } catch { show(true); }
}

addEventListener('offline', () => show(true));
addEventListener('online', check);
if (!navigator.onLine || 'offline' in root.dataset) check();

// The copy waits until the page is done, and is not made for visitors who asked their browser to save data.
if ('serviceWorker' in navigator && !navigator.connection?.saveData) {
  const start = () => navigator.serviceWorker
    .register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' })
    .catch(() => {}); // blocked storage, private windows: the site works without a copy
  const whenQuiet = () => ('requestIdleCallback' in globalThis ? requestIdleCallback(start, { timeout: 5000 }) : setTimeout(start, 2000));
  if (document.readyState === 'complete') whenQuiet(); else addEventListener('load', whenQuiet, { once: true });
}
