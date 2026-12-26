import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const status = (p: Page) => invoke(p, 'v20Status');

async function read(p: Page, slot = 0) {
  await virtualUsb(p);
  await p.goto('/');
  await invoke(p, 'v20');
  await p.getByRole('button', { name: /USB format/ }).click();
  await p.getByRole('button', { name: /V20/ }).click();
  await btn(p, 'Choose controller').click();
  await btn(p, 'Check generation').click();
  await p.getByLabel('Profile slot').selectOption(String(slot));
  await btn(p, 'Read V20 records').click();
  await expect(btn(p, 'Controller check')).toBeEnabled();
}

for (const width of [1400, 390]) test('V20 read-only check across slots with an offline report at ' + width, async ({ page }) => {
  test.setTimeout(40000);
  await page.setViewportSize({ width, height: 950 });
  await read(page);
  const axis = page.getByLabel('Anti-deadzone (%)');
  await axis.fill('6.4');
  await btn(page, 'Controller check').click();
  const dialog = page.getByRole('dialog', { name: 'V20 controller check' });
  const run = btn(page, 'Run read-only checks');
  for (const label of ['Check all occupied slots', 'Include unit inventory', 'Include macro bank']) {
    const option = dialog.getByLabel(label);
    await expect(option).not.toBeChecked();
    await option.check();
  }
  await run.click();
  await expect(dialog.getByText('Passed', { exact: true })).toHaveCount(5, { timeout: 20000 });
  await expect(dialog).toContainText('Stored settings read back consistently');
  await dialog.screenshot({ path: 'test-results/v20-check-' + width + '.png' });
  await dialog.getByText('Preview check report').click();
  const preview = await dialog.locator('pre').textContent();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const pending = page.waitForEvent('download');
  await btn(page, 'Save check report').click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe('vkb-check-v20.json');
  const text = await readFile(await file.path(), 'utf8');
  expect(text).toBe(preview);
  expect(text).not.toMatch(/Gladiator|EVO|serial|usbId|profileName|unit|token|productName|11223344/);
  const report = JSON.parse(text);
  expect(report).toMatchObject({ version: expect.any(String), format: 'V20', slot: 0, slotsRequested: 2,
    usbFirmware: '2.20.C', hardwareType: 17, bytes: 6144, productId: 512 });
  expect(report.inputs).toContainEqual(expect.objectContaining({ id: 1, minBytes: 63 }));
  expect(report.descriptors).toContainEqual(expect.objectContaining({ id: 89, kind: 'feature', bytes: 128 }));
  expect(await status(page)).toMatchObject({ open: false, bankReads: 2, bankWrites: 0, unitReads: 2, activations: [], sent: 0,
    transfers: [], restarts: 0, calibration: [], commands: [], reads: [0, 3072, 0, 3072, 0, 9216, 0, 3072, 0, 9216] });
  await btn(page, 'Close dialog').click();
  await expect(axis).toHaveValue('6.4');
  await btn(page, 'Macros').click();
  await expect(btn(page, 'Review macro write')).toBeDisabled();
  await btn(page, 'Macro files').click();
  await expect(page.getByRole('dialog')).toContainText('No local macro files or backups yet.');
});

test('V20 check stops at changed settings and stays available for a fresh check', async ({ page }) => {
  await read(page, 2);
  await btn(page, 'Controller check').click();
  await expect(page.getByLabel('Include macro bank')).toBeDisabled();
  await invoke(page, 'v20Drift');
  await btn(page, 'Run read-only checks').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('stored V20 records changed');
  await expect(dialog.getByText('Skipped', { exact: true })).toHaveCount(2);
  expect(await status(page)).toMatchObject({ reads: [0, 9216, 0, 9216], bankReads: 0, unitReads: 0, open: false, sent: 0 });
  await invoke(page, 'v20Swap');
  await btn(page, 'Run read-only checks').click();
  await expect(dialog.getByRole('alert')).toContainText('Reconnect the original controller');
  expect(await status(page)).toMatchObject({ reads: [0, 9216, 0, 9216], bankReads: 0, unitReads: 0, open: false, sent: 0 });
});
