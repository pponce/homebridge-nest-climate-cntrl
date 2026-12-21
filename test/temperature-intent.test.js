import test from 'node:test';
import assert from 'node:assert/strict';
import { manualSource, monitorHeating, recordDesired, preciseReadings } from '../src/temperature-intent.js';

test('four uninterrupted hours below target warn once and clear on interruption or reaching target', () => {
  const state = {};
  const reading = { valid: true, controlled: true, heating: true, target: 24, room: 21 };
  const minute = 60000;
  for (let i = 1; i <= 240; i++) {
    monitorHeating(state, reading, 23, i * minute);
  }
  assert.equal(state.heatingRun.warned, undefined);
  monitorHeating(state, reading, 23, 241 * minute);
  monitorHeating(state, reading, 23, 242 * minute);
  assert.equal(state.heatingRun.warned, true);
  assert.equal(state.targetHistory.length, 1);
  monitorHeating(state, reading, 23, 250 * minute);
  assert.equal(state.heatingRun.warned, undefined);
  monitorHeating(state, reading, 22, 251 * minute);
  assert.equal(state.heatingRun.since, 251 * minute);
  monitorHeating(state, reading, 21, 252 * minute);
  assert.equal(state.heatingRun, undefined);
  for (const flag of ['controlled', 'heating', 'valid']) {
    monitorHeating(state, reading, 23, 253 * minute);
    monitorHeating(state, { ...reading, [flag]: false }, 23, 254 * minute);
    assert.equal(state.heatingRun, undefined);
  }
});

test('history is bounded and unchanged targets do not add entries', () => {
  const state = {};
  for (let i = 0; i < 100; i++) {
    recordDesired(state, 19 + i % 2, 'schedule', i);
  }
  recordDesired(state, 20, 'manual', 101);
  assert.equal(state.targetHistory.length, 32);
  assert.equal(state.targetHistory[0].at, 99);
  assert.equal(state.targetHistory[0].before, 19);
  assert.equal(state.targetHistory.at(-1).at, 68);
});

test('unconfirmed, stale, mismatched and replayed actions cannot establish intent', () => {
  const now = 1800000000000;
  const temperature = { method: 'IOS', at: now, heat: 20 };
  const target = { generation: 2, stateTypes: ['CONFIRMED'], receivedAt: now };
  const device = { feedback: { generation: 2, temperature, target } };
  assert.equal(manualSource({}, device, 20, now), 'iOS app');
  assert.equal(manualSource({}, device, 19, now), null);
  assert.equal(manualSource({}, device, 20, now + 150000), null);
  assert.equal(manualSource({ lastActorAt: now }, device, 20, now), null);
  assert.equal(manualSource({ recentTargets: [{ at: now, value: 20 }] }, device, 20, now), null);
  for (const override of [{ generation: 1 }, { receivedAt: now - 10000 }, { stateTypes: ['ACCEPTED'] }]) {
    const feedback = { ...device.feedback, target: { ...target, ...override } };
    assert.equal(manualSource({}, { feedback }, 20, now), null);
  }
  const sensor = { current_temperature: 21 };
  preciseReadings(sensor, { temperature: { measured: 21.23 } }, 'TemperatureSensor');
  assert.equal(sensor.current_temperature, 21.23);
});
