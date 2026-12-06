import test from 'node:test';
import assert from 'node:assert/strict';
import { fanCurveView } from '../homebridge-ui/public/fan-curve.js';
import { fanRulePlan, supportedSpeed, speedCapabilities } from '../homebridge-ui/public/fan-speed.js';

const rule = { speedMode: 'curve', desiredTemperature: 22, startGap: 1, fullSpeedGap: 5,
  minimumSpeed: 14, maximumSpeed: 60 };
const source = { canSetSpeed: true, speedCapabilities: speedCapabilities({ perms: ['pr', 'pw'], minStep: 1 }),
  speedMapping: [[1, 21], [22, 35], [36, 49], [50, 64], [65, 78], [79, 92], [93, 100]]
    .map(([min, max], index) => ({ min, max, label: 'Speed ' + (index + 1) })) };

test('overview curve follows physical settings inside limits and distinguishes reported feedback', () => {
  const view = fanCurveView(rule, source, 25, 60);
  assert.equal(view.mapped, true);
  assert.deepEqual(view.levels.map((level) => level.label), ['Speed 1', 'Speed 2', 'Speed 3', 'Speed 4']);
  assert.equal(view.settingLabel, 'Speed 3');
  assert.equal(view.current, 42);
  assert.equal(view.reported, 57, 'A different reported percentage in one mapped setting shares its plotted level');
  assert.equal(fanCurveView(rule, source, 25, 64).reported, 57, 'Settled feedback can exceed the command cap within the same setting');
  assert.ok(view.points.every(([, value]) => value >= 14 && value <= 60));
  for (let temperature = 20; temperature < 31; temperature += 0.037) {
    const point = fanCurveView(rule, source, temperature, null);
    const planned = fanRulePlan({ ...rule, action: 'cooling' }, { temperature, hvacState: 'cooling' });
    assert.equal(point.current, supportedSpeed(source, planned.speed, 14, 60));
    const segment = point.points.findIndex(([at]) => at >= temperature);
    assert.ok(segment > 0);
    assert.equal(point.points[segment - 1][1], point.current, 'Marker lies on the actual mapped step');
  }
  assert.equal(fanCurveView(rule, source, 25, 71).reportedOutside, true);
  assert.equal(fanCurveView(rule, source, 25, 71).reported, null);
});

test('curve endpoints clamp with cold/hot rooms, missing readings and a single reachable speed', () => {
  for (const [temperature, expected] of [[5, 14], [35, 57]]) {
    const view = fanCurveView(rule, source, temperature, null);
    assert.equal(view.current, expected);
    assert.ok(view.low < temperature && view.high > temperature);
  }
  const unavailable = fanCurveView(rule, source, null, 42);
  assert.equal(unavailable.average, null);
  assert.equal(unavailable.current, null);
  assert.equal(unavailable.setting, null);
  assert.equal(unavailable.levels.length, 4);
  const fixedRange = fanCurveView({ ...rule, minimumSpeed: 36, maximumSpeed: 49 }, source, 26, 42);
  assert.equal(fixedRange.levels.length, 1);
  assert.ok(fixedRange.points.every(([, value]) => value === 42));
  const single = fanCurveView({ ...rule, minimumSpeed: 14, maximumSpeed: 14 }, source, 26, 14);
  assert.equal(single.current, 14);
  assert.equal(single.minimum, single.maximum);
});

test('unmapped curves keep percentage requests distinct from native supported fan settings', () => {
  const native = { canSetSpeed: true, speedCapabilities: speedCapabilities({ perms: ['pr', 'pw'], minStep: 25 }) };
  const view = fanCurveView({ ...rule, minimumSpeed: 25, maximumSpeed: 75 }, native, 25.5, 50);
  assert.equal(view.mapped, false);
  assert.equal(view.current, 56.25);
  assert.equal(view.setting, 50);
  assert.equal(view.reported, 50);
  assert.equal(view.reportedOutside, false);
  assert.equal(fanCurveView(rule, undefined, 25, null).setting, null);
  assert.equal(fanCurveView({ ...rule, maximumSpeed: 10 }, source, 25, null), null);
  assert.equal(fanCurveView({ ...rule, speedMode: 'fixed' }, source, 25, null), null);
  assert.equal(fanCurveView({ ...rule, speedMode: 'last' }, source, 25, null), null);
});

test('larger mappings retain their actual transitions with at most ten axis labels', () => {
  const many = { ...source, speedMapping: Array.from({ length: 20 }, (_, i) => ({
    min: i * 5 + 1, max: i * 5 + 5, label: 'Setting ' + (i + 1),
  })) };
  const view = fanCurveView({ ...rule, minimumSpeed: 1, maximumSpeed: 100 }, many, 25, 49);
  assert.equal(view.levels.length, 10);
  assert.equal(view.levels[0].label, 'Setting 1');
  assert.equal(view.levels.at(-1).label, 'Setting 20');
  assert.equal(view.points.length, 40);
  assert.equal(view.reported, 48);
});


test('reported Off is distinct from retained speed and the running-speed curve', () => {
  for (const speed of [null, 50, 100]) {
    const off = fanCurveView(rule, source, 25, speed, false);
    assert.equal(off.reported, 0);
    assert.equal(off.reportedOff, true);
    assert.equal(off.reportedOutside, false);
    assert.ok(off.current >= rule.minimumSpeed);
    assert.ok(off.points.every((point) => point[1] >= rule.minimumSpeed));
  }
  assert.equal(fanCurveView(rule, source, null, null, false).reported, 0, 'Known power is independent of room temperature');
  assert.equal(fanCurveView(rule, source, 25, null, undefined).reported, null, 'Unknown power is never shown as Off');
  assert.equal(fanCurveView(rule, source, 25, 0, true).reportedOff, false, 'On with zero feedback is not a confirmed Off state');
  const percent = fanCurveView({ ...rule, minimumSpeed: 25, maximumSpeed: 75 }, undefined, 25, 50, false);
  assert.equal(percent.reported, 0);
  assert.equal(percent.reportedOff, true);
});

test('temperature-gated curves show zero below the start threshold and preserve both hysteresis states', () => {
  const gated = { ...rule, action: 'temperature', threshold: 24, hysteresis: 1 };
  for (const previousDemand of [false, true]) {
    for (const temperature of [20, 23, 23.5, 24, 24.001, 27, 32]) {
      const plan = fanRulePlan(gated, { temperature, previousDemand });
      const condition = { action: 'temperature', threshold: 24, stopThreshold: 23, demand: plan.demand };
      const view = fanCurveView(gated, source, temperature, 50, plan.demand, condition);
      const expected = plan.demand ? supportedSpeed(source, plan.speed, 14, 60) : 0;
      assert.equal(view.current, expected);
      assert.equal(view.offThrough, plan.demand ? 23 : 24);
      const onCurve = view.points.slice(1).some(([end, speed], i) => {
        const [start, before] = view.points[i];
        return temperature >= start && temperature <= end && before === expected && (start < end || speed === expected);
      });
      assert.ok(onCurve, 'Rule marker must lie on its plotted step at ' + temperature + ' with prior demand ' + previousDemand);
      if (!plan.demand) {
        assert.equal(view.reported, view.current, 'Off ring and rule dot share the zero row');
      }
    }
  }
});

test('temperature start and stop thresholds are independent of speed-rise temperature', () => {
  const condition = { action: 'temperature', threshold: 29, stopThreshold: 28, demand: false };
  const cold = fanCurveView(rule, source, 26, 50, false, condition);
  assert.equal(cold.current, 0);
  assert.equal(cold.offThrough, 29);
  assert.ok(cold.high > 29);
  const hot = fanCurveView(rule, source, 30, 50, true, { ...condition, demand: true });
  assert.equal(hot.current, 57);
  const boundary = fanCurveView(rule, source, 25, 50, true, {
    ...condition, threshold: 25, stopThreshold: fanCurveView(rule, source, 25).points[1][0], demand: true,
  });
  assert.ok(boundary.points.slice(1).every(([x, y], i) => x === boundary.points[i][0] || y === boundary.points[i][1]),
    'Clipping at a mapped boundary retains vertical steps, never diagonal ramps');
});

test('HVAC gates and unavailable demand never infer on/off from reported fan power', () => {
  const off = fanCurveView(rule, source, 25, 50, true, { action: 'heating', demand: false });
  assert.equal(off.current, 0);
  assert.equal(off.reported, 57, 'Another owner or restored state can keep the actual fan running');
  assert.ok(off.points.every(([, speed]) => speed === 0));
  const on = fanCurveView(rule, source, 20, 50, false, { action: 'heating', demand: true });
  assert.equal(on.current, 14, 'Heating may demand minimum speed even in a cold room');
  assert.equal(on.reported, 0, 'Feedback can lag the requested state');
  assert.equal(fanCurveView(rule, source, 25, 50, false, { action: 'heating', demand: null }).current, null);
  assert.equal(fanCurveView(rule, source, null, 50, false, { action: 'heating', demand: false }).current, null);
});

