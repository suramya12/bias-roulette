// "Can't choose": the names of the match stand on the dial, each in its own zone, and the pointer stands on the border
// between the two. The hub draws one of them, 50 to 50, before anything moves; then the dial turns to it.

/** desk: the dial and the hub (../stage.js). onPress: the hub at rest was pressed. */
export function createWheel(desk, { onPress }) {
  // stand: the name at the pointer, null: between two
  let follow = null, run = 0, names = [], zone = 0, look = {}, stand = null;
  // how many ticks one name has: about as wide as a name, or as high as its lines
  const ticks = () => (desk.area?.side ? 4 : 8);
  // the first name is the one before the pointer: left, or above
  const owner = (i) => (Math.floor(i / zone) + 1) % names.length;
  const rest = () => desk.hub('Can’t choose', onPress, look);
  const middle = (n) => ((n + names.length - 1) % names.length) * zone + zone / 2;
  function engrave(soft) {
    zone = ticks();
    desk.engrave({
      count: zone * names.length * Math.ceil(4 / names.length), zone,
      label: (i) => names[owner(i)],
      full: (i) => (i % zone ? names[owner(i)] : `Between ${names[owner(i ? i - 1 : names.length * zone - 1)]} and ${names[owner(i)]}`),
      mark: (i) => (i % zone ? null : ' '),
    }, stand === null ? 0 : middle(stand), { soft });
  }
  return {
    /** Put these names on the dial. soft: they fade in. at: the name that stands at the pointer; else it is between the first two. */
    engrave(next, { soft = false, at = null } = {}) { names = next; stand = at; engrave(soft); },
    /** The window has changed: a zone has another length beside the dial than under it. */
    place() { if (names.length && !follow && zone !== ticks()) engrave(false); },
    /** -> 0 or 1, or null when it was called off. onSide(side) follows the pointer. flick: a hand threw the dial, at this speed. */
    async spin({ onSide, flick = 0, rand = Math.random }) {
      const side = rand() < 0.5 ? 0 : 1, mine = ++run, { count } = desk.state.band;
      const zones = Array.from({ length: count / zone }, (_, z) => z).filter((z) => owner(z * zone) === side);
      // never on a border
      const target = zones[Math.floor(rand() * zones.length)] * zone + 1 + Math.floor(rand() * (zone - 1));
      follow = onSide;
      desk.busy = true;
      desk.hub('Stop', () => desk.brake());
      const at = await desk.spinTo(target, { least: zone * 5, seconds: 2.6, flick });
      if (mine !== run) return null;
      follow = null;
      desk.busy = false;
      rest();
      return at === null ? null : side;
    },
    tick(index) { if (index % zone) follow?.(owner(index)); },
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
    /** What the hub looks like when the dial is at rest. off: nothing to decide in this match. dark: a video is on screen. */
    rest({ off = false, dark = false } = {}) { look = { off, dark }; this.cancel(); rest(); },
  };
}
