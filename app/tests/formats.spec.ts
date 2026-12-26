import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { cfgEncrypt, loadBlockFile } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { invoke, virtualUsb } from './usbFixture';

for (const size of [1024, 2048]) test('native profile length across WebHID, backup and offline tools · ' + size, async ({ page }) => {
  const classic = size === 1024;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await virtualUsb(page);
  await page.goto('/?tab=axes');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const nav = (name: string) => page.getByRole('navigation', { name: 'Controller tools' }).getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await invoke(page, 'format', size);
  if (classic) {
    await button('Connect controller').click();
    await expect(page.getByRole('alert')).toContainText('instead of 4096');
    expect(await invoke(page, 'state')).toMatchObject({ writes: 0, open: false });
  }
  await button('USB format · XT2').click();
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(size + ' bytes') }).click();
  await button('Connect controller').click();
  await expect(page.locator('.device-card')).toContainText(classic ? 'Classic' : 'XT');
  await expect(field('Deadzone, centre / low (%)')).toHaveValue('3');
  await expect(field('Anti-deadzone (%)')).toHaveCount(classic ? 0 : 1);
  await expect(button('Axis 16')).toHaveCount(classic ? 0 : 1);
  await expect(nav('Lighting')).toHaveCount(1);
  await expect(nav('Detents')).toHaveCount(0);
  await nav('Firmware').click();
  await expect(page.getByText(/Classic and XT updates require a matching USB generation/)).toBeVisible();
  await expect(button('Back up and start bootloader')).toBeDisabled();
  await nav('Axes').click();
  await field('Deadzone, centre / low (%)').fill('4');
  await button('Unlock and edit').click();
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Legacy writes are experimental');
  await expect(button('Write to controller')).toBeDisabled();
  await page.getByLabel(/I reviewed the settings/).check();
  const download = page.waitForEvent('download');
  await button('Write to controller').click();
  const buffer = await readFile(await (await download).path());
  expect(buffer.byteLength).toBe(size);
  await expect(page.getByText('Written and verified after restart.')).toBeVisible({ timeout: 12000 });
  await expect(field('Deadzone, centre / low (%)')).toHaveValue('4');
  expect(await invoke(page, 'state')).toMatchObject({ writes: 1, open: true });
  await button('Disconnect').click();
  await field('Choose profile file').setInputFiles({ buffer, name: 'original.cfg', mimeType: 'application/octet-stream' });
  await expect(field('Deadzone, centre / low (%)')).toHaveValue('3');
  await button('Sensors').click();
  await expect(field('Trim source axis')).toHaveCount(classic ? 0 : 1);
  await button('Response curves').click();
  await expect(field('Assigned curve')).toHaveCount(classic ? 0 : 1);
  await field('Response preset').selectOption('60');
  await expect(field('Apply response curve')).toBeChecked();
  await nav('Buttons').click();
  await expect(button('Assignments')).toBeVisible();
  await expect(button('Boolean logic')).toHaveCount(classic ? 0 : 1);
  await nav('Device settings').click();
  await button('POV hats').click();
  await expect(button('Hat 2')).toBeVisible();
  await expect(button('Hat 4')).toHaveCount(classic ? 0 : 1);
  for (const name of ['Timing & trim', 'Mouse', 'Modules', 'Ports', 'Summary']) {
    await button(name).click();
    await expect(page.getByText(/This tool couldn’t open/)).toHaveCount(0);
  }
  for (const name of ['Control map', 'Macros', 'Lighting', 'Input monitor', 'Device report',
    'T-Link', 'Calibration', 'Diagnostics', 'Firmware', 'Block map']) {
    await nav(name).click();
    await expect(page.locator('.work-page').getByText('Opening ' + name + '…')).toHaveCount(0);
    await expect(page.getByText(/This tool couldn’t open/)).toHaveCount(0);
  }
  await expect(page.locator('.hexrow .byte')).toHaveCount(size);
  expect(errors).toEqual([]);
});

test('open a profile backup, reject damage and save a clean .cfg filename', async ({ page }) => {
  await page.goto('/');
  const open = page.getByLabel('Choose profile file');
  await expect(open).toHaveAttribute('accept', /\.bak/);
  const buffer = Buffer.from(cfgEncrypt(demoBlock()));
  const name = 'NXT Left.cfg.BAK', mimeType = 'application/octet-stream';
  const broken = Buffer.from(buffer); broken[500] ^= 1;
  await open.setInputFiles({ name, mimeType, buffer: broken });
  await expect(page.getByRole('alert')).toContainText('checksum');
  await open.setInputFiles({ name, mimeType, buffer });
  await expect(page.locator('.connection')).toHaveText('Offline file');
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(page.getByLabel('Profile name', { exact: true })).toHaveValue('NXT Left');
  const ready = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .cfg', exact: true }).click();
  const download = await ready;
  expect(download.suggestedFilename()).toBe('nxt-left.cfg');
  expect(await readFile(await download.path())).toEqual(buffer);
});

const directory = process.env.VKB_PROFILE_DIR;
if (directory) for (const [i, name] of readdirSync(directory).filter(p => /\.(cfg|bak)$/i.test(p)).entries()) {
  test('real profile ' + (i + 1) + ' renders assignments and exports unchanged', async ({ page }) => {
    const button = (text: string) => page.getByRole('button', { name: text, exact: true });
    await page.goto('/');
    const path = join(directory, name);
    await page.getByLabel('Choose profile file').setInputFiles(path);
    await expect(page.locator('.connection')).toHaveText('Offline file');
    for (const title of ['Control map', 'Axes', 'Buttons', 'Lighting', 'Device report']) {
      await page.getByRole('navigation', { name: 'Controller tools' }).getByRole('button', { name: title, exact: true }).click();
      await expect(page.locator('.work-page').getByText('Opening ' + title + '…')).toHaveCount(0);
      await expect(page.getByText(/This tool couldn’t open/)).toHaveCount(0);
    }
    await expect(button('Export CSV')).toBeEnabled();
    await button('Save profile').click();
    const file = page.waitForEvent('download');
    await button('Export .cfg').click();
    expect((await readFile(await (await file).path())).equals(await readFile(path))).toBe(true);
  });
}

if (directory && readdirSync(directory).includes('VKB NJoy32 XT PRO profile 1.cfg')) {
  test('a real XT edit changes the intended point, with independent sensor curves and native length', async ({ page }) => {
    const path = join(directory, 'VKB NJoy32 XT PRO profile 1.cfg');
    const expected = loadBlockFile(new Uint8Array(await readFile(path)));
    expect(expected.length).toBe(2048);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await page.goto('/?tab=axes');
    await page.getByLabel('Choose profile file').setInputFiles(path);
    await click('Response curves');
    const gain = page.getByLabel('Gain at 50%', { exact: true });
    await click('Sensor 5');
    await expect(gain).toHaveValue('76');
    await gain.fill('86');
    await click('Sensor 6');
    await expect(gain).toHaveValue('76');
    await click('Sensor 5');
    await expect(gain).toHaveValue('86');
    await click('Undo');
    await expect(gain).toHaveValue('76');
    await click('Redo');
    await expect(gain).toHaveValue('86');
    expected[0xe8] = 86;
    await click('Save profile');
    const file = page.waitForEvent('download');
    await click('Export .cfg');
    expect(await readFile(await (await file).path())).toEqual(Buffer.from(cfgEncrypt(expected)));
  });
}
