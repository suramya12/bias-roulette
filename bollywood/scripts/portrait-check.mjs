// Which photos may go into data/portraits.json: only addresses that answer, one question per second.
const HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let last = 0;

/** True when the image is there. A busy server (429, 5xx) is asked again later and then counts as an error, never as a missing photo. */
export async function imageAnswers(url, agent, { fetchImpl = fetch, gapMs = 1000, retryMs = 60_000 } = {}) {
  const { hostname, protocol } = new URL(url);
  if (protocol !== 'https:' || !HOSTS.has(hostname)) return false;
  for (let attempt = 0; attempt < 4; attempt++) {
    await pause(Math.max(0, last + gapMs - Date.now())); last = Date.now();
    const response = await fetchImpl(url, { method: 'HEAD', headers: { 'User-Agent': agent } });
    if (response.ok) return /^image\//.test(response.headers.get('content-type') ?? '');
    if (response.status !== 429 && response.status < 500) return false;
    await pause(Math.max(retryMs, 1000 * (Number(response.headers.get('retry-after')) || 0)));
  }
  throw new Error(`No clear answer for ${url}`);
}

/** The photo that was there when it still answers, else the new one when that one answers, else none. No photo serves two people. */
export async function keepPrevious({ names, found, previous, answers }) {
  const portraits = {}, dead = [], used = new Set();
  for (const name of names) {
    const candidates = [previous[name], found[name]].filter((p) => p?.img && !used.has(p.file));
    for (const candidate of candidates) {
      if (!(await answers(candidate.img))) continue;
      portraits[name] = candidate; used.add(candidate.file); break;
    }
    if (candidates.length && !portraits[name]) dead.push(name);
  }
  return { portraits, dead };
}
