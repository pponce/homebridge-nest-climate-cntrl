// Keep cloud precision and action evidence separate from HomeKit's display grid.
// Do not expose account, device or actor identifiers to the dashboard or history.
const MINUTE = 60000;
const MANUAL = new Map([
  ['LOCAL', 'Wall thermostat'],
  ['IOS', 'iOS app'],
  ['ANDROID', 'Android app'],
  ['WEB', 'Web app'],
]);

export function temperatureEvidence(traits, type, current) {
  const setpoint = traits.target_temperature_settings?.targetTemperature;
  const actor = setpoint?.currentActorInfo;
  const time = actor?.timeOfAction;
  const at = Number(time?.seconds) * 1000 + Math.floor(Number(time?.nanos ?? 0) / 1e6);
  const method = actor?.method?.replace?.(/^HVAC_ACTOR_METHOD_/, '');
  const heat = setpoint?.heatingTarget?.value;
  const measured = traits.current_temperature?.temperatureValue?.temperature?.value;
  const valid = type === 'Thermostat' && current('target_temperature_settings') &&
    current('eco_mode_state') && traits.eco_mode_state?.ecoMode === 'ECO_MODE_INACTIVE' &&
    setpoint?.setpointType === 'SET_POINT_TYPE_HEAT' && Number.isFinite(heat);
  return {
    heat: valid ? heat : null,
    measured: current('current_temperature') && Number.isFinite(measured) ? measured : null,
    method: valid && /^[A-Z_]{2,60}$/.test(method) ? method : null,
    at: valid && Number.isSafeInteger(at) && at > 0 ? at : null,
  };
}

export function preciseReadings(safe, feedback, type) {
  const evidence = feedback?.temperature;
  if (!evidence) {
    return;
  }
  // Never revive fields invalidated in the current observation generation.
  if (Number.isFinite(evidence.heat) && Number.isFinite(safe.target_temperature_low)) {
    safe.target_temperature_low = evidence.heat;
    safe.target_temperature = evidence.heat;
  }
  const field = type === 'Thermostat' ? 'physical_temperature' : 'current_temperature';
  if (Number.isFinite(evidence.measured) && Number.isFinite(safe[field])) {
    safe[field] = evidence.measured;
  }
}

export function manualSource(state, device, actual, now) {
  const evidence = device.feedback?.temperature;
  const target = device.feedback?.target;
  const at = evidence?.at;
  if (!MANUAL.has(evidence?.method) || evidence.heat !== actual || !Number.isFinite(at) ||
      !target?.stateTypes?.includes('CONFIRMED') || target.generation !== device.feedback.generation ||
      !Number.isFinite(target.receivedAt) || target.receivedAt < at - 5000 || target.receivedAt > now + 5000 ||
      at <= (state.lastActorAt ?? 0) || at <= (state.ignoreActionsThrough ?? 0) || at > now + 5000 || now - at > 2 * MINUTE) {
    return null;
  }
  // Our Google writes also use the iOS method. An echoed command is never a room preference.
  if (evidence.method === 'IOS' && state.recentTargets?.some((item) =>
    Math.abs(item.value - actual) < 0.26 && Math.abs(item.at - at) < 2 * MINUTE)) {
    return null;
  }
  return MANUAL.get(evidence.method);
}

export function rememberCommand(state, value, at) {
  state.recentTargets = [...(state.recentTargets ?? []).filter((item) => at - item.at < 2 * MINUTE), { at, value }].slice(-8);
}

export function manualDesired(rule, desired, previous, requested, scale) {
  const display = (value) => Math.round(value * 1.8 + 32);
  const relative = rule.manualTargetBehavior === 'follow';
  let value = requested;
  if (relative) {
    const delta = scale === 'F' ? (display(requested) - display(previous)) / 1.8 : requested - previous;
    value = Number((desired + delta).toFixed(8));
  } else if (scale === 'F') {
    value = (display(requested) - 32) / 1.8;
  }
  return Math.max(9, Math.min(32, value));
}

export function addHistory(state, at, reason, before, after, nest) {
  state.targetHistory ??= [];
  state.targetHistory.unshift({ at, reason, before: before ?? null, after: after ?? null, nest: nest ?? null });
  state.targetHistory.length = Math.min(32, state.targetHistory.length);
}

export function recordDesired(state, desired, source, at) {
  if (Number.isFinite(desired) && state.recordedDesired !== desired) {
    const label = {
      schedule: 'Confirmed Nest schedule',
      initial: 'Starting room target',
      fixed: 'Fixed room setting',
      rule: 'Saved room setting',
      manual: 'Manual room adjustment',
    };
    addHistory(state, at, state.changeReason ?? label[source], state.recordedDesired, desired, state.nestTarget);
    state.recordedDesired = desired;
  }
  delete state.changeReason;
}

// Only count uninterrupted observations from a rule that is actually controlling heating.
export function monitorHeating(state, reading, desired, now) {
  if (!reading.valid || !reading.controlled || !reading.heating || !(reading.room < desired)) {
    delete state.heatingRun;
    return;
  }
  const run = state.heatingRun;
  if (!run || run.desired !== desired || now < run.last || now - run.last > 2 * MINUTE) {
    state.heatingRun = { since: now, last: now, desired };
    return;
  }
  run.last = now;
  if (!run.warned && now - run.since >= 240 * MINUTE) {
    run.warned = true;
    addHistory(state, now, 'Four hours of heating below the room target', desired, desired, reading.target);
  }
}
