// "Can't choose": the two names stand on the dial in turn, and the hub draws one of them. 50 to 50, drawn before it moves.
const TICKS = 48;

/** desk: the dial and the hub (../stage.js). names() -> the two titles. onPress: the hub at rest was pressed. */
export function createWheel(desk, { names, onPress }) {
  let follow = null, run = 0;
  const rest = (off = false) => desk.hub('Can’t choose', onPress, { off });
  return {
    /** The two names of this match. */
    engrave() {
      const pair = names();
      desk.engrave({ count: TICKS, label: (i) => pair[i % 2], mark: (i) => (i % 12 < 2 ? 'AB'[i % 2] : null) }, desk.state.band ? desk.index : 0);
    },
    /** -> 0 or 1, or null when it was called off. onSide(side) follows the pointer. */
    async spin({ onSide, rand = Math.random }) {
      const side = rand() < 0.5 ? 0 : 1, mine = ++run;
      follow = onSide;
      desk.busy = true;
      desk.hub('Stop', () => desk.brake());
      const at = await desk.spinTo(Math.floor(rand() * TICKS / 2) * 2 + side, { least: 34, seconds: 2.6 });
      if (mine !== run) return null;
      follow = null;
      desk.busy = false;
      rest();
      return at === null ? null : side;
    },
    tick(index) { follow?.(index % 2); },
    get rolling() { return !!follow; },
    /** The draw was made already, and nobody gets to see it. */
    cancel() {
      if (!follow) return;
      run++;
      follow = null;
      desk.busy = false;
      desk.cancel();
      rest();
    },
    /** off: there is nothing to decide in this match. */
    rest(off = false) { this.cancel(); rest(off); },
  };
}
