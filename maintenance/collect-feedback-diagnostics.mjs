import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const number = (value) => Number.isFinite(value) ? value : null;
const boolean = (value) => typeof value === 'boolean' ? value : null;
const choice = (value, values) => values.includes(value) ? value : null;
const version = (value) => typeof value === 'string' && /^\d+(?:\.\d+){0,3}(?:-[a-zA-Z0-9.-]+)?$/.test(value) ? value : null;

// Only selected status fields leave the local machine. Never serialize the endpoint,
// complete device objects, configuration, schedules, identifiers or raw log lines.
export function summarize(status) {
  const accounts = Array.isArray(status.accounts) ? status.accounts : [];
  const devices = (Array.isArray(status.devices) ? status.devices : []).filter((device) => device.type === 'Thermostat');
  const thermostat = (serial) => {
    const index = devices.findIndex((device) => device.serial === serial);
    return index < 0 ? null : 'Thermostat ' + (index + 1);
  };
  return {
    generatedAt: number(status.generatedAt),
    temperaturesIn: 'Celsius',
    accounts: accounts.map((account, index) => ({
      label: 'Account ' + (index + 1),
      authorised: boolean(account.authorised), observing: boolean(account.observing), lastUpdate: number(account.lastUpdate),
    })),
    thermostats: devices.map((device) => {
      const data = device.data ?? {};
      const feedback = device.feedback ?? {};
      const target = feedback.target ?? {};
      const account = accounts.findIndex((entry) => entry.id === device.account);
      return {
        label: thermostat(device.serial), account: account < 0 ? null : 'Account ' + (account + 1),
        lastUpdate: number(device.lastUpdate), needsUpdate: boolean(device.needsUpdate), online: boolean(data.online),
        current: number(data.current_temperature), physical: number(data.physical_temperature),
        target: number(data.target_temperature), heatTarget: number(data.target_temperature_low), coolTarget: number(data.target_temperature_high),
        mode: choice(data.hvac_mode, ['heat', 'cool', 'range', 'off']),
        state: choice(data.hvac_state, ['heating', 'cooling', 'off']), eco: boolean(data.eco_mode),
        feedback: {
          ready: boolean(feedback.ready), generation: number(feedback.generation), temperatureReceivedAt: number(feedback.temperatureReceivedAt),
          target: {
            generation: number(target.generation), receivedAt: number(target.receivedAt),
            stateTypes: (Array.isArray(target.stateTypes) ? target.stateTypes : []).filter((state) => ['ACCEPTED', 'CONFIRMED'].includes(state)),
            monotonicVersion: version(target.monotonicVersion), publisherVersion: version(target.publisherVersion),
          },
        },
      };
    }),
    automationAvailable: boolean(status.automation?.available),
    rules: (Array.isArray(status.automation?.rules) ? status.automation.rules : [])
      .filter((rule) => rule.kind === 'temperature').map((rule, index) => ({
        label: 'Temperature rule ' + (index + 1), thermostat: thermostat(rule.thermostatId),
        enabled: boolean(rule.enabled), paused: boolean(rule.paused),
        phase: choice(rule.phase, ['active', 'waiting', 'paused', 'recovering', 'disabled', 'error', 'idle']),
        evaluatedAt: number(rule.evaluatedAt), roomTemperature: number(rule.roomTemperature),
        desiredTemperature: number(rule.desiredTemperature), nestTarget: number(rule.nestTarget),
        nestUpdatedAt: number(rule.nestUpdatedAt), proposedTarget: number(rule.proposedTarget), nextChangeAt: number(rule.nextChangeAt),
        lastAction: rule.lastAction ? {
          at: number(rule.lastAction.at), confirmedAt: number(rule.lastAction.confirmedAt),
          status: choice(rule.lastAction.status, ['accepted', 'confirmed', 'recovering', 'superseded', 'failed', 'unconfirmed']),
        } : null,
        feedback: rule.feedback ? {
          kind: choice(rule.feedback.kind, ['schedule', 'manual', 'command']), expected: number(rule.feedback.expected),
          since: number(rule.feedback.since), automaticRecovery: boolean(rule.feedback.automaticRecovery),
          recovering: boolean(rule.feedback.recovering), refreshAttempts: number(rule.feedback.refreshAttempts), nextRefreshAt: number(rule.feedback.nextRefreshAt),
        } : null,
      })),
  };
}

export async function readStatus(storage) {
  const endpointPath = path.join(storage, 'nest-climate', 'endpoint.json');
  if ((await fs.stat(endpointPath)).size > 4096) throw new Error('INVALID_ENDPOINT');
  const endpoint = JSON.parse(await fs.readFile(endpointPath, 'utf8'));
  if (!Number.isInteger(endpoint.port) || endpoint.port < 1 || endpoint.port > 65535 || !/^[a-f0-9]{64}$/.test(endpoint.token)) {
    throw new Error('INVALID_ENDPOINT');
  }
  return await new Promise((resolve, reject) => {
    const request = http.get({ host: '127.0.0.1', port: endpoint.port, path: '/status',
      headers: { Authorization: 'Bearer ' + endpoint.token }, agent: false }, (response) => {
      const chunks = [];
      let size = 0;
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error('STATUS_HTTP_' + response.statusCode));
        return;
      }
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) request.destroy(new Error('STATUS_TOO_LARGE'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        try { resolve(summarize(JSON.parse(Buffer.concat(chunks).toString('utf8')))); }
        catch { reject(new Error('INVALID_STATUS')); }
      });
    });
    const timeout = setTimeout(() => request.destroy(new Error('STATUS_TIMEOUT')), 10000);
    request.on('close', () => clearTimeout(timeout));
    request.on('error', reject);
  });
}

export function summarizeLog(text) {
  const categories = [
    ['observeCallbackError', 'gRPC observe callback error'],
    ['observeFailure', 'Google API observe failed'],
    ['streamClosed', 'gRPC stream closed'],
    ['connectionError', 'gRPC connection error'],
    ['connectionClosed', 'Connection closed to gRPC endpoint'],
    ['connectionEstablished', 'Connection established to gRPC endpoint'],
    ['protobufUnavailable', 'no observable protobuf traits were loaded'],
    ['deviceMappingFailure', 'module failed to process data'],
    ['authenticationLost', 'marked unauthorised'],
    ['feedbackRefreshFailure', 'Nest feedback could not be refreshed'],
  ];
  const counts = Object.fromEntries(categories.map(([key]) => [key, 0]));
  const events = [];
  const pluginVersionsSeen = [];
  for (const line of text.split('\n')) {
    const installed = /Loaded plugin: homebridge-nest-climate-cntrl@(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?)/.exec(line)?.[1];
    if (installed && !pluginVersionsSeen.includes(installed)) pluginVersionsSeen.push(installed);
    for (const [category, phrase] of categories) {
      if (!line.includes(phrase)) continue;
      counts[category]++;
      events.push({ category, status: number(Number(/status=(\d+)/.exec(line)?.[1])),
        // Preserve a log timestamp only when it consists of date/time characters.
        timestamp: /\[([\d/,:. T+-]+(?:[AP]M)?)\]/.exec(line)?.[1] ?? null });
    }
  }
  return { pluginVersionsSeen, counts, recentEvents: events.slice(-40) };
}

async function readLog(storage) {
  let file;
  try {
    file = await fs.open(path.join(storage, 'homebridge.log'), 'r');
    const stat = await file.stat();
    const buffer = Buffer.alloc(Math.min(stat.size, 2 * 1024 * 1024));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, Math.max(0, stat.size - buffer.length));
    return { ...summarizeLog(buffer.subarray(0, bytesRead).toString('utf8')), bytesRead, tailOnly: stat.size > bytesRead };
  } catch { return { unavailable: true }; }
  finally { await file?.close(); }
}

async function collect(storage) {
  const report = { schemaVersion: 1, startedAt: new Date().toISOString(), nodeVersion: process.version, samples: [] };
  const first = await readStatus(storage);
  report.samples.push(first);
  const now = Date.now();
  const refresh = first.rules.map((rule) => rule.feedback?.nextRefreshAt).filter((value) => Number.isFinite(value) && value >= now);
  // Include a scheduled recovery attempt if one is pending, with a bounded collection time.
  const duration = Math.max(60000, Math.min(310000, (refresh.length ? Math.max(...refresh) - now + 10000 : 60000)));
  const end = now + duration;
  console.error('Collecting status for about ' + Math.ceil(duration / 1000) + ' seconds. No commands or restart will be sent.');
  while (Date.now() < end) {
    await delay(Math.min(30000, end - Date.now()));
    try { report.samples.push(await readStatus(storage)); }
    catch { report.samples.push({ collectedAt: Date.now(), error: 'STATUS_READ_FAILED' }); }
    console.error('Status sample ' + report.samples.length + ' collected.');
  }
  report.logSummary = await readLog(storage);
  report.completedAt = new Date().toISOString();
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  collect(process.argv[2] ?? '/var/lib/homebridge').catch(() => {
    console.error('Could not read local Nest Climate status. Confirm Homebridge is running and use sudo for the collector. No settings were changed.');
    process.exitCode = 1;
  });
}
