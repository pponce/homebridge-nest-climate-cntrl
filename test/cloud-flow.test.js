// Modified by pponce for Nest Climate Cntrl; derived from Nest Accfactory. See NOTICE.
// Follow Google Observe -> cache -> mapper -> accessory -> HAP, and HomeKit SET -> cloud -> commit.
// Only account authorisation and remote gRPC are replaced; platform and device code stay file-backed.
import assert from 'node:assert/strict';
import hap from './helpers/homebridge-hap.js';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { importSource } from './helpers/import-source.js';
import HomeKitDevice from '../src/HomeKitDevice/HomeKitDevice.js';
import { ClimateDashboard } from '../src/climate-dashboard.js';
import GrpcTransport from '../src/grpctransport.js';
import { fixtures } from './helpers/discovery-fixtures.js';
import { DATA_SOURCE } from '../src/consts.js';

let { default: Platform } = await importSource(new URL('../src/system.js', import.meta.url));
let { default: Connections } = await importSource(new URL('../src/connections.js', import.meta.url));
let { default: Thermostat } = await importSource(new URL('../src/plugins/thermostat.js', import.meta.url));
HomeKitDevice.PLUGIN_NAME = 'cloud-flow-test';
HomeKitDevice.PLATFORM_NAME = 'CloudFlow';
let nextSerial = 0;
let success = () => ({ status: 0, data: [{ traitOperations: [{ progress: 'COMPLETE', status: { code: 0 } }] }] });
function trait(resourceId, traitLabel, values, state = 'ACCEPTED') {
  return { traitId: { resourceId, traitLabel }, stateTypes: [state], patch: { values: structuredClone(values) } };
}
async function setup(context, options = {}) {
  let callbacks = new Map();
  let registered = [];
  let removed = [];
  let commands = [];
  let consume;
  let auth;
  let device;
  let pending = Promise.withResolvers();
  let connection = {
    name: 'Test',
    referer: 'home.invalid',
    restAPIHost: 'rest.invalid',
    transport_url: 'https://transport.invalid',
    token: 'fixture-token',
    userID: 'fixture-user',
    type: 'Google',
    authorised: true,
    grpcTransport: {
      observe: (...args) => {
        consume = args.at(-1);
        return pending.promise;
      },
      command: async (...args) => {
        commands.push(args);
        return success();
      },
    },
  };
  let connections = new Map([['account', connection]]);
  connections.start = () => {};
  connections.shutdown = () => {
    connection.authorised = false;
    pending.resolve({ status: 0 });
  };
  context.mock.method(Connections, 'fromConfig', (config, supplied) => {
    auth = supplied.onAuthorised;
    return connections;
  });
  let original = Thermostat.prototype.onUpdate;
  context.mock.method(Thermostat.prototype, 'onUpdate', function (data) {
    device = this;
    return original.call(this, data);
  });
  let api = {
    version: 2.7,
    hap,
    platformAccessory: hap.Accessory,
    on: (event, callback) => {
      let handlers = callbacks.get(event) ?? [];
      handlers.push(callback);
      callbacks.set(event, handlers);
    },
    registerPlatformAccessories: (plugin, platform, accessories) => registered.push(...accessories),
    unregisterPlatformAccessories: (plugin, platform, accessories) => removed.push(...accessories),
    updatePlatformAccessories() {},
  };
  let diagnostics = [];
  let log = Object.fromEntries(['debug', 'info', 'warn', 'error', 'success'].map((level) => [level, (...args) => diagnostics.push(args)]));
  let platform = new Platform(log, { options: { useNestAPI: false, eveHistory: false }, ...options }, api);
  context.after(async () => {
    if (device !== undefined) {
      await device.remove();
    }
    for (let callback of callbacks.get('shutdown') ?? []) {
      await callback();
    }
  });
  for (let callback of callbacks.get('didFinishLaunching')) {
    await callback();
  }
  await auth('account', connection);
  assert.equal(typeof consume, 'function', JSON.stringify(diagnostics));
  let serialNumber = 'FLOW-' + nextSerial++;
  let values = {
    device_identity: { serialNumber, softwareVersion: '1.0.0' },
    device_info: { typeName: 'nest.resource.NestLearningThermostat3Resource', pairerId: { resourceId: 'STRUCTURE_HOME' } },
    configuration_done: { deviceReady: true },
    label: { label: 'Kitchen' },
    display_settings: { temperatureScale: 'TEMPERATURE_SCALE_C' },
    liveness: { status: 'LIVENESS_DEVICE_STATUS_ONLINE' },
    hvac_equipment_capabilities: { hasStage1Heat: true, hasStage1Cool: true },
    current_temperature: { temperatureValue: { temperature: { value: 21 } } },
    target_temperature_settings: {
      enabled: { value: true },
      targetTemperature: { setpointType: 'SET_POINT_TYPE_HEAT', heatingTarget: { value: 20 }, coolingTarget: { value: 24 } },
    },
    eco_mode_state: { ecoMode: 'ECO_MODE_INACTIVE' },
    battery_voltage: { batteryValue: { batteryVoltage: { value: 3.9 } } },
    current_humidity: { humidityValue: { humidity: { value: 45 } } },
  };
  await consume({ traitStates: [trait('STRUCTURE_HOME', 'structure_info', { name: 'Home' })] });
  return {
    platform,
    values,
    connection,
    registered,
    removed,
    commands,
    send: (traits) => consume({ traitStates: traits }),
    consume,
    get device() {
      return device;
    },
  };
}

test('split Observe traits create one thermostat, publish remote Off, then remove the same accessory', async (context) => {
  let flow = await setup(context);
  for (let [label, values] of Object.entries(flow.values)) {
    await flow.send([trait('DEVICE_THERMOSTAT', label, values)]);
  }
  assert.equal(flow.registered.length, 1);
  assert.equal(flow.device.deviceData.serialNumber, flow.values.device_identity.serialNumber);
  let accessory = flow.device.accessory;
  let target = flow.device.thermostatService.getCharacteristic(hap.Characteristic.TargetHeatingCoolingState);
  assert.equal(target.value, hap.Characteristic.TargetHeatingCoolingState.HEAT);
  await flow.send([
    trait('DEVICE_THERMOSTAT', 'target_temperature_settings', {
      ...flow.values.target_temperature_settings,
      enabled: { value: false },
    }),
  ]);
  assert.equal(target.value, hap.Characteristic.TargetHeatingCoolingState.OFF);
  assert.equal(flow.device.deviceData.can_heat, true);
  assert.equal(flow.device.deviceData.can_cool, true);
  assert.equal(flow.device.accessory, accessory);
  assert.deepEqual(flow.commands, []);
  await flow.consume({ resourceMetas: [{ resourceId: 'DEVICE_THERMOSTAT', status: 'REMOVED' }] });
  assert.deepEqual(flow.removed, [accessory]);
});

test('accepted Observe state wins over confirmed state regardless of arrival order', async (context) => {
  let flow = await setup(context);
  await flow.send(Object.entries(flow.values).map(([label, values]) => trait('DEVICE_THERMOSTAT', label, values)));
  for (let reverse of [true, false]) {
    let states = [
      trait('DEVICE_THERMOSTAT', 'current_temperature', { temperatureValue: { temperature: { value: 19 } } }, 'CONFIRMED'),
      trait('DEVICE_THERMOSTAT', 'current_temperature', { temperatureValue: { temperature: { value: 23 } } }),
    ];
    await flow.send(reverse === true ? states.reverse() : states);
    assert.equal(flow.device.deviceData.current_temperature, 23);
    assert.equal(flow.device.thermostatService.getCharacteristic(hap.Characteristic.CurrentTemperature).value, 23);
  }
  assert.equal(flow.registered.length, 1);
});

test('HomeKit SET completes the real command route and rejects failed cloud writes without committing data', async (context) => {
  let flow = await setup(context);
  await flow.send(Object.entries(flow.values).map(([label, values]) => trait('DEVICE_THERMOSTAT', label, values)));
  await flow.device.set({ uuid: 'DEVICE_THERMOSTAT', temperature_scale: 'F' });
  assert.equal(flow.device.deviceData.temperature_scale, 'F');
  assert.equal(flow.commands.length, 1);
  assert.equal(flow.commands[0][2], 'BatchUpdateState');
  assert.equal(flow.commands[0][3].batchUpdateStateRequest[0].traitRequest.resourceId, 'DEVICE_THERMOSTAT');
  flow.connection.grpcTransport.command = async () => ({ status: 14 });
  await assert.rejects(flow.device.set({ uuid: 'DEVICE_THERMOSTAT', temperature_scale: 'C' }), AggregateError);
  assert.equal(flow.device.deviceData.temperature_scale, 'F');
  flow.connection.grpcTransport.command = async () => success();
  await flow.device.set({ uuid: 'DEVICE_THERMOSTAT', temperature_scale: 'C' });
  assert.equal(flow.device.deviceData.temperature_scale, 'C');
  await setImmediate();
  assert.equal(flow.registered.length, 1);
});

test('a rejected Off command never broadcasts Off, even briefly, through the real HomeKit write route', async (context) => {
  const flow = await setup(context);
  await flow.send(Object.entries(flow.values).map(([label, values]) => trait('DEVICE_THERMOSTAT', label, values)));
  const C = hap.Characteristic;
  const mode = flow.device.thermostatService.getCharacteristic(C.TargetHeatingCoolingState);
  const target = flow.device.thermostatService.getCharacteristic(C.TargetTemperature);
  const events = [];
  mode.on('change', (event) => events.push(event.newValue));
  target.on('change', (event) => events.push(event.newValue));
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  flow.connection.grpcTransport.command = async () => {
    started.resolve();
    return pending.promise;
  };
  const rejected = assert.rejects(mode.handleSetRequest(C.TargetHeatingCoolingState.OFF));
  await started.promise;
  assert.equal(mode.value, C.TargetHeatingCoolingState.HEAT);
  assert.deepEqual(events, []);
  pending.resolve({ status: 14 });
  await rejected;
  assert.equal(mode.value, C.TargetHeatingCoolingState.HEAT);
  assert.equal(flow.device.deviceData.hvac_mode, 'heat');
  assert.deepEqual(events, []);
  flow.connection.grpcTransport.command = async () => success();
  await mode.handleSetRequest(C.TargetHeatingCoolingState.OFF);
  assert.equal(mode.value, C.TargetHeatingCoolingState.OFF);
  assert.equal(flow.device.deviceData.hvac_mode, 'off');
});

function loginFixture(context) {
  const errors = [];
  const callbacks = [];
  const accounts = [];
  const observers = [];
  const pending = Promise.withResolvers();
  const api = {
    version: 2.7,
    hap,
    on: (event, handler) => callbacks.push({ event, handler }),
    registerPlatformAccessories: () => assert.fail('Expected the cached accessory to be reused'),
  };
  const run = async (name) => {
    for (const { event, handler } of callbacks) {
      if (event === name) {
        await handler();
      }
    }
  };
  context.after(async () => {
    await run('shutdown');
    pending.resolve({ status: 0 });
  });
  context.mock.method(Connections.prototype, 'start', function (id) {
    accounts.push(() => this.connect(id));
  });
  context.mock.method(GrpcTransport.prototype, 'observe', (...args) => {
    observers.push(args.at(-1));
    return pending.promise;
  });
  const login = { rejected: true };
  context.mock.method(globalThis, 'fetch', async (url) => {
    if (login.unavailable) {
      return Response.json({ error: 'temporarily_unavailable' });
    }
    if (login.rejected) {
      return Response.json({ error: 'invalid_grant', detail: 'private-fixture' }, { status: 400 });
    }
    if (String(url).endsWith('/session')) {
      return Response.json({ access_token: 'session', userid: 'user', urls: { transport_url: 'https://transport.invalid' } });
    }
    return Response.json(String(url).endsWith('/issue_jwt') ? { jwt: 'jwt' } : { access_token: 'oauth' });
  });
  const names = ['FIRST', 'SECOND'];
  const platform = new Platform({ error: (...args) => errors.push(args) }, {
    accounts: names.map((name) => ({ name, type: 'google', authMethod: 'refreshToken', refreshToken: 'private-fixture' })),
    options: { useNestAPI: false, eveHistory: false },
  }, api);
  return { api, platform, run, accounts, observers, names, errors, login };
}

test('cached Nest controls reject reads and writes until each device reports after a refused login', async (context) => {
  const { api, platform, run, accounts, observers, login } = loginFixture(context);
  const C = hap.Characteristic;
  const commands = context.mock.method(GrpcTransport.prototype, 'command', async () => success());
  const house = fixtures.find((item) => item.name === 'homeaway').value;
  const { processRawData } = await importSource(new URL('../src/plugins/homeaway.js', import.meta.url));
  const [homeSerial] = Object.keys(processRawData({}, { STRUCTURE_HOME: { source: DATA_SOURCE.GOOGLE, value: house } }, {}));
  const cached = (serial) => new hap.Accessory(serial, HomeKitDevice.generateUUID(HomeKitDevice.PLUGIN_NAME, api, serial));
  const thermostat = cached('TEST');
  const link = cached('HEATLINK');
  const home = cached(homeSerial);
  const room = thermostat.addService(hap.Service.Thermostat, '', 1);
  const water = link.addService(hap.Service.Thermostat, '', 1);
  const boost = link.addService(hap.Service.Switch, '', 1).getCharacteristic(C.On);
  const occupancy = home.addService(hap.Service.OccupancySensor, '', 1).getCharacteristic(C.OccupancyDetected);
  const current = room.getCharacteristic(C.CurrentTemperature);
  const target = room.getCharacteristic(C.TargetTemperature);
  const hot = water.getCharacteristic(C.TargetTemperature);
  current.updateValue(21);
  target.updateValue(20);
  boost.updateValue(false);
  occupancy.updateValue(C.OccupancyDetected.OCCUPANCY_DETECTED);
  for (const accessory of [thermostat, link, home]) {
    platform.configureAccessory(accessory);
  }
  const unavailable = (status) => status === hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE;
  const blocked = async () => {
    for (const field of [current, target, hot, boost, occupancy]) {
      await assert.rejects(field.handleGetRequest(), unavailable);
    }
    for (const [field, value] of [[target, 23], [hot, 30], [boost, true]]) {
      const before = field.value;
      await assert.rejects(field.handleSetRequest(value), unavailable);
      assert.equal(field.value, before);
      await assert.rejects(field.handleGetRequest(), unavailable);
    }
    assert.equal(commands.mock.callCount(), 0);
  };
  await run('didFinishLaunching');
  await accounts[0]();
  await blocked();
  login.rejected = false;
  await accounts[0]();
  const send = (id, values) => observers[0]({ traitStates: Object.entries(values).map(([key, value]) => trait(id, key, value)) });
  await send('STRUCTURE_HOME', { structure_info: house.structure_info });
  await blocked();
  await send('STRUCTURE_HOME', { structure_mode: house.structure_mode });
  assert.equal(await occupancy.handleGetRequest(), C.OccupancyDetected.OCCUPANCY_DETECTED);
  await assert.rejects(current.handleGetRequest(), unavailable);
  await assert.rejects(boost.handleSetRequest(true), unavailable);
  await send('DEVICE_TEST', {
    ...fixtures.find((item) => item.name === 'heatlink').value,
    hot_water_trait: { temperature: { value: 50 } },
    target_temperature_settings: {
      enabled: { value: true },
      targetTemperature: { setpointType: 'SET_POINT_TYPE_HEAT', heatingTarget: { value: 20 } },
    },
  });
  assert.equal(await current.handleGetRequest(), 21);
  assert.equal(await target.handleGetRequest(), 20);
  assert.equal(await hot.handleGetRequest(), 55);
  assert.equal(await boost.handleGetRequest(), false);
  assert.equal(commands.mock.callCount(), 0);
  await room.getCharacteristic(C.TemperatureDisplayUnits).handleSetRequest(C.TemperatureDisplayUnits.FAHRENHEIT);
  await boost.handleSetRequest(true);
  assert.equal(commands.mock.callCount(), 2);
});

async function protectFixture(context) {
  const C = hap.Characteristic;
  const flow = loginFixture(context);
  const { api, platform, run, names } = flow;
  const cached = names.map((serial) => {
    const accessory = new hap.Accessory(serial, HomeKitDevice.generateUUID(HomeKitDevice.PLUGIN_NAME, api, serial));
    const smoke = accessory.addService(hap.Service.SmokeSensor, '', 1);
    const co = accessory.addService(hap.Service.CarbonMonoxideSensor, '', 1);
    for (const service of [smoke, co]) {
      service.updateCharacteristic(C.StatusActive, true);
      service.updateCharacteristic(C.StatusFault, C.StatusFault.NO_FAULT);
    }
    smoke.updateCharacteristic(C.SmokeDetected, C.SmokeDetected.SMOKE_DETECTED);
    co.updateCharacteristic(C.CarbonMonoxideDetected, C.CarbonMonoxideDetected.CO_LEVELS_NORMAL);
    platform.configureAccessory(accessory);
    return { smoke, co };
  });
  const check = ({ smoke, co }, active) => {
    for (const service of [smoke, co]) {
      assert.equal(service.getCharacteristic(C.StatusActive).value, active);
      assert.equal(service.getCharacteristic(C.StatusFault).value, active ? C.StatusFault.NO_FAULT : C.StatusFault.GENERAL_FAULT);
    }
    assert.equal(smoke.getCharacteristic(C.SmokeDetected).value, C.SmokeDetected.SMOKE_DETECTED);
    assert.equal(co.getCharacteristic(C.CarbonMonoxideDetected).value, C.CarbonMonoxideDetected.CO_LEVELS_NORMAL);
  };
  await run('didFinishLaunching');
  const readings = fixtures.find((item) => item.name === 'protect').value;
  const report = (serial) => ({ traitStates: [
    trait('STRUCTURE_HOME', 'structure_info', { name: 'Home' }),
    ...Object.entries({
      ...readings, device_identity: { ...readings.device_identity, serialNumber: serial },
      safety_alarm_smoke: { alarmState: 'ALARM_STATE_ALARM' },
    }).map(([label, value]) => trait('DEVICE_' + serial, label, value)),
  ] });
  return { ...flow, cached, check, readings, report };
}

test('a failed renewal faults only silent Protect devices after five minutes and preserves smoke alarms', async (context) => {
  const { accounts, observers, login, cached, check, readings, report } = await protectFixture(context);
  login.rejected = false;
  await accounts[0]();
  await observers[0](report('FIRST'));
  await observers[0](report('SECOND'));
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const advance = async (ms) => {
    context.mock.timers.tick(ms);
    await setImmediate();
  };
  await advance(600000);
  check(cached[0], true);
  login.unavailable = true;
  await accounts[0]();
  await advance(240000);
  // Retrying the login, another Protect and unrelated traits cannot refresh FIRST.
  await accounts[0]();
  await observers[0]({ traitStates: [
    trait('DEVICE_FIRST', 'label', { label: 'Landing' }),
    trait('DEVICE_SECOND', 'liveness', readings.liveness),
  ] });
  await advance(59999);
  check(cached[0], true);
  await advance(1);
  check(cached[0], false);
  check(cached[1], true);
  login.unavailable = false;
  await accounts[0]();
  check(cached[0], false);
  await observers[1]({ traitStates: [trait('DEVICE_FIRST', 'liveness', readings.liveness)] });
  check(cached[0], false);
  await observers[1](report('FIRST'));
  await observers[1](report('SECOND'));
  await advance(600000);
  check(cached[0], true);
  check(cached[1], true);
});

test('rejected Google login faults only the affected Protect until fresh smoke, CO and liveness arrive', async (context) => {
  const { platform, accounts, observers, names, errors, login, cached, check, readings, report } = await protectFixture(context);
  await accounts[0]();
  check(cached[0], false);
  assert.equal(platform.dashboard, undefined);
  login.rejected = false;
  for (const [index, serial] of names.entries()) {
    await accounts[index]();
    await observers[index](report(serial));
    check(cached[index], true);
  }
  login.rejected = true;
  await accounts[0]();
  await setImmediate();
  check(cached[0], false);
  check(cached[1], true);
  assert.equal(errors.filter((entry) => entry.includes('invalid_grant') && entry.includes('FIRST')).length, 2);
  assert.doesNotMatch(JSON.stringify(errors), /private-fixture/);
  login.rejected = false;
  await accounts[0]();
  await observers[0](report('FIRST'));
  check(cached[0], false);
  const send = (label, value) => observers[2]({ traitStates: [trait('DEVICE_FIRST', label, value)] });
  await send('label', { label: 'Hall' });
  await send('safety_alarm_smoke', {});
  await send('liveness', readings.liveness);
  await send('safety_alarm_co', readings.safety_alarm_co);
  check(cached[0], false);
  await send('safety_alarm_smoke', { alarmState: 'ALARM_STATE_ALARM' });
  check(cached[0], true);
});

test('retained Nest REST ingestion creates Protect and ignores retired thermostat/sensor buckets', { timeout: 2000 }, async (context) => {
  let { default: Protect } = await importSource(new URL('../src/plugins/protect.js', import.meta.url));
  let protect;
  let ready = Promise.withResolvers();
  let original = Protect.prototype.onUpdate;
  context.mock.method(Protect.prototype, 'onUpdate', function (data) {
    protect = this;
    let result = original.call(this, data);
    ready.resolve();
    return result;
  });
  let requests = [];
  let buckets = [
    ['where.home', { wheres: [{ where_id: 'ROOM', name: 'Kitchen' }] }],
    ['safety.home', { manual_self_test_in_progress: false }],
    ['widget_track.AABB', { online: true }],
    [
      'topaz.REST',
      {
        serial_number: 'REST_PROTECT',
        structure_id: 'home',
        where_id: 'ROOM',
        software_version: '1.0.0',
        description: 'Protect',
        thread_mac_address: 'aabb',
        smoke_status: 0,
        co_status: 0,
        replace_by_date_utc_secs: 2000000000,
        component_smoke_test_passed: true,
        component_co_test_passed: true,
      },
    ],
    ['device.RETIRED', { serial_number: 'RETIRED', hvac_mode: 'heat' }],
    ['kryptonite.RETIRED', { serial_number: 'RETIRED_SENSOR' }],
  ];
  context.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(String(url));
    return new Response(JSON.stringify({ updated_buckets: buckets.map(([object_key, value]) => ({ object_key, value })) }));
  });
  // The test account supplies only fixture credentials and never opens a real remote connection.
  let flow = await setup(context, { options: { useNestAPI: true, eveHistory: false } });
  context.after(() => protect?.remove());
  await ready.promise;
  assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0]).hostname, 'rest.invalid');
  assert.equal(flow.registered.length, 1);
  assert.equal(protect.deviceData.serialNumber, 'REST_PROTECT');
  assert.equal(protect.smokeService.getCharacteristic(hap.Characteristic.SmokeDetected).value, 0);
  assert.equal(protect.smokeService.getCharacteristic(hap.Characteristic.StatusActive).value, true);
});



test('real Observe delivery carries climate readiness and invalid temperature state to the dashboard', async (context) => {
  const flow = await setup(context);
  const dashboard = new ClimateDashboard('/unused-cloud-flow', {
    accounts: () => [{ id: 'account', authorised: true, observing: flow.connection.climateObserving }],
  });
  flow.platform.dashboard = dashboard;
  await flow.send(Object.entries(flow.values).map(([label, values]) => trait('DEVICE_THERMOSTAT', label, values)));
  const serial = flow.values.device_identity.serialNumber;
  assert.equal(dashboard.devices.get(serial).needsUpdate, false);
  assert.deepEqual(dashboard.devices.get(serial).feedback.target.stateTypes, ['ACCEPTED']);
  await flow.send([trait('DEVICE_THERMOSTAT', 'current_temperature', {})]);
  assert.equal(dashboard.devices.get(serial).data.physical_temperature, undefined);
  await flow.send([trait('DEVICE_THERMOSTAT', 'current_temperature', {
    temperatureValue: { temperature: { value: 22 } },
  })]);
  assert.equal(dashboard.devices.get(serial).data.physical_temperature, 22);
  // The harness has no dashboard server; detach it before platform shutdown.
  flow.platform.dashboard = undefined;
});
