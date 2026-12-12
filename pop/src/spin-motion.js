// Give the last few wedges time to pass the pin, even on a crowded wheel.
// The three phases share velocity at their boundaries. Angles are always in degrees.
export function spinPath(start, end, count, fast) {
  const distance = end - start;
  const tail = Math.min(2.8 * 360 / count, distance * .13);
  const launch = .09;
  const coast = .68;
  const slowSpeed = 2 * tail / (1 - coast);
  const peak = (2 * (distance - tail) - (coast - launch) * slowSpeed) / coast;
  const samples = fast ? 48 : 144;
  const angles = Array.from({ length: samples + 1 }, (_, i) => {
    const t = i / samples;
    if (t < launch) return start + peak * t * t / (2 * launch);
    if (t >= coast) return end - tail * ((1 - t) / (1 - coast)) ** 2;
    const elapsed = t - launch;
    return start + peak * (launch / 2 + elapsed)
      - (peak - slowSpeed) * elapsed ** 2 / (2 * (coast - launch));
  });

  return trajectory(angles);
}

// Cut whole turns on a stop request. Keep moving forward toward the same result
// instead of speeding up to squeeze five turns into one second.
export function brakePath(start, end, speed, duration) {
  const remaining = end - start;
  const ideal = speed * duration / 2;
  const turns = Math.min(Math.floor(remaining / 360), Math.max(0, Math.round((remaining - ideal) / 360)));
  const travel = remaining - turns * 360;
  return trajectory(Array.from({ length: 49 }, (_, i) => start + travel * (1 - (1 - i / 48) ** 2)));
}

function trajectory(angles) {
  const samples = angles.length - 1;
  // The compositor and the indicator use the same piecewise-linear trajectory.
  function angleAt(progress) {
    const pos = Math.min(1, Math.max(0, progress)) * samples;
    const i = Math.min(samples - 1, Math.floor(pos));
    return angles[i] + (angles[i + 1] - angles[i]) * (pos - i);
  }
  return { angles, angleAt };
}
