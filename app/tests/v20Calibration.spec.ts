import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const state = (page: Page) => invoke(page, 'v20Status');
async function read(page: Page, single = true) {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20', single);
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  await button(page, 'Choose controller').click();
  await button(page, 'Check generation').click();
  await button(page, 'Read V20 records').click();
}

async function approve(page: Page) {
  await button(page, 'Calibrate axes').click();
  const begin = button(page, 'Start full calibration');
  await expect(begin).toBeDisabled();
  await page.getByLabel('Type CALIBRATE to confirm').fill('CALIBRATE');
  await expect(begin).toBeDisabled();
  await page.getByLabel(/I have a separate backup/).check();
  await begin.click();
}

async function start(page: Page) {
  await read(page);
  await approve(page);
  await expect(page.getByRole('meter', { name: 'X', exact: true })).toHaveAttribute('aria-valuenow', '2048');
  expect(await state(page)).toMatchObject({ open: true, calibration: [2], transfers: [], restarts: 0 });
  const lock = await page.evaluate(() => navigator.locks.request('vkb-unleashed:usb', { ifAvailable: true }, l => !!l));
  expect(lock).toBe(false);
  await page.keyboard.press('Escape');
  await expect(button(page, 'Close dialog')).toBeDisabled();
  await expect(button(page, 'Finish calibration')).toBeDisabled();
}

test('V20 full calibration holds the lock and compares returned bytes after finish', async ({ page }) => {
  await start(page);
  await page.screenshot({ path: 'test-results/v20-calibration.png' });
  await page.getByLabel(/I moved every fitted axis/).check();
  await button(page, 'Finish calibration').click();
  await expect(page.getByText(/finish request was sent/)).toBeVisible();
  await expect(page.getByText(/Original records saved/)).toBeVisible();
  await expect.poll(() => state(page)).toMatchObject({ open: false, calibration: [2, 3], connected: true, transfers: [] });
  await button(page, 'Check after restart').click();
  await button(page, 'Verify stored settings').click();
  await expect(page.getByText(/Review changes from before calibration/)).toBeVisible();
  await expect(page.locator('.ng-changes')).toContainText('0x346');
  await button(page, 'Open fresh read').click();
  await expect(button(page, 'Calibrate axes')).toBeEnabled();
  await expect(button(page, 'Review write')).toBeDisabled();
});

test('V20 cancellation requires confirmation, checks both records and permits editing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await start(page);
  await page.screenshot({ path: 'test-results/v20-calibration-small.png' });
  expect(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button(page, 'Cancel calibration').click();
  await button(page, 'Keep calibrating').click();
  expect((await state(page)).calibration).toEqual([2]);
  await button(page, 'Cancel calibration').click();
  await button(page, 'Cancel and check').click();
  await expect(page.getByText(/Calibration cancelled.*Both records match/)).toBeVisible();
  expect(await state(page)).toMatchObject({ open: false, calibration: [2, 260], restarts: 0, transfers: [] });
  await page.getByLabel('Anti-deadzone (%)').fill('4.8');
  await expect(button(page, 'Calibrate axes')).toBeDisabled();
  await expect(button(page, 'Review write')).toBeEnabled();
});

test('V20 disconnect exits the guided session without sending a finish or retry', async ({ page }) => {
  await start(page);
  await invoke(page, 'disconnect');
  await expect(page.getByRole('alert')).toContainText('Calibration is unconfirmed');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, 'Review write')).toHaveCount(0);
  await expect(button(page, 'Restart controller')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ open: false, calibration: [2], restarts: 0, transfers: [] });
  const lock = await page.evaluate(() => navigator.locks.request('vkb-unleashed:usb', { ifAvailable: true }, l => !!l));
  expect(lock).toBe(true);
});

test('V20 calibration requires a single primary setup and an unchanged controller', async ({ page }) => {
  await read(page, false);
  await expect(page.getByText(/only the primary profile/)).toBeVisible();
  await expect(button(page, 'Calibrate axes')).toHaveCount(0);
  await button(page, 'Open another pair').click();
  await invoke(page, 'v20', true);
  await button(page, 'Choose controller').click();
  await button(page, 'Check generation').click();
  await button(page, 'Read V20 records').click();
  await expect(button(page, 'Calibrate axes')).toBeEnabled();
  await invoke(page, 'v20Drift');
  await approve(page);
  await expect(page.getByRole('alert')).toContainText('No calibration command was sent');
  expect(await state(page)).toMatchObject({ open: false, calibration: [], restarts: 0, transfers: [] });
});
