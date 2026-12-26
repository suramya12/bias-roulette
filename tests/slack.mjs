// How much longer something may take on this computer than on the one where its limit was measured.
// The machines that GitHub lends are slower than a laptop and shared, and they set CI=true: there every limit is three times
// as long. A slow machine alone then fails no test, and a task or a wait that got ten times longer still does. Here the
// limits are the measured ones. TIME_FACTOR=2 sets another factor by hand, for an old computer for example.
// The companion's Python tests have the same rule in companion/tests/conftest.py.
export function slack({ TIME_FACTOR, CI } = process.env) {
  if (!TIME_FACTOR) return CI && CI !== 'false' ? 3 : 1;
  const factor = Number(TIME_FACTOR);
  if (!(factor >= 1 && factor <= 20)) throw new Error(`TIME_FACTOR is a number from 1 to 20, not "${TIME_FACTOR}"`);
  return factor;
}
/** A limit in milliseconds, for this computer. */
export const atMost = (ms) => ms * slack();
