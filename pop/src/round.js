// How long a Roulette round is. Simulated averages: Quick 11.8 spins, Full 23.2.
export const ROUNDS = Object.freeze({
  quick: Object.freeze({ label: 'Quick', finalists: 3, target: 2 }),
  full: Object.freeze({ label: 'Full', finalists: 5, target: 3 }),
});
const KEY = 'bias-roulette.round';

/**
 * The saved round length. Without one, a visitor who already has cards keeps the Full round they know and a
 * new visitor starts on Quick. The answer is saved at once: a first card must not turn Quick into Full.
 */
export function loadRound(hasCards) {
  try {
    const saved = localStorage.getItem(KEY);
    if (Object.hasOwn(ROUNDS, saved)) return saved;
  } catch { /* storage is blocked: decide again on the next visit */ }
  const round = hasCards ? 'full' : 'quick';
  saveRound(round);
  return round;
}

export function saveRound(round) {
  try { localStorage.setItem(KEY, round); } catch { /* it still counts for this visit */ }
}
