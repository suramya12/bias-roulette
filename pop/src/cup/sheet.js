// Behind the name of the round: another cup (how many, of what), the way back to one that was begun, and the bracket.
import { SIZES, matchCount } from './rules.js';
import { drawBracket } from './bracket.js';
import { button, el } from './parts.js';

/** onStart(kind, size), onBack(): go on with the cup that waits. */
export function createSheet({ deck, onStart, onBack }) {
  const title = el('h2'), body = el('div');
  title.id = 'cupSheetTitle';
  const close = () => node.close();
  const node = el('dialog', 'sheet cup-sheet', el('div', 'sheet-head', title, button('text-btn', 'Close', close)), body);
  node.setAttribute('aria-labelledby', title.id);
  node.addEventListener('click', (event) => { if (event.target === node) close(); });
  let kind = 'song', size = 16;

  /** One of a few. off(value) -> why it cannot be chosen, or null. */
  function range(label, values, chosen, words, choose, off = () => null) {
    const buttons = values.map((value) => {
      const one = button('choice-btn', words(value), () => { if (!off(value)) choose(value); });
      one.setAttribute('aria-pressed', String(value === chosen()));
      if (off(value)) one.setAttribute('aria-disabled', 'true');
      return one;
    });
    const group = el('div', 'range', ...buttons);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    return group;
  }
  const fresh = el('section');
  function drawFresh() {
    const at = [...fresh.querySelectorAll('button')].indexOf(document.activeElement);
    const short = (n) => (n > deck.count(kind) ? `A cup of ${n} needs ${n} ${deck.plural(kind)}. There are ${deck.count(kind)}.` : null);
    const change = (next) => { ({ kind = kind, size = size } = next); size = deck.fits(kind, size) ?? size; drawFresh(); };
    const why = SIZES.map(short).find(Boolean);
    fresh.replaceChildren(el('h3', '', 'New cup'),
      range('Of what', ['song', 'artist'], () => kind, deck.label, (value) => change({ kind: value }), (value) => (deck.fits(value) ? null : 'none')),
      range('How many', SIZES, () => size, String, (value) => change({ size: value }), short),
      ...(why ? [el('p', 'cup-why', why)] : []),
      button('text-btn cup-start', `Draw ${size} ${deck.plural(kind)}`, () => { close(); onStart(kind, size); }));
    fresh.querySelectorAll('button')[at]?.focus({ preventScroll: true });
  }

  return {
    node,
    open({ game, entrants, waiting }) {
      kind = game.kind;
      size = game.cup.entrants.length;
      title.textContent = `Cup of ${size} ${deck.plural(kind)}`;
      drawFresh();
      body.replaceChildren(
        ...(waiting ? [el('section', '', el('h3', '', 'Last cup'), el('p', '', placeOf(waiting.cup)), button('text-btn cup-back', 'Go on with it', () => { close(); onBack(); }))] : []),
        fresh, drawBracket(game.cup, entrants));
      node.showModal();
      node.scrollTop = 0;
    },
  };
}

/** Where a cup stands, for the way back to it. */
export const placeOf = (cup) => `It stands at match ${cup.picks.length + 1} of ${matchCount(cup)}.`;
