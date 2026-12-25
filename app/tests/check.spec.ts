import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

for (const width of [1440, 390]) test('read-only USB check restricts the report and stops on drift at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 980 });
  await virtualUsb(page);
  await page.goto('/?tab=diagnostics');
  await page.getByRole('button', { name: 'Connect controller' }).click();
  const button = page.getByRole('button', { name: 'Run read-only checks' });
  const card = page.locator('section.panel').filter({ has: button });
  await page.getByLabel('Include RAM comparison').check();
  await page.getByLabel('Include macro bank').check();
  await button.click();
  await expect(card.getByText('Passed')).toHaveCount(5);
  await expect(card.getByText(/Stored settings read back consistently/)).toBeVisible();
  if (process.env.VKB_SCREENSHOTS) await card.screenshot({ path: 'test-results/check-' + width + '.png' });
  await card.getByText('Preview check report').click();
  const preview = await card.locator('pre').textContent();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  const waiting = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Save check report' }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toEqual('vkb-check-xt2.json');
  const contents = await readFile((await download.path())!, 'utf8');
  expect(contents).toEqual(preview);
  expect(contents).not.toMatch(/Gladiator|EVO|Cruise|112233445566|productName|unit|serial|token|profileName|usages|logicalMinimum/);
  const report = JSON.parse(contents);
  expect(report).toMatchObject({ format: 'XT2', productId: 512, bytes: 4096, source: 'usb', environment: 'web' });
  expect(report.inputs).toContainEqual(expect.objectContaining({ id: 1, minBytes: 63, maxBytes: 63 }));
  expect(report.descriptors).toContainEqual(expect.objectContaining({ id: 89, kind: 'feature', bytes: 128 }));
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: true });
  await invoke(page, 'drift');
  const before = await invoke(page, 'features');
  await button.click();
  await expect(card.getByRole('alert')).toContainText('Settings changed');
  await expect(card.getByText('Skipped', { exact: true })).toHaveCount(4);
  expect(await invoke(page, 'features') - before).toBe(3);
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: true });
});

test('demo check is labeled and performs only the default tests', async ({ page }) => {
  await page.goto('/?demo=gnx&tab=diagnostics');
  await page.getByRole('button', { name: 'Run read-only checks' }).click();
  await expect(page.getByText('Passed', { exact: true })).toHaveCount(3);
  await expect(page.getByText(/Simulation · Stored settings/)).toBeVisible();
});
