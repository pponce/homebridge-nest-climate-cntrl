import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { summarize, summarizeLog, readStatus } from '../collect-feedback-diagnostics.mjs';

test('status collection uses GET /status and omits identifiers, credentials and unselected fields', async () => {
  const secret = 'PRIVACY_CANARY_DO_NOT_EXPORT';
  const directory = await fs.mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)), 'feedback-fixture-'));
  const token = 'a'.repeat(64);
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push([request.method, request.url]);
    assert.equal(request.headers.authorization, 'Bearer ' + token);
    response.end(JSON.stringify({ generatedAt: 123, credentials: secret,
      accounts: [{ id: secret, name: secret, token: secret, authorised: true, observing: true, lastUpdate: 120 }],
      devices: [{ type: 'Thermostat', serial: secret, id: secret, account: secret, lastUpdate: 119, needsUpdate: false,
        data: { description: secret, current_temperature: 20.5, target_temperature: 19.5, schedules: secret, online: true, hvac_mode: 'heat', hvac_state: 'heating' },
        feedback: { ready: true, generation: 2, temperatureReceivedAt: 118,
          target: { generation: 2, receivedAt: 117, stateTypes: ['CONFIRMED', secret], monotonicVersion: '123', publisherVersion: secret } } }],
      automation: { available: true, rules: [{ kind: 'temperature', id: secret, thermostatId: secret, reason: secret,
        desiredTemperature: 22.2, enabled: true, paused: false, feedback: { kind: 'command', expected: 22.2, since: 111, refreshAttempts: 2, nextRefreshAt: 222, secret } }] },
    }));
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await fs.mkdir(path.join(directory, 'nest-climate'));
    await fs.writeFile(path.join(directory, 'nest-climate/endpoint.json'), JSON.stringify({ port: server.address().port, token }));
    const result = await readStatus(directory);
    assert.deepEqual(requests, [['GET', '/status']]);
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.equal(JSON.stringify(result).includes(token), false);
    assert.equal(result.thermostats[0].target, 19.5);
    assert.equal(result.thermostats[0].feedback.target.receivedAt, 117);
    assert.equal(result.rules[0].thermostat, result.thermostats[0].label);
    assert.equal(result.rules[0].feedback.expected, 22.2);
    assert.equal(result.rules[0].feedback.refreshAttempts, 2);
    assert.equal(result.thermostats[0].feedback.target.publisherVersion, null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('missing and malformed optional values cannot become report content', () => {
  assert.deepEqual(summarize({}).accounts, []);
  const result = summarize({ devices: [{ type: 'Thermostat', data: { target_temperature: { secret: 'canary' }, hvac_mode: 'canary' } }] });
  assert.equal(result.thermostats[0].target, null);
  assert.equal(result.thermostats[0].mode, null);
  assert.equal(JSON.stringify(result).includes('canary'), false);
});

test('status authentication errors and redirects cannot produce reports or additional requests', async () => {
  const directory = await fs.mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)), 'feedback-fixture-'));
  let status = 403;
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push(request.url);
    response.writeHead(status, { Location: 'https://example.invalid/private' }).end('PRIVATE_RESPONSE');
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await fs.mkdir(path.join(directory, 'nest-climate'));
    const endpoint = path.join(directory, 'nest-climate/endpoint.json');
    await fs.writeFile(endpoint, JSON.stringify({ port: server.address().port, token: 'b'.repeat(64) }));
    await assert.rejects(readStatus(directory), /STATUS_HTTP_403/);
    status = 302;
    await assert.rejects(readStatus(directory), /STATUS_HTTP_302/);
    await fs.writeFile(endpoint, JSON.stringify({ port: server.address().port, token: 'invalid' }));
    await assert.rejects(readStatus(directory), /INVALID_ENDPOINT/);
    assert.deepEqual(requests, ['/status', '/status']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('log summary exports categories and times without raw errors, names or tokens', () => {
  const secret = 'PRIVACY_CANARY_DO_NOT_EXPORT';
  const result = summarizeLog([
    '[12/5/2026, 4:05:01 PM] gRPC observe callback error for ' + secret,
    '[12/5/2026, 4:05:02 PM] gRPC stream closed status=14 error=' + secret,
    '[12/5/2026, 4:05:03 PM] Loaded plugin: homebridge-nest-climate-cntrl@0.6.13',
    secret,
  ].join('\n'));
  assert.equal(result.counts.observeCallbackError, 1);
  assert.equal(result.counts.streamClosed, 1);
  assert.equal(result.recentEvents[1].status, 14);
  assert.equal(result.recentEvents[0].timestamp, '12/5/2026, 4:05:01 PM');
  assert.deepEqual(result.pluginVersionsSeen, ['0.6.13']);
  assert.equal(JSON.stringify(result).includes(secret), false);
});
