// Modified by pponce for Nest Climate Cntrl; derived from Nest Accfactory. See NOTICE.
// Test account lifecycle through public APIs with isolated HTTP responses and mocked timers.
import assert from 'node:assert/strict';
import { importSource } from './helpers/import-source.js';
import { observedTraits } from '../src/google-feedback.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { URL } from 'node:url';
import test from 'node:test';

let networkModule =
  'data:text/javascript,' +
  encodeURIComponent(
    'export const network = { request() { throw new Error("Unexpected HTTP request"); } }; ' +
      'export function fetchWrapper(...args) { return network.request(...args); }',
  );
let { network } = await import(networkModule);
// Capture the transport contract without opening a network session.
let grpcModule =
  'data:text/javascript,' +
  encodeURIComponent(
    'export default class Transport {' +
      ' constructor(options) { this.options = options; this.observations = []; }' +
      ' observe(...args) { this.receive = args[4]; const done = Promise.withResolvers();' +
      ' this.observations.push(done); return done.promise; }' +
      ' release() { this.released = true; for (const done of this.observations) done.resolve({status: 0}); }' +
    '}',
  );
// Forward named timer imports to the per-test Node timer mocks.
let timerModule =
  'data:text/javascript,' +
  encodeURIComponent(
    'import timers from "node:timers"; ' +
      'export function setTimeout(...args) { return timers.setTimeout(...args); } ' +
      'export function clearTimeout(...args) { return timers.clearTimeout(...args); }',
  );
let location = new URL('../src/connections.js', import.meta.url);
let source = await readFile(location, 'utf8');
source = source.replace(/from '([^']+)'/g, (match, specifier) => {
  let target =
    specifier === './fetchWrapper.js'
      ? networkModule
      : specifier === './grpctransport.js'
        ? grpcModule
        : specifier === 'node:timers'
          ? timerModule
          : specifier.startsWith('.') === true
            ? new URL(specifier, location).href
            : specifier;
  return 'from ' + JSON.stringify(target);
});
let { default: Connections } = await importSource(location, source);
let account = { name: 'Test', type: 'nest', access_token: 'access-token' };
let session = { access_token: 'session-token', userid: 'user', urls: { transport_url: 'https://transport.example' } };
let response = (value) => ({ json: async () => value });

const platformSource = await readFile(new URL('../src/system.js', import.meta.url), 'utf8');
const authMethod = platformSource.slice(
  platformSource.indexOf('  #createConnections() {'), platformSource.indexOf('  async #subscribeNestAPI('),
);
const observeMethod = platformSource.slice(
  platformSource.indexOf('  async #observeGoogleAPI(uuid) {'), platformSource.indexOf('  async #processData('),
);
// Run the real auth manager and platform ingestion lifecycle together; only network I/O is replaced.
const createRefreshHost = new Function('Connections', 'config', 'path', 'setTimeout', 'clearTimeout', 'observedTraits',
  'const __dirname = "."; const getProtoTypes = () => [{fullName: ".nest.trait.Fixture"}];' +
  'const DATA_SOURCE = {GOOGLE: "google"}; const GrpcTransport = {STATUS: {UNAUTHENTICATED: 16}};' +
  platformSource.match(/^const API_STREAM_.*$/gm).join('\n') + '\n' +
  'return new class {' +
    '#connections; #deviceModules; #rawData = {}; #trackedDevices = new Map(); config = config; nestStarts = 0; readings = [];' +
    'init() { this.#connections = this.#createConnections(); return this.#connections; }' +
    'async #subscribeNestAPI() { this.nestStarts++; }' +
    'async #processData() { this.readings.push(this.#rawData.DEVICE_TEST.value.target_temperature_settings.target); }' +
    authMethod + observeMethod +
  '}',
);

for (const closedBeforeRefresh of [false, true]) {
  test('token refresh restores target feedback; previous stream closed=' + closedBeforeRefresh, async (context) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const config = { accounts: [account], options: { useGoogleAPI: true } };
    const host = createRefreshHost(Connections, config, path, setTimeout, clearTimeout, observedTraits);
    const manager = host.init();
    context.after(() => manager.shutdown());
    const [uuid, connection] = manager.entries().next().value;
    context.mock.method(network, 'request', async () => response(session));
    const reading = (target) => ({ traitStates: [{ traitId: {resourceId: 'DEVICE_TEST', traitLabel: 'target_temperature_settings'},
      stateTypes: ['CONFIRMED'], patch: {values: {target}} }] });
    await manager.connect(uuid);
    const old = connection.grpcTransport;
    assert.equal(old.observations.length, 1);
    await old.receive(reading(19.5));
    assert.equal(connection.climateObserving, true);
    const generation = connection.observeGeneration;
    if (closedBeforeRefresh) {
      old.observations[0].resolve({status: 0});
      await setImmediate();
      assert.equal(connection.climateObserving, false);
    }
    await manager.connect(uuid);
    const replacement = connection.grpcTransport;
    assert.notEqual(replacement, old);
    assert.equal(old.released, true);
    assert.equal(replacement.observations.length, 1, 'New credentials must have a new Observe stream');
    assert.equal(connection.climateObserving, false, 'Cached state is unavailable until the replacement observes a response');
    assert.equal(connection.observeGeneration, generation + 1);
    await replacement.receive(reading(22.2222222222));
    assert.equal(connection.climateObserving, true);
    await old.receive(reading(19.5));
    await setImmediate();
    assert.equal(connection.climateObserving, true, 'Retired stream completion cannot invalidate the replacement');
    assert.deepEqual(host.readings, [19.5, 22.2222222222]);
    context.mock.timers.tick(1000);
    await setImmediate();
    assert.equal(replacement.observations.length, 1, 'The retired reconnect timer must not create a duplicate stream');
    assert.equal(host.nestStarts, 1, 'The independent Nest REST loop stays running');
  });
}

test('legacy Google token refresh establishes and renews the existing connection without cookies', async (t) => {
  let { manager, uuid, connection } = setup(t, [{
    name: 'Legacy', type: 'google', authMethod: 'refreshToken', refreshToken: 'legacy-token',
  }]);
  let replies = () => [
    { access_token: 'oauth-token', expires_in: 3600 },
    { jwt: 'jwt-token' },
    session,
  ];
  let results = replies();
  let requests = t.mock.method(network, 'request', async () => response(results.shift()));
  await manager.connect(uuid);
  assert.equal(connection.authorised, true);
  assert.equal(connection.refreshDelay, 3300000);
  assert.equal(requests.mock.calls[0].arguments[1], 'https://oauth2.googleapis.com/token');
  assert.equal(requests.mock.calls[0].arguments[2].headers.Cookie, undefined);
  assert.match(requests.mock.calls[0].arguments[3].toString(), /refresh_token=legacy-token/);
  results = replies();
  await manager.connect(uuid);
  assert.equal(manager.get(uuid), connection);
  assert.equal(connection.authorised, true);
  assert.equal(requests.mock.callCount(), 6);
});

test('revoked legacy credentials cannot fall back to configured browser cookies', async (t) => {
  let { manager, uuid, connection } = setup(t, [{
    name: 'Revoked', type: 'google', authMethod: 'refreshToken', refreshToken: 'revoked-token',
    issueToken: 'https://accounts.example/token', cookie: 'cookie',
  }]);
  let requests = t.mock.method(network, 'request', async () => response({ error: 'invalid_grant' }));
  await manager.connect(uuid);
  assert.equal(connection.authorised, false);
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(requests.mock.calls[0].arguments[1], 'https://oauth2.googleapis.com/token');
});

function setup(t, accounts = [account], options = {}, runtimeOptions = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let manager = Connections.fromConfig({ accounts, options: runtimeOptions }, options);
  t.after(() => manager.shutdown());
  let [uuid, connection] = manager.entries().next().value ?? [];
  return { manager, uuid, connection };
}

test('Connections builds isolated runtime entries and skips excluded/invalid accounts', (t) => {
  let { manager } = setup(t, [
    account,
    { ...account, name: 'Field', fieldTest: true },
    { ...account, name: 'Excluded', exclude: true },
    { ...account, name: ' ' },
    { ...account, access_token: '' },
  ]);
  assert.equal(manager.size, 2);
  let entries = [...manager.entries()];
  assert.notEqual(entries[0][0], entries[1][0]);
  assert.equal(entries[0][1].restAPIHost, 'home.nest.com');
  assert.equal(entries[1][1].restAPIHost, 'home.ft.nest.com');
  assert.equal(manager.start('missing'), false);
  assert.equal(manager.markUnauthorised('missing'), false);
});

test('Connections authenticates Nest and refreshes the same entry while releasing old runtime state', async (t) => {
  let notices = [];
  let { manager, uuid, connection } = setup(t, [account], {
    onAuthorised: (...args) => notices.push(args),
  });
  let requests = t.mock.method(network, 'request', async () =>
    response(session),
  );
  await manager.connect(uuid);
  assert.equal(connection.authorised, true);
  assert.equal(connection.token, 'session-token');
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(new URL(requests.mock.calls[0].arguments[1]).pathname, '/session');
  assert.equal(connection.refreshDelay, 86400000);
  assert.equal(requests.mock.calls[0].arguments[2].headers.Authorization, 'Basic access-token');
  let released = 0;
  connection.grpcTransport = { release: () => released++ };
  await manager.connect(uuid);
  assert.equal(manager.get(uuid), connection);
  assert.equal(released, 1);
  assert.equal(notices[1][2].wasAuthorised, true);
});

test('Connections Google auth exchanges OAuth and JWT then applies expiry safety margin', async (t) => {
  let { manager, uuid, connection } = setup(t, [
    {
      name: 'Google',
      type: 'google',
      issueToken: 'https://accounts.example/token',
      cookie: 'cookie',
    },
  ]);
  let results = [{ access_token: 'oauth-token', token_type: 'Bearer', expires_in: 3600 }, { jwt: 'jwt-token' }, session];
  let requests = t.mock.method(network, 'request', async () => response(results.shift()));
  await manager.connect(uuid);
  assert.equal(connection.authorised, true);
  assert.equal(connection.refreshDelay, 3300000);
  assert.equal(requests.mock.calls[1].arguments[2].headers.Authorization, 'Bearer oauth-token');
  assert.equal(requests.mock.calls[2].arguments[2].headers.Authorization, 'Basic jwt-token');
});

test('Connections scheduler retries transient failures at 15, 30, then 60 seconds', async (t) => {
  let { manager, uuid, connection } = setup(t);
  let requests = t.mock.method(network, 'request', async () => {
    throw new Error('offline');
  });
  manager.start(uuid);
  await setImmediate();
  assert.equal(requests.mock.callCount(), 1);
  for (let delay of [15000, 30000, 60000, 60000]) {
    let count = requests.mock.callCount();
    t.mock.timers.tick(delay - 1);
    await setImmediate();
    assert.equal(requests.mock.callCount(), count);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(requests.mock.callCount(), count + 1);
  }
  assert.equal(connection.retryDelay, 60000);
});

test('Connections does not retry terminal authentication failures', async (t) => {
  let { manager, uuid, connection } = setup(t);
  let requests = t.mock.method(network, 'request', async () => {
    throw Object.assign(new Error('forbidden'), { code: 403 });
  });
  manager.start(uuid);
  await setImmediate();
  assert.equal(connection.allowRetry, false);
  assert.equal(manager.start(uuid), true);
  t.mock.timers.tick(120000);
  await setImmediate();
  assert.equal(requests.mock.callCount(), 1);
});

test('Connections schedules refresh after successful auth and tolerates callback failure', async (t) => {
  let { manager, uuid, connection } = setup(t, [account], {
    onAuthorised: () => {
      throw new Error('consumer failed');
    },
  });
  let requests = t.mock.method(network, 'request', async () =>
    response(session),
  );
  manager.start(uuid);
  await setImmediate();
  assert.equal(connection.authorised, true);
  assert.equal(requests.mock.callCount(), 1);
  t.mock.timers.tick(connection.refreshDelay - 1);
  await setImmediate();
  assert.equal(requests.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(requests.mock.callCount(), 2);
});

test('Connections prevents duplicate auth attempts and cannot resurrect after shutdown', async (t) => {
  let { manager, uuid } = setup(t);
  let pending = Promise.withResolvers();
  let requests = t.mock.method(network, 'request', () => pending.promise);
  manager.start(uuid);
  manager.start(uuid);
  assert.equal(requests.mock.callCount(), 1);
  manager.shutdown();
  pending.reject(new Error('request ended after shutdown'));
  await setImmediate();
  t.mock.timers.tick(120000);
  await setImmediate();
  assert.equal(manager.size, 0);
  assert.equal(requests.mock.callCount(), 1);
});

test('Connections invalidation releases the transport and shutdown cancels scheduled retries', async (t) => {
  let { manager, uuid, connection } = setup(t);
  let requests = t.mock.method(network, 'request', async () => {
    throw new Error('unexpected request');
  });
  let released = 0;
  connection.authorised = true;
  connection.grpcTransport = { release: () => released++ };
  assert.equal(manager.markUnauthorised(uuid), true);
  assert.equal(connection.authorised, false);
  assert.equal(released, 1);
  manager.shutdown();
  manager.shutdown();
  t.mock.timers.tick(60000);
  await setImmediate();
  assert.equal(connection.timer, undefined);
  assert.equal(connection.grpcTransport, undefined);
  assert.equal(manager.size, 0);
  assert.equal(requests.mock.callCount(), 0);
});

for (let [label, replies, retry] of [
  ['logged out', [{ error: 'USER_LOGGED_OUT', detail: 'Session expired' }], false],
  ['temporary OAuth error', [{ error: 'TEMPORARY', detail: 'Try again' }], true],
  ['missing JWT', [{ access_token: 'oauth', token_type: 'Bearer', expires_in: 3600 }, {}], true],
  ['missing session token', [{ access_token: 'oauth', token_type: 'Bearer', expires_in: 3600 }, { jwt: 'jwt' }, {}], true],
]) {
  test('Google account rejects ' + label + ' with the expected retry policy', async (context) => {
    let { manager, uuid, connection } = setup(context, [
      { name: 'Google', type: 'google', issueToken: 'https://accounts.example/token', cookie: 'fixture' },
    ]);
    context.mock.method(network, 'request', async () => response(replies.shift()));
    await manager.connect(uuid);
    assert.equal(connection.authorised, false);
    assert.equal(connection.allowRetry, retry);
    assert.equal(connection.grpcTransport, undefined);
  });
}
for (let [expires, delay] of [
  [301, 60000],
  [120, 60000],
  [undefined, 3300000],
]) {
  test('Google account expiry ' + expires + ' uses a bounded refresh delay', async (context) => {
    let { manager, uuid, connection } = setup(context, [
      { name: 'Google', type: 'google', issueToken: 'https://accounts.example/token', cookie: 'fixture' },
    ]);
    let replies = [{ access_token: 'oauth', token_type: 'Bearer', expires_in: expires }, { jwt: 'jwt' }, session];
    context.mock.method(network, 'request', async () => response(replies.shift()));
    await manager.connect(uuid);
    assert.equal(connection.authorised, true);
    assert.equal(connection.refreshDelay, delay);
  });
}
for (let failure of [undefined, {}, { access_token: ' ' }]) {
  test('Nest session response rejects missing runtime credentials: ' + JSON.stringify(failure), async (context) => {
    let { manager, uuid, connection } = setup(context);
    context.mock.method(network, 'request', async () =>
      response(failure),
    );
    await manager.connect(uuid);
    assert.equal(connection.authorised, false);
    assert.equal(connection.allowRetry, true);
  });
}
test('successful authorisation completing after shutdown cannot recreate an account', async (context) => {
  let notices = [];
  let { manager, uuid } = setup(context, [account], { onAuthorised: (...args) => notices.push(args) });
  let pending = Promise.withResolvers();
  context.mock.method(network, 'request', async () =>
    pending.promise,
  );
  let connecting = manager.connect(uuid);
  await setImmediate();
  manager.shutdown();
  pending.resolve(response(session));
  await connecting;
  assert.equal(manager.size, 0);
  assert.deepEqual(notices, []);
});
test('unexpected scheduler errors are contained and retried without duplicate connection work', async (context) => {
  let { manager, uuid, connection } = setup(context);
  let attempts = context.mock.method(manager, 'connect', async () => {
    throw new Error('Fixture unexpected lifecycle failure');
  });
  manager.start(uuid);
  await setImmediate();
  assert.equal(connection.connecting, false);
  assert.equal(connection.allowRetry, true);
  assert.equal(connection.authorised, false);
  context.mock.timers.tick(15000);
  await setImmediate();
  assert.equal(attempts.mock.callCount(), 2);
});

for (let fieldTest of [false, true]) {
  test('Google-enabled connections create and replace transports with current auth; fieldTest=' + fieldTest, async (context) => {
    let { manager, uuid, connection } = setup(context, [{ ...account, fieldTest }], {}, { useGoogleAPI: true });
    let token = 'first-session';
    context.mock.method(network, 'request', async () =>
      response({ ...session, access_token: token }),
    );
    await manager.connect(uuid);
    let transport = connection.grpcTransport;
    assert.equal(transport.options.uuid, uuid);
    assert.equal(transport.options.endpointHost, fieldTest === true ? 'https://apigw.ft.nest.com' : 'https://apigw.production.nest.com');
    assert.equal(transport.options.getAuthHeader(), 'Basic first-session');
    assert.equal(transport.options.protoPath.endsWith('protobuf/root.proto'), true);
    for (let invalid of [undefined, null, '', ' ']) {
      connection.token = invalid;
      assert.equal(transport.options.getAuthHeader(), '');
    }
    connection.token = 'new-live-token';
    assert.equal(transport.options.getAuthHeader(), 'Basic new-live-token');
    token = 'refreshed-session';
    await manager.connect(uuid);
    assert.equal(transport.released, true);
    assert.notEqual(connection.grpcTransport, transport);
    let replacement = connection.grpcTransport;
    assert.equal(replacement.options.getAuthHeader(), 'Basic refreshed-session');
    manager.shutdown();
    assert.equal(replacement.released, true);
    assert.equal(replacement.options.getAuthHeader(), '');
  });
}

test('Connections validates partial account records and logs only explicitly excluded accounts', (context) => {
  let warnings = [];
  let { manager } = setup(
    context,
    [
      null,
      {},
      { ...account, exclude: true },
      { ...account, type: 'unknown' },
      { name: 'Google', type: 'google', issueToken: '', cookie: 'cookie' },
      { name: 'Google', type: 'google', issueToken: 'issue', cookie: '' },
      { name: ' Google ', type: 'google', issueToken: ' issue ', cookie: ' cookie ' },
    ],
    { log: { warn: (...args) => warnings.push(args) } },
  );
  assert.equal(manager.size, 1);
  let connection = [...manager.entries()][0][1];
  assert.equal(connection.name, 'Google');
  assert.equal(connection.issueToken, 'issue');
  assert.equal(connection.cookie, 'cookie');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][1], account.name);
});

for (let options of [undefined, null, 'invalid']) {
  test('Connections tolerates absent constructor options: ' + options, async () => {
    let manager = new Connections(options);
    assert.equal(manager.size, 0);
    assert.equal(await manager.connect('missing'), undefined);
    manager.shutdown();
  });
}

for (let [failure, retry] of [
  [{ status: 401 }, false],
  [{ code: null, status: 403 }, false],
  [{ code: 'ERR_INVALID_URL' }, false],
  [{ status: 503 }, true],
  ['Fixture network failure', true],
]) {
  test('connection failure classification and diagnostic detail: ' + JSON.stringify(failure), async (context) => {
    let logs = [];
    let log = Object.fromEntries(['info', 'debug', 'error', 'success'].map((level) => [level, (...args) => logs.push([level, ...args])]));
    let { manager, uuid, connection } = setup(context, [account], { log });
    let requests = context.mock.method(network, 'request', async () => {
      throw failure;
    });
    manager.start(uuid);
    await setImmediate();
    assert.equal(connection.authorised, false);
    assert.equal(connection.allowRetry, retry);
    const expected = failure.status ? 'HTTP ' + failure.status : failure.code ?? 'AUTH_REQUEST_FAILED';
    assert.equal(connection.authFailure.code, expected);
    assert.equal(connection.authFailure.requiresAction, !retry);
    assert.equal(logs.at(-1)[0], 'error');
    assert.equal(logs.at(-1)[4], expected);
    assert.match(logs.at(-1)[5], retry ? /retry scheduled/ : /retries stopped/);
    context.mock.timers.tick(15000);
    await setImmediate();
    assert.equal(requests.mock.callCount(), retry === true ? 2 : 1);
    if (retry === true) {
      assert.equal(
        logs.some((entry) => entry[0] === 'debug' && String(entry[1]).startsWith('Performing authorisation')),
        true,
      );
    }
  });
}

for (let failure of [new Error('Fixture callback failure'), 'Fixture non-error callback failure']) {
  test('authorisation callback failure is logged without discarding the valid session: ' + failure, async (context) => {
    let logs = [];
    let { manager, uuid, connection } = setup(context, [account], {
      log: { debug: (...args) => logs.push(args) },
      onAuthorised: () => {
        throw failure;
      },
    });
    context.mock.method(network, 'request', async () =>
      response(session),
    );
    await manager.connect(uuid);
    assert.equal(connection.authorised, true);
    assert.equal(connection.token, session.access_token);
    assert.equal(logs.at(-1)[2], 'AUTH_REQUEST_FAILED');
    assert.equal(logs.at(-1)[0].startsWith('Authorised connection callback failed'), true);
    await manager.connect(uuid);
    assert.equal(
      logs.some((entry) => entry[0].startsWith('Performing periodic token refresh')),
      true,
    );
  });
}

test('Google refresh retains field-test endpoints and reports retry success at debug level', async (context) => {
  let logs = [];
  let { manager, uuid, connection } = setup(
    context,
    [{ name: 'Google', type: 'google', issueToken: 'https://accounts.example/token', cookie: 'fixture', fieldTest: true }],
    { log: { debug: (...args) => logs.push(args), info: (...args) => logs.push(args) } },
  );
  let requests = context.mock.method(network, 'request', async (method, url) =>
    response(
      url.includes('issue_jwt') === true
        ? { jwt: 'fixture-jwt' }
        : url.endsWith('/session') === true
          ? session
          : { access_token: 'fixture-oauth', token_type: 'Bearer', expires_in: 3600 },
    ),
  );
  await manager.connect(uuid);
  await manager.connect(uuid);
  assert.equal(connection.fieldTest, true);
  assert.equal(requests.mock.calls[2].arguments[1], 'https://home.ft.nest.com/session');
  assert.equal(requests.mock.calls[1].arguments[2].headers.Origin, 'https://home.ft.nest.com');
  assert.equal(logs[0][2], 'Google issueToken/cookie');
  assert.equal(logs[0][3], ' with field test endpoints');
  assert.equal(
    logs.some((entry) => entry[0].startsWith('Successfully performed token refresh using Google')),
    true,
  );
});

for (let failure of [new Error('Fixture scheduler failure'), 'Fixture non-error scheduler failure']) {
  test('scheduler logs unexpected failures and falls back from invalid retry delays: ' + failure, async (context) => {
    let logs = [];
    const log = { debug: (...args) => logs.push(args), error: (...args) => logs.push(args) };
    let { manager, uuid, connection } = setup(context, [account], { log });
    connection.retryDelay = NaN;
    let attempts = context.mock.method(manager, 'connect', async () => {
      throw failure;
    });
    manager.start(uuid);
    await setImmediate();
    assert.equal(logs[0][3], 'AUTH_REQUEST_FAILED');
    assert.equal(connection.retryDelay, 30000);
    context.mock.timers.tick(14999);
    await setImmediate();
    assert.equal(attempts.mock.callCount(), 1);
    context.mock.timers.tick(1);
    await setImmediate();
    assert.equal(attempts.mock.callCount(), 2);
  });
}

test('invalidation logs its reason, replaces the refresh timer and releases pending ingestion work on shutdown', async (context) => {
  let logs = [];
  const log = { debug: (...args) => logs.push(args), error: (...args) => logs.push(args) };
  let { manager, uuid, connection } = setup(context, [account], { log });
  let requests = context.mock.method(network, 'request', async () =>
    response(session),
  );
  manager.start(uuid);
  await setImmediate();
  let oldTimer = connection.timer;
  let scheduled = 0;
  connection.subscribeTimer = setTimeout(() => scheduled++, 20000);
  connection.observeTimer = setTimeout(() => scheduled++, 20000);
  assert.equal(manager.markUnauthorised(uuid, 'fixture-expired'), true);
  assert.notEqual(connection.timer, oldTimer);
  assert.equal(logs.at(-1)[3], 'SESSION_ENDED');
  context.mock.timers.tick(14999);
  await setImmediate();
  assert.equal(requests.mock.callCount(), 1);
  context.mock.timers.tick(1);
  await setImmediate();
  assert.equal(requests.mock.callCount(), 2);
  assert.equal(connection.authorised, true);
  assert.equal(connection.retryDelay, 15000);
  manager.shutdown();
  context.mock.timers.tick(100000000);
  await setImmediate();
  assert.equal(scheduled, 0);
  assert.equal(requests.mock.callCount(), 2);
});

test('Connections.fromConfig accepts an empty configuration without scheduling network work', async () => {
  let manager = Connections.fromConfig();
  assert.equal(manager.size, 0);
  assert.equal(manager.start('missing'), false);
  assert.equal(await manager.connect('missing'), undefined);
  manager.shutdown();
});

for (let reply of [{ error: 'TEMPORARY' }, { error: '' }]) {
  test('Google OAuth rejection without detail remains retryable: ' + JSON.stringify(reply), async (context) => {
    let logs = [];
    let { manager, uuid, connection } = setup(
      context,
      [{ name: 'Google', type: 'google', issueToken: 'https://accounts.example/token', cookie: 'fixture' }],
      { log: { debug: (...args) => logs.push(args), error: (...args) => logs.push(args) } },
    );
    let requests = context.mock.method(network, 'request', async () => response(reply));
    await manager.connect(uuid);
    assert.equal(connection.authorised, false);
    assert.equal(connection.allowRetry, true);
    assert.equal(requests.mock.callCount(), 1);
    assert.equal(logs[0][3], 'AUTH_REQUEST_FAILED');
  });
}

for (let [label, replies, diagnostic] of [
  ['JWT', [{ access_token: 'fixture-oauth', token_type: 'Bearer', expires_in: 3600 }, {}], 'MISSING_JWT'],
  [
    'session',
    [{ access_token: 'fixture-oauth', token_type: 'Bearer', expires_in: 3600 }, { jwt: 'fixture-jwt' }, {}],
    'INVALID_SESSION',
  ],
]) {
  test('Google missing ' + label + ' diagnostic retains failure and retry state', async (context) => {
    let logs = [];
    let { manager, uuid, connection } = setup(
      context,
      [{ name: 'Google', type: 'google', issueToken: 'https://accounts.example/token', cookie: 'fixture' }],
      { log: { debug: (...args) => logs.push(args), error: (...args) => logs.push(args) } },
    );
    context.mock.method(network, 'request', async () => response(replies.shift()));
    await manager.connect(uuid);
    assert.equal(connection.authorised, false);
    assert.equal(connection.allowRetry, true);
    assert.equal(logs[0][3], diagnostic);
    assert.equal(logs.length, 1);
  });
}

const legacyGoogle = { name: 'Home', type: 'google', authMethod: 'refreshToken', refreshToken: 'fixture-private' };
const accepted = () => [{ access_token: 'oauth', expires_in: 3600 }, { jwt: 'jwt' }, session];

test('Google refresh invalidates stale data, retries ambiguous rejection and restores observation without a restart', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const config = { accounts: [legacyGoogle], options: { useGoogleAPI: true } };
  const host = createRefreshHost(Connections, config, path, setTimeout, clearTimeout, observedTraits);
  const invalid = [];
  host.dashboard = { invalidate: (id) => invalid.push(id) };
  const manager = host.init();
  t.after(() => manager.shutdown());
  const [id, connection] = manager.entries().next().value;
  const replies = [...accepted(), { access_token: 'oauth' }, new Error('private URL'), ...accepted()];
  t.mock.method(network, 'request', async () => {
    const next = replies.shift();
    if (next instanceof Error) {
      throw Object.assign(next, { code: 403, body: '<html>failed</html>' });
    }
    return response(next);
  });
  const update = { traitStates: [{ traitId: { resourceId: 'DEVICE_TEST', traitLabel: 'target_temperature_settings' },
    stateTypes: ['CONFIRMED'], patch: { values: { target: 22 } } }] };
  manager.start(id);
  await setImmediate();
  const old = connection.grpcTransport;
  await old.receive(update);
  assert.equal(manager.reconnect(id), false);
  invalid.length = 0;
  t.mock.timers.tick(3300000);
  await setImmediate();
  assert.equal(connection.authorised, false);
  assert.equal(connection.climateObserving, false);
  assert.equal(old.released, true);
  assert.deepEqual(invalid, [id]);
  assert.equal(connection.authFailure.stage, 'Google to Nest exchange');
  assert.equal(connection.authFailure.code, 'HTTP 403');
  assert.ok(connection.retryAt > Date.now());
  await old.receive(update);
  assert.equal(connection.climateObserving, false);
  t.mock.timers.tick(15000);
  await setImmediate();
  assert.equal(connection.authorised, true);
  assert.equal(connection.climateObserving, false);
  assert.equal(connection.authFailure, null);
  assert.equal(connection.retryAt, null);
  await connection.grpcTransport.receive(update);
  assert.equal(connection.climateObserving, true);
  assert.equal(host.nestStarts, 2);
  assert.deepEqual(host.readings, [22, 22]);
});

test('explicit OAuth rejection stops retries, protects secrets and allows one manual reconnect per account', async (t) => {
  const logs = [];
  const log = Object.fromEntries(['debug', 'info', 'error', 'success'].map((level) => [level, (...args) => logs.push([level, ...args])]));
  const { manager, uuid, connection } = setup(t, [legacyGoogle, account], { log });
  const replies = accepted();
  let rejected = true;
  const requests = t.mock.method(network, 'request', async () => {
    if (rejected) {
      throw Object.assign(new Error('fixture-private'), { status: 400, body: '{"error":"invalid_grant","detail":"fixture-private"}' });
    }
    return response(replies.shift());
  });
  manager.start(uuid);
  await setImmediate();
  assert.equal(connection.allowRetry, false);
  assert.equal(connection.authFailure.requiresAction, true);
  assert.equal(connection.authFailure.code, 'invalid_grant');
  assert.equal(connection.retryAt, null);
  const failure = logs.find((entry) => entry[0] === 'error');
  assert.deepEqual(failure.slice(2, 5), ['Google sign-in', 'Home', 'invalid_grant']);
  assert.match(failure[5], /Device updates are unavailable.*Reconnect/);
  assert.doesNotMatch(JSON.stringify([logs, connection.authFailure]), /fixture-private/);
  t.mock.timers.tick(3600000);
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(manager.reconnect('unknown'), false);
  rejected = false;
  assert.equal(manager.reconnect(uuid), true);
  assert.equal(manager.reconnect(uuid), false);
  await setImmediate();
  assert.equal(connection.authorised, true);
  assert.equal(manager.reconnect(uuid), false);
  assert.equal(requests.mock.callCount(), 4);
  assert.equal([...manager.entries()][1][1].authorised, false);
  assert.match(JSON.stringify(logs), /authorization restored/);
});

test('repeated HTTP rejections slow down and manual recovery replaces the retry timer', async (t) => {
  const { manager, uuid, connection } = setup(t, [legacyGoogle]);
  const requests = t.mock.method(network, 'request', async () => {
    throw { code: 400 };
  });
  manager.start(uuid);
  for (const delay of [15000, 30000, 60000, 300000, 900000]) {
    await setImmediate();
    const before = requests.mock.callCount();
    t.mock.timers.tick(delay - 1);
    assert.equal(requests.mock.callCount(), before);
    t.mock.timers.tick(1);
    assert.equal(requests.mock.callCount(), before + 1);
  }
  await setImmediate();
  assert.equal(manager.reconnect(uuid), true);
  await setImmediate();
  const count = requests.mock.callCount();
  t.mock.timers.tick(900000);
  await setImmediate();
  assert.equal(requests.mock.callCount(), count + 1);
  assert.equal(connection.authorised, false);
});

test('a temporary refresh failure keeps the valid session and never logs raw HTTP diagnostics', async (t) => {
  const logs = [];
  const { manager, uuid, connection } = setup(t, [legacyGoogle], { log: { error: (...args) => logs.push(args) } });
  const replies = accepted();
  const requests = t.mock.method(network, 'request', async () => response(replies.shift()));
  manager.start(uuid);
  await setImmediate();
  connection.climateObserving = true;
  for (const [failure, code] of [
    [{ status: 503, body: '{"error":"private"}' }, 'HTTP 503'],
    [{ cause: { code: 'ENOTFOUND' } }, 'ENOTFOUND'],
    [{ name: 'TimeoutError' }, 'TIMEOUT'],
    [{ code: 'private' }, 'AUTH_REQUEST_FAILED'],
  ]) {
    requests.mock.mockImplementation(async () => {
      throw failure;
    });
    await manager.connect(uuid);
    assert.equal(connection.climateObserving, true);
    assert.equal(connection.authorised, true);
    assert.equal(connection.authFailure.code, code);
  }
  assert.doesNotMatch(JSON.stringify(logs), /private/);
});
