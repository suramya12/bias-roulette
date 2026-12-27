// What a visitor can set, and the sheet it is set in. Every choice counts at once and is kept in this browser.
import { button, el } from './cards.js';
import { ROUNDS, loadRound, saveRound } from './round.js';
import { VERSION } from '../../src/version.js';
import { ownStorage } from '../../src/storage.js';
import { CREDIT_HOSTS, safeUrl } from '../../src/validation.js';

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* it still counts for this visit */ } };

/** Keep spinning. The Top 100 has a "Keep playing" of its own, beside its video. on: when a video ends, the next round starts by itself. same: with another song of the same artist. */
export function normalizeAutoplay(value) {
  const saved = value ?? {};
  return { on: Object.hasOwn(saved, 'on') && saved.on === true, same: Object.hasOwn(saved, 'same') && saved.same === true };
}

/** -> { round, keep: { on, same }, sound, on(name, fn), set(name, value) }. fn runs after a change, with the new value. */
export function createSettings(config) {
  const soundKey = config.storage + '.sound', keepKey = config.storage + '.autoplay', listeners = [];
  let keep;
  try { keep = normalizeAutoplay(JSON.parse(read(keepKey))); } catch { keep = normalizeAutoplay(); }
  const settings = {
    round: loadRound(), keep, sound: read(soundKey) !== 'off',
    on(name, fn) { listeners.push([name, fn]); },
    set(name, value) {
      settings[name] = value;
      if (name === 'round') saveRound(value);
      if (name === 'sound') write(soundKey, value ? 'on' : 'off');
      if (name === 'keep') write(keepKey, JSON.stringify(value));
      for (const [about, fn] of listeners) if (about === name) fn(value);
    },
  };
  return settings;
}

const ABOUT = { quick: 'Up to three finalists. The first to two wins.', full: 'Up to five finalists. The first to three wins.' };

/** The content of <dialog id="settings">. photos(): a promise of { name: portrait }. */
export function buildSettings(host, { config, settings, photos }) {
  const { noun } = config, article = /^[aeiou]/.test(noun) ? 'an' : 'a', theirs = noun === 'title' ? 'a song from it' : 'one of their songs';
  const option = (type, name, value, title, text) => {
    const input = el('input'), row = el('label', `opt ${type}`, input, el('b', '', title), el('span', '', text));
    Object.assign(input, { type, name, value });
    return { row, input };
  };

  const rounds = Object.entries(ROUNDS).map(([id, { label }]) => {
    const { row, input } = option('radio', 'round', id, label, ABOUT[id] ?? `Picks ${article} ${noun}, then ${theirs}.`);
    input.checked = settings.round === id;
    input.addEventListener('change', () => settings.set('round', id));
    return row;
  });
  const sound = option('checkbox', 'sound', 'on', 'Sound', 'The ticks of the dial, and a note when it lands.');
  sound.input.checked = settings.sound;
  sound.input.addEventListener('change', () => settings.set('sound', sound.input.checked));
  const keep = option('checkbox', 'keep', 'on', 'Keep spinning', 'When a video ends, the next spin starts by itself.');
  const same = option('checkbox', 'same', 'on', `Same ${noun}`, noun === 'title' ? 'The next spin takes another song from it.' : `The next spin takes another of their songs.`);
  const renderKeep = () => {
    keep.input.checked = settings.keep.on;
    same.input.checked = settings.keep.same;
    same.input.disabled = !settings.keep.on;
  };
  for (const { input } of [keep, same]) input.addEventListener('change', () => { settings.set('keep', { on: keep.input.checked, same: same.input.checked }); renderKeep(); });
  renderKeep();
  const group = (title, ...rows) => el('fieldset', '', el('legend', '', title), ...rows);

  // ---------- the collection as a file ----------
  const said = el('p', 'said');
  said.setAttribute('role', 'status');
  const file = Object.assign(el('input', 'sr-only'), { type: 'file', accept: '.json,application/json', tabIndex: -1 });
  file.setAttribute('aria-hidden', 'true');
  const save = button('text-btn', 'Save to a file', async () => {
    const { exportAll } = await import('../../src/progress.js');
    const link = Object.assign(el('a'), { href: URL.createObjectURL(new Blob([exportAll()], { type: 'application/json' })), download: 'bias-roulette-collection.json' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    said.textContent = 'Saved as bias-roulette-collection.json.';
  });
  const restore = button('text-btn', 'Restore from a file', () => file.click());
  file.addEventListener('change', async () => {
    const [chosen] = file.files;
    if (!chosen) return;
    const [{ importAll }, { KEEP }] = await Promise.all([import('../../src/progress.js'), import('./cup/store.js')]);
    const answer = importAll(await chosen.text().catch(() => ''));
    file.value = '';
    if (!answer.ok) { said.textContent = answer.reason; return; }
    const { added, left } = answer, cardsSaid = added ? `${added} ${added === 1 ? 'card' : 'cards'} added.` : 'There was no new card in this file.';
    // "Restored" is for a file that is here as a whole now.
    if (left) said.textContent = `${cardsSaid} Only ${KEEP} cups are kept for each kind of music: the newest from here and from the file stayed, ${left} older ${left === 1 ? 'one was' : 'ones were'} left out.`;
    else said.textContent = added ? cardsSaid : `Restored. ${cardsSaid}`;
    // The page reads what is saved when it loads. The longer sentence has to be read first.
    setTimeout(() => location.reload(), left ? 7000 : 1400);
  });

  // ---------- where it all comes from ----------
  const about = el('p', '', 'A fan project, not affiliated with any artist or label. Videos play from YouTube. ');
  if (config.source) about.append('Stream and view counts: ', Object.assign(el('a', '', config.source.name), { href: config.source.href, target: '_blank', rel: 'noopener noreferrer' }), '. ');
  const hasPhotos = config.photos !== false;
  if (hasPhotos) about.append('Photos: Wikimedia Commons, each under its own licence.');
  const credits = el('details', '', el('summary', '', 'Photo credits'), Object.assign(el('ul'), { id: 'creditList' }));
  credits.id = 'credits';
  credits.hidden = !hasPhotos;
  /** Several hundred links: built when somebody wants to see them. */
  credits.addEventListener('toggle', async () => {
    const list = credits.querySelector('ul');
    if (!credits.open || list.children.length > 1) return;
    list.replaceChildren(el('li', '', 'Loading'));
    let portraits;
    try { portraits = await photos(); } catch { /* said below */ }
    if (!portraits) { list.replaceChildren(el('li', '', 'They did not load. Check the connection, then open this again.')); return; }
    list.replaceChildren(...Object.entries(portraits).filter(([, p]) => p).sort(([a], [b]) => a.localeCompare(b)).map(([name, p]) => {
      const href = safeUrl(p.page, CREDIT_HOSTS), text = p.mv ? 'still from an official music video' : `${p.author}, ${p.license}`;
      return el('li', '', `${name}: `, href ? Object.assign(el('a', '', text), { href, target: '_blank', rel: 'noopener noreferrer' }) : text, p.mv ? '' : ' (cropped)');
    }));
  });

  host.append(
    group('Each round', ...rounds),
    // An address, so that it works from every mode: Spin opens the sheet (roulette.js, resume). The tabs leave no step for Back either.
    el('section', '', el('h3', '', 'On the wheel'), el('p', '', `Spin only the ${noun}s you choose, or let friends pick and the dial decide.`),
      el('p', '', button('text-btn', 'My wheel and Decide together', () => { host.closest('dialog').close(); location.replace('#roulette=wheel'); }))),
    group('Playing', sound.row, keep.row, same.row),
    el('section', '', el('h3', '', 'My collection'), ...(ownStorage()
      ? [el('p', '', 'Your cards, cups and settings are kept in this browser. A file takes them to another one.'), el('p', 'pairs', save, restore), file, said]
      : [el('p', '', 'This browser keeps nothing for this site. Your cards and cups are gone when you leave this page.')])),
    el('section', '', el('h3', '', 'About'), about, credits, el('p', 'version', `Version ${VERSION}`)),
  );
}
