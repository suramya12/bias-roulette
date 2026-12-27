// Behind "Cups": another cup (how many, of what), the way back to one that was begun, and the bracket.
// Also what it shares with the other screens: the bar with one mark for every match, and pairs of names.
import { SIZES, bracket, match, matchCount, roundName } from './rules.js';
import { button, el } from './parts.js';

/** One mark for every match, in groups, one group for each round. */
export function createRail() {
  const node = el('div', 'cup-rail');
  node.setAttribute('aria-hidden', 'true');
  return {
    node,
    render(cup) {
      const now = cup.picks.length;
      let at = 0;
      node.replaceChildren(...bracket(cup).map((matches) => {
        const group = el('span', '', ...matches.map(() => { const n = at++; return el('i', n < now ? 'done' : n === now ? 'at' : ''); }));
        group.style.flexGrow = matches.length;
        return group;
      }));
    },
  };
}

/** Pairs of names. chosen(match, side) -> null, or { word } for the one that was chosen: it stands in ink, the other one is pale. */
export function matchList(matches, nameOf, chosen, noteOf = () => null) {
  return el('ol', 'cup-matches', ...matches.map((one) => {
    const cell = (side) => {
      const mark = chosen(one, side);
      return el('span', mark ? 'chosen' : '', nameOf(one.pair[side]), mark?.word ? el('em', '', mark.word) : null);
    };
    const note = noteOf(one);
    return el('li', '', cell(0), cell(1), note ? el('small', '', note) : null);
  }));
}

/** The rounds of a cup that have begun, the last one first. entrants: by slot. */
function drawBracket(cup, entrants) {
  const now = match(cup), rounds = bracket(cup).map((matches, round) => ({ matches, round }));
  const node = el('div', 'cup-bracket');
  for (const { matches, round } of rounds.slice(0, now ? now.round + 1 : undefined).reverse()) {
    node.append(el('section', '', el('h3', '', roundName(matches.length * 2)), matchList(matches, (slot) => entrants[slot].name, ({ pick }, side) => (pick === side ? { word: '' } : null))));
    if (now?.round === round) node.lastChild.querySelectorAll('li')[now.index].classList.add('next');
  }
  return node;
}

/** onStart(kind, size, from, chosen: over the wheel of Spin), onBack(): go on with the cup that waits. */
export function createSheet({ deck, onStart, onBack }) {
  const title = el('h2'), body = el('div');
  title.id = 'cupSheetTitle';
  const close = () => node.close();
  const node = el('dialog', 'sheet cup-sheet', el('div', 'sheet-head', title, button('text-btn', 'Close', close)), body);
  node.setAttribute('aria-labelledby', title.id);
  node.addEventListener('click', (event) => { if (event.target === node) close(); });
  // from: the best known ones, or the artists of my wheel. ready: the songs of my wheel are there. null: they did not load
  let kind = 'song', size = 16, from = 'all', chosen = false, ready = false, slow = 0;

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
  const fresh = el('section'), start = button('text-btn cup-start', '', () => { if (start.getAttribute('aria-disabled') === 'true') return; close(); onStart(kind, size, from, chosen && deck.mine.on); });
  function drawFresh() {
    const at = [...fresh.querySelectorAll('button')].indexOf(document.activeElement);
    const n = deck.count(kind, from), short = (most) => (most > n ? `A cup of ${most} needs ${most} ${deck.plural(kind)}. ${from === 'mine' ? `Your wheel has ${n || 'none'}` : `There are ${n}`}.` : null);
    const change = (next) => {
      ({ kind = kind, size = size, from = from } = next);
      // My wheel can have too few artists for a cup, and songs enough.
      if (next.from && !deck.fits(kind, size, from)) kind = kind === 'song' ? 'artist' : 'song';
      size = deck.fits(kind, size, from) ?? size;
      drawFresh();
    };
    const why = SIZES.map(short).find(Boolean), none = !deck.fits(kind, size, from);
    fresh.replaceChildren(el('h3', '', 'New cup'),
      range('Of what', ['song', 'artist'], () => kind, deck.label, (value) => change({ kind: value }), (value) => (deck.fits(value, Infinity, from) ? null : 'none')),
      range('How many', SIZES, () => size, String, (value) => change({ size: value }), short),
      ...(deck.mine.any ? [range('From', ['all', 'mine'], () => from, (value) => (value === 'mine' ? deck.wheelName : `Top ${deck.count(kind)}`), (value) => { chosen = true; change({ from: value }); }, (value) => (value === 'mine' && !ready ? 'not loaded' : null))] : []),
      ...(ready === null ? [el('p', 'cup-why', 'The songs of your wheel did not load. ', button('text-btn', 'Try again', () => { gather(true); fresh.querySelector('button').focus({ preventScroll: true }); }))]
        : slow === null && !ready ? [el('p', 'cup-why', 'Getting the songs of your wheel')] : why ? [el('p', 'cup-why', why)] : []),
      start);
    start.textContent = `Draw ${size} ${deck.plural(kind)}`;
    start.setAttribute('aria-disabled', String(none));
    fresh.querySelectorAll('button')[at]?.focus({ preventScroll: true });
  }

  /** Until the songs of my wheel are here a cup can come from the best known ones only. wanted: go over to my wheel then. */
  function gather(wanted) {
    ready = false;
    clearTimeout(slow);
    slow = setTimeout(() => { slow = null; if (!ready) drawFresh(); }, 300);
    drawFresh();
    deck.gather().then(() => {
      ready = true;
      if (!wanted || !(deck.fits('song', 8, 'mine') || deck.fits('artist', 8, 'mine'))) return;
      from = 'mine';
      if (!deck.fits(kind, 8, from)) kind = kind === 'song' ? 'artist' : 'song';
      size = deck.fits(kind, size, from);
    }, () => { ready = null; }).then(() => { clearTimeout(slow); drawFresh(); });
  }

  return {
    node,
    /** source: the wheel this cup is from, in words. */
    open({ game, entrants, waiting, source }) {
      kind = game.kind;
      size = game.cup.entrants.length;
      title.textContent = `Cup of ${size} ${deck.plural(kind)}${source ? `, ${source.toLowerCase()}` : ''}`;
      // Until something else is chosen here, a cup is drawn from what the dial of Spin has.
      const { any, on } = deck.mine, wanted = any && (chosen ? from === 'mine' : on);
      from = 'all';
      if (any) gather(wanted); else drawFresh();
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
