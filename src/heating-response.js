import { validTarget, adjustmentFor, compensation, emptyMetrics, addMetrics, metricSummary } from './heating-tuning.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const MINUTE = 60000;
const DAY = 86400000;
const SAMPLE_LIMIT = 2880;
const CYCLE_LIMIT = 128;
const FILE_LIMIT = 16 * 1024 * 1024;
// These are provisional plugin heuristics, not equipment manufacturer specifications.
export const HEATING_PROFILES = Object.freeze({
  forcedAir: { label: 'Forced air', minimumIntervalMinutes: 10, maximumOffset: 1, settleMinutes: 5 },
  radiators: { label: 'Radiators', minimumIntervalMinutes: 20, maximumOffset: 0.75, settleMinutes: 10 },
  radiantFloor: { label: 'In-floor radiant', minimumIntervalMinutes: 30, maximumOffset: 0.5, settleMinutes: 20 },
});
const profileFor = (type) => (Object.hasOwn(HEATING_PROFILES, type) ? HEATING_PROFILES[type] : undefined);
const digest = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const median = (values) => {
  const ordered = values.filter(Number.isFinite).sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length ? (ordered[middle] + ordered[Math.max(0, Math.ceil(ordered.length / 2) - 1)]) / 2 : null;
};
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const optionsScale = (rule, devices) => optionFor(rule, devices).temperatureScale;
const optionFor = (rule, devices) => devices.find((device) => device.serialNumber.toUpperCase() === rule.thermostatId?.toUpperCase()) ?? {};
const legacyFingerprint = (rule, options) =>
  digest([
    rule.thermostatId,
    [...new Set(rule.sourceIds)].sort(),
    rule.aggregation ?? 'average',
    rule.desiredTemperature,
    options.heatingType,
    options.scheduleTimeZone ?? '',
  ]);
const setupFor = (rule, options) => [rule.thermostatId, [...new Set(rule.sourceIds)].sort(),
  rule.aggregation ?? 'average', options.heatingType];
const fingerprint = (rule, options) => digest(setupFor(rule, options));
const validMetrics = (value) => value && Object.keys(emptyMetrics()).every((key) =>
  Number.isFinite(value[key]) && value[key] >= 0);
const settings = (rule) => [rule.maximumOffset ?? 1.5, rule.minimumIntervalMinutes ?? 5];
const sameSettings = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const validSettings = (value) => Array.isArray(value) && value.length === 2 &&
  Number.isFinite(value[0]) && value[0] >= 0 && value[0] <= 3 && Number.isFinite(value[1]) && value[1] >= 1 && value[1] <= 60;
const validComparison = (value) => !value || (Number.isFinite(value.at) &&
  ['starting', 'learned', 'sensor'].includes(value.stage) && validMetrics(value.before) && validMetrics(value.after) &&
  validSettings(value.previousSettings) && validSettings(value.settings) &&
  ['collecting', 'complete', 'settingsChanged'].includes(value.status));
const diagnosticsFor = (since, reason) => ({ started: 0, completed: 0, excluded: 0, exclusions: {},
  lastReset: { at: since, reason }, lastExcluded: null, lastCompletedAt: null });
const validDiagnostics = (value) => !value || ([value.started, value.completed, value.excluded].every((n) =>
  Number.isSafeInteger(n) && n >= 0) && value.exclusions && Object.keys(value.exclusions).length <= 32 &&
  Object.entries(value.exclusions).every(([key, n]) => key.length <= 240 && Number.isSafeInteger(n) && n >= 0) &&
  ['lastReset', 'lastExcluded'].every((key) => !value[key] ||
    (Number.isFinite(value[key].at) && typeof value[key].reason === 'string' && value[key].reason.length <= 240)));
const validSample = (sample) =>
  Array.isArray(sample) &&
  [5, 10].includes(sample.length) &&
  sample.every(Number.isFinite) &&
  sample[0] > 0 &&
  Math.abs(sample[1]) <= 100 &&
  Math.abs(sample[2]) <= 100 &&
  sample[3] >= 9 &&
  sample[3] <= 32 &&
  [0, 1].includes(sample[4]) && (sample.length === 5 || (validTarget(sample[5]) &&
    sample[6] >= 0 && sample[6] <= 3 && sample[7] >= 1 && sample[7] <= 60 &&
    [0, 1].includes(sample[8]) && Number.isSafeInteger(sample[9]) && sample[9] >= 0));
const cycleFields = ['start', 'end', 'delay', 'rate', 'coastMinutes', 'coastRise', 'offset', 'overshoot'];
const validCycle = (cycle) =>
  cycle &&
  cycleFields.every((key) => Number.isFinite(cycle[key])) &&
  cycle.end >= cycle.start &&
  cycle.end - cycle.start <= DAY &&
  cycle.delay >= 0 &&
  cycle.rate > 0 &&
  cycle.coastMinutes >= 0 &&
  cycle.coastRise >= 0 &&
  Math.abs(cycle.offset) <= 200 &&
  cycle.overshoot >= 0 && (cycle.desired === undefined || validTarget(cycle.desired));

export class HeatingResponse {
  constructor({ directory, now = Date.now }) {
    this.file = path.join(directory, 'heating-response.json');
    this.now = now;
    this.records = new Map();
    this.dirty = false;
    this.lastSave = 0;
    this.error = null;
  }

  async start() {
    try {
      const stat = await fs.lstat(this.file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > FILE_LIMIT) {
        throw new Error('Invalid heating history');
      }
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (![1, 2].includes(data.version) || !Array.isArray(data.records) || data.records.length > 32) {
        throw new Error('Invalid heating history');
      }
      const now = this.now();
      for (const record of data.records) {
        if (
          !record ||
          !/^[a-zA-Z0-9_-]{1,80}$/.test(record.id) ||
          this.records.has(record.id) ||
          !/^[a-f0-9]{64}$/.test(record.signature) ||
          !Number.isFinite(record.since) ||
          record.since > now ||
          !Array.isArray(record.samples) ||
          record.samples.length > SAMPLE_LIMIT ||
          !record.samples.every(validSample) ||
          !Array.isArray(record.cycles) ||
          record.cycles.length > CYCLE_LIMIT ||
          !record.cycles.every(validCycle) || !validDiagnostics(record.diagnostics) || !validComparison(record.comparison) ||
          (record.scale !== undefined && !['C', 'F'].includes(record.scale))
        ) {
          throw new Error('Invalid heating history');
        }
        this.records.set(record.id, {
          id: record.id,
          signature: record.signature,
          since: record.since,
          samples: record.samples.filter((sample) => sample[0] >= now - 2 * DAY && sample[0] <= now),
          cycles: record.cycles.filter((cycle) => cycle.end >= now - 30 * DAY && cycle.end <= now),
          // A partial cycle never crosses a restart or a missing observation.
          segment: Math.max(0, ...record.samples.map((sample) => sample[9] ?? 0)) + 1,
          blocked: true,
          legacy: data.version === 1 || record.legacy === true,
          diagnostics: record.diagnostics ?? { ...diagnosticsFor(record.since, 'Observation started.'),
            completed: record.cycles.length },
          comparison: record.comparison ?? null,
          scale: record.scale,
          status: 'Waiting for current readings.',
        });
        const restored = this.records.get(record.id);
        if (record.inProgress) {
          this.exclude(restored, 'Restart interrupted a partial heating cycle.');
          this.dirty = true;
        }
      }
    } catch (error) {
      this.records.clear();
      if (error.code !== 'ENOENT') {
        this.error = 'Local heating history could not be read. A new observation period will start.';
      }
    }
  }

  sync(rules, devices) {
    const wanted = new Set();
    for (const rule of rules) {
      const options = optionFor(rule, devices);
      if (
        !options.heatingResponseEnabled ||
        !profileFor(options.heatingType) ||
        !rule.sourceIds.length
      ) {
        continue;
      }
      wanted.add(rule.id);
      const signature = fingerprint(rule, options);
      const prior = this.records.get(rule.id);
      if (prior?.legacy && !validTarget(rule.desiredTemperature)) {
        continue;
      }
      if (prior?.legacy && prior.signature === legacyFingerprint(rule, options)) {
        prior.signature = signature;
        prior.legacy = false;
        prior.cycles = prior.cycles.map((cycle) => ({ ...cycle, desired: rule.desiredTemperature }));
        this.dirty = true;
        this.resetPending = true;
      }
      if (this.records.get(rule.id)?.signature !== signature) {
        this.records.set(rule.id, {
          id: rule.id,
          signature,
          since: this.now(),
          samples: [],
          cycles: [],
          diagnostics: diagnosticsFor(this.now(), prior?.legacy ?
            'Earlier history could not be matched to the current room setup and target.' : prior ?
              'Thermostat, selected sensors, aggregation or heating type changed.' :
              this.error ? 'Observation restarted because saved history was unreadable.' : 'Observation started.'),
          comparison: null,
          status: 'Waiting for a complete heating cycle.',
        });
        this.dirty = true;
        this.resetPending = true;
      }
    }
    for (const id of this.records.keys()) {
      if (!wanted.has(id)) {
        this.records.delete(id);
        this.dirty = true;
        this.resetPending = true;
      }
    }
  }

  exclude(record, reason) {
    const diagnostics = record.diagnostics ??= diagnosticsFor(record.since, 'Observation started.');
    diagnostics.excluded++;
    diagnostics.exclusions[reason] = (diagnostics.exclusions[reason] ?? 0) + 1;
    diagnostics.lastExcluded = { at: this.now(), reason };
    record.active = null;
    this.dirty = true;
  }

  invalidate(record, reason) {
    if (record.active) {
      this.exclude(record, reason);
    }
    record.segment = (record.segment ?? 0) + 1;
    record.blocked = true;
    record.previous = null;
    record.active = null;
    record.status = reason;
  }

  observe(rules, devices, readings) {
    this.sync(rules, devices);
    const now = this.now();
    for (const rule of rules) {
      const record = this.records.get(rule.id);
      if (!record) {
        continue;
      }
      const reading = readings.get(rule.id);
      if (!validTarget(rule.desiredTemperature)) {
        this.invalidate(record, 'Waiting for a confirmed desired room temperature.');
        continue;
      }
      if (!reading?.valid) {
        this.invalidate(record, reading?.reason || 'Waiting for fresh temperatures, Heat mode, Eco off and the built-in Nest sensor.');
        continue;
      }
      const sample = [now, reading.room, reading.physical, reading.target, reading.heating ? 1 : 0,
        rule.desiredTemperature, ...settings(rule), reading.controlled ? 1 : 0, record.segment ?? 0];
      record.scale = ['C', 'F'].includes(optionsScale(rule, devices)) ? optionsScale(rule, devices) : record.scale;
      if (!validSample(sample)) {
        this.invalidate(record, 'Waiting for valid temperature and heating-state readings.');
        continue;
      }
      const previous = record.previous;
      // Record once per minute, but capture state and setpoint changes immediately.
      if (previous && now >= previous[0] && now - previous[0] < MINUTE &&
          sample.slice(3).every((value, index) => value === previous[index + 3])) {
        continue;
      }
      if (previous && (now <= previous[0] || now - previous[0] > 2 * MINUTE || Math.abs(sample[1] - previous[1]) > 2)) {
        this.invalidate(record, 'An observation gap or sudden temperature change interrupted this cycle.');
      }
      if (record.active && record.active.desired !== undefined && record.active.desired !== rule.desiredTemperature) {
        this.exclude(record, 'Desired room temperature changed during a partial cycle.');
      }
      sample[9] = record.segment ?? 0;
      record.blocked = false;
      this.trackComparison(record, rule, record.previous, sample);
      record.samples.push(sample);
      record.samples = record.samples.filter((row) => row[0] >= now - 2 * DAY).slice(-SAMPLE_LIMIT);
      record.cycles = record.cycles.filter((cycle) => cycle.end >= now - 30 * DAY);
      this.dirty = true;
      this.advance(record, sample, rule.desiredTemperature, profileFor(optionFor(rule, devices).heatingType));
      record.previous = sample;
    }
  }

  advance(record, sample, desired, profile) {
    const [time, room, physical, setpoint, heating] = sample;
    const previous = record.previous;
    if (record.active && Math.abs(setpoint - record.active.setpoint) > 0.26) {
      this.exclude(record, 'Nest target changed during a partial cycle.');
      record.status = 'A setpoint change interrupted this cycle. Waiting for a stable heating cycle.';
      return;
    }
    if (heating && previous?.[4] === 0) {
      // A restart before the previous coast settled leaves that cycle incomplete.
      if (record.active) {
        this.exclude(record, 'Heating restarted before the previous cycle settled.');
      }
      record.diagnostics.started++;
      record.active = { start: time, room, setpoint, desired,
        offsets: [], peak: room, peakAt: time, maxRoom: room, responseSamples: 0 };
      record.status = 'Observing heating response.';
    }
    const active = record.active;
    if (!active) {
      record.status = 'Waiting to observe heating start.';
      return;
    }
    if (time - active.start > 12 * 60 * MINUTE) {
      this.invalidate(record, 'This cycle is too long to compare reliably. Waiting for the next cycle.');
      return;
    }
    if (Math.abs(room - (active.desired ?? desired)) <= 0.75 && active.offsets.length < 720) {
      active.offsets.push(physical - room);
    }
    active.maxRoom = Math.max(active.maxRoom ?? room, room);
    // Radiant rooms can first respond after Nest has already stopped calling for heat.
    if (active.delay === undefined) {
      if (room - active.room >= 0.2) {
        active.responseAt ??= time;
        active.responseSamples++;
        if (active.responseSamples >= 2) {
          active.delay = (active.responseAt - active.start) / MINUTE;
        }
      } else {
        active.responseSamples = 0;
        active.responseAt = undefined;
      }
    }
    if (heating) {
      return;
    }
    if (!active.stop) {
      active.stop = time;
      active.stopRoom = room;
      active.peak = room;
      active.peakAt = time;
      active.rate = (room - active.room) / ((time - active.start) / MINUTE);
    }
    record.status = 'Observing continued warming after heating stops.';
    if (room > active.peak + 0.05) {
      active.peak = room;
      active.peakAt = time;
    }
    if (time - active.stop > 3 * 60 * MINUTE) {
      this.invalidate(record, 'Post-heating temperature did not settle within three hours.');
      return;
    }
    if (time - active.stop < profile.settleMinutes * MINUTE || time - active.peakAt < 10 * MINUTE) {
      return;
    }
    if (active.delay === undefined || active.offsets.length < 3) {
      record.status = 'Waiting for measurable room response after heating stops.';
      return;
    }
    const rate = (active.peak - active.room) / ((active.peakAt - active.start) / MINUTE);
    if (Number.isFinite(active.delay) && rate > 0 && active.stop - active.start >= 2 * MINUTE && active.offsets.length >= 3) {
      record.cycles.push({
        start: active.start,
        end: time,
        delay: active.delay,
        rate,
        coastMinutes: (active.peakAt - active.stop) / MINUTE,
        coastRise: Math.max(0, active.peak - active.stopRoom),
        offset: median(active.offsets),
        overshoot: Math.max(0, active.maxRoom - (active.desired ?? desired)),
        desired: active.desired ?? desired,
      });
      record.cycles = record.cycles.slice(-CYCLE_LIMIT);
      record.status = 'Complete heating cycle recorded.';
      record.diagnostics.completed++;
      record.diagnostics.lastCompletedAt = time;
    } else {
      this.exclude(record, 'Insufficient warming or too few readings near the desired room temperature.');
      record.status = 'Cycle excluded: insufficient warming or too few readings near the desired room temperature.';
    }
    record.active = null;
  }

  sensorEvidence(record, rule, options) {
    const now = this.now();
    const scale = options.temperatureScale ?? record?.scale;
    // One observation per minute prevents rapid setpoint changes from inflating confidence.
    const buckets = new Map((record?.samples ?? []).filter((sample) => sample[0] >= now - 2 * DAY && sample[0] <= now)
      .map((sample) => [Math.floor(sample[0] / MINUTE), sample]));
    const samples = [...buckets.values()];
    const latest = samples.at(-1);
    const fresh = Boolean(latest && !record.blocked && now - latest[0] <= 2 * MINUTE);
    const offsets = samples.map((sample) => sample[2] - sample[1]);
    const offset = median(offsets);
    const spread = median(offsets.map((value) => Math.abs(value - offset)));
    const consistent = offsets.length ? offsets.filter((value) => Math.abs(value) < 0.25 ||
      Math.sign(value) === Math.sign(offset)).length / offsets.length : 0;
    let minutes = 0;
    let blockedMinutes = 0;
    for (let i = 1; i < samples.length; i++) {
      const elapsed = (samples[i][0] - samples[i - 1][0]) / MINUTE;
      if (elapsed > 0 && elapsed <= 2 && samples[i][9] === samples[i - 1][9]) {
        minutes += elapsed;
        const result = compensation(samples[i - 1], scale);
        if (result?.limited && result.belowTarget && result.cannotRequestHeat) {
          blockedMinutes += elapsed;
        }
      }
    }
    const ready = fresh && minutes >= 30 && samples.length >= 30 && spread <= 0.5 && consistent >= 0.75;
    // A live warning always describes the current saved rule and current desired target.
    const current = latest?.length === 10 && validTarget(rule.desiredTemperature) ?
        [...latest.slice(0, 5), rule.desiredTemperature, ...settings(rule), latest[8], latest[9]] : null;
    const calculation = fresh ? compensation(current, scale) : null;
    return { samples: samples.length, minutes, offset, spread, consistent, ready, fresh, scale: scale ?? null,
      blockedMinutes, calculation, sustained: fresh && blockedMinutes >= 30,
      reason: !fresh ? 'Waiting for fresh sensor observations.' : minutes < 30 || samples.length < 30 ?
        'Needs at least 30 minutes of valid sensor observations; heating cycles are not required.' :
          !ready ? 'Sensor differences vary too much for an adjustment recommendation.' :
            'Persistent sensor difference measured independently of heating cycles.',
    };
  }

  applied(previous, rule, stage, options) {
    if (!this.records.has(rule.id) && options?.heatingResponseEnabled && profileFor(options.heatingType)) {
      this.records.set(rule.id, { id: rule.id, signature: fingerprint(rule, options), since: this.now(), samples: [], cycles: [],
        diagnostics: diagnosticsFor(this.now(), 'Observation started.'), scale: options.temperatureScale });
    }
    const record = this.records.get(rule.id);
    if (!record || sameSettings(settings(previous), settings(rule))) {
      return;
    }
    const now = this.now();
    const samples = record.samples.filter((sample) => sample[0] >= now - DAY && sample[0] <= now);
    const before = emptyMetrics();
    for (let i = 1; i < samples.length; i++) {
      if (sameSettings(samples[i - 1].slice(6, 8), settings(previous))) {
        addMetrics(before, samples[i - 1], samples[i], record.scale, 1440);
      }
    }
    record.comparison = { at: now, stage, previousSettings: settings(previous), settings: settings(rule),
      before, after: emptyMetrics(), status: 'collecting' };
    this.dirty = true;
  }

  trackComparison(record, rule, previous, sample) {
    const comparison = record.comparison;
    if (!comparison || comparison.status !== 'collecting') {
      return;
    }
    if (!sameSettings(settings(rule), comparison.settings)) {
      comparison.status = 'settingsChanged';
      this.dirty = true;
      return;
    }
    if (previous?.[0] >= comparison.at) {
      addMetrics(comparison.after, previous, sample, record.scale, Math.max(60, comparison.before.minutes));
      if (comparison.after.minutes >= Math.max(60, comparison.before.minutes)) {
        comparison.status = 'complete';
      }
    }
  }

  comparisonView(record) {
    const comparison = record?.comparison;
    if (!comparison) {
      return null;
    }
    const before = metricSummary(comparison.before);
    const after = metricSummary(comparison.after);
    const comparable = comparison.status === 'complete' && before.minutes >= 60 && after.minutes >= before.minutes;
    return { ...comparison, before, after, comparable,
      meanErrorChange: comparable ? after.meanAbsoluteError - before.meanAbsoluteError : null,
      reason: comparison.status === 'settingsChanged' ? 'Comparison stopped because rule limits changed again.' :
        before.minutes < 60 ? 'Insufficient baseline: fewer than 60 observed minutes with this rule controlling.' :
            !comparable ? 'Collecting matching observed time under the applied settings.' :
              'Equal observed durations compared; weather, sunlight, occupancy and room targets may differ.',
    };
  }

  recommendation(rule, options) {
    const profile = profileFor(options.heatingType);
    const stored = this.records.get(rule.id);
    const record = stored && (stored.signature === fingerprint(rule, options) ||
      stored.legacy && stored.signature === legacyFingerprint(rule, options)) ? stored : null;
    const cycles = (record?.cycles ?? []).filter((cycle) => cycle.end >= this.now() - 30 * DAY && cycle.end <= this.now());
    const zone = options.scheduleTimeZone || 'UTC';
    let dates;
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone });
      dates = cycles.map((cycle) => formatter.format(cycle.start));
    } catch {
      dates = cycles.map((cycle) => new Date(cycle.start).toISOString().slice(0, 10));
    }
    const days = new Set(dates).size;
    const span = cycles.length > 1 ? (cycles.at(-1).start - cycles[0].start) / DAY : 0;
    const evidence = {
      cycles: cycles.length,
      days,
      spanDays: span,
      since: record?.since ?? null,
      responseDelayMinutes: median(cycles.map((cycle) => cycle.delay)),
      warmingRateCPerHour: median(cycles.map((cycle) => cycle.rate * 60)),
      coastMinutes: median(cycles.map((cycle) => cycle.coastMinutes)),
      coastRiseC: median(cycles.map((cycle) => cycle.coastRise)),
      nestMinusRoomC: median(cycles.map((cycle) => cycle.offset)),
      overshootC: median(cycles.map((cycle) => cycle.overshoot)),
    };
    const sensors = this.sensorEvidence(record, rule, options);
    const ceiling = profile ? Math.min(1.5, profile.maximumOffset + 0.5) : 1.5;
    const grid = (offset, suggested) => adjustmentFor(rule.desiredTemperature, offset, sensors.scale, suggested, ceiling);
    const starting = profile
      ? {
          minimumIntervalMinutes: profile.minimumIntervalMinutes,
          maximumOffset: grid(0, profile.maximumOffset).maximumOffset,
          confidence: 'Provisional',
          reason: 'Starting guidance for ' + profile.label.toLowerCase() + '; not learned from this home.',
        }
      : null;
    let learned = null;
    let reason = 'Choose a heating type and enable local observation to learn from this rule’s rooms.';
    if (profile && options.heatingResponseEnabled) {
      reason = 'Needs 6 complete cycles across 3 days and at least 48 hours between the first and last cycle.';
      const offset = evidence.nestMinusRoomC;
      const spread = median(cycles.map((cycle) => Math.abs(cycle.offset - offset)));
      const consistent = cycles.filter((cycle) => Math.abs(cycle.offset) < 0.25 || Math.sign(cycle.offset) === Math.sign(offset)).length;
      if (cycles.length >= 6 && days >= 3 && span >= 2) {
        const stableOffset = spread <= 0.5 && consistent / cycles.length >= 0.75;
        const rawInterval = evidence.responseDelayMinutes + 15 / evidence.warmingRateCPerHour + evidence.coastMinutes;
        const interval = clamp(Math.ceil(rawInterval / 5) * 5, profile.minimumIntervalMinutes / 2, 60);
        const observedOffset = sensors.ready ? sensors.offset : offset;
        const offsetLimit = clamp(Math.abs(observedOffset) + 0.25 - evidence.overshootC, 0.5, ceiling);
        const adjustment = grid(observedOffset, Math.round(offsetLimit * 4) / 4);
        learned = {
          minimumIntervalMinutes: Math.ceil(interval),
          maximumOffset: stableOffset ? adjustment.maximumOffset : rule.maximumOffset ?? 1.5,
          confidence: cycles.length >= 12 && days >= 5 && span >= 4 && spread <= 0.25 ? 'Higher' : 'Moderate',
          reason: 'Interval uses response delay, time to warm 0.25°C and continued warming after shutoff. ' +
            (stableOffset ? 'The adjustment accounts for the observed sensor difference and usable Nest target steps.' :
              'Sensor differences vary too much; the existing adjustment limit is retained.'),
          adjustmentLimited: stableOffset && adjustment.limited,
          requiredOffset: adjustment.requiredOffset,
          limitReached: rawInterval > 60,
        };
        reason = 'A learned suggestion is ready for review. Weather, sunlight and occupancy can also affect these observations.';
      }
    }
    const sensorAdjustment = sensors.ready ? grid(sensors.offset, Math.max(0.5, Math.abs(sensors.offset))) : null;
    const sensor = profile && options.heatingResponseEnabled && sensorAdjustment && sensors.calculation ? {
      minimumIntervalMinutes: rule.minimumIntervalMinutes ?? 5,
      maximumOffset: sensorAdjustment.maximumOffset,
      confidence: 'Sensor evidence',
      adjustmentLimited: sensorAdjustment.limited,
      requiredOffset: sensorAdjustment.requiredOffset,
      reason: 'Uses the persistent sensor difference and Nest temperature steps. ' +
        'Keeps the current update interval; review and apply explicitly.',
    } : null;
    for (const [stage, recommendation] of [
      ['starting', starting],
      ['learned', learned],
      ['sensor', sensor],
    ]) {
      if (recommendation) {
        recommendation.id = digest([rule.id, fingerprint(rule, options), stage, recommendation,
          stage === 'learned' ? evidence : stage === 'sensor' ?
              [sensors.offset, sensors.spread, Math.floor(sensors.minutes / 30), sensors.scale, rule.desiredTemperature] :
              [sensors.scale, rule.desiredTemperature]]);
      }
    }
    return {
      id: rule.id,
      name: rule.name,
      thermostatId: rule.thermostatId,
      collecting: options.heatingResponseEnabled === true,
      current: { minimumIntervalMinutes: rule.minimumIntervalMinutes ?? 5, maximumOffset: rule.maximumOffset ?? 1.5 },
      starting,
      learned,
      sensor,
      sensors,
      diagnostics: record ? { ...record.diagnostics, since: record.since,
        lastSampleAt: record.samples.at(-1)?.[0] ?? null,
        phase: record.active ? record.active.stop ? 'Settling after heating' : 'Heating cycle in progress' : 'No partial cycle in progress',
      } : null,
      comparison: this.comparisonView(record),
      evidence,
      reason,
      status: record?.status ?? (options.heatingResponseEnabled ? 'Waiting for the next background observation.' : 'Observation is off.'),
    };
  }

  snapshot(rules, devices) {
    return { error: this.error, rules: rules.map((rule) => this.recommendation(rule, optionFor(rule, devices))) };
  }

  async persist(force = false) {
    if (!this.dirty || (!force && !this.resetPending && this.now() - this.lastSave < 5 * MINUTE)) {
      return;
    }
    const temporary = this.file + '.' + crypto.randomUUID() + '.tmp';
    let handle;
    try {
      const bytes = JSON.stringify({
        version: 2,
        records: [...this.records.values()].map(({
          id, signature, since, samples, cycles, diagnostics, comparison, scale, legacy, active,
        }) =>
          ({ id, signature, since, samples, cycles, diagnostics, comparison, scale, legacy, inProgress: Boolean(active) })),
      });
      if (Buffer.byteLength(bytes) > FILE_LIMIT) {
        throw new Error('Heating history exceeds its storage limit');
      }
      handle = await fs.open(temporary, 'wx', 0o600);
      await handle.writeFile(bytes);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temporary, this.file);
      this.dirty = false;
      this.resetPending = false;
      this.lastSave = this.now();
      this.error = null;
    } catch {
      this.error = 'Local heating history could not be saved. Observations in memory may be lost on restart.';
    } finally {
      await handle?.close().catch(() => {});
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }
}

