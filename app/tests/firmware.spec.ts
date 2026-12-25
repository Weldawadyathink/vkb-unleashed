import { expect, test } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

for (const width of [1440, 390]) test('firmware rehearsal checks model and restart at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  await page.goto('/?demo&tab=firmware');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Choose firmware file').setInputFiles({ name: 'firmware.vkb', buffer: Buffer.alloc(82608), mimeType: 'application/octet-stream' });
  await expect(page.getByText(/SHA-256 mismatch/)).toBeVisible();
  await button('Rehearse update').click();
  await button('Restart without installing').click();
  await expect(page.locator('.work-page')).toContainText('Restarted without changing firmware.');
  await button('Rehearse update').click();
  await expect(button('Run rehearsal')).toBeDisabled();
  await page.getByRole('textbox', { name: 'Confirm firmware model' }).fill('demo');
  await button('Run rehearsal').click();
  await expect(page.locator('.work-page')).toContainText('Rehearsal passed.');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('home recovery restarts an existing bootloader without installing firmware and checks the unit', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'bootMode');
  await page.getByRole('button', { name: 'Firmware recovery' }).click();
  await page.getByRole('button', { name: 'Restart without an update' }).click();
  await page.getByRole('button', { name: 'Restart controller' }).click();
  await page.getByRole('button', { name: 'Verify restart' }).click();
  await expect(page.getByRole('dialog', { name: 'Firmware recovery' })).toContainText('Firmware 2.20.C verified');
  expect(await invoke(page, 'state')).toMatchObject({ prepared: false, restarted: true, pages: 0, open: false });
});

const archive = process.env.VKB_FIRMWARE_ZIP;
for (const different of [false, true]) test('regular WebHID update with the official archive, different bootloader = ' + different, async ({ page }) => {
  test.skip(!archive, 'Set VKB_FIRMWARE_ZIP to the official 2.20.C archive to exercise the full path.');
  test.setTimeout(35000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const width = different ? 390 : 1440;
  await page.setViewportSize({ width, height: 920 });
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await page.getByLabel('Choose firmware file').setInputFiles(archive!);
  const model = page.getByRole('combobox', { name: 'Firmware image', exact: true });
  await expect(model.locator('option')).toHaveCount(2);
  await model.selectOption({ index: 1 });
  await expect(page.getByText('Digest matched')).toBeVisible();
  const start = button('Back up and start bootloader');
  await expect(start).toBeDisabled();
  await page.getByLabel(/I checked the hardware/).check();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/update-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if (different) await invoke(page, 'wrongBoot');
  const file = page.waitForEvent('download');
  await start.click();
  expect((await file).suggestedFilename()).toMatch(/-recovery-.*\.zip$/);
  await button('Select bootloader').click();
  if (different) {
    await expect(page.locator('dialog[open]')).toContainText(/another controller/);
    expect(await invoke(page, 'state')).toMatchObject({ prepared: false, pages: 0, bootOpen: false });
  } else {
    await expect(button('Erase and install')).toBeDisabled();
    await page.getByRole('textbox', { name: 'Confirm firmware model' }).fill('Gladiator EVO');
    await button('Erase and install').click();
    await expect(page.locator('.work-page')).toContainText('Firmware 2.20.C verified after restart.', { timeout: 14000 });
    expect(await invoke(page, 'state')).toMatchObject({ prepared: true, restarted: true, pages: 303, open: true, bootOpen: false });
  }
  expect(errors).toEqual([]);
});
