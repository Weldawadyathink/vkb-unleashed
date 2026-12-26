import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const ngFolder = process.env.VKB_FIRMWARE_NG;
const archive = process.env.VKB_FIRMWARE_ZIP;
const ngInput = async () => ({ name: 'renamed.vkb', mimeType: 'application/octet-stream',
  buffer: await readFile(join(ngFolder!, '_BlackBox_MK2_GF_MCG_ULT_v2_03_8 NG.vkb')) });

for (const width of [1440, 390, 320]) test('find firmware before connecting a controller · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 890 });
  await virtualUsb(page);
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const select = (name: string) => page.getByRole('combobox', { name, exact: true });
  const dialog = page.getByRole('dialog', { name: 'Firmware guide' });
  const fits = async () => expect(await dialog.evaluate(el => {
    const body = el.querySelector('.modal-body')!;
    return [body.scrollWidth <= body.clientWidth, document.documentElement.scrollWidth <= window.innerWidth];
  })).toEqual([true, true]);
  await button('Firmware guide').click();
  await select('Device family').selectOption('0');
  await select('Controls beside the base throttle').selectOption('1');
  await select('Grip connection').selectOption('1');
  await expect(dialog).toContainText('_Gladiator_EVO_OTA_v2_20_C.vkb');
  await expect(dialog).toContainText('Requires an Omni Throttle adapter.');
  await page.screenshot({ path: 'test-results/fw-guide-' + width + '.png', fullPage: true });
  await fits();
  await select('Device family').selectOption('2');
  await expect(dialog).not.toContainText('Gladiator_EVO');
  await select('Box and boot button').selectOption('1');
  await dialog.getByRole('button', { name: /Show more/ }).click();
  await expect(dialog.locator('details')).toHaveCount(13);
  await select('Device family').selectOption({ label: 'First-generation controllers' });
  await select('Original controller or board').selectOption({ label: 'Vintage Mamba' });
  await expect(dialog.locator('details')).toHaveCount(2);
  await expect(dialog).toContainText('__MambaVintage_MCG_Pro_v2_20_C.vkb');
  await select('Original controller or board').selectOption({ label: 'NJoy32 board' });
  await expect(dialog.locator('details')).toHaveCount(1);
  await expect(dialog).toContainText('The platform name alone cannot identify this board');
  await expect(dialog).toContainText('__NJoy32_v2_20_C.vkb');
  await fits();
  await button('Catalog').click();
  await select('Collection').selectOption('Developer');
  await page.getByLabel('Find firmware').fill('STECS COSMO');
  await expect(dialog).toContainText('_STECS_COSMO_R_v2_22_9.vkb');
  await fits();
  await select('Collection').selectOption('Historical image');
  await page.getByLabel('Find firmware').fill('KingCobra 0.92b');
  await expect(dialog.locator('details')).toHaveCount(1);
  await expect(dialog).toContainText('KingCobra(I)_v0_92b.vkb');
  await expect(dialog).toContainText('Original package');
  await expect(dialog).toContainText('Installation and recovery are unsupported');
  await fits();
  await select('Collection').selectOption('Historical package');
  await page.getByLabel('Find firmware').fill('BlackBox 2.02.0');
  await expect(dialog.locator('details')).toHaveCount(1);
  await expect(dialog).toContainText('BB_GF_MCG-U_v2_02_0.zip');
  await expect(dialog).toContainText('_BlackBox_MK2_GF_MCG_Ultimate_Twist_v2_02_0.vkb');
  await expect(dialog).toContainText('No files were unpacked');
  await fits();
  await button('Check files').click();
  await page.getByLabel('Files to check').setInputFiles([0, 1].map(n => ({
    name: 'unknown'.repeat(20) + n + '.vkb', mimeType: 'application/octet-stream', buffer: Buffer.from('test'),
  })));
  await expect(dialog).toContainText('0 of 2 matched');
  await expect(dialog).toContainText('No catalog match');
  await dialog.locator('summary').last().click();
  await expect(dialog).toContainText('Same contents as file 1');
  await fits();
  await button('Clear results').click();
  await expect(dialog.locator('details')).toHaveCount(0);
  await button('Close dialog').click();
  expect(await invoke(page, 'state')).toMatchObject({ open: false, prepared: false, pages: 0, commands: [] });
});

test('checks the whole release ZIP, an archived V20 image and duplicate data locally', async ({ page }) => {
  test.skip(!archive || !ngFolder);
  await page.goto('/?firmware');
  await page.getByRole('button', { name: 'Check files' }).click();
  const input = await ngInput();
  await page.getByLabel('Files to check').setInputFiles([
    input, { ...input, name: 'copy.vkb' }, { ...input, name: 'older.zip', buffer: await readFile(archive!) },
  ]);
  const dialog = page.getByRole('dialog', { name: 'Firmware guide' });
  await expect(dialog).toContainText('3 of 3 matched');
  await expect(dialog).toContainText('supplied name differs');
  await expect(dialog).toContainText('Archived V20 test firmware');
  await expect(dialog).toContainText('2.03.8');
  await expect(dialog).toContainText('Release archive');
  await dialog.locator('summary').nth(2).click();
  await expect(dialog).toContainText('v2_20_C.zip');
  await expect(dialog.getByRole('button', { name: /bootloader|install|recovery/i })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/fw-known.png' });
});

test('a dropped file opens only the guide and leaves no stale file on the next visit', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').waitFor();
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['unknown'], 'dropped.VKB'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }));
  });
  await expect(page.getByRole('dialog')).toContainText('dropped.VKB');
  await button('Close dialog').click();
  await button('Firmware guide').click();
  await button('Check files').click();
  await expect(page.getByRole('dialog')).not.toContainText('dropped.VKB');
});

test('archived images never authorize bootloader recovery', async ({ page }) => {
  test.skip(!ngFolder);
  await virtualUsb(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Firmware recovery' }).click();
  await page.getByLabel('Choose firmware file').setInputFiles(await ngInput());
  await expect(page.getByText(/archived V20 test firmware/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose bootloader for recovery' })).toHaveCount(0);
  expect(await invoke(page, 'state')).toMatchObject({ open: false, prepared: false, pages: 0, commands: [] });
});

test('identifies old RAR, ZIP and image files by contents with no USB or recovery action', async ({ page }) => {
  const folder = process.env.VKB_FIRMWARE_HISTORY;
  test.skip(!folder);
  await virtualUsb(page);
  await page.setViewportSize({ width: 390, height: 890 });
  await page.goto('/?firmware');
  await page.getByRole('button', { name: 'Check files' }).click();
  const dialog = page.getByRole('dialog');
  const files = await Promise.all(['BB_GF_MCG-U_v2_02_0.zip', 'rud_v01_11.rar', 'KingCobra(I)_v0_92b.vkb'].map(async (file, i) =>
    ({ name: 'renamed-' + i + '.vkb', mimeType: 'application/octet-stream', buffer: await readFile(join(folder!, file)) })));
  await page.getByLabel('Files to check').setInputFiles(files);
  await expect(dialog).toContainText('3 of 3 matched the catalog');
  await expect(dialog).toContainText('No files were unpacked');
  await expect(dialog).toContainText('1.11 · Historical package');
  await expect(dialog).toContainText('0.92b · Historical image');
  await expect(dialog.getByRole('button', { name: /bootloader|install|recovery/i })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/fw-history.png' });
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Firmware recovery' }).click();
  await page.getByLabel('Choose firmware file').setInputFiles(files[2]);
  await expect(page.getByText(/This is historical firmware/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose bootloader for recovery' })).toHaveCount(0);
  expect(await invoke(page, 'state')).toMatchObject({ open: false, prepared: false, pages: 0, commands: [] });
});
