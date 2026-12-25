// How long a round is. One spin: an artist, then one of their songs. A showdown first draws finalists, then spins
// between them until one has enough hits, for the artist and again for the song. The rules are Duel in game.js.
export const ROUNDS = Object.freeze({
  one: Object.freeze({ label: 'One spin' }),
  quick: Object.freeze({ label: 'Showdown', finalists: 3, target: 2 }),
  full: Object.freeze({ label: 'Long showdown', finalists: 5, target: 3 }),
});
// A new key: 'bias-roulette.round' holds the choice between the two older rounds, and stays as it is.
const KEY = 'bias-roulette.spin';

export function loadRound() {
  try {
    const saved = localStorage.getItem(KEY);
    if (Object.hasOwn(ROUNDS, saved)) return saved;
  } catch { /* storage is blocked */ }
  return 'one';
}
export function saveRound(round) {
  try { localStorage.setItem(KEY, round); } catch { /* it still counts for this visit */ }
}
