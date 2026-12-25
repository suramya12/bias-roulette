// A cup as text, for a link and for storage:  1.<s|a>.<entrants>[.<choices>[.<by>]]
//
//   1         The format. A new one gets a new number, and this one keeps being read.
//   s | a     Songs or artists.
//   entrants  Five base64url characters each: the first 30 bits of the hash of the song's id or the artist's
//             name. A test keeps the four catalogues free of two entries with the same hash.
//   choices   One bit for each match, six to a character, the first match in the highest bit. Left out
//             when nobody has played the cup yet.
//   by        Three characters made at random for each cup a browser plays. They say nothing about the
//             visitor. They tell a friend's answer with my own choices apart from my own link.
//
// A cup of 16 songs with its result is 92 characters. Pure functions, no page: slice them into any script.
// What comes out of a link is only ever numbers. Nothing from it is shown or used as an address.
import { hash as fnv1a } from '../game.js';
import { SIZES, createCup, isDone } from './rules.js';

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const WIDTH = 5;
export const KINDS = Object.freeze({ s: 'song', a: 'artist' });
const BY = 3;
const LONGEST = 4 + Math.max(...SIZES) * WIDTH + 1 + Math.ceil((Math.max(...SIZES) - 1) / 6) + 1 + BY;

const toText = (value, width) => Array.from({ length: width }, (_, i) => DIGITS[Math.floor(value / 64 ** (width - 1 - i)) % 64]).join('');
const toNumber = (text) => [...text].reduce((sum, digit) => sum * 64 + DIGITS.indexOf(digit), 0);

/** The five characters that stand for a song id or an artist's name. */
export const codeOf = (id) => toText(fnv1a(id) >>> 2, WIDTH);

export const newBy = () => [...crypto.getRandomValues(new Uint8Array(BY))].map((n) => DIGITS[n % 64]).join('');
export const isBy = (text) => typeof text === 'string' && text.length === BY && /^[\w-]+$/.test(text);

const encodePicks = (picks) => {
  let out = '';
  for (let i = 0; i < picks.length; i += 6) {
    out += DIGITS[Array.from({ length: 6 }, (_, k) => picks[i + k] ?? 0).reduce((sum, bit) => sum * 2 + bit, 0)];
  }
  return out;
};

/** kind: 'song' | 'artist'. cup.entrants are codes (codeOf). Choices, and who made them, are added when the cup is finished. */
export function encodeCup(kind, cup, by = null) {
  const letter = Object.keys(KINDS).find((key) => KINDS[key] === kind);
  return [1, letter, cup.entrants.join(''), ...(isDone(cup) ? [encodePicks(cup.picks), ...(by ? [by] : [])] : [])].join('.');
}

const refuse = (reason) => ({ ok: false, reason });
/**
 * -> { ok: true, kind, cup, by? } with codes as entrants, or { ok: false, reason: 'A sentence for the visitor.' }
 * Never throws, whatever it is given.
 */
export function decodeCup(payload) {
  if (typeof payload !== 'string' || !payload) return refuse('This cup link is empty.');
  if (/^\d{1,9}\./.test(payload) && !payload.startsWith('1.')) return refuse('This cup link comes from a newer version of the game. Reload the page and open it again.');
  if (payload.length > LONGEST) return refuse('This is not a cup link: it is too long.');
  const parts = payload.match(/^1\.([sa])\.([\w-]+)(?:\.([\w-]+)(?:\.([\w-]+))?)?$/);
  if (!parts) return refuse('This cup link is damaged. Ask your friend to send it again.');
  const [, letter, body, choices, by] = parts;
  const size = body.length / WIDTH, matches = size - 1;
  if (!SIZES.includes(size)) return refuse('This cup link is cut off. Ask your friend to send it again.');
  if (choices !== undefined && choices.length !== Math.ceil(matches / 6)) return refuse('This cup link is cut off. Ask your friend to send it again.');
  if (by !== undefined && !isBy(by)) return refuse('This cup link is cut off. Ask your friend to send it again.');
  const entrants = body.match(/.{5}/g);
  const bits = choices === undefined ? [] : [...choices].flatMap((digit) => toNumber(digit).toString(2).padStart(6, '0').split('').map(Number));
  if (new Set(entrants).size !== size || bits.slice(matches).includes(1)) return refuse('This cup link is damaged. Ask your friend to send it again.');
  return { ok: true, kind: KINDS[letter], cup: createCup(entrants, bits.slice(0, matches)), ...(by ? { by } : {}) };
}

/**
 * The address a friend can open. A copy of the game on your own computer or network runs without https and
 * has an address that nobody else can reach, so there the link leads to the published page.
 */
export function linkTo(payload, { page, published }) {
  const url = new URL(page.href);
  if (url.protocol !== 'https:') {
    try { return `${new URL(published).href}#cup=${payload}`; } catch { /* no public address known */ }
  }
  return `${url.origin}${url.pathname}#cup=${payload}`;
}
