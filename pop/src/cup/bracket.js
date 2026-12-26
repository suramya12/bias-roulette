// The whole cup at a glance: a bar with one mark for every match, and the list of all matches, round by round.
import { bracket, match, matchCount, roundName } from './rules.js';
import { el } from './parts.js';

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
        const group = el('span', '', ...matches.map(() => {
          const mark = el('i', at < now ? 'done' : at === now ? 'at' : '');
          at++;
          return mark;
        }));
        group.style.flexGrow = matches.length;
        return group;
      }));
      node.style.setProperty('--matches', matchCount(cup));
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
export function drawBracket(cup, entrants) {
  const now = match(cup), rounds = bracket(cup).map((matches, round) => ({ matches, round }));
  const node = el('div', 'cup-bracket');
  for (const { matches, round } of rounds.slice(0, now ? now.round + 1 : undefined).reverse()) {
    node.append(el('section', '', el('h3', '', roundName(matches.length * 2)), matchList(matches, (slot) => entrants[slot].name, ({ pick }, side) => (pick === side ? { word: '' } : null))));
    if (now?.round === round) node.lastChild.querySelectorAll('li')[now.index].classList.add('next');
  }
  return node;
}
