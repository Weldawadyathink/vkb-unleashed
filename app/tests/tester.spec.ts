import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 942 });
  await page.goto('/');
  await page.getByRole('button', { name: /Controller tester/ }).click();
  return (name: string) => page.getByRole('button', { name, exact: true });
}

for (const width of [1440, 390]) test('USB-only inspection, sampling and unplug at ' + width, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await virtualUsb(page);
  const button = await open(page, width);
  const check = async () => expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await invoke(page, 'cancel');
  await button('Choose USB device').click();
  await expect(button('Choose USB device')).toBeEnabled();
  await page.getByRole('button', { name: /Gladiator EVO R.*Interface/ }).click();
  await expect(page.getByRole('meter', { name: 'X', exact: true })).toHaveAttribute('aria-valuenow', '2048');
  await button('Capture').click();
  await invoke(page, 'trigger', true);
  await expect(button('Button 1')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/tester-' + width + '.png', fullPage: true });
  await check();
  await invoke(page, 'trigger', false);
  await button('Stop capture').click();
  await button('Pause').click();
  await button('Axis plots').click();
  await button('Mark reference').click();
  await page.getByLabel('Choose traces independently').check();
  await page.getByLabel('3 · Z', { exact: true }).check();
  await expect(page.getByRole('img', { name: 'Input history' }).locator('polyline')).toHaveCount(3);
  await check();
  await button('Resume').click();
  await button('Event log').click();
  await expect(page.locator('tbody')).toContainText('Release');
  await button('USB reports').click();
  await expect(page.getByRole('table')).toContainText('0x59');
  await check();
  const json = page.waitForEvent('download');
  await button('Export descriptor').click();
  const descriptor = JSON.parse(await readFile(await (await json).path(), 'utf8'));
  expect(descriptor).toMatchObject({ vendorId: 0x231d, productId: 0x200 });
  expect(Object.keys(descriptor).sort()).toEqual(['collections', 'productId', 'productName', 'vendorId']);
  await invoke(page, 'disconnect');
  await expect(page.locator('.connection')).toHaveText('Disconnected');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /CSV/ }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain('time_ms,report_id,hex_data');
  expect(csv.split('\r\n').length).toBeGreaterThan(2);
  page.once('dialog', dialog => dialog.accept());
  await button('Controllers').click();
  await button('Home').click();
  expect(await invoke(page, 'state')).toMatchObject({ open: false, writes: 0, commands: [] });
  expect(errors).toEqual([]);
});

test('gamepad without WebHID tracks analog levels, handles idle and resets', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hid', { configurable: true, value: undefined });
    const pad = { index: 1, id: 'Pilot stick', connected: true, axes: [0, -0.25], buttons: [{ pressed: true, value: 0.7 }] };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [null, pad] });
    Object.assign(window, { pad });
  });
  const button = await open(page, 390);
  await page.getByRole('button', { name: /Pilot stick/ }).click();
  await expect(page.getByText(/70% input/)).toBeVisible();
  await expect(page.getByRole('meter', { name: 'Axis 2' })).toHaveAttribute('aria-valuenow', '-0.25');
  await button('Pause').click();
  await page.evaluate(() => { (window as any).pad.axes[1] = 0.75; });
  await button('Resume').click();
  await expect(page.getByRole('meter', { name: 'Axis 2' })).toHaveAttribute('aria-valuenow', '0.75');
  await button('Reset test').click();
  await page.evaluate(() => { (window as any).pad.connected = false; });
  await expect(page.locator('.connection')).toHaveText('Disconnected');
  await button('Controllers').click();
  await expect(page.getByText('Waiting for a controller…')).toBeVisible();
});
