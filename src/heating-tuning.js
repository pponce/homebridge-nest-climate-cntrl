const MINUTE = 60000;
export const validTarget = (value) => Number.isFinite(value) && value >= 9 && value <= 32;

export function heatingTarget(desired, physical, room, maximumOffset = 1.5, scale = 'C') {
  const low = Math.max(9, desired - maximumOffset);
  const high = Math.min(32, desired + maximumOffset);
  const proposed = Math.max(low, Math.min(high, desired + physical - room));
  // Round on the device's display grid without crossing either the offset or absolute bounds.
  const toGrid = (value) => (scale === 'F' ? value * 1.8 + 32 : value * 2);
  const fromGrid = (value) => (scale === 'F' ? (value - 32) / 1.8 : value / 2);
  const minimum = Math.ceil(toGrid(low) - 1e-8);
  const maximum = Math.floor(toGrid(high) + 1e-8);
  return minimum > maximum ? null : fromGrid(Math.max(minimum, Math.min(maximum, Math.round(toGrid(proposed)))));
}

export function adjustmentFor(desired, offset, scale, suggested, ceiling) {
  if (!validTarget(desired) || !Number.isFinite(offset) || !['C', 'F'].includes(scale)) {
    return { maximumOffset: suggested, requiredOffset: null, limited: false, target: null };
  }
  const target = heatingTarget(desired, desired + offset, desired, 23, scale);
  const rangeLimited = desired + offset < 9 || desired + offset > 32;
  const requiredOffset = rangeLimited ? Math.abs(offset) : Math.abs(target - desired);
  // Round the allowed difference upward so the recommended target remains inside its bound.
  const grid = scale === 'F' ? desired * 1.8 + 32 : desired * 2;
  const factor = scale === 'F' ? 1.8 : 2;
  const usableStep = Math.max(grid - (Math.ceil(grid - 1e-8) - 1), Math.floor(grid + 1e-8) + 1 - grid) / factor;
  const maximumOffset = Math.min(ceiling, Math.ceil(Math.max(suggested, requiredOffset, usableStep) * 100 - 1e-8) / 100);
  return { maximumOffset, requiredOffset, limited: requiredOffset > maximumOffset + 1e-8, target };
}

export function compensation(sample, scale) {
  if (!sample || sample.length < 9 || !['C', 'F'].includes(scale)) {
    return null;
  }
  const [, room, physical, , , desired, limit] = sample;
  const target = heatingTarget(desired, physical, room, limit, scale);
  const unconstrained = heatingTarget(desired, physical, room, 23, scale);
  return {
    physical, room, desired, offset: physical - room, target, unconstrained,
    limited: target === null || Math.abs(target - unconstrained) > 1e-6,
    noAdjustment: target === null || Math.abs(target - desired) < 1e-6,
    belowTarget: desired - room >= 0.25,
    cannotRequestHeat: target === null || target <= physical,
  };
}

export const emptyMetrics = () => ({ minutes: 0, belowMinutes: 0, overshootMinutes: 0,
  errorDegreeMinutes: 0, limitedMinutes: 0, peakOvershoot: 0 });

export function addMetrics(totals, before, after, scale, maximumMinutes = Infinity) {
  if (!before || !after || before.length < 10 || after.length < 10 || !before[8] || !after[8] || before[9] !== after[9] ||
      before[5] !== after[5] || before[6] !== after[6] || before[7] !== after[7]) {
    return;
  }
  const elapsed = (after[0] - before[0]) / MINUTE;
  if (elapsed <= 0 || elapsed > 2) {
    return;
  }
  const minutes = Math.min(elapsed, Math.max(0, maximumMinutes - totals.minutes));
  if (!minutes) {
    return;
  }
  const error = before[1] - before[5];
  totals.minutes += minutes;
  totals.belowMinutes += error < -0.25 ? minutes : 0;
  totals.overshootMinutes += error > 0.25 ? minutes : 0;
  totals.errorDegreeMinutes += Math.abs(error) * minutes;
  totals.limitedMinutes += compensation(before, scale)?.limited ? minutes : 0;
  totals.peakOvershoot = Math.max(totals.peakOvershoot, error, 0);
}

export function metricSummary(totals) {
  const minutes = totals?.minutes ?? 0;
  return { ...totals, minutes,
    belowPercent: minutes ? 100 * totals.belowMinutes / minutes : null,
    overshootPercent: minutes ? 100 * totals.overshootMinutes / minutes : null,
    limitedPercent: minutes ? 100 * totals.limitedMinutes / minutes : null,
    meanAbsoluteError: minutes ? totals.errorDegreeMinutes / minutes : null,
  };
}
