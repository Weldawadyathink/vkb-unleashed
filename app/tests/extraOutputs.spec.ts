import { expect, test, type Page } from '@playwright/test';
import { brakeProfile } from './brakeFixture';
import { loadBlockFile, withFixedCrc } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { logicalAxisBase } from '../src/core/schema';
import { virtualUsb } from './usbFixture';

async function secondJoystick(page: Page, b: Uint8Array, max: number) {
  await page.evaluate(async ({ data, max }) => {
    const [device] = await navigator.hid.getDevices();
    (device as any).peer.flash = new Uint8Array(data);
    device.collections.push({ usagePage: 1, usage: 4, inputReports: [{ reportId: 2, items: [
      { reportCount: 2, reportSize: 16, logicalMinimum: 0, logicalMaximum: max, usages: [0x10034, 0x10033], isAbsolute: true },
    ] }] });
    (window as any).emitExtra = (n: number) => {
      const view = new DataView(new ArrayBuffer(4));
      view.setUint16(0, max - n, true);
      view.setUint16(2, n, true);
      device.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 2, device, data: view }));
    };
  }, { data: [...withFixedCrc(b)], max });
  return (n: number) => page.evaluate(n => (window as any).emitExtra(n), n);
}

for (const width of [1400, 390]) test('second joystick travel, stale indicators and per-axis rest sampling at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  await virtualUsb(page);
  await page.goto('/?tab=setup');
  const b = demoBlock();
  b[0x1e] = 8;
  for (const [n, usage] of [[8, 3], [9, 4]]) b.set([0x36, usage, 12], logicalAxisBase(n));
  const emit = await secondJoystick(page, b, 4095);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  const axis = (n: number) => page.getByRole('group', { name: new RegExp('^Output ' + n + ' ·') });
  await expect(axis(9)).toBeVisible();
  await expect(axis(1).getByRole('meter')).toBeVisible();
  await emit(0);
  await expect(axis(9).getByRole('meter')).toHaveAttribute('aria-valuenow', '0');
  await expect(axis(10).getByRole('meter')).toHaveAttribute('aria-valuenow', '100');
  await emit(4095);
  await expect(axis(9)).toContainText('0.0–100.0%');
  await expect(axis(9)).toContainText('Report 2');
  await button('9 · Rot X').click();
  await expect(axis(9)).toBeFocused();
  await expect(axis(9)).toContainText('Paused', { timeout: 3500 });
  await expect(axis(1)).not.toContainText('Paused');
  await emit(4095);
  await expect(axis(9)).not.toContainText('Paused');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await axis(9).screenshot({ path: 'test-results/extra-output-' + width + '.png' });
  await button('Tune deadzones').click();
  await button('Measure rest · 3 s').click();
  await expect(button('Measuring…')).toBeVisible();
  await emit(4095);
  await emit(2048);
  const group = page.locator('.tune-axis').filter({ hasText: '9 · Rot X' });
  await expect(group).toContainText('Report 2 · Observed 50.01–100.00%', { timeout: 5200 });
  await button('Cancel').click();
  await button('Open axis 9').click();
  await expect(button('Axis 9')).toHaveAttribute('aria-pressed', 'true');
  await emit(1024);
  await expect(page.getByText('Report 2 · 1024 · 25.0%', { exact: true })).toBeVisible();
  await expect(page.getByText(/Report 2 · 1024 · 25.0% · Paused/)).toBeVisible({ timeout: 3500 });
});

for (const tab of ['link', 'calibrate']) test('watch ten-bit differential brakes on the second joystick in ' + tab, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 920 });
  await virtualUsb(page);
  await page.goto('/?tab=' + tab);
  const profile = loadBlockFile(new Uint8Array(await brakeProfile()));
  const emit = await secondJoystick(page, profile, 1023);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  if (tab === 'calibrate') {
    await button('Start calibration').click();
    await page.getByLabel(/I understand the risks/).check();
    await page.getByRole('dialog').getByRole('button', { name: 'Start calibration' }).click();
    await expect(page.getByRole('heading', { name: 'Calibration in progress' })).toBeVisible();
  } else await expect(page.getByText(/Yaw 7 · Input 8 · Outputs 9 and 10/)).toBeVisible();
  await expect(page.getByText('9 · Rot X · Waiting for input…', { exact: true })).toBeVisible();
  await emit(1023);
  const minus = page.getByRole('meter', { name: '9 · Rot X', exact: true });
  const plus = page.getByRole('meter', { name: '10 · Rot Y', exact: true });
  await expect(minus).toHaveAttribute('aria-valuenow', '100');
  await expect(plus).toHaveAttribute('aria-valuenow', '0');
  await emit(0);
  await expect(minus).toHaveAttribute('aria-valuenow', '0');
  await expect(plus).toHaveAttribute('aria-valuenow', '100');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await minus.locator('../..').screenshot({ path: 'test-results/extra-' + tab + '.png' });
  if (tab === 'calibrate') {
    await button('Cancel calibration').click();
    await button('Cancel and check').click();
    await expect(page.getByRole('main').getByText('Cancelled. Stored settings match the original.')).toBeVisible();
  }
});

for (const width of [390, 1440]) test('independent joystick statistics, pause, plots and reset at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  await virtualUsb(page);
  await page.goto('/?tab=live');
  const emit = await secondJoystick(page, loadBlockFile(new Uint8Array(await brakeProfile())), 1023);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await button('Report 2').click();
  await expect(page.getByText(/Waiting for joystick report 2/)).toBeVisible();
  await emit(0);
  const row = page.getByRole('row', { name: /9 · Rot X/ });
  await expect(row).toBeVisible();
  await emit(1023);
  await expect(row.getByRole('cell')).toHaveText(['9 · Rot X', '0', '1023', '100.0%', '511.5', '511.50']);
  const plane = page.getByRole('img', { name: 'Two-axis position trace' });
  await expect(plane.locator('circle').last()).toHaveAttribute('cx', '220');
  await expect(plane.locator('circle').last()).toHaveAttribute('cy', '0');
  await button('Report 1').click();
  await expect(row).toHaveCount(0);
  await button('Report 2').click();
  await expect(page.getByText('Report 2 · 2 samples · Paused', { exact: true })).toBeVisible({ timeout: 4000 });
  await emit(512);
  await expect(page.getByText('Report 2 · 3 samples', { exact: true })).toBeVisible();
  await button('Pause').click();
  await emit(800);
  await expect(page.getByText('Report 2 · 3 samples · Paused', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({ path: 'test-results/axis-plots-' + width + '.png' });
  await button('Resume fresh').click();
  await expect(page.getByText(/Waiting for joystick report 2/)).toBeVisible();
  await emit(198);
  await expect(row.getByRole('cell')).toHaveText(['9 · Rot X', '198', '198', '0.0%', '198.0', '0.00']);
  await button('Reset statistics').click();
  await expect(page.getByText(/Waiting for joystick report 2/)).toBeVisible();
});
