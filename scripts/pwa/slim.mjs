// Makes the published copy smaller without changing what a visitor sees. The files in the repository stay as they are.

import { top100 } from '../../pop/src/game.js';

/**
 * What no page reads. The numbers of a song (s: streams, v: views) are shown in the Top 100 only, and they are a quarter of the file.
 * A page that begins to read one of these needs it taken off this list: tests/browser/parts/data.mjs says so.
 */
export const UNREAD = {
  artists: ['latin', 'bias', 'nBand', 'nSolo', 'color'],
  songs: ['latin', 'band', 'composer', 'stars', 'backups'],
  songsOutsideTop100: ['s', 'v'],
  portraits: ['file'],
};
export const without = (x, fields) => Object.fromEntries(Object.entries(x).filter(([key]) => !fields.includes(key)));

export const songOnPage = (song, inTop) => without(song, inTop ? UNREAD.songs : [...UNREAD.songs, ...UNREAD.songsOutsideTop100]);

/** A side's data.json with only what can be won there: `won` is collectible(data, pool) from pop/src/deck.js. */
export function slimData(data, won) {
  const artists = new Set(won.artists), songs = new Set(won.songs), top = new Set(top100(data.songs));
  return {
    ...data,
    artists: data.artists.filter((a) => artists.has(a)).map((a) => without(a, UNREAD.artists)),
    songs: data.songs.filter((s) => songs.has(s)).map((s) => songOnPage(s, top.has(s))),
  };
}

/**
 * Portraits (and their credits) of the artists that are left. weights: of data/photo-weights.json. Each photo gets `light`,
 * the width that may come before the first video. One that nobody has weighed may not, and `npm run check:data` says so.
 */
export function slimPortraits(portraits, data, weights) {
  const names = new Set(data.artists.map((a) => a.name)), light = ({ mv, file }) => (mv ? {} : { light: weights[file]?.[0] ?? null });
  return Object.fromEntries(Object.entries(portraits).filter(([name]) => names.has(name)).map(([name, portrait]) => [name, { ...without(portrait, UNREAD.portraits), ...light(portrait) }]));
}

const BEFORE_REGEX = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|do|else|void|delete|await|yield))$/;

/** Where the comments of a script are: [start, end] pairs. Knows strings, templates and regular expressions. */
export function comments(code) {
  const found = [], nested = []; // nested: how many { are open in each ${ } we are inside of
  let last = ''; // the code just before this point, enough to tell a division from a regular expression
  let i = 0;
  const template = () => {
    for (; i < code.length; i++) {
      if (code[i] === '\\') i++;
      else if (code[i] === '`') { i++; last = '`'; return; }
      else if (code[i] === '$' && code[i + 1] === '{') { i += 2; nested.push(0); last = '{'; return; }
    }
  };
  while (i < code.length) {
    const c = code[i], pair = code.slice(i, i + 2);
    if (pair === '//' || pair === '/*') {
      const stop = pair === '//' ? code.indexOf('\n', i) : code.indexOf('*/', i) + 2;
      const end = stop < i + 2 ? code.length : stop;
      found.push([i, end]);
      i = end;
    } else if (c === '"' || c === "'") {
      for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++;
      i++; last = c;
    } else if (c === '`') {
      i++; template();
    } else if (c === '/' && BEFORE_REGEX.test(last)) {
      for (let set = false, open = true; open && ++i < code.length;) {
        if (code[i] === '\\') i++;
        else if (code[i] === '[') set = true;
        else if (code[i] === ']') set = false;
        else if (code[i] === '/' && !set) open = false;
      }
      i++; last = '/';
    } else {
      if (nested.length && c === '{') nested[nested.length - 1]++;
      if (nested.length && c === '}' && nested[nested.length - 1]-- === 0) { nested.pop(); i++; template(); continue; }
      if (!/\s/.test(c)) last = /[\w$]/.test(c) && /[\w$]/.test(code[i - 1] ?? '') ? (last + c).slice(-12) : c;
      i++;
    }
  }
  return found;
}

/** Takes out comments that have their lines to themselves. A comment beside code stays, so no code line is touched. */
export function dropComments(code, css = false) {
  const found = css ? [...code.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => [m.index, m.index + m[0].length]) : comments(code);
  let out = '', from = 0;
  for (const [start, end] of found) {
    const line = code.lastIndexOf('\n', start - 1) + 1, next = code.indexOf('\n', end);
    const stop = next < 0 ? code.length : next + 1;
    if (line < from || code.slice(line, start).trim() || code.slice(end, stop).trim()) continue;
    out += code.slice(from, line);
    from = stop;
  }
  return out + code.slice(from);
}
