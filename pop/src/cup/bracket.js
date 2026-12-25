// The whole cup at a glance: a rail of small marks above the match, and the bracket itself.
import { bracket, match, matchCount, result, roundName } from './rules.js';
import { el, picture } from './parts.js';

/** One mark for every match, in groups, one group for each round. */
export function createRail() {
  const node = el('div', 'cup-rail');
  node.setAttribute('aria-hidden', 'true');
  return {
    node,
    render(cup) {
      const now = cup.picks.length;
      let at = 0;
      node.replaceChildren(...bracket(cup).map((matches) => el('span', '', ...matches.map(() => {
        const mark = el('i', at < now ? 'done' : at === now ? 'at' : '');
        at++;
        return mark;
      }))));
      node.style.setProperty('--matches', matchCount(cup));
    },
  };
}

/** The bracket as columns, one for each round and one for the champion. entrants: by slot. */
export function drawBracket(cup, entrants) {
  const rounds = bracket(cup), now = match(cup), done = result(cup);
  const line = (slot, { out = false, next = false, win = false } = {}) => {
    const li = el('li', [slot === null && 'undecided', out && 'out', next && 'next', win && 'win'].filter(Boolean).join(' '));
    if (slot === null) { li.append(el('span', 'cup-pic'), el('span', 'sr-only', 'Not decided yet')); return li; }
    li.append(picture(entrants[slot], { small: true }), el('span', 'cup-line', entrants[slot].title));
    if (out) li.append(el('span', 'sr-only', ', out'));
    return li;
  };
  const column = (name, lines) => el('div', 'cup-column', el('p', 'cup-column-name', name), el('ol', '', ...lines));
  const node = el('div', 'cup-bracket');
  node.style.setProperty('--rounds', rounds.length);
  rounds.forEach((matches, r) => node.append(column(roundName(matches.length * 2), matches.flatMap(({ pair, pick }, i) => pair.map((slot, side) => line(slot, {
    out: pick !== null && pick !== side, next: now?.round === r && now.index === i,
  }))))));
  node.append(column('Champion', [line(done ? done.champion : null, { win: !!done })]));
  return node;
}
