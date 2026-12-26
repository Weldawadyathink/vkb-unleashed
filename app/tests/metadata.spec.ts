import { test, expect, type Page } from '@playwright/test';
import { virtualUsb, invoke } from './usbFixture';

const button = (page: Page) => (name: string) => page.getByRole('button', { name, exact: true });
async function start(page: Page) {
  await virtualUsb(page);
  await page.goto('/?tab=diagnostics');
  await button(page)('Connect controller').click();
  await expect(page.locator('.connection')).toHaveText('Connected');
  return button(page);
}
const state = (page: Page) => page.evaluate(() => (window as any).stringTest.state());

test('USB labels link to physical lines and never send controller commands', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 930 });
  const get = await start(page);
  await get('Read device info').click();
  await expect(page.getByText('Cruise', { exact: true })).toBeVisible();
  await expect(page.getByText('Mk3', { exact: true })).toBeVisible();
  await expect(get('Read slot')).toBeDisabled();
  expect(await state(page)).toEqual({ opened: false, reads: [0, 7, 8, 10, 12, 13, 14, 15, 19, 20, 21, 22, 23, 24, 25, 26, 27] });
  await expect(page.getByText('Advertised', { exact: true })).toBeVisible();
  await get('Read button labels').click();
  await page.getByText(/3 button labels/).click();
  await page.screenshot({ fullPage: true, path: 'test-results/labels.png' });
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await get('10 · Fire missiles').click();
  await expect(get('Line 10 Fire missiles')).toHaveAttribute('aria-pressed', 'true');
  await expect(get('Line 57 Engine start')).toBeAttached();
  expect((await state(page)).opened).toBe(false);
  expect((await state(page)).reads).toEqual([
    0, 7, 8, 10, 12, 13, 14, 15, 19, 20, 21, 22, 23, 24, 25, 26, 27,
    0, ...Array.from({ length: 100 }, (_, i) => i + 100),
  ]);
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: true });
});

test('USB denial, ambiguity and failures leave HID connected and close descriptor handles', async ({ page }) => {
  const get = await start(page);
  for (const [mode, expected] of [
    ['cancel', 'No USB device selected'], ['other', 'same VKB product'], ['two', 'Multiple USB devices'],
    ['busy', 'cannot open'], ['fail', 'interrupted'], ['empty', 'did not return'],
  ]) {
    await page.evaluate(mode => (window as any).stringTest.mode(mode), mode);
    await get('Read device info').click();
    const failure = page.getByRole('dialog', { name: /complete operation/ });
    await expect(failure).toContainText(expected);
    await failure.getByRole('button', { name: 'Close', exact: true }).click();
    expect((await state(page)).opened).toBe(false);
  }
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: true });
});

test('a stored configuration can be read, exported and imported into a draft', async ({ page }) => {
  await page.goto('/?demo&tab=diagnostics');
  const get = button(page);
  await get('Read device info').click();
  await expect(page.getByRole('combobox', { name: 'Slot', exact: true })).toHaveValue('2');
  await get('Read slot').click();
  await expect(page.getByRole('heading', { name: 'Slot 2' })).toBeVisible();
  const download = page.waitForEvent('download');
  await get('Export .cfg').click();
  expect((await download).suggestedFilename()).toMatch(/slot-2.cfg$/);
  await get('Import settings').click();
  await get('Load into editor').click();
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  await get('Check now').click();
  await expect(page.getByText('The controller matches the last read.')).toBeVisible();
});

test('review cancellation, alternate write and readback through the WebHID transport', async ({ page }) => {
  const get = await start(page);
  await get('Axes').click();
  const field = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await field.fill('4.5');
  await get('Diagnostics').click();
  await expect(get('Review slot write')).toBeDisabled();
  await get('Read device info').click();
  await get('Review slot write').click();
  const review = page.getByRole('dialog', { name: 'Review slot 1' });
  await expect(review).toContainText('appears empty');
  await expect(get('Write slot 1')).toBeDisabled();
  await get('Cancel').click();
  await expect(review).toHaveCount(0);
  expect((await invoke(page, 'state')).writes).toBe(0);
  await get('Review slot write').click();
  await review.getByLabel(/I reviewed/).check();
  await get('Write slot 1').click();
  await expect(page.getByText('Slot 1 verified. Primary settings unchanged.')).toBeVisible({ timeout: 9000 });
  expect(await invoke(page, 'state')).toMatchObject({ writes: 1, open: true });
  await expect(get('Review slot write')).toBeDisabled();
  await get('Read device info').click();
  await expect(page.getByText('0, 1', { exact: true })).toBeVisible();
  await get('Read slot').click();
  await expect(page.getByRole('heading', { name: 'Slot 1' })).toBeVisible();
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  await get('Check now').click();
  await expect(page.getByText('The controller matches the last read.')).toBeVisible();
});

test('T-Link USB declaration informs the user and a conflicting declaration prevents output', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=link');
  const get = button(page);
  await get('Connect controller').click();
  await get('Check T-Link support').click();
  await expect(page.getByText(/controller advertises T-Link/)).toBeVisible();
  await expect(get('Start link')).toBeDisabled();
  await page.getByLabel(/My target supports T-Link/).check();
  await expect(get('Start link')).toBeEnabled();
  await page.getByLabel('Brake source').selectOption('key');
  await expect(get('Start link')).toBeDisabled();
  await page.evaluate(() => (window as any).stringTest.mode('unlinked'));
  await get('Check T-Link support').click();
  await expect(page.getByText(/does not advertise T-Link/)).toBeVisible();
  await expect(get('Start link')).toBeDisabled();
  await expect(page.getByLabel(/My target supports T-Link/)).toHaveCount(0);
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: true });
});

test('switch onboard profiles through WebHID without redirecting edits or uploading flash', async ({ page }) => {
  const get = await start(page);
  await invoke(page, 'onboard');
  await get('Read device info').click();
  await expect(page.getByText('Active slot 0', { exact: true })).toBeVisible();
  await get('Switch to slot 2').click();
  await expect(get('Activate slot 2')).toBeDisabled();
  await page.getByLabel(/I have checked this profile/).check();
  await page.getByLabel('Switch mode').selectOption('active');
  await expect(get('Activate slot 2')).toBeDisabled();
  await page.getByLabel('Switch mode').selectOption('temporary');
  await page.getByLabel(/I have checked this profile/).check();
  await get('Activate slot 2').click();
  await expect(page.getByText('Active slot 2', { exact: true })).toBeVisible();
  await expect(get('Read slot')).toBeDisabled();
  await expect(get('Review slot write')).toBeDisabled();
  expect(await invoke(page, 'active')).toEqual({ reported: 2, startup: 0, selector: 0, writes: 0 });
  await page.screenshot({ path: 'test-results/active-slot.png', fullPage: true });
  await get('Axes').click();
  await get('Open Diagnostics').click();
  await get('Switch to slot 0').click();
  await page.getByLabel('Switch mode').selectOption('active');
  await page.getByLabel(/I have checked this profile/).check();
  await get('Activate slot 0').click();
  await expect(page.getByText('Active slot 0', { exact: true })).toBeVisible();
  await expect(get('Review slot write')).toBeEnabled();
  expect((await invoke(page, 'state')).commands).toEqual([{ name: 'profile', arg: 0x52 }, { name: 'profile', arg: 0xa0 }]);
  expect(await invoke(page, 'active')).toEqual({ reported: 0, startup: 0, selector: 0, writes: 0 });
});

test('USB MultiDevice flag disables activating an onboard configuration', async ({ page }) => {
  const get = await start(page);
  await invoke(page, 'onboard');
  await page.evaluate(() => (window as any).stringTest.mode('multi'));
  await get('Read device info').click();
  await expect(page.getByText(/unavailable in MultiDevice/)).toBeVisible();
  await expect(get('Switch to slot 2')).toBeDisabled();
  expect((await invoke(page, 'state')).commands).toEqual([]);
});
