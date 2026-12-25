// Finds the places where one published file names another, so that the build can point them at a file with its hash.
import path from 'node:path/posix';

const PATTERNS = {
  // import … from './x.js', import './x.js', export … from, import('./x.js'), new URL('./x.css', import.meta.url)
  js: [
    /(?<before>\b(?:from|import)\s*\(?\s*)(?<quote>['"])(?<name>\.{1,2}\/[^'"\n]+)\k<quote>/g,
    /(?<before>\bnew URL\(\s*)(?<quote>['"])(?<name>[^'"\n]+)\k<quote>(?=\s*,\s*import\.meta\.url)/g,
  ],
  css: [/(?<before>\burl\(\s*|@import\s+)(?<quote>['"]?)(?<name>[^'")\s]+)\k<quote>/g],
  html: [/(?<before>\s(?:src|href|srcset)=)(?<quote>")(?<name>[^"]+)\k<quote>/g],
};

export const kind = (file) => path.extname(file).slice(1);

/** The published path that `name`, written in `file`, stands for; null for other sites, anchors and the like. */
export function target(file, name) {
  if (/^(?:[a-z][\w+.-]*:|\/|#|\?)/i.test(name)) return null;
  return path.join(path.dirname(file), name.replace(/[?#].*$/, ''));
}

/** `text` with every reference replaced by what `change(target, name)` returns; null keeps it. */
export function mapRefs(file, text, change) {
  return (PATTERNS[kind(file)] ?? []).reduce((out, pattern) => out.replace(pattern, (whole, ...rest) => {
    const { before, quote, name } = rest.at(-1);
    const to = target(file, name);
    const next = to && change(to, name);
    return next ? `${before}${quote}${next}${quote}` : whole;
  }), text);
}

/** How `file` writes the address of `to`. An import needs ./ in front. */
export function relative(file, to) {
  const rel = path.relative(path.dirname(file), to);
  return kind(file) !== 'js' || rel.startsWith('.') ? rel : `./${rel}`;
}

const NAMED = /(['"`])([\w./-]+\.(?:css|js|json|svg|png|webp|woff2))\1/g;
const IN_MARKUP = /\b(?:src|href)="([\w./-]+\.(?:css|js|json|svg|png|webp|woff2))"/g;

/** Every file name a script writes as text. The caller finds out which of them exist, and from where. */
export function namesIn(code) {
  return [...[...code.matchAll(NAMED)].map((m) => m[2]), ...[...code.matchAll(IN_MARKUP)].map((m) => m[1])];
}
