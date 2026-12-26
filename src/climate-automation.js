import {
  manualDesired, manualVerification, targetReport, rememberCommand, recordDesired, addHistory, monitorHeating,
} from './temperature-intent.js';
import { heatingTarget } from './heating-tuning.js';
export { heatingTarget } from './heating-tuning.js';
import { occupancyConditionStatus } from '../homebridge-ui/public/occupancy-condition.js';
import { ruleWindow, windowActive, ruleTimeZone, ruleInTimeZone } from '../homebridge-ui/public/rule-window.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { ClimateAccess } from '../homebridge-ui/climate-access.js';
import { HeatingResponse } from './heating-response.js';
import { DashboardConfigError } from './web-dashboard-config.js';
import { expiredTemperature, sensorSources, presenceSources } from '../homebridge-ui/public/sensor-preview.js';
import {
  scheduleTimeZone, selectedNestSensor, temperatureTargetMode, desiredRoomTarget, roomTargetSource,
} from '../homebridge-ui/public/climate-utils.js';
import { normalizeFanRule, sameFanSpeed } from '../homebridge-ui/public/fan-speed.js';
import {
  runFanSpeed, releaseFanSpeed, validSpeedLease, prepareFanRules, handoffFanLease, waitFanFeedback, fanFeedbackAction, finishFanResume,
} from './fan-speed-control.js';
import { TemperatureSensorSetup, nativeSensorAllowsHeating } from './temperature-sensor-setup.js';
import { explainRule } from './climate-explanations.js';
import { recordFanManualHold, clearFanManualHold, validFanManualHolds, fanManualHoldStatus } from './fan-manual-hold.js';

const MINUTE = 60000;
const ACK_TIMEOUT = 2 * MINUTE;
const FEEDBACK_REFRESH_DELAY = 30000;
const MAX_FEEDBACK_REFRESH_DELAY = 5 * MINUTE;
const LEGACY_UNVERIFIED = 'Nest changed without a confirmed source. Review the room target and Resume when ready.';
const UNVERIFIED_PAUSE = 'Nest reported an unverified change. Control resumes when Google confirms the previous Nest target ' +
  'and the rule is ready. Review the target before choosing Resume yourself.';
const UNVERIFIED_EVENT = 'Unverified Nest change. Control paused';
const LEGACY_SCHEDULE_TIMEOUT = 'Nest did not confirm its scheduled heating target. Review it, then Resume automatic control.';
// Nest's mapped feedback is rounded to 0.5 °C, including whole-Fahrenheit targets.
// A 0.26 °C tolerance accepts that rounding while detecting the next reported half-degree step.
const equal = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.26 : a === b);
const fresh = (source, now) =>
  source?.available === true && Number.isFinite(source.lastReadAt) && source.lastReadAt <= now + 1000 && now - source.lastReadAt <= 90000;
const target = (device) => device?.data.target_temperature_low ?? device?.data.target_temperature;
const validTarget = (value) => Number.isFinite(value) && value >= 9 && value <= 32;
// A new, precise report is required to lift a hold. The wider tolerance for
// matching rounded command feedback must not clear a different heating target.
function confirmedReturn(device, expected, since, now) {
  const meta = device.feedback?.target;
  const actual = target(device);
  return validTarget(actual) && Math.abs(actual - expected) <= 0.01 && device.feedback?.temperature?.heat === actual &&
    Number.isInteger(meta?.generation) && meta.generation === device.feedback.generation &&
    Number.isFinite(meta.receivedAt) && meta.receivedAt > since && meta.receivedAt <= now + 5000 &&
    meta.stateTypes?.includes('CONFIRMED');
}

const desiredTarget = desiredRoomTarget;
const flatten = (rules) => [...rules.temperature, ...rules.fans, ...rules.occupancy];

function schedulePosition(entries, timeZone, now) {
  if (!entries.length) {
    return { position: null, desired: null };
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(now))
      .map((part) => [part.type, part.value]),
  );
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
  const seconds = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
  const today = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  // Compare local calendar events rather than extrapolating seconds across daylight-saving changes.
  const events = entries
    .filter(
      (entry) =>
        Number.isInteger(entry.day) &&
        entry.day >= 0 &&
        entry.day <= 6 &&
        Number.isFinite(entry.time) &&
        entry.time >= 0 &&
        entry.time < 86400,
    )
    .map((entry) => {
      let days = (weekday - entry.day + 7) % 7;
      if (days === 0 && entry.time > seconds) {
        days = 7;
      }
      return { position: today - days * 86400000 + entry.time * 1000, desired: entry['temp-min'] };
    });
  const position = events.length ? Math.max(...events.map((event) => event.position)) : null;
  const active = events.filter((event) => event.position === position);
  const desired = active.length && active.every((event) => validTarget(event.desired) && event.desired === active[0].desired) ?
    active[0].desired : null;
  return { position, desired };
}

export function automationSources(snapshot, external) {
  const temperatures = sensorSources(snapshot, external);
  const serials = new Set(snapshot.devices.map((device) => device.serial));
  return [
    ...temperatures,
    ...presenceSources(snapshot, external),
    ...(external.sources ?? []).filter(
      (source) =>
        !['temperature', 'occupancy'].includes(source.kind) &&
        !String(source.serial ?? '').startsWith('CLIMATE-PRESENCE-') &&
        !(source.kind === 'fan' && (serials.has(source.serial) || /nest|google/i.test(source.manufacturer ?? ''))),
    ),
  ];
}


export class ClimateAutomation {
  constructor({ directory, dashboard, config, accessFactory, presence, onState, now = Date.now, intervalMs = 15000, log }) {
    this.directory = directory;
    this.dashboard = dashboard;
    this.config = config;
    this.accessFactory = accessFactory ?? (() => new ClimateAccess(config.file));
    this.presence = presence;
    this.now = now;
    this.intervalMs = intervalMs;
    this.log = log;
    this.onState = onState;
    this.states = new Map();
    this.sources = new Map();
    this.explanations = new Map();
    this.leases = new Map();
    this.fanOverrides = new Map();
    this.fanManualHolds = new Map();
    this.fanObservations = new Map();
    this.fanWinners = new Map();
    this.feedbackRefreshes = new Map();
    this.queue = Promise.resolve();
    this.saving = Promise.resolve();
    this.external = { sources: [], bridges: [] };
    this.rules = [];
    this.stopping = false;
    this.heatingResponse = new HeatingResponse({ directory, now });
    this.sensorSetup = new TemperatureSensorSetup(this);
  }

  notifyState() {
    try {
      this.onState?.();
    } catch {
      this.log?.warn?.('Climate status could not be refreshed in Apple Home. Automatic control will continue.');
    }
  }

  async start({ schedule = true } = {}) {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    try {
      const bytes = await fs.readFile(path.join(this.directory, 'automation.json'), 'utf8');
      const data = JSON.parse(bytes);
      if (
        bytes.length > 1048576 ||
        data.version !== 1 ||
        !Array.isArray(data.states) ||
        !Array.isArray(data.leases) ||
        data.states.length > 96 ||
        data.leases.length > 256
      ) {
        throw new Error('Invalid automation state');
      }
      for (const [id, state] of data.states) {
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !state || typeof state !== 'object' || !state.rule || state.rule.id !== id) {
          throw new Error('Invalid saved rule');
        }
        state.awaySince = null;
        if (state.rule.kind === 'temperature') {
          state.ignoreActionsThrough = this.now();
          delete state.heatingRun;
          if (state.verifyingTarget) {
            // The exception for an in-flight action ends with this bridge process.
            delete state.verifyingTarget.pending;
          }
          if (!Array.isArray(state.targetHistory) || state.targetHistory.length > 32) {
            delete state.targetHistory;
          }
          if (state.scheduleTarget && (!validTarget(state.scheduleTarget.expected) || !Number.isFinite(state.scheduleTarget.at))) {
            throw new Error('Invalid saved schedule target');
          }
          if (state.roomTarget && (!validTarget(state.roomTarget.value) ||
              !['manual', 'schedule', 'initial'].includes(state.roomTarget.source))) {
            throw new Error('Invalid saved room target');
          }
          if (state.manualTarget && (!state.manualTarget.accepted || !validTarget(state.manualTarget.expected) ||
              !validTarget(state.manualTarget.desired) || !Number.isFinite(state.manualTarget.at))) {
            state.paused = true;
            state.reason = 'A manual target was not confirmed before restart. Review Nest, then Resume.';
            delete state.manualTarget;
          }
        }
        if (state.rule.kind === 'fan') {
          state.rule = normalizeFanRule(state.rule);
          if (state.fanResumeTargets !== undefined && (!Array.isArray(state.fanResumeTargets) ||
              state.fanResumeTargets.length > 256 || state.fanResumeTargets.some((id) => typeof id !== 'string'))) {
            throw new Error('Invalid saved fan resume request');
          }
        }
        if (state.rule.kind !== 'presence' && state.rule.enabled && !state.paused) {
          state.restartPolicyPending = true;
          state.recovering = true;
          state.phase = 'waiting';
          state.temperatureControl = 'waiting';
          state.reason = 'Bridge restarted. Waiting for current readings and equipment checks.';
        }
        this.states.set(id, state);
      }
      for (const [key, lease] of data.leases) {
        const isTemperature = lease?.kind === 'temperature';
        const validValue = (value) => (isTemperature ? Number.isFinite(value) && value >= 9 && value <= 32 : typeof value === 'boolean');
        if (
          !['temperature', 'fan'].includes(lease?.kind) ||
          typeof lease.targetId !== 'string' ||
          key !== lease.kind + ':' + lease.targetId ||
          !this.states.has(lease.owner) ||
          (lease.mode === 'speed'
            ? lease.kind !== 'fan' || !validSpeedLease(lease)
            : !validValue(lease.baseline) || !validValue(lease.expected) || !validValue(lease.before)) ||
          !Number.isFinite(lease.sentAt)
        ) {
          throw new Error('Invalid saved command');
        }
        this.leases.set(key, lease);
      }
      if (data.fanOverrides !== undefined) {
        if (!Array.isArray(data.fanOverrides) || data.fanOverrides.length > 256 || data.fanOverrides.some((entry) =>
          !Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || entry[0].length > 256 ||
          typeof entry[1] !== 'string' || entry[1].length > 300)) {
          throw new Error('Invalid saved fan overrides');
        }
        this.fanOverrides = new Map(data.fanOverrides);
      }
      if (data.fanManualHolds !== undefined) {
        if (!validFanManualHolds(data.fanManualHolds)) {
          throw new Error('Invalid saved manual fan holds');
        }
        this.fanManualHolds = new Map(data.fanManualHolds);
      }
      if (data.fanObservations !== undefined) {
        if (!Array.isArray(data.fanObservations) || data.fanObservations.length > 256 || data.fanObservations.some((entry) =>
          !Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || entry[0].length > 256 ||
          typeof entry[1]?.running !== 'boolean' ||
          (entry[1].speed !== undefined && (!Number.isFinite(entry[1].speed) || entry[1].speed < 0 || entry[1].speed > 100)))) {
          throw new Error('Invalid saved fan observations');
        }
        this.fanObservations = new Map(data.fanObservations);
      }
      this.sensorSetup.load(data.sensorSetups);
      // An older pause has no recovery marker. Only migrate the original owning
      // rule when its last event and every affected group's pause agree.
      for (const state of this.states.values()) {
        if (state.rule.kind !== 'temperature' || !state.paused || !state.controlStarted) {
          continue;
        }
        const event = state.targetHistory?.[0];
        if (state.thermostatPause === LEGACY_UNVERIFIED && event?.reason === UNVERIFIED_EVENT &&
            Number.isFinite(event.at) && validTarget(state.referenceTarget)) {
          const group = this.temperatureGroup(state.rule.thermostatId);
          if (group.every((entry) => entry.paused && entry.thermostatPause === LEGACY_UNVERIFIED)) {
            this.pause(state, UNVERIFIED_PAUSE);
            state.targetRecovery = { expected: state.referenceTarget, since: event.at };
          }
        }
        if (state.targetRecovery && state.thermostatPause === UNVERIFIED_PAUSE) {
          state.restartPolicyPending = true;
        }
      }
      // Older schedule timeouts retained their pending event but latched every group off.
      // Only that exact recoverable pause may migrate; user/conflict/restart-policy pauses still win.
      for (const state of this.states.values()) {
        if (state.rule.kind !== 'temperature' || !state.paused || !state.controlStarted ||
            state.reason !== LEGACY_SCHEDULE_TIMEOUT || !state.scheduleTarget) {
          continue;
        }
        const groups = [...this.states.values()].filter((entry) =>
          entry.rule.kind === 'temperature' && entry.rule.thermostatId === state.rule.thermostatId);
        if (groups.some((entry) => entry.paused && entry.thermostatPause !== LEGACY_SCHEDULE_TIMEOUT &&
            entry.reason !== LEGACY_SCHEDULE_TIMEOUT)) {
          continue;
        }
        state.scheduleTarget.priorTargets ??= [state.referenceTarget, state.nestTarget].filter(validTarget);
        this.supersedeHeatingCommand(state);
        for (const candidate of groups) {
          if (candidate.thermostatPause === LEGACY_SCHEDULE_TIMEOUT || candidate.reason === LEGACY_SCHEDULE_TIMEOUT) {
            candidate.paused = false;
            delete candidate.thermostatPause;
            candidate.restartPolicyPending = true;
            candidate.recovering = true;
          }
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.states.clear();
        this.leases.clear();
        this.fanOverrides.clear();
        this.fanManualHolds.clear();
        this.fanObservations.clear();
        this.sensorSetup.leases.clear();
        this.recoveryRequired = true;
        this.error = 'Saved automation state could not be read. Review equipment and Resume each rule.';
      }
    }
    await this.heatingResponse.start();
    this.dashboard.automation = this;
    await this.tick();
    if (schedule && !this.stopping) {
      this.timer = setInterval(() => {
        this.tick();
      }, this.intervalMs);
      this.timer.unref();
    }
  }

  serialize(operation) {
    const next = this.queue.then(operation);
    this.queue = next.catch(() => {});
    return next;
  }

  async persist() {
    for (const state of this.states.values()) {
      if (state.rule.kind === 'temperature') {
        recordDesired(state, desiredTarget(state), roomTargetSource(state), this.now());
      }
    }
    const bytes = JSON.stringify({ version: 1, states: [...this.states], leases: [...this.leases],
      fanOverrides: [...this.fanOverrides], fanManualHolds: [...this.fanManualHolds],
      fanObservations: [...this.fanObservations], sensorSetups: this.sensorSetup.entries() });
    const operation = this.saving.then(async () => {
      const temporary = path.join(this.directory, 'automation-' + crypto.randomUUID() + '.tmp');
      let file;
      try {
        file = await fs.open(temporary, 'wx', 0o600);
        await file.writeFile(bytes);
        await file.sync();
        await file.close();
        file = undefined;
        await fs.rename(temporary, path.join(this.directory, 'automation.json'));
      } finally {
        await file?.close();
        await fs.rm(temporary, { force: true });
      }
    });
    this.saving = operation.catch(() => {});
    return operation;
  }

  snapshot() {
    return {
      available: !this.stopping,
      error: this.error ?? null,
      intervalSeconds: this.intervalMs / 1000,
      rules: [...this.states.values()].map((state) => ({
        id: state.rule.id,
        enabled: state.rule.enabled,
        kind: state.rule.kind,
        name: state.rule.name,
        thermostatId: state.rule.thermostatId,
        temperatureControl: state.rule.kind === 'temperature' ? this.temperatureControlStatus(state) : undefined,
        phase: state.phase ?? 'waiting',
        reason: state.reason,
        paused: state.paused === true || (state.rule.kind === 'fan' && state.rule.targetIds.length > 0 &&
          state.rule.targetIds.every((id) => this.fanOverrides.has(id))),
        roomTemperature: state.roomTemperature,
        fanSpeeds: state.fanSpeeds,
        fanAssignments: state.fanAssignments,
        fanOverrides: state.rule.kind === 'fan' ? state.rule.targetIds.filter((id) => this.fanOverrides.has(id)) : undefined,
        priority: state.rule.priority,
        window: state.rule.window,
        occupancyCondition: state.occupancyStatus,
        nextWindowStart: state.windowStatus?.nextStart ?? null,
        desiredTemperature: desiredTarget(state),
        savedDesiredTemperature: state.rule.desiredTemperature,
        targetMode: state.rule.kind === 'temperature' ? temperatureTargetMode(state.rule) : undefined,
        targetSource: roomTargetSource(state),
        manualTargetBehavior: state.rule.kind === 'temperature' ? state.rule.manualTargetBehavior ?? 'exact' : undefined,
        targetHistory: state.targetHistory,
        heatingWarningSince: state.heatingRun?.warned ? state.heatingRun.since : undefined,
        missingSince: state.missingSince,
        verifyingTarget: state.verifyingTarget && { since: state.verifyingTarget.since, value: state.verifyingTarget.value },
        targetRecovery: state.targetRecovery,
        hasSchedule: state.scheduleKey !== undefined && state.scheduleKey !== null,
        nestTarget: target(this.dashboard.devices.get(state.rule.thermostatId)) ?? state.nestTarget,
        nestUpdatedAt: this.dashboard.devices.get(state.rule.thermostatId)?.lastUpdate,
        proposedTarget: state.proposedTarget,
        nextChangeAt: state.nextChangeAt,
        home: state.home,
        evaluatedAt: state.evaluatedAt,
        fault: state.fault,
        override: state.override,
        lastAction: state.lastAction,
        feedback: state.rule.kind === 'temperature' ? this.heatingFeedbackState(state) : undefined,
        sensorSetup: this.sensorSetup.status(state.rule),
        explanation: this.explanations.get(state.rule.id),
      })),
      pendingRestorations: [...this.leases.values()].filter((lease) => lease.restoring).length,
      sensorSetups: this.sensorSetup.snapshot(),
    };
  }

  async readSources() {
    if (!this.access) {
      const access = this.accessFactory();
      try {
        await access.start();
        this.access = access;
      } catch (error) {
        access.close();
        throw error;
      }
    }
    this.external = await this.access.refresh();
    return this.external;
  }

  temperatureControlStatus(state) {
    if (this.stopping || this.error) {
      return 'unavailable';
    }
    const lease = this.leases.get('temperature:' + state.rule.thermostatId);
    if (lease?.owner === state.rule.id && lease.restoring) {
      return 'restoring';
    }
    if (!state.rule.enabled) {
      return 'disabled';
    }
    if (state.paused) {
      return 'paused';
    }
    return state.temperatureControl ?? 'waiting';
  }

  heatingFeedbackState(state) {
    const lease = this.leases.get('temperature:' + state.rule.thermostatId);
    const pending = state.scheduleTarget ?? state.manualTarget ??
      (lease?.owner === state.rule.id && lease.pending && !lease.restoring ? lease : null);
    if (!pending) {
      return null;
    }
    const kind = state.scheduleTarget ? 'schedule' : state.manualTarget ? 'manual' : 'command';
    const since = pending.at ?? pending.sentAt;
    const automatic = kind !== 'manual' && state.rule.enabled && !state.paused && state.windowStatus?.active !== false &&
      this.occupancyCondition(state).matches === true;
    return { kind, expected: pending.expected, since,
      automaticRecovery: automatic,
      recovering: automatic && this.now() - since >= ACK_TIMEOUT,
      refreshAttempts: pending.feedbackRefreshAttempts ?? 0,
      nextRefreshAt: pending.feedbackNextRefreshAt ?? since + FEEDBACK_REFRESH_DELAY };
  }

  waitHeatingFeedback(state, pending, kind) {
    const since = pending.at ?? pending.sentAt;
    const elapsed = this.now() - since;
    const device = this.dashboard.devices.get(state.rule.thermostatId);
    const account = device?.account;
    const next = pending.feedbackNextRefreshAt ?? since + FEEDBACK_REFRESH_DELAY;
    if (elapsed >= FEEDBACK_REFRESH_DELAY && this.now() >= next &&
        this.now() >= (this.feedbackRefreshes.get(account) ?? 0)) {
      const attempts = Math.min(8, (pending.feedbackRefreshAttempts ?? 0) + 1);
      pending.feedbackRefreshAttempts = attempts;
      pending.feedbackNextRefreshAt = this.now() + Math.min(MAX_FEEDBACK_REFRESH_DELAY, MINUTE * 2 ** (attempts - 1));
      // Thermostats on one account share an Observe stream. Do not reconnect it repeatedly in a single tick.
      this.feedbackRefreshes.set(account, this.now() + FEEDBACK_REFRESH_DELAY);
      const refreshed = this.dashboard.refreshFeedback(state.rule.thermostatId, this.now());
      pending.feedbackRefreshed = refreshed || pending.feedbackRefreshed === true;
      this.refreshSnapshot();
    }
    const recovering = elapsed >= ACK_TIMEOUT;
    state.phase = recovering ? 'recovering' : 'waiting';
    state.temperatureControl = recovering ? 'recovering' : 'updating';
    if (kind === 'schedule') {
      state.reason = recovering ? 'Recovering scheduled heating feedback. ' +
        'Control will resume automatically when Nest confirms the current schedule target.' :
        'Waiting for Nest to report its scheduled target before adjusting the room temperature.';
    } else if (recovering) {
      state.reason = 'Recovering delayed Nest feedback. ' +
        'Control will resume automatically when the accepted heating target is confirmed.';
    } else {
      state.reason = pending.feedbackRefreshed ?
        'Refreshing Nest feedback to confirm the accepted heating target. The temperature command is not repeated.' :
        'Waiting for the device to report the accepted command.';
    }
    if (kind === 'command' && recovering && state.lastAction) {
      state.lastAction = { ...state.lastAction, status: 'recovering',
        message: 'Heating command accepted; awaiting delayed Nest feedback. No repeat command is sent.' };
    }
    return false;
  }

  supersedeHeatingCommand(state) {
    if (state.lastAction && [undefined, 'accepted', 'recovering'].includes(state.lastAction.status)) {
      state.lastAction = { ...state.lastAction, status: 'superseded',
        message: 'The last heating request was superseded by a Nest schedule change.' };
    }
  }

  tick() {
    if (this.stopping) {
      return Promise.resolve();
    }
    this.pending ??= this.serialize(() => this.evaluate())
      .catch(() => {
        this.error = 'Automation could not complete its checks. No new commands will run until checks succeed.';
        this.log?.warn?.('Climate automation could not complete its checks. Review the rule status.');
      })
      .finally(() => {
        this.pending = undefined;
        this.notifyState();
      });
    return this.pending;
  }

  async evaluate() {
    const envelope = await this.config.snapshot();
    if (envelope.rulesError) {
      this.error = envelope.rulesError;
      for (const state of this.states.values()) {
        this.pause(state, envelope.rulesError);
      }
      return;
    }
    this.error = null;
    this.rules = flatten(envelope.config.rules);
    if (envelope.config.timeZone !== undefined) {
      const zone = ruleTimeZone(envelope.config.timeZone, envelope.systemTimeZone);
      if (!zone) {
        throw new Error('Invalid rule time zone');
      }
      this.rules = this.rules.map((rule) => ruleInTimeZone(rule, zone));
    }
    this.deviceOptions = envelope.config.devices;
    this.fanMappings = envelope.config.fanMappings ?? [];
    const currentIds = new Set(this.rules.map((rule) => rule.id));
    for (const rule of this.rules) {
      const old = this.states.get(rule.id);
      const state = old ?? {
        paused: this.recoveryRequired === true,
        holds: {},
        reason: this.recoveryRequired ? 'Review equipment and Resume after recovery.' : 'Waiting for current readings.',
      };
      if (old && !old.rule.enabled && rule.enabled) {
        state.paused = false;
        state.awaySince = null;
        if (rule.kind === 'temperature') {
          this.resetTemperatureTarget(state);
        }
      }
      if (old && rule.kind === 'temperature' &&
          (old.rule.desiredTemperature !== rule.desiredTemperature || old.rule.thermostatId !== rule.thermostatId ||
            old.rule.targetMode !== rule.targetMode)) {
        const retained = old.controlStarted && this.windowPermits(old) && old.rule.thermostatId === rule.thermostatId ?
            desiredTarget(old) : null;
        if (state.manualTarget) {
          this.pause(state, 'The room target changed during a manual Nest command. Review it, then Resume.');
        }
        this.resetTemperatureTarget(state);
        if (rule.targetMode === 'follow' && validTarget(retained)) {
          state.roomTarget = { value: retained, source: 'initial' };
        }
      }
      if (old && JSON.stringify(old.rule.sourceIds) !== JSON.stringify(rule.sourceIds)) {
        state.holds = {};
        state.lastDetectedAt = {};
        state.awaySince = null;
        state.demand = false;
      }
      if (old && (old.rule.action !== rule.action || old.rule.speedMode !== rule.speedMode)) {
        if (old.rule.action !== rule.action) {
          state.demand = false;
        }
        state.fanObserved = {};
        state.fanSpeedObserved = {};
        state.fanSpeeds = [];
      }
      if (state.restartPolicyPending) {
        delete state.restartPolicyPending;
        if (envelope.config.options?.pauseOnRestart === true) {
          this.pause(state, 'Pause after bridge restart is enabled. Resume when ready for automatic control.');
        }
      }
      state.rule = rule;
      this.states.set(rule.id, state);
    }
    for (const [id, state] of this.states) {
      if (!currentIds.has(id)) {
        state.rule.enabled = false;
      }
    }
    if (
      this.rules.some(
        (rule) =>
          (rule.enabled ||
            (rule.kind === 'temperature' &&
              this.deviceOptions.some(
                (device) => device.serialNumber.toUpperCase() === rule.thermostatId?.toUpperCase() && device.heatingResponseEnabled,
              ))) &&
          [...rule.sourceIds, ...rule.targetIds,
            ...(rule.occupancyCondition?.sourceType === 'sensor' ? [rule.occupancyCondition.sourceId] : [])]
            .some((id) => !id.startsWith('nest:')),
      ) ||
      [...this.leases.values()].some((lease) => lease.kind === 'fan')
    ) {
      try {
        await this.readSources();
      } catch {
        this.external = { sources: this.external.sources.map((source) => ({ ...source, available: false })), bridges: [] };
      }
    }
    this.refreshSnapshot();
    for (const state of this.states.values()) {
      if (state.rule.kind !== 'presence') {
        continue;
      }
      for (const id of state.rule.sourceIds) {
        const source = this.sources.get(id);
        if (fresh(source, this.now()) && ['motion', 'occupancy'].includes(source.kind) && source.detected === true) {
          (state.lastDetectedAt ??= {})[id] = this.now();
        }
      }
    }
    await this.sensorSetup.observe();
    this.presence?.sync(this.rules.filter((rule) => rule.kind === 'presence' && rule.enabled));
    // Persist configuration intent before permitting any side effects.
    await this.persist();
    // Resolve combined presence (including holds and overrides) before dependent rules compete.
    for (const state of this.states.values()) {
      if (state.rule.kind === 'presence' && state.rule.enabled) {
        if (state.paused) {
          state.fault = true;
        } else {
          this.occupancy(state);
          state.evaluatedAt = this.now();
        }
        this.presence?.update(state.rule, state);
      }
      state.occupancyStatus = undefined;
    }
    for (const state of this.states.values()) {
      state.occupancyStatus = this.occupancyCondition(state);
      if (state.rule.kind === 'fan' && state.occupancyStatus.matches !== true) {
        state.fanObserved = {};
        state.fanSpeedObserved = {};
        state.demand = false;
      }
    }
    this.prepareWindows();
    prepareFanRules(this);
    for (const [key, lease] of this.leases) {
      if (lease.kind === 'fan') {
        const winner = this.states.get(this.fanWinners.get(lease.targetId));
        if (winner && winner.fanPlan?.demand === true && !lease.restoring &&
            (winner.rule.id !== lease.owner || (winner.rule.speedMode !== 'last' && lease.mode !== 'speed'))) {
          const handedOff = await handoffFanLease(this, key, lease, winner);
          if (!this.leases.has(key) || (!handedOff && !lease.restoring && !this.fanOverrides.has(lease.targetId))) {
            continue;
          }
        }
      }
      const owner = this.states.get(lease.owner);
      const fanWinner = this.fanWinners.get(lease.targetId);
      const assigned =
        owner?.rule.enabled &&
        owner.rule.kind === lease.kind &&
        !owner.paused &&
        owner.windowStatus?.active !== false && owner.occupancyStatus?.matches !== false &&
        (lease.kind !== 'temperature' || this.temperatureWinners.get(lease.targetId) === lease.owner) &&
        (lease.kind !== 'fan' || (!this.fanOverrides.has(lease.targetId) && (!fanWinner || fanWinner === lease.owner))) &&
        (lease.kind === 'temperature' ? owner.rule.thermostatId === lease.targetId : owner.rule.targetIds.includes(lease.targetId));
      if (!assigned || lease.restoring) {
        await this.release(key, lease);
      }
    }
    for (const state of this.states.values()) {
      if (!state.rule.enabled) {
        state.phase = 'disabled';
        state.reason = 'Rule is disabled.';
        if (!currentIds.has(state.rule.id) && ![...this.leases.values()].some((lease) => lease.owner === state.rule.id) &&
            !this.sensorSetup.owns(state.rule.id)) {
          this.states.delete(state.rule.id);
        }
        continue;
      }
      if (state.paused) {
        state.phase = 'paused';
        if (state.rule.kind === 'presence') {
          state.fault = true;
          this.presence?.update(state.rule, state);
        }
        continue;
      }
      if (state.rule.kind !== 'presence' && !state.windowStatus.active) {
        state.phase = state.windowStatus.error ? 'waiting' : 'scheduled';
        state.temperatureControl = state.phase;
        state.reason = state.windowStatus.error || 'Outside this rule’s time window.';
        if (state.windowStatus.nextStart) {
          state.reason += ' Next start: ' + new Intl.DateTimeFormat('en-US', { timeZone: state.rule.window.timeZone,
            weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(state.windowStatus.nextStart) + '.';
        }
        state.demand = false;
        continue;
      }
      if (state.rule.kind !== 'presence' && state.occupancyStatus.matches !== true) {
        state.phase = state.occupancyStatus.matches === null ? 'waiting' : 'idle';
        state.temperatureControl = state.phase;
        state.reason = state.occupancyStatus.reason;
        state.demand = false;
        if (state.rule.kind === 'temperature' && state.occupancyStatus.matches === false &&
            !this.leases.has('temperature:' + state.rule.thermostatId) && !this.temperatureWinners.has(state.rule.thermostatId)) {
          state.controlStarted = false;
          state.controlOwner = false;
        }
        continue;
      }
      if (state.rule.kind === 'temperature' && this.temperatureWinners.get(state.rule.thermostatId) !== state.rule.id) {
        state.phase = 'standby';
        state.temperatureControl = 'standby';
        state.reason = 'A higher-priority temperature rule is selected for this thermostat.';
        continue;
      }
      try {
        if (state.rule.kind === 'temperature') {
          state.evaluatedAt = this.now();
          await this.temperature(state);
        } else if (state.rule.kind === 'fan') {
          await this.fan(state);
        } else {
          // Presence was evaluated before dependent temperature and fan rules.
        }
      } catch (error) {
        if (state.rule.kind === 'fan') {
          for (const id of error.fanTargetId ? [error.fanTargetId] : state.fanTargets) {
            this.manualFan(id, 'A fan command could not be confirmed. Review the fan before resuming automatic control.');
          }
        }
        if (error.code === 'CLIMATE_CONFLICT') {
          for (const [key, lease] of this.leases) {
            if (lease.owner === state.rule.id && (!error.fanTargetId || lease.targetId === error.fanTargetId)) {
              this.leases.delete(key);
            }
          }
          if (state.rule.kind === 'temperature' && !state.paused && !this.stopping) {
            state.phase = 'waiting';
            state.temperatureControl = state.manualTarget ? 'updating' : 'waiting';
            state.reason = 'Nest changed before the adjustment was sent. Waiting for current target feedback.';
            continue;
          }
        }
        this.pause(state, 'Command or state storage failed. Check the equipment before resuming; no automatic retry is made.');
      }
    }
    await this.observeHeating();
    await this.persist();
    this.explanations = new Map([...this.states].map(([id, state]) => [id, explainRule(this, state, heatingTarget)]));
  }

  prepareWindows() {
    const states = [...this.states.values()];
    for (const state of states) {
      state.windowStatus = ruleWindow(state.rule.window, this.now());
    }
    this.temperatureWinners = new Map();
    const temperatures = states.filter((state) => state.rule.kind === 'temperature');
    temperatures.sort((a, b) => (b.rule.priority ?? 0) - (a.rule.priority ?? 0));
    for (const state of temperatures) {
      if (state.targetRecovery) {
        this.recoverTemperatureChange(state, temperatures);
      }
    }
    for (const state of temperatures) {
      const serial = state.rule.thermostatId;
      const suspended = temperatures.find((entry) => entry.rule.thermostatId === serial && entry.thermostatPause);
      if (suspended) {
        state.paused = true;
        state.thermostatPause = suspended.thermostatPause;
        state.reason = suspended.thermostatPause;
      }
      if (!state.rule.enabled || state.paused || !state.windowStatus.active || state.occupancyStatus?.matches === false ||
          this.temperatureWinners.has(serial)) {
        continue;
      }
      this.temperatureWinners.set(serial, state.rule.id);
      const key = 'temperature:' + serial;
      const previous = temperatures.find((entry) => entry !== state && entry.rule.thermostatId === serial && entry.controlOwner) ??
        (!state.controlOwner ? temperatures.find((entry) => entry !== state && entry.rule.thermostatId === serial &&
          (this.leases.get(key)?.owner === entry.rule.id || entry.controlStarted)) : undefined);
      if (previous && !previous.paused) {
        const device = this.device(serial);
        // Observe the outgoing group's feedback before changing groups. A manual change
        // at a boundary belongs to its room target and manual-change policy.
        if (previous.controlStarted && this.connected(device) && validTarget(target(device)) &&
            device.data.hvac_mode === 'heat' && device.data.eco_mode === false &&
            device.data.temperature_lock !== true && nativeSensorAllowsHeating(device.data)) {
          if (this.temperatureSchedule(previous, device, this.schedule(device, serial))) {
            this.temperatureFeedback(previous, device, this.leases.get(key));
          }
        } else if (previous.roomTarget && this.connected(device) &&
            previous.scheduleKey !== this.schedule(device, serial).position) {
          delete previous.roomTarget;
        }
        if (previous.paused) {
          continue;
        }
        const inheritedTarget = desiredTarget(previous);
        const fields = ['controlStarted', 'roomTarget', 'manualTarget', 'scheduleTarget', 'referenceTarget',
          'ignoreActionsThrough', 'lastActorAt', 'recentTargets', 'verifyingTarget', 'observationGeneration',
          'scheduleKey', 'scheduleSignature', 'scheduleDesired', 'scheduleZone', 'lastWriteAt', 'targetEpoch', 'recovering'];
        for (const field of fields) {
          if (previous[field] === undefined) {
            delete state[field];
          } else {
            state[field] = previous[field];
          }
        }
        if (temperatureTargetMode(state.rule) === 'fixed') {
          delete state.roomTarget;
          // A manual request belongs to its original rule; it cannot alter a fixed target.
          if (state.manualTarget) {
            this.pause(state, 'A manual target is pending at the rule change. Review Nest, then Resume.');
          }
        } else if (!state.roomTarget && validTarget(inheritedTarget)) {
          state.roomTarget = { value: inheritedTarget, source: 'initial' };
        }
        state.handoffNotBefore = Math.max(previous.handoffNotBefore ?? 0,
          (previous.lastWriteAt ?? 0) + (previous.rule.minimumIntervalMinutes ?? 5) * MINUTE);
        previous.controlStarted = false;
        previous.controlOwner = false;
        delete previous.verifyingTarget;
        delete previous.manualTarget;
        delete previous.scheduleTarget;
        delete previous.roomTarget;
        const lease = this.leases.get(key);
        if (lease?.restoring) {
          state.controlStarted = false;
        }
        if (lease?.owner === previous.rule.id && !lease.restoring) {
          lease.owner = state.rule.id;
        }
      }
      state.controlOwner = true;
    }
  }

  occupancyCondition(state) {
    return occupancyConditionStatus(state.rule, this.sources, this.states, this.now());
  }

  windowPermits(state, targetId) {
    if (this.stopping || state.paused || !state.rule.enabled || !windowActive(state.rule.window, this.now()) ||
        this.occupancyCondition(state).matches !== true) {
      return false;
    }
    if (state.rule.kind === 'fan') {
      return ![...this.states.values()].some((other) => other !== state && other.rule.kind === 'fan' &&
        other.rule.targetIds.includes(targetId) && other.rule.enabled && !other.paused &&
        (other.rule.priority ?? 0) > (state.rule.priority ?? 0) && windowActive(other.rule.window, this.now()) &&
        this.occupancyCondition(other).matches !== false &&
        (other.windowStatus?.active === false || other.fanPlan?.demand !== false));
    }
    return ![...this.states.values()].some((other) => other !== state && other.rule.kind === 'temperature' &&
      other.rule.thermostatId === state.rule.thermostatId && other.rule.enabled && !other.paused &&
      (other.rule.priority ?? 0) > (state.rule.priority ?? 0) && windowActive(other.rule.window, this.now()) &&
      this.occupancyCondition(other).matches !== false);
  }

  undoPreparedCommand(key, lease, previous, state, lastWriteAt) {
    if (this.leases.get(key) !== lease) {
      return;
    }
    if (previous) {
      this.leases.set(key, previous);
    } else {
      this.leases.delete(key);
    }
    if (lease.kind === 'temperature') {
      state.lastWriteAt = lastWriteAt;
      state.temperatureControl = 'waiting';
    } else {
      state.fanWrites[lease.targetId] = lastWriteAt;
    }
    state.phase = 'waiting';
    state.reason = 'A run condition changed before the command was sent. Checking the current rule.';
  }

  async observeHeating() {
    const rules = this.rules.filter((rule) => rule.kind === 'temperature').map((rule) => ({
      ...rule, desiredTemperature: desiredTarget(this.states.get(rule.id) ?? { rule }),
    }));
    const readings = new Map(
      rules.map((rule) => {
        const device = this.device(rule.thermostatId);
        const data = device?.data ?? {};
        const room = expiredTemperature(device, this.now()) ? null : this.temperatureInputs(rule);
        return [
          rule.id,
          {
            valid:
              this.connected(device) &&
              (!rule.enabled || this.temperatureWinners.get(rule.thermostatId) === rule.id) &&
              !this.states.get(rule.id)?.manualTarget && !this.states.get(rule.id)?.scheduleTarget &&
              this.occupancyCondition(this.states.get(rule.id) ?? { rule }).matches === true &&
              room !== null &&
              data.hvac_mode === 'heat' &&
              data.eco_mode === false &&
              nativeSensorAllowsHeating(data) &&
              this.sensorSetup.permits(rule) &&
              ['heating', 'off'].includes(data.hvac_state) &&
              data.can_heat !== false,
            reason: !this.connected(device) ? 'Thermostat feedback is unavailable.' : room === null ?
              'A selected temperature is unavailable or stale.' : data.eco_mode !== false ? 'Eco is on or its status is unavailable.' :
                data.hvac_mode !== 'heat' ? 'Thermostat is not reporting Heat mode.' : !nativeSensorAllowsHeating(data) ?
                  'The built-in Nest sensor is not confirmed.' : !this.sensorSetup.permits(rule) ?
                    'Waiting for the selected sensor setup.' : 'Rule eligibility or target confirmation is pending.',
            room,
            physical: data.physical_temperature,
            target: target(device),
            heating: data.hvac_state === 'heating',
            controlled: rule.enabled && !this.states.get(rule.id)?.paused &&
              ['active', 'interval', 'updating'].includes(this.temperatureControlStatus(this.states.get(rule.id))),
          },
        ];
      }),
    );
    for (const rule of rules) {
      const state = this.states.get(rule.id);
      if (state) {
        monitorHeating(state, readings.get(rule.id), rule.desiredTemperature, this.now());
      }
    }
    try {
      this.heatingResponse.observe(rules, this.heatingDeviceOptions(this.deviceOptions), readings);
      await this.heatingResponse.persist();
    } catch {
      this.heatingResponse.error = 'Heating observations are temporarily unavailable. Check the saved heating settings.';
    }
  }

  heatingRecommendations() {
    return this.serialize(async () => {
      const envelope = await this.config.snapshot();
      if (envelope.rulesError) {
        throw new DashboardConfigError(envelope.rulesError);
      }
      return {
        revision: envelope.revision,
        ...this.heatingResponse.snapshot(envelope.config.rules.temperature.map((rule) => {
          const state = this.states.get(rule.id);
          return state && state.rule.thermostatId === rule.thermostatId && state.rule.desiredTemperature === rule.desiredTemperature ?
              { ...rule, desiredTemperature: desiredTarget(state) } : rule;
        }), this.heatingDeviceOptions(envelope.config.devices)),
      };
    });
  }

  applyHeatingRecommendation(payload) {
    return this.serialize(async () => {
      if (
        this.stopping ||
        !payload ||
        Object.keys(payload).some((key) => !['id', 'stage', 'recommendationId', 'revision'].includes(key)) ||
        !['starting', 'learned', 'sensor'].includes(payload.stage)
      ) {
        throw new DashboardConfigError('Choose a current heating recommendation.');
      }
      const envelope = await this.config.snapshot();
      if (envelope.rulesError || envelope.revision !== payload.revision) {
        throw new DashboardConfigError('Settings changed. Reload the recommendations before applying.', 409);
      }
      const recommendation = this.heatingResponse
        .snapshot(envelope.config.rules.temperature.map((rule) => {
          const state = this.states.get(rule.id);
          return state && state.rule.thermostatId === rule.thermostatId && state.rule.desiredTemperature === rule.desiredTemperature ?
              { ...rule, desiredTemperature: desiredTarget(state) } : rule;
        }), this.heatingDeviceOptions(envelope.config.devices))
        .rules.find((rule) => rule.id === payload.id)?.[payload.stage];
      if (
        !recommendation ||
        recommendation.id !== payload.recommendationId ||
        (payload.stage !== 'starting' && this.heatingResponse.error)
      ) {
        throw new DashboardConfigError('This recommendation is no longer available. Refresh and review the latest evidence.', 409);
      }
      const rules = structuredClone(envelope.config.rules);
      const rule = rules.temperature.find((entry) => entry.id === payload.id);
      const previous = structuredClone(rule);
      rule.minimumIntervalMinutes = recommendation.minimumIntervalMinutes;
      rule.maximumOffset = recommendation.maximumOffset;
      // Saving only these two fields preserves rule enablement, sensors, target and all other rules.
      const saved = await this.config.save({ revision: envelope.revision, config: { rules } });
      this.heatingResponse.applied(previous, rule, payload.stage,
        this.heatingDeviceOptions(envelope.config.devices).find((option) => option.serialNumber === rule.thermostatId));
      await this.heatingResponse.persist(true);
      return saved;
    });
  }

  refreshSnapshot() {
    this.live = this.dashboard.snapshot();
    this.sources = new Map(
      automationSources(this.live, this.external).map((source) => source.kind === 'fan' ? { ...source,
        speedMapping: this.fanMappings?.find((mapping) => mapping.sourceId === source.id)?.ranges } : source).flatMap((source) =>
        [source.id, ...(source.aliases ?? [])].map((id) => [id, source]),
      ),
    );
  }

  heatingDeviceOptions(options) {
    const devices = this.dashboard.snapshot().devices;
    return options.map((entry) => ({
      ...entry,
      temperatureScale: devices.find((device) => device.serial.toUpperCase() === entry.serialNumber.toUpperCase())?.data.temperature_scale,
      scheduleTimeZone:
        scheduleTimeZone(
          entry,
          devices.find((device) => device.serial.toUpperCase() === entry.serialNumber.toUpperCase())?.data,
        ) ?? '',
    }));
  }

  device(serial) {
    return this.live.devices.find((device) => device.serial === serial && device.type === 'Thermostat');
  }

  connected(device) {
    const account = this.live.accounts.find((entry) => entry.id === device?.account);
    return Boolean(device && account?.authorised && account.observing && !device.needsUpdate && device.data.online === true);
  }

  connectionReason(device) {
    const account = this.live.accounts.find((entry) => entry.id === device?.account);
    if (!device || !account) {
      return 'Waiting for Nest to report this thermostat and its account.';
    }
    if (!account.authorised) {
      return account.authFailure?.requiresAction ?
        'Account authorization failed. Check the account settings or select Reconnect.' :
        'Waiting for Nest account authorization. Automatic control resumes after fresh device updates.';
    }
    if (!account.observing) {
      return 'Waiting for the Nest account to receive device updates.';
    }
    return device.needsUpdate ? 'Waiting for fresh thermostat data from Nest.' :
      'Nest has not confirmed that the thermostat is online.';
  }

  temperatureInputs(rule, sources = this.sources) {
    const chosen = rule.sourceIds.map((id) => sources.get(id));
    if (
      !chosen.length ||
      chosen.some(
        (source) =>
          source?.kind !== 'temperature' ||
          !fresh(source, this.now()) ||
          !Number.isFinite(source.temperature) ||
          source.temperature < -100 ||
          source.temperature > 100,
      )
    ) {
      return null;
    }
    return chosen.reduce((sum, source) => sum + source.temperature, 0) / chosen.length;
  }

  homeKitRoom(serial) {
    if (!this.deviceOptions?.some((option) =>
      option.serialNumber.toUpperCase() === serial.toUpperCase() && option.homeKitRoomTemperature === true)) {
      return null;
    }
    const room = this.roomControl(serial);
    // Fixed targets are edited in the rule. Native Apple Home changes remain manual overrides.
    return room?.targetMode === 'fixed' ? null : room;
  }

  temperaturePolicy(serial) {
    const state = [...this.states.values()].filter((entry) => entry.rule.kind === 'temperature' &&
      entry.rule.thermostatId === serial && entry.rule.enabled && !entry.paused &&
      windowActive(entry.rule.window, this.now()) && this.occupancyCondition(entry).matches !== false)
      .sort((a, b) => (b.rule.priority ?? 0) - (a.rule.priority ?? 0))[0];
    return state ? { id: state.rule.id, name: state.rule.name, targetMode: temperatureTargetMode(state.rule),
      desiredTemperature: desiredTarget(state) } : null;
  }

  roomControl(serial) {
    if (this.stopping || this.error) {
      return null;
    }
    const candidates = [...this.states.values()].filter((state) =>
      state.rule.kind === 'temperature' && state.rule.enabled && state.rule.thermostatId === serial);
    const state = candidates.filter((entry) => !entry.paused && windowActive(entry.rule.window, this.now()) &&
      this.occupancyCondition(entry).matches !== false)
      .sort((a, b) => (b.rule.priority ?? 0) - (a.rule.priority ?? 0))[0];
    if (!state?.controlOwner || this.occupancyCondition(state).matches !== true) {
      return null;
    }
    if (!state?.controlStarted || state.paused || state.manualTarget || state.scheduleTarget ||
        !['active', 'interval', 'updating'].includes(this.temperatureControlStatus(state))) {
      return null;
    }
    const live = { devices: [...this.dashboard.devices.values()], accounts: this.dashboard.accounts(), generatedAt: this.now() };
    const device = live.devices.find((entry) => entry.serial === serial);
    const account = live.accounts.find((entry) => entry.id === device?.account);
    if (!device || !account?.authorised || !account.observing || device.needsUpdate || device.data.online !== true ||
        expiredTemperature(device, this.now()) ||
        device.data.hvac_mode !== 'heat' || device.data.eco_mode !== false || device.data.temperature_lock === true ||
        device.data.can_heat === false ||
        !nativeSensorAllowsHeating(device.data) || !this.sensorSetup.permits(state.rule)) {
      return null;
    }
    const lease = this.leases.get('temperature:' + serial);
    const actual = target(device);
    const schedule = this.schedule(device, serial);
    if (lease?.restoring || (lease && lease.owner !== state.rule.id) ||
        !equal(actual, lease?.expected ?? state.referenceTarget) && !(lease?.pending && equal(actual, lease.before)) ||
        schedule.position !== state.scheduleKey || schedule.signature !== state.scheduleSignature) {
      return null;
    }
    const sources = new Map(automationSources(live, this.external).flatMap((source) =>
      [source.id, ...(source.aliases ?? [])].map((id) => [id, source])));
    const temperature = this.temperatureInputs(state.rule, sources);
    return temperature === null || !validTarget(desiredTarget(state)) ? null : {
      ruleId: state.rule.id, temperature, desiredTemperature: desiredTarget(state), targetMode: temperatureTargetMode(state.rule),
    };
  }

  setHomeKitRoomTarget(deviceId, request) {
    return this.setRoomTarget(deviceId, request, true);
  }

  setRoomTarget(deviceId, request, homeKit = false, permitted = () => true) {
    return this.serialize(async () => {
      const envelope = await this.config.snapshot();
      const state = this.states.get(request?.ruleId);
      const serial = state?.rule.thermostatId;
      const saved = envelope.config.rules.temperature.find((rule) => rule.id === request?.ruleId);
      const enabled = envelope.config.devices.some((option) =>
        option.serialNumber.toUpperCase() === serial?.toUpperCase() && option.homeKitRoomTemperature === true);
      if (state && temperatureTargetMode(state.rule) === 'fixed') {
        throw new Error('Edit the fixed room temperature in Climate rules.');
      }
      if (envelope.rulesError || (homeKit && !enabled) || !permitted() || JSON.stringify(saved) !== JSON.stringify(state?.rule) ||
          !this.roomControl(serial) || this.dashboard.devices.get(serial)?.id !== deviceId ||
          !request || Object.keys(request).some((key) => !['ruleId', 'value'].includes(key)) || !validTarget(request.value)) {
        throw new Error('The room-temperature rule is unavailable. Refresh the thermostat before changing its target.');
      }
      // Retain pending compensation ownership until its feedback is confirmed. An intentional
      // room change gets one immediate bounded adjustment, then normal automatic timing resumes.
      const previous = state.roomTarget;
      const priorHistory = state.targetHistory?.slice();
      const priorDesired = state.recordedDesired;
      const immediate = request.value !== desiredTarget(state) ||
        Number.isFinite(state.manualAdjustmentEpoch) && state.manualAdjustmentEpoch === state.targetEpoch;
      state.changeReason = homeKit ? 'Apple Home room setting' : 'Dashboard room setting';
      state.roomTarget = { value: request.value, source: 'manual' };
      state.targetEpoch = (state.targetEpoch ?? 0) + 1;
      if (immediate) {
        state.manualAdjustmentEpoch = state.targetEpoch;
      }
      try {
        await this.persist();
      } catch (error) {
        state.roomTarget = previous;
        state.targetHistory = priorHistory;
        state.recordedDesired = priorDesired;
        delete state.changeReason;
        this.pause(state, 'The desired room temperature could not be saved. Review the rule, then Resume.');
        throw error;
      }
      await this.dashboard.schedules?.observe(serial, request.value, 'room').catch(() => {
        this.dashboard.log?.warn?.('Room preference could not be saved for schedule learning.');
      });
      await this.evaluate();
      if (!this.roomControl(serial)) {
        throw new Error('Room control became unavailable. Review the rule before changing its target.');
      }
    }).finally(() => this.notifyState());
  }

  temperatureGroup(serial) {
    return [...this.states.values()].filter((entry) => entry.rule.kind === 'temperature' && entry.rule.thermostatId === serial);
  }

  pause(state, reason) {
    if (state.rule.kind === 'temperature') {
      for (const candidate of this.temperatureGroup(state.rule.thermostatId)) {
        candidate.paused = true;
        delete candidate.manualAdjustmentEpoch;
        delete candidate.targetRecovery;
        delete candidate.verifyingTarget;
        candidate.thermostatPause = reason;
        candidate.phase = 'paused';
        candidate.reason = reason;
      }
    }
    state.paused = true;
    state.phase = 'paused';
    state.reason = reason;
  }

  resetTemperatureTarget(state, retainRoomTarget = false) {
    delete state.targetRecovery;
    delete state.ecoCommandPending;
    delete state.ecoAwaitingOn;
    delete state.ecoSuspended;
    delete state.verifyingTarget;
    delete state.missingSince;
    delete state.sensorRefreshRequested;
    state.ignoreActionsThrough = this.now();
    if (!retainRoomTarget || temperatureTargetMode(state.rule) === 'fixed') {
      delete state.roomTarget;
    }
    delete state.manualTarget;
    delete state.scheduleTarget;
    delete state.manualAdjustmentEpoch;
    state.controlStarted = false;
    state.targetEpoch = (state.targetEpoch ?? 0) + 1;
  }

  applyRoomTarget(state, value, source, actual, reason) {
    delete state.verifyingTarget;
    state.changeReason = reason;
    if (temperatureTargetMode(state.rule) === 'fixed') {
      delete state.roomTarget;
    } else {
      state.roomTarget = { value, source };
    }
    state.referenceTarget = actual;
    state.lastWriteAt = this.now();
    this.leases.delete('temperature:' + state.rule.thermostatId);
    state.targetEpoch = (state.targetEpoch ?? 0) + 1;
    if (source === 'manual') {
      state.manualAdjustmentEpoch = state.targetEpoch;
    }
  }

  manualFan(id, reason, manual = false, ownerId) {
    this.fanOverrides.set(id, reason);
    if (manual) {
      recordFanManualHold(this, id, ownerId);
    } else {
      this.fanManualHolds.delete(id);
    }
    for (const state of this.states.values()) {
      if (state.rule.kind === 'fan' && state.rule.targetIds.includes(id)) {
        finishFanResume(state, id);
        state.fanAssignments = state.fanAssignments?.map((entry) => entry.id === id ?
            { ...entry, selected: false, controller: null, override: reason, manualHold: fanManualHoldStatus(this, id) } : entry);
        if (state.lastAction && (!state.lastAction.targetId || state.lastAction.targetId === id)) {
          state.lastAction = { ...state.lastAction, status: 'conflict',
            message: manual ? 'Automatic fan control yielded to a reported manual change.' :
              'Automatic fan control is paused. Review the reported setting, then Resume.' };
        }
        state.phase = 'paused';
        state.reason = manual ? 'Respecting a manual fan change. See the fan hold details below.' : reason;
      }
    }
  }

  schedule(device, serial) {
    const zone = scheduleTimeZone(this.deviceOptions.find((entry) => entry.serialNumber === serial), device.data);
    const native = device.data.native_schedules?.modes?.heat;
    const entries = Object.entries(device.data.schedules ?? {}).flatMap(([day, points]) =>
      Object.values(points ?? {}).map((point) => {
        const entry = { day: Number(day), ...point };
        const precise = native?.find((item) => item.day === entry.day && item.time === entry.time)?.heat;
        if (validTarget(precise) && equal(precise, entry['temp-min'])) {
          entry['temp-min'] = precise;
        }
        return entry;
      }),
    );
    return {
      zone,
      entries,
      signature: JSON.stringify([entries, zone]),
      ...(zone ? schedulePosition(entries, zone, this.now()) : { position: null, desired: null }),
    };
  }

  temperatureSchedule(state, device, schedule) {
    if (!state.controlStarted) {
      return true;
    }
    const key = 'temperature:' + state.rule.thermostatId;
    if (state.scheduleZone !== undefined && state.scheduleZone !== schedule.zone) {
      this.leases.delete(key);
      this.pause(state, 'The Nest schedule time zone changed. Review it, then Resume automatic control.');
      return false;
    }
    const changed = state.scheduleKey !== schedule.position ||
      (state.scheduleSignature !== schedule.signature && state.scheduleDesired !== schedule.desired);
    if (changed) {
      const previous = this.leases.get(key);
      const priorTargets = [...new Set([target(device), state.scheduleTarget?.expected,
        previous?.expected, state.referenceTarget].filter(validTarget))];
      this.leases.delete(key);
      delete state.manualTarget;
      state.targetEpoch = (state.targetEpoch ?? 0) + 1;
      if (!validTarget(schedule.desired)) {
        this.pause(state, 'Nest has not reported a usable heating target for its current schedule. Review it, then Resume.');
        return false;
      }
      state.scheduleTarget = { expected: schedule.desired, at: this.now(), priorTargets };
      this.supersedeHeatingCommand(state);
      state.scheduleKey = schedule.position;
      state.scheduleDesired = schedule.desired;
    }
    state.scheduleSignature = schedule.signature;
    if (!state.scheduleTarget) {
      return true;
    }
    if (equal(target(device), state.scheduleTarget.expected)) {
      this.applyRoomTarget(state, state.scheduleTarget.expected, 'schedule', target(device));
      delete state.scheduleTarget;
      return true;
    }
    const prior = state.scheduleTarget.priorTargets ?? [state.referenceTarget, state.nestTarget].filter(validTarget);
    if (validTarget(target(device)) && prior.length && !prior.some((value) => equal(value, target(device)))) {
      this.pause(state, 'Nest reported a different target while its scheduled heating target was pending. Review it, then Resume.');
      return false;
    }
    return this.waitHeatingFeedback(state, state.scheduleTarget, 'schedule');
  }

  requestTemperatureRefresh(state, device) {
    const account = device.account;
    if (this.now() < (this.feedbackRefreshes.get(account) ?? 0)) {
      return false;
    }
    this.feedbackRefreshes.set(account, this.now() + FEEDBACK_REFRESH_DELAY);
    const refreshed = this.dashboard.refreshFeedback(state.rule.thermostatId, this.now());
    if (refreshed) {
      this.refreshSnapshot();
    }
    return true;
  }

  recoverTemperatureChange(state, temperatures) {
    const { expected, since } = state.targetRecovery;
    const serial = state.rule.thermostatId;
    const group = temperatures.filter((entry) => entry.rule.thermostatId === serial);
    const winner = group.find((entry) => entry.rule.enabled && entry.windowStatus.active && entry.occupancyStatus?.matches !== false);
    if (!state.paused || !state.rule.enabled || !state.controlStarted || state.thermostatPause !== UNVERIFIED_PAUSE ||
        !validTarget(expected) || expected !== state.referenceTarget || !Number.isFinite(since) ||
        !winner || winner.occupancyStatus?.matches !== true || this.leases.has('temperature:' + serial) ||
        group.some((entry) => entry.paused && entry.thermostatPause !== UNVERIFIED_PAUSE || entry.manualTarget || entry.scheduleTarget) ||
        [state, winner].some((entry) => temperatureTargetMode(entry.rule) === 'fixed' || entry.rule.manualTargetBehavior === 'pause')) {
      return;
    }
    const device = this.device(serial);
    if (!this.connected(device) || device.data.hvac_mode !== 'heat' || device.data.eco_mode !== false ||
        device.data.temperature_lock === true || device.data.can_heat === false || !nativeSensorAllowsHeating(device.data) ||
        !this.sensorSetup.permits(winner.rule) || this.expiredInput(winner.rule, this.live.devices) ||
        this.temperatureInputs(winner.rule) === null || !Number.isFinite(device.data.physical_temperature) ||
        Math.abs(device.data.physical_temperature) > 100) {
      return;
    }
    if (!confirmedReturn(device, expected, since, this.now())) {
      return;
    }
    // Keep the room preference and normal write interval. The old lease is gone.
    for (const entry of group) {
      entry.paused = false;
      delete entry.thermostatPause;
      delete entry.targetRecovery;
      entry.ignoreActionsThrough = this.now();
    }
    addHistory(state, this.now(), 'Previous Nest target confirmed. Automatic pause cleared',
      desiredTarget(state), desiredTarget(state), target(device), targetReport(device));
  }

  verifyTemperatureChange(state, device, actual, verification) {
    const now = this.now();
    const { report, pending } = verification;
    const check = state.verifyingTarget ??= { since: now };
    if (check.value !== actual || check.report?.at !== report.at || check.report?.failure !== report.failure ||
        check.report?.method !== report.method ||
        check.report?.status !== report.status) {
      addHistory(state, now, 'Checking an unverified Nest change', desiredTarget(state), desiredTarget(state), actual, report);
    }
    check.value = actual;
    check.report = report;
    check.pending = pending;
    if (now - check.since >= MINUTE) {
      addHistory(state, now, UNVERIFIED_EVENT, desiredTarget(state), desiredTarget(state), actual, report);
      this.leases.delete('temperature:' + state.rule.thermostatId);
      this.pause(state, UNVERIFIED_PAUSE);
      state.targetRecovery = { expected: state.referenceTarget, since: now };
      return false;
    }
    if (!check.refreshed && now - check.since >= FEEDBACK_REFRESH_DELAY) {
      check.refreshed = this.requestTemperatureRefresh(state, device);
    }
    state.phase = 'waiting';
    state.temperatureControl = 'waiting';
    state.reason = 'Checking the source of a Nest target change. The room target is retained and automatic writes are on hold.';
    return false;
  }

  missingTemperature(state, device, lease) {
    const now = this.now();
    if (!Number.isFinite(state.missingSince)) {
      state.missingSince = now;
      state.ignoreActionsThrough = now;
      addHistory(state, now, 'Sensor unavailable. Holding the Nest setting', desiredTarget(state), desiredTarget(state), target(device));
    }
    const elapsed = now - state.missingSince;
    const grace = (state.rule.sensorGraceMinutes ?? 5) * MINUTE;
    state.phase = 'waiting';
    state.temperatureControl = 'waiting';
    state.reason = 'Waiting for all selected temperature readings. Holding the current Nest setting.';
    if (elapsed >= 2 * MINUTE && !state.sensorRefreshRequested) {
      state.sensorRefreshRequested = this.requestTemperatureRefresh(state, device);
    }
    if (elapsed >= grace) {
      state.reason = 'Sensor recovery time expired. Control is suspended until readings return.';
      if (lease && !state.recovering && !lease.pending && !lease.restoring && this.connected(this.device(state.rule.thermostatId))) {
        return this.release('temperature:' + state.rule.thermostatId, lease);
      }
    } else if (elapsed >= 2 * MINUTE) {
      state.reason = 'Sensor unavailable for two minutes. Checking feedback before restoring the previous Nest setting.';
    }
  }

  temperatureFeedback(state, device, lease) {
    const actual = target(device);
    const key = 'temperature:' + state.rule.thermostatId;
    if (state.manualTarget) {
      const pending = state.manualTarget;
      if (pending.accepted && equal(actual, pending.expected)) {
        this.applyRoomTarget(state, pending.desired, 'manual', actual, 'Apple Home thermostat setting');
        void this.dashboard.schedules?.observe(state.rule.thermostatId, pending.desired, 'manual').catch(() => {});
        delete state.manualTarget;
        return true;
      }
      if (this.now() - pending.at >= ACK_TIMEOUT) {
        delete state.manualTarget;
        this.pause(state, 'Nest did not confirm the manual target change. Review it, then Resume automatic control.');
      } else {
        state.phase = 'waiting';
        state.temperatureControl = 'updating';
        state.reason = 'Waiting for Nest to confirm the manual target change; the sensor group is retained.';
      }
      return false;
    }
    if (lease && (lease.owner !== state.rule.id || lease.restoring)) {
      return false;
    }
    if (lease?.pending) {
      if (!this.observe(key, lease, actual, state)) {
        return false;
      }
      state.referenceTarget = actual;
      return true;
    }
    const previous = state.referenceTarget ?? lease?.expected;
    // An action already seen at the current setting cannot justify a later, different target.
    const actorAt = device.feedback?.temperature?.at;
    if ((!state.controlStarted || equal(actual, previous)) && Number.isFinite(actorAt) && actorAt <= this.now() &&
        device.feedback?.target?.stateTypes?.includes('CONFIRMED')) {
      state.lastActorAt = Math.max(state.lastActorAt ?? 0, actorAt);
    }
    if (state.controlStarted && validTarget(previous) && !equal(actual, previous)) {
      if (temperatureTargetMode(state.rule) === 'fixed' || state.rule.manualTargetBehavior === 'pause') {
        this.leases.delete(key);
        this.pause(state, 'Nest’s target changed manually. Resume when ready to use the room-temperature group again.');
        return false;
      }
      const verification = manualVerification(state, device, actual, this.now());
      if (!verification.source) {
        return this.verifyTemperatureChange(state, device, actual, verification);
      }
      state.lastActorAt = verification.report.at;
      const reason = verification.source +
        (state.rule.manualTargetBehavior === 'follow' ? ' · relative change' : ' · selected temperature');
      const before = desiredTarget(state);
      const desired = manualDesired(state.rule, before, previous, actual, device.data.temperature_scale);
      this.applyRoomTarget(state, desired, 'manual', actual);
      addHistory(state, this.now(), reason, before, desired, actual, verification.report);
      state.recordedDesired = desired;
    } else if (state.verifyingTarget && equal(actual, previous)) {
      const report = targetReport(device);
      if (device.feedback && !confirmedReturn(device, previous, state.verifyingTarget.since, this.now())) {
        report.failure = Math.abs(actual - previous) > 0.01 ? 'The precise Nest target differs from the previous setting.' :
          'The previous Nest target needs a new confirmation on the current connection.';
        return this.verifyTemperatureChange(state, device, actual, { report });
      }
      delete state.verifyingTarget;
      addHistory(state, this.now(), 'Temporary Nest change cleared', desiredTarget(state), desiredTarget(state), actual, report);
    }
    return true;
  }

  observe(key, lease, value, state) {
    if (equal(value, lease.expected)) {
      if (lease.kind === 'temperature' && lease.pending) {
        lease.confirmedAt = this.now();
        if (state.lastAction) {
          state.lastAction = { ...state.lastAction, status: 'confirmed', confirmedAt: this.now(),
            message: 'Matching heating target reported by Google.' };
        }
      }
      const fan = lease.kind === 'fan' ? this.sources.get(lease.targetId) : undefined;
      if (fan?.speedAvailable && !lease.pending && Number.isFinite(lease.speedExpected) &&
          !sameFanSpeed(fan.speed, lease.speedExpected, fan.speedMapping)) {
        this.leases.delete(key);
        this.manualFan(lease.targetId, 'A fan speed changed manually. Resume this fan when ready for automatic control.',
          true, lease.owner);
        return false;
      }
      if (fan && lease.pending) {
        fanFeedbackAction(this, lease, state, 'confirmed', (fan.name || 'Room fan') + ': power confirmed by device.');
      }
      if (fan?.speedAvailable) {
        lease.speedExpected = fan.speed;
      }
      lease.pending = false;
      return true;
    }
    if (lease.kind === 'temperature' && lease.pending && equal(value, lease.before)) {
      return this.waitHeatingFeedback(state, lease, 'command');
    }
    if (lease.kind === 'fan' && lease.pending && equal(value, lease.before)) {
      return waitFanFeedback(this, lease, state);
    }
    this.leases.delete(key);
    if (lease.kind === 'fan') {
      this.manualFan(lease.targetId,
        'The fan reported a different power setting from the expected command. Review it, then Resume automatic control.',
        !lease.pending, lease.owner);
    } else {
      this.unconfirmedHeating(state, key, equal(value, lease.before) ?
        'Nest feedback did not confirm the heating target within two minutes. Check Nest, then Resume automatic control.' :
        'Nest reported a different heating target from the requested command. Review it, then Resume automatic control.');
    }
    return false;
  }

  unconfirmedHeating(state, key, reason) {
    this.leases.delete(key);
    if (state.lastAction) {
      state.lastAction = { ...state.lastAction, status: 'unconfirmed',
        message: 'Heating command accepted, but its target was not confirmed. Automatic control is paused.' };
    }
    this.pause(state, reason);
  }

  suspendEco(state) {
    this.leases.delete('temperature:' + state.rule.thermostatId);
    delete state.manualTarget;
    delete state.scheduleTarget;
    if (!state.ecoSuspended) {
      state.targetEpoch = (state.targetEpoch ?? 0) + 1;
    }
    state.ecoSuspended = true;
    state.ignoreActionsThrough = this.now();
    delete state.verifyingTarget;
    delete state.missingSince;
    delete state.sensorRefreshRequested;
    state.phase = 'waiting';
    state.temperatureControl = 'waiting';
    state.reason = 'Nest Eco is active. Temperature control will resume automatically after Eco ends and current readings are available.';
  }

  // Compensation needs the physical thermostat even when it isn't in the room average.
  expiredInput(rule, devices) {
    const now = this.now();
    for (const device of devices) {
      if (device.data.online === true && (device.serial === rule.thermostatId || rule.sourceIds.includes('nest:' + device.id)) &&
          expiredTemperature(device, now)) {
        return device;
      }
    }
    return null;
  }

  async temperature(state) {
    // Reporting only: distinguish an applied rule's interval/feedback wait from a rule that cannot run.
    state.temperatureControl = 'waiting';
    const rule = state.rule;
    const device = this.device(rule.thermostatId);
    const key = 'temperature:' + rule.thermostatId;
    let lease = this.leases.get(key);
    state.nestTarget = target(device);
    state.roomTemperature = this.temperatureInputs(rule);
    if (!this.connected(device)) {
      state.reconnecting = true;
      state.ignoreActionsThrough = this.now();
      if (state.scheduleTarget || (lease?.pending && !lease.restoring)) {
        this.waitHeatingFeedback(state, state.scheduleTarget ?? lease, state.scheduleTarget ? 'schedule' : 'command');
        return;
      }
      state.phase = 'waiting';
      state.temperatureControl = lease?.pending ? 'updating' : 'waiting';
      state.reason = lease?.feedbackRefreshed ?
        'Refreshing Nest feedback to confirm the accepted heating target. The temperature command is not repeated.' :
        this.connectionReason(device) + ' Nest may retain its last target.';
      return;
    }
    if (state.reconnecting) {
      state.ignoreActionsThrough = this.now();
      delete state.reconnecting;
    }
    const generation = device.feedback?.generation;
    if (Number.isInteger(generation) && state.observationGeneration !== generation) {
      if (state.observationGeneration !== undefined) {
        state.ignoreActionsThrough = this.now();
      }
      state.observationGeneration = generation;
    }
    if (state.ecoCommandPending || state.ecoAwaitingOn) {
      if (device.data.eco_mode === true && !state.ecoCommandPending) {
        delete state.ecoAwaitingOn;
      } else {
        state.phase = 'waiting';
        state.reason = 'Waiting for Nest to report the requested Eco change.';
        if (this.now() - state.ecoRequestAt >= ACK_TIMEOUT) {
          this.pause(state, 'Nest did not report the requested Eco change. Review Nest, then Resume.');
        }
        return;
      }
    }
    if (device.data.eco_mode === true) {
      if (rule.ecoBehavior === 'pause') {
        this.leases.delete(key);
        this.pause(state, 'Nest Eco is active. Resume temperature control when Eco is off.');
      } else {
        this.suspendEco(state);
      }
      return;
    }
    if (!this.sensorSetup.permits(rule)) {
      state.phase = 'waiting';
      state.reason = this.sensorSetup.status(rule)?.reason ||
        'Another rule owns the native Nest sensor setup. Restore its sensor settings before continuing.';
      if (lease) {
        await this.release(key, lease);
      }
      return;
    }
    const requirements = [];
    if (device.data.hvac_mode !== 'heat') {
      requirements.push(device.data.hvac_mode === undefined ?
        'Waiting for Nest to report its operating mode.' : 'Select Heat mode on Nest.');
    }
    if (device.data.eco_mode !== false) {
      requirements.push(device.data.eco_mode === true ?
        'Turn Eco off on Nest.' : 'Waiting for Nest to report whether Eco is off.');
    }
    if (!nativeSensorAllowsHeating(device.data)) {
      let reason = 'Waiting for Nest to confirm its built-in temperature sensor.';
      if (selectedNestSensor(device.data) || device.data.active_rcs_sensor) {
        reason = 'Select the built-in Nest temperature sensor.';
      } else if (device.data.native_sensor_control?.reason) {
        reason = 'Nest sensor feedback: ' + device.data.native_sensor_control.reason;
      }
      requirements.push(reason);
    }
    if (device.data.can_heat === false) {
      requirements.push('This thermostat does not report support for heating.');
    }
    if (device.data.temperature_lock === true) {
      requirements.push('Turn off the Nest temperature lock.');
    }
    if (requirements.length) {
      const unknown = device.data.hvac_mode === undefined || device.data.eco_mode === undefined ||
        selectedNestSensor(device.data) === null;
      if (unknown) {
        state.phase = 'waiting';
        state.reason = requirements.join(' ');
        return;
      }
      if (lease || state.controlStarted) {
        this.leases.delete(key);
        delete state.manualTarget;
        delete state.scheduleTarget;
        this.pause(state, 'Nest mode, Eco, lock or active sensor changed. Native Nest control takes priority; Resume when ready.');
      } else {
        state.phase = 'waiting';
        state.reason = requirements.join(' ');
      }
      return;
    }
    const schedulePolicy = await this.dashboard.schedules?.ensureRulePolicy(rule.thermostatId, temperatureTargetMode(rule) === 'fixed');
    if (schedulePolicy) {
      state.phase = 'waiting';
      state.reason = schedulePolicy;
      return;
    }
    const schedule = this.schedule(device, rule.thermostatId);
    const { zone, entries, signature: scheduleSignature, position: scheduleKey } = schedule;
    if (entries.length && !zone) {
      state.phase = 'waiting';
      state.reason = 'Nest has not reported a usable schedule time zone. Choose this thermostat’s time zone in Settings.';
      return;
    }
    if (state.ecoSuspended) {
      state.ignoreActionsThrough = this.now();
      addHistory(state, this.now(), 'Eco ended. Checking the current schedule', desiredTarget(state), desiredTarget(state), target(device));
      // Reconcile the current schedule without treating the Eco target as a manual room adjustment.
      state.referenceTarget = target(device);
      if (temperatureTargetMode(rule) !== 'fixed' && validTarget(schedule.desired)) {
        state.controlStarted = true;
        state.scheduleTarget ??= { expected: schedule.desired, at: this.now(), priorTargets: [target(device)] };
        state.scheduleKey = schedule.position;
        state.scheduleSignature = schedule.signature;
        state.scheduleDesired = schedule.desired;
        state.scheduleZone = schedule.zone;
      } else {
        state.controlStarted = false;
      }
      delete state.ecoSuspended;
    }
    if (!this.temperatureSchedule(state, device, schedule)) {
      return;
    }
    if (rule.targetMode === 'follow' && !validTarget(desiredTarget(state)) && validTarget(target(device))) {
      // Start with confirmed thermostat intent, never the historical weekly entry or a guessed default.
      const owned = this.leases.get(key);
      state.roomTarget = { value: owned?.owner === rule.id ? owned.baseline : target(device), source: 'initial' };
    }
    lease = this.leases.get(key);
    if (validTarget(target(device))) {
      if (!this.temperatureFeedback(state, device, lease)) {
        return;
      }
      lease = this.leases.get(key);
    } else if (lease?.pending) {
      this.waitHeatingFeedback(state, lease, 'command');
      return;
    }
    const expired = this.expiredInput(rule, this.live.devices);
    if (expired) {
      state.phase = 'waiting';
      state.reason = 'Waiting for a fresh temperature from ' + (expired.data.description || 'Nest') +
        '. Holding the current Nest target. Adjustments resume automatically.';
      state.proposedTarget = null;
      return;
    }
    // A refreshed account delivers thermostat and room-sensor traits separately.
    // Keep the accepted target while those inputs return, without masking a conflicting target.
    const request = this.dashboard.feedbackRequests.get(device.account);
    if (state.roomTemperature === null && (request?.started && this.now() - request.at < ACK_TIMEOUT ||
        lease?.feedbackRefreshed && this.now() - (lease.confirmedAt ?? lease.sentAt) < ACK_TIMEOUT)) {
      state.phase = 'waiting';
      state.reason = 'Waiting for selected temperature readings after refreshing Nest feedback.';
      return;
    }
    if (!validTarget(target(device))) {
      state.phase = 'waiting';
      state.reason = 'Waiting for a usable heating target from Nest.';
      return;
    }
    if (state.roomTemperature === null || !Number.isFinite(device.data.physical_temperature) ||
        Math.abs(device.data.physical_temperature) > 100) {
      await this.missingTemperature(state, device, lease);
      return;
    }
    if (Number.isFinite(state.missingSince)) {
      addHistory(state, this.now(), 'Sensor readings restored', desiredTarget(state), desiredTarget(state), target(device));
      delete state.missingSince;
      delete state.sensorRefreshRequested;
    }
    delete state.recovering;
    lease = this.leases.get(key);
    const proposed = heatingTarget(
      desiredTarget(state),
      device.data.physical_temperature,
      state.roomTemperature,
      rule.maximumOffset ?? 1.5,
      device.data.temperature_scale,
    );
    state.proposedTarget = proposed;
    if (proposed === null) {
      state.phase = 'waiting';
      state.reason = 'The offset limit has no valid target on this thermostat’s temperature grid.';
      return;
    }
    if (!state.controlStarted) {
      state.scheduleSignature = scheduleSignature;
      state.scheduleKey = scheduleKey;
      state.scheduleZone = zone;
      state.scheduleDesired = schedule.desired;
      state.controlStarted = true;
      state.referenceTarget = target(device);
    }
    state.phase = 'active';
    state.temperatureControl = 'active';
    state.reason = 'Heating follows the selected room temperature within the configured adjustment limit.';
    state.nextChangeAt = Math.max(state.handoffNotBefore ?? 0,
      Number.isFinite(state.lastWriteAt) ? state.lastWriteAt + (rule.minimumIntervalMinutes ?? 5) * MINUTE : 0) || null;
    if (equal(target(device), proposed)) {
      delete state.manualAdjustmentEpoch;
      return;
    }
    const immediate = Number.isFinite(state.manualAdjustmentEpoch) && state.manualAdjustmentEpoch === state.targetEpoch;
    if (!immediate && state.nextChangeAt && this.now() < state.nextChangeAt) {
      state.phase = 'waiting';
      state.temperatureControl = 'interval';
      state.reason = 'Waiting for the minimum heating-target update interval.';
      return;
    }
    const previousLease = lease && structuredClone(lease);
    const previousWrite = state.lastWriteAt;
    delete state.manualAdjustmentEpoch;
    lease ??= { kind: 'temperature', targetId: rule.thermostatId, owner: rule.id, baseline: target(device) };
    lease.before = target(device);
    lease.expected = proposed;
    lease.sentAt = this.now();
    state.lastWriteAt = lease.sentAt;
    lease.pending = true;
    delete lease.confirmedAt;
    delete lease.feedbackRefreshAttempts;
    delete lease.feedbackNextRefreshAt;
    delete lease.feedbackRefreshAttempted;
    delete lease.feedbackRefreshed;
    this.leases.set(key, lease);
    const epoch = state.targetEpoch;
    await this.persist();
    const permitted = () => this.windowPermits(state) && !this.expiredInput(rule, this.dashboard.devices.values()) &&
      !this.expiredInput(rule, this.live.devices);
    if (!permitted() || state.manualTarget || state.targetEpoch !== epoch) {
      if (!state.paused && !state.manualTarget && state.targetEpoch === epoch) {
        this.undoPreparedCommand(key, lease, previousLease, state, previousWrite);
      }
      return;
    }
    try {
      rememberCommand(state, proposed, lease.sentAt);
      await this.dashboard.setAutomationTarget(rule.thermostatId, proposed, lease.before, () => {
        const current = this.schedule(this.dashboard.devices.get(rule.thermostatId), rule.thermostatId);
        return permitted() && !state.manualTarget && state.targetEpoch === epoch &&
          current.position === scheduleKey && current.signature === scheduleSignature && this.sensorSetup.permits(rule);
      });
    } catch (error) {
      if (error.code === 'CLIMATE_CONFLICT' && !permitted() && !state.paused &&
          !state.manualTarget && state.targetEpoch === epoch) {
        this.undoPreparedCommand(key, lease, previousLease, state, previousWrite);
        return;
      }
      throw error;
    }
    addHistory(state, this.now(), 'Sensor adjustment sent to Nest', desiredTarget(state), desiredTarget(state), proposed);
    state.lastAction = { at: this.now(), value: proposed, status: 'accepted',
      message: 'Heating target accepted; awaiting device feedback.' };
    state.phase = 'waiting';
    state.temperatureControl = 'updating';
  }

  async fan(state) {
    const rule = state.rule;
    const targets = state.fanTargets.filter((id) => !this.fanOverrides.has(id));
    if (!targets.length) {
      state.phase = state.rule.targetIds.every((id) => this.fanOverrides.has(id)) ? 'paused' :
        state.fanPlan.demand === false ? 'active' : 'standby';
      state.reason = state.phase === 'paused' ? 'Automatic fan control is paused. See each fan’s hold or feedback status below.' :
        state.phase === 'standby' ? 'A higher-priority rule controls the selected fans.' : 'Run condition is clear.';
      return;
    }
    const managed = targets.filter((id) => rule.speedMode !== 'last' || this.leases.get('fan:' + id)?.mode === 'speed');
    if (managed.length) {
      await runFanSpeed(this, state, managed);
    }
    const powerTargets = targets.filter((id) => !managed.includes(id));
    if (!powerTargets.length) {
      return;
    }
    const demand = state.fanPlan.demand;
    if (demand === undefined) {
      state.phase = 'waiting';
      state.reason = 'Run-condition readings are unavailable. Returning owned fans to their previous state when possible.';
      for (const [key, lease] of this.leases) {
        if (lease.owner === rule.id && powerTargets.includes(lease.targetId)) {
          await this.release(key, lease);
        }
      }
      return;
    }
    state.demand = demand;
    state.fanObserved ??= {};
    state.fanWrites ??= {};
    state.phase = 'active';
    state.reason = demand ? 'Run condition is met.' : 'Run condition is clear.';
    for (const id of powerTargets) {
      const source = this.sources.get(id);
      const key = 'fan:' + id;
      let lease = this.leases.get(key);
      if (source?.kind !== 'fan' || !fresh(source, this.now()) || !source.canControl) {
        state.phase = 'waiting';
        state.reason = 'A selected fan is unavailable or no longer exposes standard on/off control.';
        continue;
      }
      if (lease && (lease.owner !== rule.id || lease.restoring || !this.observe(key, lease, source.running, state))) {
        if (state.paused) {
          return;
        }
        continue;
      }
      if (!lease && typeof state.fanObserved[id] === 'boolean' && state.fanObserved[id] !== source.running) {
        this.manualFan(id, 'A selected fan changed outside this rule. Resume when ready for automatic fan control.', true, rule.id);
        continue;
      }
      state.fanObserved[id] = source.running;
      const resuming = state.fanResumeTargets?.includes(id) === true;
      // Only explicit Resume may take over a pre-existing manual on setting.
      const desired = demand ? true : resuming ? false : lease?.baseline;
      if (resuming) {
        lease ??= { kind: 'fan', targetId: id, owner: rule.id, before: source.running,
          expected: source.running, sentAt: this.now(), pending: false };
        lease.baseline = false;
        this.leases.set(key, lease);
      }
      if (desired === undefined || source.running === desired) {
        finishFanResume(state, id);
        continue;
      }
      if (!resuming && Number.isFinite(state.fanWrites[id]) && this.now() - state.fanWrites[id] < MINUTE) {
        state.phase = 'waiting';
        state.reason = 'Waiting for the minimum room-fan command interval.';
        state.nextChangeAt = state.fanWrites[id] + MINUTE;
        continue;
      }
      const previousLease = lease && structuredClone(lease);
      const previousWrite = state.fanWrites[id];
      lease ??= { kind: 'fan', targetId: id, owner: rule.id, baseline: source.running };
      lease.before = source.running;
      lease.expected = desired;
      lease.sentAt = this.now();
      state.fanWrites[id] = lease.sentAt;
      lease.pending = true;
      this.leases.set(key, lease);
      finishFanResume(state, id);
      await this.persist();
      if (!this.windowPermits(state, id)) {
        this.undoPreparedCommand(key, lease, previousLease, state, previousWrite);
        return;
      }
      try {
        await this.access.setFan(id, desired, lease.before, { guard: () => this.windowPermits(state, id) });
      } catch (error) {
        if (error.code === 'CLIMATE_CONFLICT' && !this.windowPermits(state, id)) {
          this.undoPreparedCommand(key, lease, previousLease, state, previousWrite);
          return;
        }
        error.fanTargetId = id;
        throw error;
      }
      state.lastAction = { at: this.now(), targetId: id, status: 'accepted', value: desired,
        message: 'Room-fan command accepted; awaiting device feedback.' };
    }
  }

  occupancy(state) {
    const rule = state.rule;
    const now = this.now();
    state.holds ??= {};
    if (
      state.override &&
      Number.isFinite(state.override.until) &&
      state.override.until > now &&
      state.override.until <= now + 1440 * MINUTE &&
      typeof state.override.home === 'boolean'
    ) {
      state.home = state.override.home;
      state.fault = false;
      state.phase = 'override';
      state.reason = 'Manual presence override is active until its displayed expiry.';
      state.nextChangeAt = state.override.until;
      return;
    }
    delete state.override;
    const inputs = rule.sourceIds.map((id) => {
      const source = this.sources.get(id);
      if (!fresh(source, now) || !['motion', 'occupancy'].includes(source?.kind) || typeof source.detected !== 'boolean') {
        return null;
      }
      if (source.kind === 'motion') {
        if (source.detected) {
          state.holds[id] = now + (rule.holdMinutes ?? 10) * MINUTE;
        }
        return source.detected || (Number.isFinite(state.holds[id]) && state.holds[id] > now && state.holds[id] <= now + 1440 * MINUTE);
      }
      return source.detected;
    });
    const unknown = inputs.includes(null) || !inputs.length;
    const positive = rule.logic === 'all' ? inputs.length > 0 && inputs.every((value) => value === true) : inputs.includes(true);
    state.fault = unknown;
    if (positive) {
      state.home = true;
      state.awaySince = null;
      state.phase = unknown ? 'degraded' : 'active';
      state.reason = 'Home condition is met' + (unknown ? '; another selected source is unavailable.' : '.');
      state.nextChangeAt = null;
    } else if (unknown) {
      state.awaySince = null;
      state.phase = 'degraded';
      state.reason = 'A presence source is unavailable. Last confirmed state is retained; Away cannot be established.';
      state.nextChangeAt = null;
    } else {
      state.awaySince ??= now;
      if (state.awaySince > now) {
        state.awaySince = now;
      }
      state.nextChangeAt = state.awaySince + (rule.awayDelayMinutes ?? 20) * MINUTE;
      if (now >= state.nextChangeAt) {
        state.home = false;
        state.phase = 'active';
        state.reason = 'Away delay elapsed with no matching Home condition.';
      } else {
        state.phase = 'waiting';
        state.reason = 'Waiting for the Away delay; the previous confirmed state remains in effect.';
        state.fault = typeof state.home !== 'boolean';
      }
    }
  }

  async release(key, lease) {
    if (lease.mode === 'speed') {
      await releaseFanSpeed(this, key, lease);
      return;
    }
    const device = lease.kind === 'temperature' ? this.device(lease.targetId) : undefined;
    const source = lease.kind === 'fan' ? this.sources.get(lease.targetId) : undefined;
    if (lease.kind === 'temperature' ? !this.connected(device) : !fresh(source, this.now()) || !source.canControl) {
      lease.restoring = true;
      return;
    }
    const current = lease.kind === 'temperature' ? target(device) : source.running;
    if (
      lease.kind === 'temperature' &&
      (device.data.hvac_mode !== 'heat' ||
        device.data.eco_mode !== false ||
        !nativeSensorAllowsHeating(device.data) ||
        device.data.temperature_lock === true)
    ) {
      this.leases.delete(key);
      return;
    }
    if (lease.kind === 'temperature') {
      const owner = this.states.get(lease.owner);
      const schedule = this.schedule(device, lease.targetId);
      if (owner?.controlStarted && (owner.scheduleKey !== schedule.position || owner.scheduleSignature !== schedule.signature)) {
        this.leases.delete(key);
        return;
      }
    }
    if (lease.kind === 'fan' && !this.observe(key, lease, current, this.states.get(lease.owner))) {
      lease.restoring = true;
      return;
    }
    if (!equal(current, lease.expected)) {
      if (lease.pending && equal(current, lease.before) && this.now() - lease.sentAt < ACK_TIMEOUT) {
        lease.restoring = true;
        return;
      }
      this.leases.delete(key);
      const state = this.states.get(lease.owner);
      if (lease.kind === 'temperature' && state?.recovering && lease.restoring) {
        this.pause(state, 'Nest did not confirm target restoration across restart. Review its target, then Resume.');
      }
      return;
    }
    if (equal(current, lease.baseline)) {
      this.leases.delete(key);
      const state = this.states.get(lease.owner);
      if (state && lease.kind === 'temperature') {
        state.ignoreActionsThrough = this.now();
        state.referenceTarget = current;
        delete state.verifyingTarget;
        if (!state.recovering) {
          state.controlStarted = false;
        }
      } else if (state?.fanObserved) {
        state.fanObserved[lease.targetId] = current;
      }
      return;
    }
    lease.before = current;
    lease.expected = lease.baseline;
    lease.pending = true;
    lease.restoring = true;
    lease.sentAt = this.now();
    const owner = this.states.get(lease.owner);
    if (owner && lease.kind === 'temperature') {
      owner.lastWriteAt = lease.sentAt;
      rememberCommand(owner, lease.baseline, lease.sentAt);
      addHistory(owner, this.now(), 'Restoring previous Nest setting', desiredTarget(owner), desiredTarget(owner), lease.baseline);
    } else if (owner) {
      (owner.fanWrites ??= {})[lease.targetId] = lease.sentAt;
    }
    await this.persist();
    if (lease.kind === 'temperature') {
      await this.dashboard.setAutomationTarget(lease.targetId, lease.baseline, current);
    } else {
      await this.access.setFan(lease.targetId, lease.baseline, current);
    }
  }

  // Called before direct HomeKit/dashboard commands. Native user intent wins even before cloud feedback arrives.
  async manualThermostat(deviceId, values) {
    let changed = false;
    const requests = [];
    for (const state of this.states.values()) {
      const device = this.dashboard.devices.get(state.rule.thermostatId);
      if (state.rule.kind === 'temperature' && state.rule.enabled && state.controlOwner && device?.id === deviceId) {
        const onlyEco = typeof values?.eco_mode === 'boolean' &&
          Object.keys(values).every((key) => ['uuid', 'eco_mode'].includes(key));
        if (onlyEco && state.rule.ecoBehavior !== 'pause' && !state.paused) {
          this.suspendEco(state);
          state.ecoCommandPending = true;
          state.ecoRequestAt = this.now();
          state.ecoAwaitingOn = values.eco_mode;
          requests.push({ id: state.rule.id, eco: true });
          changed = true;
          continue;
        }
        const requested = values?.target_temperature_low ?? values?.target_temperature;
        const onlyTarget = values && Object.keys(values).every((key) =>
          ['uuid', 'target_temperature', 'target_temperature_low'].includes(key));
        // HomeKit shows reported state. A queued compensation may never reach Nest;
        // only rapid user requests use their previous requested target as the baseline.
        const before = state.manualTarget?.expected ?? target(device);
        if (onlyTarget && validTarget(requested) && validTarget(before) && equal(requested, before)) {
          continue;
        }
        if (onlyTarget && validTarget(requested) && temperatureTargetMode(state.rule) !== 'fixed' &&
            !state.paused && state.controlStarted && !state.scheduleTarget &&
            state.rule.manualTargetBehavior !== 'pause' && this.connected(device) && device.data.hvac_mode === 'heat' &&
            device.data.eco_mode === false && device.data.temperature_lock !== true && nativeSensorAllowsHeating(device.data)) {
          if (validTarget(before)) {
            const desired = manualDesired(state.rule, state.manualTarget?.desired ?? desiredTarget(state),
              before, requested, device.data.temperature_scale);
            rememberCommand(state, requested, this.now());
            const pending = { expected: requested, desired, at: this.now(), accepted: false };
            state.manualTarget = pending;
            state.targetEpoch = (state.targetEpoch ?? 0) + 1;
            state.phase = 'waiting';
            state.temperatureControl = 'updating';
            state.reason = 'Waiting for Nest to confirm the manual target change; the sensor group is retained.';
            this.leases.delete('temperature:' + state.rule.thermostatId);
            requests.push({ id: state.rule.id, pending });
            changed = true;
            continue;
          }
        }
        delete state.manualTarget;
        delete state.scheduleTarget;
        state.targetEpoch = (state.targetEpoch ?? 0) + 1;
        this.pause(state, 'A manual Nest control was used. Resume when ready to use the room-temperature group again.');
        this.leases.delete('temperature:' + state.rule.thermostatId);
        changed = true;
      }
    }
    if (changed) {
      await this.persist().catch(() => {
        this.error = 'The manual override is active, but its state could not be saved.';
        for (const request of requests) {
          const state = this.states.get(request.id);
          if (state) {
            this.pause(state, this.error);
          }
        }
      });
      this.notifyState();
    }
    return requests;
  }

  async manualThermostatResult(requests, accepted) {
    for (const request of requests ?? []) {
      if (request.eco) {
        const state = this.states.get(request.id);
        if (state) {
          delete state.ecoCommandPending;
          if (!accepted) {
            delete state.ecoAwaitingOn;
            this.pause(state, 'The Eco command failed. Review Nest, then Resume temperature control.');
          }
        }
        continue;
      }

      const state = [...this.states.values()].find((entry) => entry.manualTarget === request.pending);
      if (!state) {
        continue;
      }
      if (accepted) {
        state.manualTarget.accepted = true;
      } else {
        delete state.manualTarget;
        this.pause(state, 'The manual Nest target command failed. Review its current target, then Resume automatic control.');
      }
    }
    if (requests?.length) {
      await this.persist().catch(() => {
        this.error = 'Manual target feedback could not be saved. Review the rule before resuming.';
        for (const request of requests) {
          const state = this.states.get(request.id);
          if (state) {
            this.pause(state, this.error);
          }
        }
      });
      this.notifyState();
    }
  }

  control(payload) {
    return this.serialize(async () => {
      if (this.stopping || !payload || Object.keys(payload).some((key) => !['id', 'action', 'minutes', 'confirmation'].includes(key))) {
        throw new Error('Invalid automation command.');
      }
      if (['prepareSensors', 'restoreSensors'].includes(payload.action)) {
        await this.evaluate();
        const state = this.states.get(payload.id);
        if (!state || state.rule.kind !== 'temperature') {
          throw new DashboardConfigError('Select a saved temperature rule.');
        }
        await this.sensorSetup.action(state, payload.action, payload.confirmation);
        await this.evaluate();
        return this.snapshot();
      }
      const state = this.states.get(payload.id);
      if (!state?.rule.enabled || !['pause', 'resume', 'home', 'away', 'resetTarget'].includes(payload.action)) {
        throw new Error('Select an enabled rule and supported action.');
      }
      if (payload.action === 'resetTarget') {
        if (state.rule.kind !== 'temperature' || state.rule.targetMode !== undefined || state.manualTarget || state.scheduleTarget) {
          throw new DashboardConfigError('Select a temperature rule and wait for pending Nest target confirmation.');
        }
        for (const candidate of this.states.values()) {
          if (candidate.rule.kind === 'temperature' && candidate.rule.thermostatId === state.rule.thermostatId) {
            this.resetTemperatureTarget(candidate);
          }
        }
        state.reason = 'Using the saved desired room temperature.';
      } else if (['home', 'away'].includes(payload.action)) {
        const minutes = payload.minutes ?? 60;
        if (state.rule.kind !== 'presence' || !Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
          throw new Error('Presence overrides must last from 1 to 1440 minutes.');
        }
        state.override = { home: payload.action === 'home', until: this.now() + minutes * MINUTE };
        state.paused = false;
      } else {
        if (state.rule.kind === 'temperature') {
          const resumed = new Set();
          for (const candidate of this.states.values()) {
            if (candidate.rule.kind === 'temperature' && candidate.rule.thermostatId === state.rule.thermostatId) {
              const wasPaused = candidate.paused;
              delete candidate.targetRecovery;
              delete candidate.verifyingTarget;
              candidate.paused = payload.action === 'pause';
              if (candidate.paused) {
                delete candidate.manualAdjustmentEpoch;
                candidate.thermostatPause = 'Paused by you. Resume any group for this thermostat to continue temperature automation.';
              } else {
                delete candidate.thermostatPause;
                if (wasPaused) {
                  this.resetTemperatureTarget(candidate, true);
                  resumed.add(candidate.rule.id);
                }
              }
            }
          }
          // Resume permits one bounded adjustment for the currently eligible rule.
          // Other groups retain their targets without banking a future interval bypass.
          const winner = this.states.get(this.temperaturePolicy(state.rule.thermostatId)?.id);
          if (winner && resumed.has(winner.rule.id)) {
            winner.manualAdjustmentEpoch = winner.targetEpoch;
          }
        }
        state.paused = payload.action === 'pause';
        if (state.rule.kind === 'fan') {
          state.fanResumeTargets = state.paused ? [] : [...state.rule.targetIds];
        }
        state.reason = state.paused
          ? 'Paused by you. Owned equipment settings are restored when reachable.'
          : 'Resuming automatic control.';
        delete state.override;
        state.awaySince = null;
        if (!state.paused) {
          if (state.rule.kind !== 'temperature') {
            state.controlStarted = false;
          }
          state.fanObserved = {};
          state.fanSpeedObserved = {};
          state.demand = false;
          if (state.rule.kind === 'fan') {
            for (const id of state.rule.targetIds) {
              clearFanManualHold(this, id);
            }
          }
        }
      }
      await this.persist();
      await this.evaluate();
      return this.snapshot();
    }).finally(() => this.notifyState());
  }

  async stop() {
    this.stopping = true;
    this.notifyState();
    clearInterval(this.timer);
    await this.queue;
    try {
      if (this.access) {
        await this.readSources();
      }
      this.refreshSnapshot();
      for (const [key, lease] of this.leases) {
        const owner = this.states.get(lease.owner);
        const device = lease.kind === 'temperature' ? this.device(lease.targetId) : null;
        if (lease.kind === 'temperature' && lease.pending && !lease.restoring && owner?.rule.enabled && !owner.paused &&
            (!this.connected(device) || !validTarget(target(device)) || equal(target(device), lease.before))) {
          // Preserve an unresolved accepted write through a bridge restart. It cannot safely be
          // restored or resent until feedback identifies the target that actually reached Nest.
          continue;
        }
        if (lease.kind === 'fan' && lease.pending && !lease.restoring && owner?.rule.enabled && !owner.paused &&
            !this.fanOverrides.has(lease.targetId)) {
          // Keep an accepted fan write identifiable after restart, without a duplicate write.
          continue;
        }
        await this.release(key, lease);
      }
      await this.persist();
    } catch {
      this.log?.warn?.('Climate automation could not restore every owned setting during shutdown. Check the equipment.');
    }
    this.access?.close();
    await this.saving;
    await this.heatingResponse.persist(true);
  }
}





