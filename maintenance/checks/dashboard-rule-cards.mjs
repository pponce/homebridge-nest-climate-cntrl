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
  const discard = async () => {
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('save-bar').hidden);
  };
  try {
    await page.reload(); await navigate(page, 'Climate rules');
    for (const rule of templates) {
      await page.locator('[data-kind="' + rule.kind + '"]').click();
      const summary = page.locator('#rule-summary');
      const settingsTab = page.locator('#rule-settings-tab');
      const summaryTab = page.locator('#rule-summary-tab');
      assert.equal(await page.locator('#rule-list > .rule-card').count(), 2);
      assert.equal(await card(rule.id).locator('.rule-item').getAttribute('aria-pressed'), 'true');
      assert.equal(await summaryTab.getAttribute('aria-selected'), 'true');
      assert.equal(await page.locator('#rule-editor').isVisible(), false);
      assert.equal(await page.locator('#rule-list #rule-editor, #rule-list #rule-summary').count(), 0, 'Detail panels never enter the compact list');
      assert.match(await card(rule.id).innerText(), /Enabled.*Paused/s);
      assert.doesNotMatch(await card(rule.id).innerText(), /selected sensors|Measured room|Motion hold/);
      assert.equal(await page.locator('#rule-detail-name').innerText(), rule.name);
      if (rule.kind === 'temperature') assert.match(await summary.innerText(), /2 selected sensors.*Fixed room target.*Current room target/s);
      if (rule.kind === 'fan') assert.match(await summary.innerText(), /Run above.*Temperature-based speed.*25–75%/s);
      if (rule.kind === 'presence') assert.match(await summary.innerText(), /Any of 2 selected sources.*Motion hold 10 min.*Away delay 20 min/s);
      const listBounds = await page.locator('.rule-collection').boundingBox();
      const detailBounds = await page.locator('#rule-detail').boundingBox();
      assert.ok(detailBounds.x >= listBounds.x + listBounds.width, 'Desktop detail pane stays to the right');
      await page.screenshot({ path: path.join(output, label + '-' + rule.kind + '-summary-desktop.png'), fullPage: true });
      // Quick actions affect their named rule without changing the selection.
      await card(rule.id + '-draft').locator('.rule-item').click();
      await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).click();
      await card(rule.id).getByRole('button', { name: 'Pause: ' + rule.name, exact: true }).waitFor();
      assert.deepEqual(commands.at(-1), { id: rule.id, action: 'resume' });
      assert.equal(await page.locator('#rule-detail-name').innerText(), rule.name + ' spare');
      assert.equal(await summaryTab.getAttribute('aria-selected'), 'true');
      await card(rule.id).getByRole('button', { name: 'Pause: ' + rule.name, exact: true }).click();
      await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).waitFor();
      assert.deepEqual(commands.at(-1), { id: rule.id, action: 'pause' });
      const before = commands.length;
      await card(rule.id + '-draft').getByRole('button', { name: 'Enable: ' + rule.name + ' spare', exact: true }).click();
      assert.match(await card(rule.id + '-draft').innerText(), /Disabled.*Enable pending save/s);
      assert.match(await page.locator('#rule-detail-note').innerText(), /Unsaved changes/);
      assert.equal(await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).isDisabled(), true);
      assert.equal(commands.length, before, 'Enable stages configuration without sending an immediate command');
      await discard();
      await card(rule.id).locator('.rule-item').focus(); await page.keyboard.press('Enter');
      await summaryTab.focus(); await page.keyboard.press('ArrowRight');
      assert.equal(await settingsTab.getAttribute('aria-selected'), 'true');
      assert.equal(await page.locator('#rule-detail > #rule-editor').isVisible(), true);
      assert.equal(await card(rule.id).locator('.rule-card-note').innerText(), '', 'Viewing Settings does not announce unsaved edits');
      assert.equal(await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).isVisible(), true, 'Quick actions remain visible in Settings');
      await card(rule.id).locator('.rule-item').click();
      assert.equal(await settingsTab.getAttribute('aria-selected'), 'true', 'Selecting the same card keeps the current view');
      const name = page.getByLabel('Rule name', { exact: true });
      await name.fill(rule.name + ' edited');
      const nameNode = await name.elementHandle();
      await refresh();
      assert.equal(await name.inputValue(), rule.name + ' edited', 'Polling preserves edits');
      await summaryTab.click();
      assert.equal(await page.locator('#rule-editor').isVisible(), false);
      assert.equal(await page.locator('#rule-detail-name').innerText(), rule.name + ' edited');
      await settingsTab.click();
      assert.equal(await nameNode.evaluate((node) => node.isConnected), true, 'View switching retains editor controls');
      assert.equal(await name.inputValue(), rule.name + ' edited');
      // Invalid numeric input cannot be lost by changing views or selection.
      if (rule.kind === 'temperature') {
        const target = page.getByLabel('Fixed room temperature (°C)', { exact: true });
        await target.fill('100'); await summaryTab.click();
        assert.equal(await settingsTab.getAttribute('aria-selected'), 'true');
        await card(rule.id + '-draft').locator('.rule-item').click();
        assert.equal(await card(rule.id).locator('.rule-item').getAttribute('aria-pressed'), 'true');
        assert.equal(await target.inputValue(), '100');
        await target.fill('22');
      }
      await card(rule.id + '-draft').locator('.rule-item').click();
      assert.equal(await summaryTab.getAttribute('aria-selected'), 'true', 'A newly selected rule starts in Summary');
      await card(rule.id).locator('.rule-item').click(); await settingsTab.click();
      assert.equal(await name.inputValue(), rule.name + ' edited', 'Switching rules retains valid draft settings');
      await discard();
      await summaryTab.click();
      if (rule.kind === 'presence') {
        await summary.getByRole('button', { name: 'Force Home · 1 hour: ' + rule.name, exact: true }).click();
        await page.waitForFunction(() => !document.querySelector('#rule-summary [data-rule-action="home"]').disabled);
        assert.deepEqual(commands.at(-1), { id: rule.id, action: 'home', minutes: 60 });
      }
      unavailable = true; await refresh();
      assert.match(await card(rule.id).innerText(), /Status unavailable/);
      assert.equal(await card(rule.id).getByRole('button', { name: 'Resume: ' + rule.name, exact: true }).isDisabled(), true);
      unavailable = false; await refresh();
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.ok((await page.locator('#rule-detail').boundingBox()).y >= (await page.locator('.rule-collection').boundingBox()).y);
      await page.screenshot({ path: path.join(output, label + '-' + rule.kind + '-summary-mobile.png'), fullPage: true });
      await settingsTab.click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: path.join(output, label + '-' + rule.kind + '-settings-mobile.png'), fullPage: true });
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.getByRole('button', { name: 'Add rule', exact: true }).click();
      assert.equal(await settingsTab.getAttribute('aria-selected'), 'true', 'New rules open in Settings');
      assert.equal(await page.locator('#rule-list > .rule-card').count(), 3);
      await discard();
    }
  } finally {
    await page.unroute('**/api/config', configHandler);
    await page.unroute('**/api/status', statusHandler);
    await page.unroute('**/api/rules/command', commandHandler);
    await page.reload(); await navigate(page, 'Overview');
  }
}
