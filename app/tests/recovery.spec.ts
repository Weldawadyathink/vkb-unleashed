import { expect, test, type Page } from '@playwright/test';
import { virtualUsb, invoke } from './usbFixture';

const buttons = (page: Page) => (name: string) => page.getByRole('button', { name, exact: true });

test('download a multi-profile recovery archive and restore local copies in a fresh workspace', async ({ page }) => {
  const get = buttons(page);
  await page.goto('/?demo&tab=diagnostics');
  await get('Read device info').click();
  await expect(page.getByText(/Includes stored profiles in slots 0, 2/)).toBeVisible();
  const file = page.waitForEvent('download');
  await get('Export recovery ZIP').click();
  const zip = await file;
  expect(zip.suggestedFilename()).toMatch(/-recovery-.*\.zip$/);
  await page.goto('/');
  await page.getByRole('button', { name: /Profile library/ }).click();
  const picker = page.getByLabel('Choose recovery ZIP');
  await picker.setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.alloc(4096) });
  await expect(page.getByRole('dialog')).toContainText('Choose an unmodified');
  await picker.setInputFiles(await zip.path());
  await expect(page.getByRole('dialog')).toContainText('slot-2.cfg');
  await expect(page.getByRole('dialog')).toContainText('macros.mcr');
  await get('Import copies').click();
  await expect(page.getByText('Demo · Gladiator EVO R · Slot 2')).toBeVisible();
  await expect(get('Profiles (2)')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close dialog' }).click();
  await page.goto('/?demo&tab=macros');
  await get('Macro files').click();
  await expect(page.getByText('Demo · Gladiator EVO R · Macros', { exact: true })).toBeVisible();
});

test('slot reset cannot use a zero selection and refreshes the inventory after restart', async ({ page }) => {
  await page.goto('/?demo&tab=calibrate');
  await page.setViewportSize({ width: 390, height: 890 });
  const get = buttons(page);
  await get('Restore defaults').click();
  await get('Read onboard inventory').click();
  await get('Selected slots').click();
  const reset = get('Restore factory settings');
  await expect(reset).toBeDisabled();
  await page.getByLabel('Slot 2', { exact: true }).check();
  await expect(reset).toBeEnabled();
  await page.screenshot({ path: 'test-results/reset-mobile.png' });
  await reset.click();
  await expect(page.getByRole('heading', { name: 'Last operation' })).toBeVisible();
  await get('Restore defaults').click();
  await get('Read onboard inventory').click();
  await expect(page.getByText(/Profile slots to back up · 0\./)).toBeVisible();
  await get('Selected slots').click();
  await expect(page.getByLabel('Slot 2', { exact: true })).toHaveCount(0);
});

test('a device factory reset saves a verified ZIP and needs informed, typed confirmation', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=calibrate');
  const get = buttons(page);
  await get('Connect controller').click();
  await get('Restore defaults').click();
  const reset = get('Restore factory settings');
  await expect(reset).toBeDisabled();
  await page.getByLabel(/I understand the risks/).check();
  await page.getByLabel('Type RESET to confirm').fill('RESET');
  await get('Read onboard inventory').click();
  await expect(reset).toBeDisabled();
  await page.getByLabel(/I understand the risks/).check();
  await page.getByLabel('Type RESET to confirm').fill('RESET');
  const download = page.waitForEvent('download');
  await reset.click();
  expect((await download).suggestedFilename()).toMatch(/-recovery-.*\.zip$/);
  await expect(page.getByRole('heading', { name: 'Last operation' })).toBeVisible({ timeout: 9000 });
  expect(await invoke(page, 'state')).toMatchObject({ commands: [{ name: 'profile', arg: 0 }, { name: 'defaults', arg: 0 }] });
});
