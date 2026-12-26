import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 960 });
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  await invoke(page, 'v20Axes');
  await page.evaluate(async () => {
    const [device] = await navigator.hid.getDevices();
    device.collections.push({ usagePage: 1, usage: 4, inputReports: [{ reportId: 2, items: [
      { reportCount: 1, reportSize: 16, logicalMinimum: 0, logicalMaximum: 1023, usages: [0x200bf], isAbsolute: true },
    ] }] });
    (window as any).extraAxis = (n: number) => {
      const data = new DataView(new ArrayBuffer(2));
      data.setUint16(0, n, true);
      device.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 2, device, data }));
    };
  });
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  await btn('Choose controller').click();
  await btn('Check generation').click();
  await btn('Read V20 records').click();
  await expect(btn('Watch axes')).toBeEnabled();
  const before = await invoke(page, 'features');
  await btn('Watch axes').click();
  await expect(page.getByText('Live slot 0', { exact: true })).toBeVisible();
  return { before, btn, emit: (n: number) => page.evaluate(n => (window as any).extraAxis(n), n) };
}

for (const width of [390, 1440]) test('V20 live travel follows the saved bindings and running slot at ' + width, async ({ page }) => {
  const { before, btn, emit } = await open(page, width);
  const bar = page.getByRole('meter', { name: 'Travel for output 32' });
  const live = page.locator('.ng-live');
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await expect(live).toContainText('Matched 2 of 3');
  await expect(live).toContainText('Input 6 · Report 2');
  await expect(page.getByRole('meter', { name: 'Travel for output 1', exact: true })).toBeVisible();
  await expect(btn('Review write')).toHaveCount(0);
  await emit(0);
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await emit(1023);
  await expect(live).toContainText('0.0–100.0%');
  await btn('Edit output 32 · Toe brake').click();
  await expect(field('Logical axis')).toHaveValue('32');
  await expect(field('Virtual axis')).toHaveValue('6');
  await expect(field('HID usage index')).toHaveValue('21');
  await field('HID usage index').selectOption({ label: '31 · Anti-torque' });
  await field('Resolution (bits)').fill('12');
  await field('Resolution (bits)').blur();
  await emit(512);
  await expect(bar).toHaveAttribute('aria-valuenow', '50');
  await expect(btn('Edit output 32 · Toe brake')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Edit output 32 · Anti-torque' })).toHaveCount(0);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await live.screenshot({ path: 'test-results/v20-axes-' + width + '.png' });
  await btn('Clear ranges').click();
  await expect(bar).toHaveCount(0);
  await emit(256);
  await expect(live).toContainText('25.0–25.0%');
  await invoke(page, 'v20Active', 2);
  await expect(page.getByText(/Slot 2 is running.*editing slot 0/)).toBeVisible();
  await emit(0);
  await expect(bar).toHaveCount(0);
  await invoke(page, 'v20Active', 0);
  await expect(live).toContainText('Waiting for input');
  await emit(1023);
  await expect(live).toContainText('100.0–100.0%');
  await live.getByText(/Unmatched outputs/).click();
  await expect(live.getByText('Unknown HID usage')).toBeVisible();
  await btn('2 · HID index 63').click();
  await expect(field('HID usage index')).toHaveValue('63');
  await expect(field('HID usage index').locator('option:checked')).toHaveText('Stored value 63');
  await btn('Curves').click();
  await expect(bar).toHaveAttribute('aria-valuenow', '100');
  await btn('Routing').click();
  await expect(btn('Stop watching')).toBeVisible();
  await btn('Buttons').click();
  await expect(btn('Watch buttons')).toBeEnabled();
  expect(await invoke(page, 'features')).toBe(before);
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, commands: [], activations: [], writes: 0, transfers: [] });
});

test('V20 live axes stop on disconnect, even when a second joystick was reporting', async ({ page }) => {
  const { btn, emit } = await open(page, 1300);
  await emit(512);
  await expect(page.getByRole('meter', { name: 'Travel for output 32' })).toBeVisible();
  await invoke(page, 'disconnect');
  await expect(btn('Stop watching')).toHaveCount(0);
  await expect(page.locator('.ng-live')).toHaveCount(0);
  await expect(page.getByText(/USB disconnected|Controller disconnected/)).toBeVisible();
});
