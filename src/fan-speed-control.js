import {
  fanRulePlan, fanSpeedLimits, fanState, mappedSpeed, sameFanSpeed, sameFanState, supportedSpeed, speedWithinLimits, validFanState,
} from '../homebridge-ui/public/fan-speed.js';
import { refreshFanManualHolds, fanManualHoldStatus } from './fan-manual-hold.js';

const MINUTE = 60000;
const ready = (source, now) =>
  source?.kind === 'fan' && source.available && source.canControl && source.canSetSpeed &&
  source.speedAvailable && validFanState(fanState(source)) && Number.isFinite(source.lastReadAt) &&
  source.lastReadAt <= now + 1000 && now - source.lastReadAt <= 90000;

const powerReady = (source, now) => source?.kind === 'fan' && source.available && source.canControl &&
  typeof source.running === 'boolean' && Number.isFinite(source.lastReadAt) &&
  source.lastReadAt <= now + 1000 && now - source.lastReadAt <= 90000;

export function finishFanResume(state, id) {
  if (state.fanResumeTargets) {
    state.fanResumeTargets = state.fanResumeTargets.filter((target) => target !== id);
  }
}

export function prepareFanRules(engine) {
  const states = [...engine.states.values()].filter((state) => state.rule.kind === 'fan');
  const known = new Set(states.flatMap((state) => state.rule.targetIds));
  const lastWrites = new Map();
  for (const state of states) {
    for (const [id, at] of Object.entries(state.fanWrites ?? {})) {
      if (Number.isFinite(at)) {
        lastWrites.set(id, Math.max(lastWrites.get(id) ?? 0, at));
      }
    }
  }
  for (const map of [engine.fanOverrides, engine.fanObservations, engine.fanManualHolds]) {
    for (const id of map.keys()) {
      if (!known.has(id)) {
        map.delete(id);
      }
    }
  }
  for (const id of known) {
    const source = engine.sources.get(id);
    if (!powerReady(source, engine.now())) {
      continue;
    }
    const current = { running: source.running, speed: source.speedAvailable ? source.speed : undefined };
    const before = engine.fanObservations.get(id);
    const holding = states.some((state) => state.rule.id === engine.fanManualHolds.get(id)?.owner &&
      state.rule.enabled && !state.paused);
    const watched = holding || states.some((state) => state.rule.enabled && !state.paused &&
      state.windowStatus?.active !== false && state.occupancyStatus?.matches !== false && state.rule.targetIds.includes(id));
    if (watched && !engine.leases.has('fan:' + id) && before &&
        (before.running !== current.running || (Number.isFinite(before.speed) && Number.isFinite(current.speed) &&
          !sameFanSpeed(before.speed, current.speed, source.speedMapping)))) {
      // A new observed change extends an existing manual hold, but never clears a command-error pause.
      if (!engine.fanOverrides.has(id) || engine.fanManualHolds.has(id)) {
        engine.manualFan(id, 'The fan changed outside automatic control. Resume this fan when ready.', true,
          engine.fanManualHolds.get(id)?.owner);
      }
    }
    if (watched) {
      engine.fanObservations.set(id, current);
    } else {
      engine.fanObservations.delete(id);
    }
  }
  refreshFanManualHolds(engine, (id, state) => powerReady(engine.sources.get(id), engine.now()) &&
    (state.rule.speedMode === 'last' || ready(engine.sources.get(id), engine.now())));
  const winners = new Map();
  for (const state of states.sort((a, b) => b.rule.priority - a.rule.priority)) {
    state.fanTargets = [];
    state.fanSpeeds = [];
    if (!state.rule.enabled || state.paused || state.windowStatus?.active === false || state.occupancyStatus?.matches === false) {
      continue;
    }
    const rule = state.rule;
    const temperature = rule.action === 'temperature' || rule.speedMode === 'curve' ? engine.temperatureInputs(rule) : null;
    const thermostat = engine.device(rule.thermostatId);
    const hvacState = engine.connected(thermostat) ? thermostat.data.hvac_state : undefined;
    state.roomTemperature = temperature;
    state.fanPlan = fanRulePlan(rule, { temperature, hvacState, previousDemand: state.demand === true });
    if (state.occupancyStatus?.matches === null) {
      state.fanPlan.demand = undefined;
    }
    if (state.fanPlan.demand !== undefined) {
      state.demand = state.fanPlan.demand;
    } else if (rule.speedMode === 'curve') {
      state.demand = false;
    }
    for (const id of rule.targetIds) {
      // An unknown higher-priority condition reserves the fan instead of permitting a surprising fallback.
      if (!engine.fanOverrides.has(id) && state.fanPlan.demand !== false && !winners.has(id)) {
        winners.set(id, state);
      }
    }
  }
  for (const state of states) {
    // An explicit Resume owns the current off decision too. A requesting rule always
    // wins first, so resuming an idle rule cannot stop another rule's active fan.
    for (const id of state.fanResumeTargets ?? []) {
      if (!state.rule.targetIds.includes(id) || winners.has(id) && winners.get(id) !== state) {
        finishFanResume(state, id);
      } else if (state.rule.enabled && !state.paused && state.windowStatus?.active !== false &&
          state.occupancyStatus?.matches === true && state.fanPlan?.demand === false && !engine.fanOverrides.has(id)) {
        winners.set(id, state);
      }
    }
  }
  for (const state of states) {
    state.fanAssignments = state.rule.targetIds.map((id) => {
      const winner = winners.get(id);
      if (winner === state && engine.fanWinners.get(id) !== state.rule.id) {
        delete state.fanObserved?.[id];
        delete state.fanSpeedObserved?.[id];
      }
      const selected = !engine.fanOverrides.has(id) && (winner === state ||
        (!winner && !state.paused && state.rule.enabled && state.windowStatus?.active !== false &&
          state.occupancyStatus?.matches !== false && engine.leases.get('fan:' + id)?.owner === state.rule.id));
      if (selected) {
        state.fanTargets.push(id);
        if (lastWrites.has(id)) {
          (state.fanWrites ??= {})[id] = lastWrites.get(id);
        }
      }
      return { id, name: engine.sources.get(id)?.name || 'Room fan', controller: winner?.rule.name ?? null,
        priority: winner?.rule.priority, selected, override: engine.fanOverrides.get(id) ?? null,
        manualHold: fanManualHoldStatus(engine, id) };
    });
  }
  engine.fanWinners = new Map([...winners].map(([id, state]) => [id, state.rule.id]));
}

export async function handoffFanLease(engine, key, lease, state) {
  const source = engine.sources.get(lease.targetId);
  if (!powerReady(source, engine.now()) || (lease.mode === 'speed' && !ready(source, engine.now()))) {
    return false;
  }
  const previous = engine.states.get(lease.owner);
  if (lease.mode === 'speed' ? !observe(engine, key, lease, source, previous) :
      !engine.observe(key, lease, source.running, previous)) {
    return false;
  }
  if (state.rule.speedMode !== 'last' && lease.mode !== 'speed') {
    if (!ready(source, engine.now())) {
      await engine.release(key, lease);
      return false;
    }
    lease.baseline = { running: lease.baseline, speed: source.speed };
    lease.before = fanState(source);
    lease.expected = fanState(source);
    lease.mode = 'speed';
    lease.step = 'power';
    lease.maximum = fanSpeedLimits(state.rule).maximum;
  }
  lease.owner = state.rule.id;
  (state.fanWrites ??= {})[lease.targetId] = lease.sentAt;
  return true;
}

export function validSpeedLease(lease) {
  return ['baseline', 'before', 'expected'].every((key) => validFanState(lease[key])) &&
    ['speed', 'power'].includes(lease.step) && Number.isFinite(lease.maximum) && lease.maximum >= 1 && lease.maximum <= 100;
}

export function fanFeedbackAction(engine, lease, state, status, message) {
  if (state?.lastAction?.targetId === lease.targetId ||
      state?.lastAction && !state.lastAction.targetId && state.lastAction.at >= lease.sentAt) {
    state.lastAction = { ...state.lastAction, targetId: lease.targetId, status, message,
      ...(status === 'confirmed' ? { confirmedAt: engine.now() } : {}) };
  }
}

export function waitFanFeedback(engine, lease, state) {
  const recovering = engine.now() - lease.sentAt >= 2 * MINUTE;
  if (state) {
    state.phase = recovering ? 'recovering' : 'waiting';
    state.reason = recovering ? 'Recovering fan feedback. Current readings are checked automatically; no repeat command is sent.' :
      'Waiting for the fan to confirm its speed or power setting.';
    if (recovering) {
      fanFeedbackAction(engine, lease, state, 'recovering',
        (engine.sources.get(lease.targetId)?.name || 'Room fan') + ': command accepted; recovering device feedback.');
    }
  }
  return false;
}

function observe(engine, key, lease, source, state) {
  const current = fanState(source);
  const speedMatches = sameFanSpeed(current.speed, lease.expected.speed, source.speedMapping);
  // A speed setter may also turn the fan on. Power is written separately only after speed feedback is confirmed.
  const confirmed =
    lease.pending && lease.step === 'speed'
      ? speedMatches && (current.running === lease.before.running || current.running)
      : current.running === lease.expected.running && (current.running ? speedMatches : lease.pending || speedMatches);
  if (confirmed) {
    if (lease.pending) {
      fanFeedbackAction(engine, lease, state, 'confirmed', (source.name || 'Room fan') +
        (lease.step === 'speed' ? ': speed confirmed by device.' : ': power confirmed by device.'));
    }
    lease.expected = current;
    lease.pending = false;
    return true;
  }
  // Power and speed are separate HAP readings. A speed setter may turn power on first.
  const intermediate = lease.step === 'speed' && !lease.before.running && current.running &&
    sameFanSpeed(current.speed, lease.before.speed, source.speedMapping);
  if (lease.pending && (sameFanState(current, lease.before, source.speedMapping) || intermediate)) {
    return waitFanFeedback(engine, lease, state);
  }
  engine.leases.delete(key);
  fanFeedbackAction(engine, lease, state, 'conflict', (source.name || 'Room fan') + ': reported a conflicting setting; review and Resume.');
  engine.manualFan(lease.targetId,
    'The fan reported a different speed or power setting from the expected command. Review it, then Resume.',
    !lease.pending, lease.owner);
  return false;
}

async function write(engine, key, lease, source, desired, state, restoring = false) {
  const previousLease = engine.leases.has(key) ? structuredClone(lease) : undefined;
  const previousWrite = state?.fanWrites?.[lease.targetId];
  const speedStep = desired.running && !sameFanSpeed(source.speed, desired.speed, source.speedMapping);
  lease.before = fanState(source);
  lease.expected = { running: speedStep ? source.running : desired.running, speed: desired.speed };
  lease.step = speedStep ? 'speed' : 'power';
  lease.pending = true;
  lease.restoring = restoring;
  lease.sentAt = engine.now();
  if (state) {
    (state.fanWrites ??= {})[lease.targetId] = lease.sentAt;
  }
  engine.leases.set(key, lease);
  await engine.persist();
  if (!restoring && !engine.windowPermits(state, lease.targetId)) {
    engine.undoPreparedCommand(key, lease, previousLease, state, previousWrite);
    return;
  }
  const options = {
    minimum: restoring ? 1 : (fanSpeedLimits(state.rule)?.minimum ?? 1),
    maximum: lease.maximum,
    speedMapping: source.speedMapping,
    guard: () => restoring || engine.windowPermits(state, lease.targetId),
  };
  try {
    if (speedStep) {
      await engine.access.setFanSpeed(lease.targetId, desired.speed, lease.before, options);
    } else {
      await engine.access.setFan(lease.targetId, desired.running, lease.before, options);
    }
  } catch (error) {
    if (error.code === 'CLIMATE_CONFLICT' && !restoring && !engine.windowPermits(state, lease.targetId)) {
      engine.undoPreparedCommand(key, lease, previousLease, state, previousWrite);
      return;
    }
    // Keep ownership of other fans so a partial group command can still restore them.
    error.fanTargetId = lease.targetId;
    throw error;
  }
  if (state) {
    state.phase = 'waiting';
    const message = speedStep ? ': speed ' + desired.speed + '% accepted; awaiting feedback.' :
      desired.running ? ': on command accepted; awaiting feedback.' : ': off command accepted; awaiting feedback.';
    state.lastAction = {
      at: engine.now(), targetId: lease.targetId, status: 'accepted',
      value: desired.running ? desired.speed : 0,
      message: (source.name || 'Room fan') + message,
    };
  }
}

export async function releaseFanSpeed(engine, key, lease) {
  lease.restoring = true;
  const source = engine.sources.get(lease.targetId);
  if (!ready(source, engine.now())) {
    return;
  }
  const state = engine.states.get(lease.owner);
  if (!observe(engine, key, lease, source, state)) {
    return;
  }
  // Even a previous manual setting is restored only within the rule's speed cap.
  const configuredMaximum = state && fanSpeedLimits(state.rule)?.maximum;
  if (Number.isFinite(configuredMaximum)) {
    lease.maximum = Math.min(lease.maximum, configuredMaximum);
  }
  const desired = { ...lease.baseline };
  if (desired.running) {
    desired.speed = supportedSpeed(source, Math.min(desired.speed, lease.maximum), 1, lease.maximum);
    if (desired.speed === null) {
      desired.running = false;
      desired.speed = source.speed;
      if (state) {
        state.reason = 'No supported running speed fits the cap. Stopping the owned fan.';
      }
    }
  }
  if ((!desired.running && !source.running) || sameFanState(fanState(source), desired, source.speedMapping)) {
    engine.leases.delete(key);
    if (state) {
      (state.fanSpeedObserved ??= {})[lease.targetId] = fanState(source);
    }
    return;
  }
  await write(engine, key, lease, source, desired, state, true);
}

export async function runFanSpeed(engine, state, targetIds) {
  const rule = state.rule;
  const plan = state.fanPlan;
  if (plan.demand === undefined) {
    state.demand = false;
    state.phase = 'waiting';
    state.reason = 'Temperature readings or speed settings are unavailable. Returning owned fans to their previous state when possible.';
    for (const [key, lease] of engine.leases) {
      if (lease.owner === rule.id && targetIds.includes(lease.targetId)) {
        await engine.release(key, lease);
      }
    }
    return;
  }
  state.phase = 'active';
  state.reason = plan.demand ? 'Run condition is met.' : 'Run condition is clear.';
  state.nextChangeAt = null;
  state.fanSpeedObserved ??= {};
  state.fanWrites ??= {};
  for (const id of targetIds) {
    const key = 'fan:' + id;
    const source = engine.sources.get(id);
    let lease = engine.leases.get(key);
    const limits = plan.limits ?? { minimum: 1, maximum: lease?.maximum ?? 100 };
    const requested = rule.speedMode === 'last' ? source?.speed : plan.speed ?? limits.minimum;
    const speed = supportedSpeed(source, requested, limits.minimum, limits.maximum);
    state.fanSpeeds.push({
      id,
      name: source?.name || 'Room fan',
      currentSpeed: ready(source, engine.now()) ? (source.running ? source.speed : 0) : null,
      proposedSpeed: plan.demand ? speed : 0,
      maximumSpeed: limits.maximum,
    });
    if (!ready(source, engine.now()) || speed === null) {
      state.phase = 'waiting';
      state.reason = 'A selected fan needs readable speed control and a supported speed between the minimum and maximum.';
      if (lease?.mode === 'speed' && ready(source, engine.now())) {
        await releaseFanSpeed(engine, key, lease);
      }
      continue;
    }
    if (lease && (lease.mode !== 'speed' || lease.owner !== rule.id || lease.restoring || !observe(engine, key, lease, source, state))) {
      if (state.paused) {
        return;
      }
      continue;
    }
    if (!lease && state.fanSpeedObserved[id] && !sameFanState(fanState(source), state.fanSpeedObserved[id], source.speedMapping)) {
      engine.manualFan(id, 'A selected fan speed or power setting changed outside this rule. Resume when ready for automatic control.',
        true, rule.id);
      continue;
    }
    state.fanSpeedObserved[id] = fanState(source);
    const resuming = state.fanResumeTargets?.includes(id) === true;
    if (resuming) {
      // Resume ends the manual setting. Off becomes the idle state for this run;
      // later manual changes still release ownership and establish a new hold.
      lease ??= { kind: 'fan', mode: 'speed', targetId: id, owner: rule.id, maximum: limits.maximum,
        before: fanState(source), expected: fanState(source), sentAt: engine.now(), step: 'power', pending: false };
      lease.baseline = { running: false, speed: source.speed };
      engine.leases.set(key, lease);
      if (!plan.demand) {
        finishFanResume(state, id);
        if (source.running) {
          await write(engine, key, lease, source, { running: false, speed: source.speed }, state);
        } else {
          engine.leases.delete(key);
        }
        continue;
      }
    }
    if (!plan.demand) {
      if (lease) {
        await releaseFanSpeed(engine, key, lease);
      }
      continue;
    }
    if (source.running && sameFanSpeed(source.speed, speed, source.speedMapping)) {
      finishFanResume(state, id);
      continue;
    }
    // Complete a staged start promptly; subsequent changes are limited to once a minute.
    const stagedStart = lease?.step === 'speed' && !source.running && sameFanSpeed(source.speed, speed, source.speedMapping);
    const overCap = source.running && source.speed > limits.maximum &&
      !speedWithinLimits(source, source.speed, 1, limits.maximum);
    if (!resuming && !stagedStart && !overCap && Number.isFinite(state.fanWrites[id]) && engine.now() - state.fanWrites[id] < MINUTE) {
      state.phase = 'waiting';
      state.reason = 'Waiting for the one-minute fan-speed update interval.';
      state.nextChangeAt = state.fanWrites[id] + MINUTE;
      continue;
    }
    const atEnd = speed === supportedSpeed(source, limits.minimum, limits.minimum, limits.maximum) ||
      speed === supportedSpeed(source, limits.maximum, limits.minimum, limits.maximum);
    const mappedChange = mappedSpeed(source.speedMapping, source.speed) && mappedSpeed(source.speedMapping, speed);
    if (!resuming && !mappedChange && rule.speedMode === 'curve' && lease && source.running && !overCap && !atEnd &&
        Math.abs(source.speed - speed) < 5) {
      continue;
    }
    if (!lease) {
      const baseline = fanState(source);
      lease = { kind: 'fan', mode: 'speed', targetId: id, owner: rule.id, baseline, maximum: limits.maximum };
    }
    lease.maximum = limits.maximum;
    finishFanResume(state, id);
    await write(engine, key, lease, source, { running: true, speed }, state);
  }
}

