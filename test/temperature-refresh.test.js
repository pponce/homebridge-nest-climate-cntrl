import test from 'node:test';
import assert from 'node:assert/strict';
import { ClimateDashboard } from '../src/climate-dashboard.js';
import { sensorSources, previewGroup } from '../homebridge-ui/public/sensor-preview.js';

const minute = 60000;
const start = Date.parse('2026-12-23T18:00:00Z');

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const calls = [];
  const accounts = ['A', 'B'].map((id) => ({ id, authorised: true, observing: true }));
  const dashboard = new ClimateDashboard('/unused-refresh', {
    accounts: () => accounts,
    refresh: (id) => {
      calls.push(id);
      return true;
    },
    command: () => assert.fail('Observation must never send a thermostat command'),
  });
  const report = (id, account = 'A', type = 'Thermostat') => {
    dashboard.update(id, type, {
      nest_google_device_uuid: id, online: true, current_temperature: 21, physical_temperature: 21,
      hvac_mode: 'heat', eco_mode: false, active_rcs_sensor: '',
    }, account, { ready: true, generation: 1, invalidFields: [], temperatureReceivedAt: Date.now() });
  };
  const status = (serial) => dashboard.snapshot().devices.find((device) => device.serial === serial)?.temperatureRefresh;
  const manual = (serial) => dashboard.control({ serial, action: 'refreshTemperature' });
  return { calls, accounts, dashboard, report, status, manual, advance: (ms) => t.mock.timers.tick(ms) };
}

test('temperature expiration uses receipt time and coalesces thermostat refreshes per account', async (t) => {
  const f = fixture(t);
  f.report('T');
  f.report('U');
  f.report('V', 'B');
  f.advance(15 * minute - 1);
  f.dashboard.checkTemperatures();
  assert.equal((await f.manual('T')).accepted, false);
  assert.deepEqual(f.calls, []);
  f.dashboard.update('T', 'Thermostat', { current_humidity: 50 }, 'A');
  f.advance(1);
  assert.equal(f.status('T').canRefresh, true);
  assert.deepEqual(f.calls, [], 'Reading status has no side effects');
  f.dashboard.checkTemperatures();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls.includes('V'), true);
  assert.equal(f.status('T').pending, true);
  assert.equal(f.status('U').pending, true);
  assert.equal(f.dashboard.refreshFeedback('U'), false);
  assert.equal((await f.manual('T')).accepted, false);
  assert.equal(f.calls.length, 2);
  f.report('T');
  assert.equal(f.status('T'), undefined, 'A new report may have exactly the same temperature');
  assert.equal(f.status('U').pending, true, 'Each device needs its own report');
  f.report('U');
  f.report('V', 'B');
  f.dashboard.checkTemperatures();
  f.advance(15 * minute);
  f.dashboard.checkTemperatures();
  assert.equal(f.status('T').retryAt, Date.now() + minute, 'Success resets the backoff');
  assert.equal(f.calls.length, 4);
});

test('unconfirmed or failed refreshes back off even if the replacement stream stays silent', async (t) => {
  const f = fixture(t);
  f.report('T');
  f.advance(15 * minute);
  assert.equal((await f.manual('T')).accepted, true);
  f.accounts[0].observing = false;
  f.dashboard.invalidate('A');
  f.dashboard.refresh = (id) => {
    f.calls.push(id);
    throw new Error('SENSITIVE');
  };
  for (const delay of [1, 2, 4, 5, 5]) {
    const count = f.calls.length;
    assert.equal(f.status('T').retryAt, Date.now() + delay * minute);
    f.advance(delay * minute - 1);
    f.dashboard.checkTemperatures();
    assert.equal(f.status('T').pending, false);
    assert.equal(f.calls.length, count);
    f.advance(1);
    f.dashboard.checkTemperatures();
    assert.equal(f.calls.length, count + 1);
  }
  assert.equal(JSON.stringify(f.dashboard.snapshot()).includes('SENSITIVE'), false);
  assert.equal(f.dashboard.devices.get('T').feedback.temperatureReceivedAt, start);
  f.accounts[0].authorised = false;
  f.advance(6 * minute);
  f.dashboard.checkTemperatures();
  assert.equal((await f.manual('T')).accepted, false);
  assert.equal(f.calls.length, 6);
});

test('manual refresh shares the account cooldown and cannot refresh offline or unrelated devices', async (t) => {
  const f = fixture(t);
  f.report('T');
  f.report('U');
  f.report('S', 'A', 'TemperatureSensor');
  f.advance(16 * minute);
  assert.equal(f.dashboard.refreshFeedback('T'), true);
  f.dashboard.checkTemperatures();
  assert.equal((await f.manual('U')).accepted, false);
  f.advance(30000);
  assert.equal((await f.manual('U')).accepted, true);
  assert.equal((await f.manual('T')).accepted, false);
  f.advance(30000);
  f.dashboard.devices.get('T').data.online = false;
  assert.equal((await f.manual('T')).accepted, false);
  assert.equal((await f.manual('S')).accepted, false);
  assert.equal((await f.manual('missing')).accepted, false);
  assert.deepEqual(f.calls, ['T', 'U']);
  assert.equal(f.dashboard.lastCommand, null);
  f.dashboard.refresh = () => false;
  const failed = await f.manual('U');
  assert.equal(failed.accepted, false);
  assert.match(failed.message, /retry automatically/);
  assert.equal(f.status('U').pending, false);
  assert.equal(f.status('U').retryAt, Date.now() + 2 * minute);
});

test('a selected remote sensor refreshes its own account and is unavailable to previews until it reports', (t) => {
  const f = fixture(t);
  f.report('S', 'B', 'TemperatureSensor');
  f.advance(16 * minute);
  f.report('T');
  f.dashboard.checkTemperatures();
  assert.deepEqual(f.calls, [], 'Unused room sensors do not cause reconnections');
  f.dashboard.automation = { rules: [{ enabled: true, sourceIds: ['nest:S'] }], snapshot: () => ({ rules: [] }) };
  f.dashboard.checkTemperatures();
  assert.deepEqual(f.calls, ['S']);
  const preview = () => previewGroup({ sources: sensorSources(f.dashboard.snapshot(), {}), selected: ['nest:S'],
    desired: 22, thermostat: f.dashboard.devices.get('T') });
  assert.equal(preview().state, 'unavailable');
  f.report('S', 'B', 'TemperatureSensor');
  assert.equal(preview().state, 'preview');
  f.advance(14 * minute);
  f.report('S', 'B', 'TemperatureSensor');
  f.advance(minute);
  assert.equal(preview().state, 'paused', 'The thermostat is required even for an external-only average');
});
