import { createHash } from 'node:crypto';

export const requestHash = (url) => createHash('sha256').update(url).digest('hex');

export const escapeMarkdown = (value) => String(value ?? '')
  .replace(/[\r\n\u2028\u2029]+/g, ' ')
  .replace(/[\\`*_{}\[\]()#+!|<>]/g, '\\$&');

export const escapeRegExp = (value) => value.replace(/[.*+?^${}()|\[\]\\]/g, '\\$&');

const NAMED = new Map([['amp', '&'], ['quot', '"'], ['apos', "'"], ['lt', '<'], ['gt', '>'], ['nbsp', ' ']]);
/** The text behind "&amp;" and "&#39;". In one pass: "&amp;lt;" is the text "&lt;" and not "<". */
export const decodeHtml = (text) => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, tens, hex, name) => {
  const code = name ? 0 : tens ? Number(tens) : parseInt(hex, 16);
  return name ? NAMED.get(name) ?? all : code <= 0x10FFFF ? String.fromCodePoint(code) : all;
});

/** The words of a piece of HTML without its tags. No "<" is left, a tag that was cut off included. */
export const withoutTags = (html) => String(html ?? '').split('<').map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part)).join('')
  .replace(/\s+/g, ' ').trim();
