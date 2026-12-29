// Modified by pponce for Nest Climate Cntrl; derived from Nest Accfactory. See NOTICE.
// Exercise registration, device discovery and cache/shutdown boundaries using the real platform modules.
// Temporary plugin fixtures isolate invalid modules without changing the production registry.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import hap from './helpers/homebridge-hap.js';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { importSource } from './helpers/import-source.js';
import HomeKitDevice from '../src/HomeKitDevice/HomeKitDevice.js';
import { DEVICE_TYPE, DEVICE_CATEGORY_MAP } from '../src/consts.js';

let { default: registerPlatform } = await importSource(new URL('../src/index.js', import.meta.url));
let { loadDeviceModules, getDeviceHKCategory } = await importSource(new URL('../src/devices.js', import.meta.url));
let { default: Platform } = await importSource(new URL('../src/system.js', import.meta.url));
let { default: Connections } = await importSource(new URL('../src/connections.js', import.meta.url));
let log = { debug() {}, info() {}, warn() {}, error() {}, success() {} };

for (let api of [undefined, null, {}, { registerPlatform: true }]) {
  test('entry rejects invalid Homebridge registration API: ' + JSON.stringify(api), () => {
    assert.throws(() => registerPlatform(api), /Invalid Homebridge API object/);
  });
}
test('entry registers the real platform and shared Eve metadata', () => {
  let calls = [];
  registerPlatform({ registerPlatform: (...args) => calls.push(args) });
  assert.deepEqual(calls, [['homebridge-nest-climate-cntrl', 'NestClimateCntrl', Platform]]);
  assert.equal(HomeKitDevice.PLUGIN_NAME, 'homebridge-nest-climate-cntrl');
  assert.equal(typeof HomeKitDevice.EVEHOME, 'function');
});

test('registry loads every supported device family and only device subclasses', async () => {
  let registry = await loadDeviceModules(log, 'plugins');
  let expected = Object.values(DEVICE_TYPE)
    .filter((type) => type !== DEVICE_TYPE.ALARM)
    .sort();
  assert.deepEqual([...registry.keys()].sort(), expected);
  for (let [type, entry] of registry) {
    assert.equal(HomeKitDevice.prototype.isPrototypeOf(entry.class.prototype), true, type);
    assert.equal(typeof entry.processRawData, 'function', type);
    assert.equal(getDeviceHKCategory(type), DEVICE_CATEGORY_MAP[type] ?? 1);
  }
  assert.equal(getDeviceHKCategory('unknown'), hap.Categories.OTHER);
});

test('registry skips invalid and failing modules while keeping deterministic first registration', async (context) => {
  let directory = await mkdtemp(path.join(tmpdir(), 'nest-registry-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  let base = new URL('../src/HomeKitDevice/HomeKitDevice.js', import.meta.url).href;
  let preamble = 'import HomeKitDevice from ' + JSON.stringify(base) + ';\n';
  for (let [name, source] of [
    [
      '01-valid.js',
      preamble +
        'export default class extends HomeKitDevice { static TYPE = "fixture"; static VERSION = "test"; }\n' +
        'export function processRawData() { return "mapped"; }',
    ],
    ['02-duplicate.js', preamble + 'export default class extends HomeKitDevice { static TYPE = "fixture"; static VERSION = "duplicate"; }'],
    ['03-missing.js', preamble + 'export default class extends HomeKitDevice { static TYPE = ""; }'],
    ['04-unrelated.js', 'export default class {}; export const ignored = 1;'],
    ['05-failure.js', 'throw new Error("Fixture import failure");'],
    ['06-not-code.txt', 'This is not a JavaScript module'],
  ]) {
    await writeFile(path.join(directory, name), source);
  }
  let warnings = [];
  let registry = await loadDeviceModules(
    { ...log, warn: (...args) => warnings.push(args) },
    path.relative(fileURLToPath(new URL('../src/', import.meta.url)), directory),
  );
  assert.deepEqual([...registry.keys()], ['fixture']);
  assert.equal(registry.get('fixture').class.VERSION, 'test');
  assert.equal(registry.get('fixture').processRawData(), 'mapped');
  assert.equal(warnings.length, 2);
  assert.equal(warnings[0][1], '03-missing.js');
  assert.equal(warnings[1][1], '05-failure.js');
  await assert.rejects(loadDeviceModules(log, path.join(directory, 'missing')), /ENOENT/);
});

test('platform restores valid cached identity, removes stale cache and shuts down without accounts', async (context) => {
  let callbacks = new Map();
  let removed = [];
  let errors = [];
  let api = { hap, on: (event, handler) => callbacks.set(event, handler), unregisterPlatformAccessories: (...args) => removed.push(args) };
  let platform = new Platform({ ...log, error: (...args) => errors.push(args) }, {}, api);
  context.after(() => callbacks.get('shutdown')());
  let legacyUUID = hap.uuid.generate('homebridge-nest-accfactory_PLATFORM-CACHE');
  let accessory = new hap.Accessory('Cached sensor', legacyUUID);
  platform.configureAccessory(accessory);
  assert.equal(platform.cachedAccessories[0], accessory);
  assert.equal(HomeKitDevice.generateUUID(HomeKitDevice.PLUGIN_NAME, api, 'platform-cache'), legacyUUID);
  assert.equal(
    HomeKitDevice.generateUUID(HomeKitDevice.PLUGIN_NAME, api, 'new-sensor'),
    hap.uuid.generate('homebridge-nest-climate-cntrl_NEW-SENSOR'),
  );
  let stale = { displayName: 'Stale', getService() {} };
  platform.configureAccessory(stale);
  assert.deepEqual(removed, [['homebridge-nest-climate-cntrl', 'NestClimateCntrl', [stale]]]);
  assert.deepEqual(platform.cachedAccessories, [accessory]);
  await callbacks.get('didFinishLaunching')();
  assert.equal(
    errors.some((entry) => entry[0].includes('No active connections')),
    true,
  );
  await callbacks.get('shutdown')();
  assert.deepEqual(platform.cachedAccessories, []);
  await callbacks.get('shutdown')();
});

test('cached alarm-only services signal No Response without adding characteristics or clearing an alarm', async () => {
  const platform = new Platform({ ...log }, {}, { hap });
  const accessory = new hap.Accessory('Cached Protect', hap.uuid.generate('cached-protect'));
  const C = hap.Characteristic;
  const smoke = accessory.addService(hap.Service.SmokeSensor, '', '1');
  const co = accessory.addService(hap.Service.CarbonMonoxideSensor, '', '1');
  const readings = [smoke.getCharacteristic(C.SmokeDetected), co.getCharacteristic(C.CarbonMonoxideDetected)];
  for (const reading of readings) {
    reading.updateValue(1);
  }
  const layout = () => accessory.services.map((service) => service.characteristics.map((entry) => entry.UUID));
  const original = layout();
  platform.configureAccessory(accessory);
  assert.deepEqual(layout(), original);
  assert.equal(platform.cachedAccessories[0], accessory);
  for (const reading of readings) {
    assert.equal(reading.value, 1);
    await assert.rejects(reading.handleGetRequest(), (code) => code === hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    reading.updateValue(0);
    assert.equal(await reading.handleGetRequest(), 0);
  }
});

test('automation runs with web access disabled and restores a separate cached presence accessory', async (context) => {
  context.mock.method(Connections.prototype, 'start', () => {});
  const directory = await mkdtemp(path.join(tmpdir(), 'climate-platform-'));
  const configPath = path.join(directory, 'config.json');
  const callbacks = new Map();
  const removed = [];
  class PlatformAccessory extends hap.Accessory {
    constructor(...args) {
      super(...args);
      this.context = {};
    }
  }
  const api = {
    hap,
    platformAccessory: PlatformAccessory,
    on: (event, callback) => callbacks.set(event, callback),
    user: { storagePath: () => directory, configPath: () => configPath },
    registerPlatformAccessories: () => assert.fail('Cached presence must not be registered twice'),
    unregisterPlatformAccessories: (...args) => removed.push(args),
  };
  const config = {
    platform: 'NestClimateCntrl',
    accounts: [{ name: 'Fixture', type: 'nest', access_token: 'synthetic-test-token' }],
    webDashboard: { enabled: false },
    climateRuleDrafts: {
      occupancy: [
        { id: 'home', name: 'Climate Home', kind: 'presence', enabled: true, sourceIds: ['nest:home'], logic: 'any', awayDelayMinutes: 1 },
      ],
    },
  };
  await writeFile(configPath, JSON.stringify({ platforms: [config] }));
  const platform = new Platform(log, config, api);
  const accessory = new PlatformAccessory('Climate Home', hap.uuid.generate('homebridge-nest-climate-cntrl:presence:main:home'));
  accessory.context = { climatePresence: true, ruleId: 'home' };
  platform.configureAccessory(accessory);
  assert.equal(platform.cachedAccessories.length, 0);
  context.after(async () => {
    await callbacks.get('shutdown')();
    await rm(directory, { recursive: true, force: true });
  });
  await callbacks.get('didFinishLaunching')();
  assert.equal(platform.webDashboard.status().enabled, false);
  assert.equal(platform.dashboard.snapshot().automation.available, true);
  assert.equal(platform.automation.snapshot().rules[0].phase, 'degraded');
  assert.equal(accessory.getService(hap.Service.OccupancySensor).getCharacteristic(hap.Characteristic.StatusFault).value, 1);
  config.climateRuleDrafts.occupancy[0].enabled = false;
  await writeFile(configPath, JSON.stringify({ platforms: [config] }));
  await platform.automation.tick();
  assert.equal(removed[0][2][0], accessory);
});

