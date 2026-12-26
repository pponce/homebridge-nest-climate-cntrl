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

// Keep only the channel, action time and confirmation state, never the raw actor.
export function targetReport(device) {
  const evidence = device.feedback?.temperature;
  const types = device.feedback?.target?.stateTypes;
  return {
    method: /^[A-Z_]{2,60}$/.test(evidence?.method) ? evidence.method : null,
    at: Number.isSafeInteger(evidence?.at) && evidence.at > 0 ? evidence.at : null,
    status: types?.includes('CONFIRMED') ? 'CONFIRMED' : types?.includes('ACCEPTED') ? 'ACCEPTED' : 'UNKNOWN',
  };
}

export function manualVerification(state, device, actual, now) {
  const report = targetReport(device);
  const { method, at, status } = report;
  const target = device.feedback?.target;
  const reject = (failure) => ({ report: { ...report, failure } });
  if (!method) {
    return reject('Google supplied no source for this change.');
  }
  if (!MANUAL.has(method)) {
    return reject('This source does not establish a manual temperature choice.');
  }
  if (device.feedback.temperature.heat !== actual) {
    return reject('The action refers to a different heating target.');
  }
  if (!at) {
    return reject('Google supplied no valid action time.');
  }
  if (!Number.isInteger(target?.generation) || target.generation !== device.feedback.generation) {
    return reject('The target report belongs to a different connection or is missing.');
  }
  if (!Number.isFinite(target.receivedAt) || target.receivedAt < at - 5000 || target.receivedAt > now + 5000 || at > now + 5000) {
    return reject('The action and report times are inconsistent.');
  }
  if (now - at > 2 * MINUTE) {
    return reject('The action is more than two minutes old.');
  }
  if (at <= (state.lastActorAt ?? 0)) {
    return reject('This action time has already been processed.');
  }
  // A reconnect may repeat old actions. Allow only the exact, previously eligible
  // accepted action during its original check, with a new report on the live stream.
  const check = state.verifyingTarget;
  const pending = check?.pending;
  if (at <= (state.ignoreActionsThrough ?? 0) &&
      !(pending?.at === at && pending.method === method && check.value === actual &&
        target.receivedAt >= pending.receivedAt && now >= check.since && now - check.since <= MINUTE)) {
    return reject('The action predates the current connection or control session.');
  }
  // Our Google writes also use the iOS method. An echoed command is never a room preference.
  if (method === 'IOS' && state.recentTargets?.some((item) =>
    Math.abs(item.value - actual) < 0.26 && Math.abs(item.at - at) < 2 * MINUTE)) {
    return reject('The iOS action matches a recent plugin command.');
  }
  if (device.data?.temperature_scale === 'F' && Math.abs((actual * 1.8 + 32) % 1 - 0.5) < 1e-5) {
    return reject('A half-degree Fahrenheit target could round to either adjacent setting.');
  }
  if (status === 'ACCEPTED') {
    return { ...reject('Google accepted the target but has not confirmed it.'), pending: { method, at, receivedAt: target.receivedAt } };
  }
  if (status !== 'CONFIRMED') {
    return reject('Google supplied no confirmation status.');
  }
  return { report, source: MANUAL.get(method) };
}

export function manualSource(state, device, actual, now) {
  return manualVerification(state, device, actual, now).source ?? null;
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

export function addHistory(state, at, reason, before, after, nest, report) {
  state.targetHistory ??= [];
  const entry = { at, reason, before: before ?? null, after: after ?? null, nest: nest ?? null };
  if (report) {
    entry.report = report;
  }
  state.targetHistory.unshift(entry);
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
