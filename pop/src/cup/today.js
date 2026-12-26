// Today's cup in the Cup of a side. What the day decides is in src/daily.js; here a draw becomes a cup, and a game that is
// played is recognised as the one of the day, whichever way it was opened: from the home page or by a friend's link.
import { cupOf, dayBefore, dayOf, dayWith, draw, nameOf, note, rowText, sideOf, today } from '../../../src/daily.js';
import { codeOf, encodeCup } from './link.js';
import { createCup, isDone, result } from './rules.js';
import { keyOf } from './store.js';

/** top: the Top 100 of this side. */
export function createToday({ side, top }) {
  const drawn = (day) => { const ids = sideOf(day) === side ? draw(day, top.map((song) => song.id)) : []; return ids.length ? encodeCup('song', createCup(ids.map(codeOf))) : null; };
  /** The day a choice in this game counts for, or null. A cup of yesterday counts when it was begun yesterday: midnight may come between. */
  const dayOfGame = (game) => {
    const key = keyOf(game), now = dayOf(), last = dayBefore(now);
    if (key === (cupOf(now)?.cup ?? drawn(now))) return now;
    return key === cupOf(last)?.cup ? last : null;
  };
  return {
    /** -> { side } when it is another side's turn, else { cup }: as in a link, or null when there are too few songs */
    open() {
      const { day, side: turn } = today();
      return turn === side ? { cup: cupOf(day)?.cup ?? drawn(day) } : { side: turn };
    },
    /** A choice was made, or taken back. title(code): the name of a song, or null. */
    follow(game, title) {
      const day = game.kind === 'song' && game.cup.picks.length ? dayOfGame(game) : null;
      if (day) note(day, { side, cup: keyOf(game), done: isDone(game.cup), champion: isDone(game.cup) ? title(game.cup.entrants[result(game.cup).champion]) : null });
    },
    /**
     * What the result says of the day. -> { day: '26 December', now: is it today, row: '3 days in a row' or '' }, or null for any other cup.
     * An older cup of a day still is one: a friend may have it to play, so the text to send names no song then either.
     */
    about(game) {
      const day = game.kind === 'song' ? dayOfGame(game) ?? dayWith(keyOf(game)) : null;
      return day && { day: nameOf(day), now: day === dayOf(), row: rowText(today().row) };
    },
  };
}
