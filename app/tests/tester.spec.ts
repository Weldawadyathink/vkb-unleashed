import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { savePlot } from './traceImage';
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
  await button('Timing').click();
  await expect(page.getByRole('table', { name: 'Interval distribution' })).toBeVisible();
  await expect(page.getByLabel('Timing report')).toHaveValue('1');
  await expect(page.getByText('Jitter', { exact: true })).toBeVisible();
  const intervalFile = page.waitForEvent('download');
  await button('Export intervals').click();
  const intervals = await readFile(await (await intervalFile).path(), 'utf8');
  expect(intervals).toMatch(/^interval,report_id,duration_ms\r\n1,1,\d+\.\d{3}/);
  expect(intervals).not.toContain('hex_data');
  await check();
  if (process.env.VKB_SCREENSHOTS) await page.screenshot({ path: 'test-results/timing-' + width + '.png', fullPage: true });
  await button('Axis plots').click();
  await button('Mark reference').click();
  await page.getByLabel('Choose traces independently').check();
  await page.getByLabel('3 · Z', { exact: true }).check();
  await expect(page.getByRole('img', { name: 'Input history' }).locator('path[stroke]')).toHaveCount(3);
  await savePlot(page, 'axes', 3, 'usb-' + width);
  const plotted = page.waitForEvent('download');
  await button('Save traces CSV').click();
  const points = await readFile(await (await plotted).path(), 'utf8');
  expect(points).toContain(',1,USB,3,25.006');
  expect(points).not.toMatch(/Gladiator|,USB,4,/);
  await check();
  await button('Resume').click();
  await button('Event log').click();
  await expect(page.locator('tbody')).toContainText('Release');
  const log = page.waitForEvent('download');
  await button('Save events CSV').click();
  const events = await readFile(await (await log).path(), 'utf8');
  expect(events).toMatch(/,1,USB,Button 1,Press,\r\n.*?,1,USB,Button 1,Release,\d/);
  expect(events).not.toMatch(/Gladiator|hex_data/);
  await button('USB reports').click();
  await expect(page.getByRole('table')).toContainText('0x59');
  await check();
  const json = page.waitForEvent('download');
  await button('Export descriptor').click();
  const descriptor = JSON.parse(await readFile(await (await json).path(), 'utf8'));
  expect(descriptor).toMatchObject({ vendorId: 0x231d, productId: 0x200 });
  expect(Object.keys(descriptor).sort()).toEqual(['collections', 'productId', 'vendorId']);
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
  await button('Timing').click();
  await expect(page.getByText('Game input sampling', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Timing report')).toHaveCount(0);
  await button('Axis plots').click();
  await savePlot(page, 'axes', 2, 'gamepad');
  await page.getByLabel('Choose traces independently').check();
  await page.getByLabel('1 · Axis 1', { exact: true }).uncheck();
  await page.getByLabel('2 · Axis 2', { exact: true }).uncheck();
  await expect(button('Save traces CSV')).toBeDisabled();
  await expect(button('Save plot PNG')).toBeDisabled();
  await button('Timing').click();
  await expect(button('Export intervals')).toBeEnabled();
  await button('Reset test').click();
  await page.evaluate(() => { (window as any).pad.connected = false; });
  await expect(page.locator('.connection')).toHaveText('Disconnected');
  await button('Controllers').click();
  await expect(page.getByText('Waiting for a controller…')).toBeVisible();
});

test('selecting one virtual joystick keeps other reports in the USB capture and replay', async ({ page }) => {
  await page.addInitScript(() => {
    const device = Object.assign(new EventTarget(), {
      productName: 'Virtual pair', vendorId: 0x231d, productId: 0x1234, opened: false,
      collections: [1, 2].map(reportId => ({ usagePage: 1, usage: 4, inputReports: [{ reportId, items: [
        { reportSize: 1, reportCount: 8, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90008 },
      ] }] })),
      open: async () => { device.opened = true; }, close: async () => { device.opened = false; },
    });
    Object.defineProperty(navigator, 'hid', { value: Object.assign(new EventTarget(), { getDevices: async () => [device] }) });
    Object.assign(window, { virtualInputs() {
      for (const [reportId, pressed] of [[1, 1], [2, 1], [2, 0]]) device.dispatchEvent(
        Object.assign(new Event('inputreport'), { reportId, data: new DataView(Uint8Array.of(pressed).buffer) }));
    } });
  });
  const button = await open(page, 1050);
  await page.getByRole('button', { name: /Virtual pair.*Interface/ }).click();
  await page.getByLabel('Show controls').selectOption('1');
  await button('Capture').click();
  await page.evaluate(() => (window as any).virtualInputs());
  await expect(button('Button 1 · 0x01')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Button 1 · 0x02')).toHaveCount(0);
  await button('Stop capture').click();
  const replay = page.waitForEvent('download');
  await button('Save replay').click();
  const data = await readFile(await (await replay).path());
  expect(data.toString()).toMatch(/,1,01\r\n[\d.]+,2,01\r\n[\d.]+,2,00$/);
  page.once('dialog', d => d.accept());
  await button('Controllers').click();
  await page.getByLabel('Choose input recording').setInputFiles({
    name: 'pair.vkbtest', mimeType: 'application/octet-stream', buffer: data,
  });
  await button('Event log').click();
  if (await button('Last sample').isEnabled()) await button('Last sample').click();
  await expect(page.locator('tbody')).toContainText('Button 1 · 0x02');
  await expect(page.locator('tbody')).toContainText('Release');
});
