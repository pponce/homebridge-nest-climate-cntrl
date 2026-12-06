import assert from 'node:assert/strict';
import path from 'node:path';
import { navigate } from './dashboard-navigation.mjs';

export async function checkRuleCards(page, output, label) {
  const commands = [];
  const paused = new Set(['card-temperature', 'card-fan', 'card-presence']);
  let unavailable = false;
  const templates = [
    { id: 'card-temperature', kind: 'temperature', name: 'Bedroom comfort', enabled: true,
      thermostatId: 'T1', aggregation: 'average', targetMode: 'fixed', desiredTemperature: 22, sourceIds: ['sensor-a', 'sensor-b'] },
    { id: 'card-fan', kind: 'fan', name: 'Evening breeze', enabled: true, targetIds: ['living-fan'],
      sourceIds: ['sensor-a', 'sensor-b'], action: 'temperature', threshold: 24, hysteresis: 1,
      speedMode: 'curve', desiredTemperature: 22, startGap: 1, fullSpeedGap: 4, minimumSpeed: 25, maximumSpeed: 75 },
    { id: 'card-presence', kind: 'presence', name: 'Home occupancy', enabled: true,
      sourceIds: ['motion-a', 'occupancy-b'], logic: 'any', holdMinutes: 10, awayDelayMinutes: 20 },
  ];
  const configured = templates.flatMap((rule) => [rule, { ...rule, id: rule.id + '-draft', name: rule.name + ' spare', enabled: false }]);
  const engine = () => ({ available: !unavailable, rules: configured.map((rule) => ({ ...rule,
    paused: paused.has(rule.id), phase: !rule.enabled ? 'disabled' : paused.has(rule.id) ? 'paused' : 'active',
    temperatureControl: paused.has(rule.id) ? 'paused' : 'active', available: true, home: true,
    desiredTemperature: 22, roomTemperature: 21, reason: paused.has(rule.id) ? 'Paused by you.' : 'Automatic control is running.',
    explanation: { evaluatedAt: Date.now(), average: 21, sources: [20, 22].map((temperature) => ({
      available: true, temperature, lastReadAt: Date.now(),
    })) },
  })) });
  const configHandler = async (route) => {
    const response = await route.fetch(); const envelope = await response.json();
    envelope.config.rules = { temperature: configured.filter((rule) => rule.kind === 'temperature'),
      fans: configured.filter((rule) => rule.kind === 'fan'), occupancy: configured.filter((rule) => rule.kind === 'presence') };
    await route.fulfill({ response, json: envelope });
  };
  const statusHandler = async (route) => {
    const response = await route.fetch(); const snapshot = await response.json(); snapshot.automation = engine();
    await route.fulfill({ response, json: snapshot });
  };
  const commandHandler = async (route) => {
    const body = route.request().postDataJSON(); commands.push(body);
    if (body.action === 'resume') paused.delete(body.id);
    if (body.action === 'pause') paused.add(body.id);
    await route.fulfill({ json: engine() });
  };
  await page.route('**/api/config', configHandler);
  await page.route('**/api/status', statusHandler);
  await page.route('**/api/rules/command', commandHandler);
  const card = (id) => page.locator('#rule-list > .rule-card[data-rule-id="' + id + '"]');
  const refresh = async () => {
    await page.locator('#refresh-status').click();
    await page.waitForFunction(() => !document.getElementById('refresh-status').disabled);
  };
  try {
    await page.reload(); await navigate(page, 'Climate rules');
    for (const rule of templates) {
      await page.locator('[data-kind="' + rule.kind + '"]').click();
      assert.equal(await page.locator('#rule-list > .rule-card').count(), 2);
      assert.equal(await card(rule.id).locator('.rule-item').getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('#rule-editor').isVisible(), false);
      assert.match(await card(rule.id).innerText(), /Paused/);
      if (rule.kind === 'temperature') assert.match(await card(rule.id).innerText(), /2 selected sensors.*Fixed room target/s);
      if (rule.kind === 'fan') assert.match(await card(rule.id).innerText(), /Run above.*Temperature-based speed.*25–75%/s);
      if (rule.kind === 'presence') assert.match(await card(rule.id).innerText(), /Any of 2 selected sources.*Motion hold 10 min.*Away delay 20 min/s);
      await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).click();
      await card(rule.id).getByRole('button', { name: 'Pause: ' + rule.name, exact: true }).waitFor();
      assert.deepEqual(commands.at(-1), { id: rule.id, action: 'resume' });
      assert.equal(await card(rule.id).locator('.rule-item').getAttribute('aria-expanded'), 'false');
      await card(rule.id).getByRole('button', { name: 'Pause: ' + rule.name, exact: true }).click();
      await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).waitFor();
      assert.deepEqual(commands.at(-1), { id: rule.id, action: 'pause' });
      const before = commands.length;
      await card(rule.id + '-draft').getByRole('button', { name: 'Enable: ' + rule.name + ' spare', exact: true }).click();
      assert.match(await card(rule.id + '-draft').innerText(), /Enable pending save.*Unsaved changes/s);
      assert.equal(await page.locator('#save-bar').isVisible(), true);
      assert.equal(await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).isDisabled(), true);
      assert.equal(commands.length, before, 'Enable stages configuration; it does not send an immediate command');
      await page.getByRole('button', { name: 'Discard', exact: true }).click();
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
      await page.waitForFunction(() => document.getElementById('save-bar').hidden);
      await card(rule.id).locator('.rule-item').focus(); await page.keyboard.press('Enter');
      assert.equal(await card(rule.id).locator('#rule-editor').isVisible(), true);
      assert.equal(await page.locator('#rule-editor .editor-header h3').innerText(), rule.name);
      const name = page.getByLabel('Rule name', { exact: true }); await name.fill(rule.name + ' edited');
      await refresh();
      assert.equal(await name.inputValue(), rule.name + ' edited', 'Polling preserves edits');
      assert.equal(await card(rule.id).locator('.rule-item').getAttribute('aria-expanded'), 'true');
      await card(rule.id).locator('.rule-item').click();
      assert.equal(await page.locator('#rule-editor').isVisible(), false);
      assert.match(await card(rule.id).innerText(), /edited.*Unsaved changes/s);
      await page.getByRole('button', { name: 'Discard', exact: true }).click();
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
      await page.waitForFunction(() => document.getElementById('save-bar').hidden);
      unavailable = true; await refresh();
      assert.match(await card(rule.id).innerText(), /Status unavailable/);
      assert.equal(await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).isDisabled(), true);
      unavailable = false; await refresh();
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: path.join(output, label + '-' + rule.kind + '-rule-cards.png'), fullPage: true });
      await page.setViewportSize({ width: 1280, height: 1000 });
    }
  } finally {
    await page.unroute('**/api/config', configHandler);
    await page.unroute('**/api/status', statusHandler);
    await page.unroute('**/api/rules/command', commandHandler);
    await page.reload(); await navigate(page, 'Overview');
  }
}
