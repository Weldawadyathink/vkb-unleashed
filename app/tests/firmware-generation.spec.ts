import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { virtualUsb, invoke } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const changeUSB = (page: Page, mode: string) => page.evaluate(mode => (window as any).stringTest.mode(mode), mode);
const recovery = (page: Page) => page.getByRole('dialog', { name: 'Firmware recovery' });

for (const size of [1024, 2048]) test('verify a restarted legacy device in recovery at ' + size, async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'format', size);
  await invoke(page, 'bootMode');
  await button(page, 'Firmware recovery').click();
  await button(page, 'Restart without an update').click();
  await button(page, 'Restart controller').click();
  await page.getByLabel('Profile format after restart').selectOption(size === 1024 ? '1024' : 'auto');
  await button(page, 'Verify restart').click();
  if (size === 2048) await button(page, 'Read new USB format').click();
  await expect(recovery(page)).toContainText('Firmware 2.20.C verified');
  expect(await invoke(page, 'state')).toMatchObject({ prepared: false, restarted: true, pages: 0, open: false });
});

test('WebUSB firmware mismatch prevents the initial controller workspace', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/');
  await changeUSB(page, 'versionMismatch');
  await button(page, 'USB format · XT2').click();
  await page.getByRole('button', { name: /Detect from USB/ }).click();
  await button(page, 'Connect controller').click();
  await button(page, 'Choose same device').click();
  await expect(page.getByRole('alert')).toContainText('USB firmware version and configuration disagree');
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: false });
});

const archive = process.env.VKB_FIRMWARE_ZIP;
for (const [before, after] of [[1024, 4096], [2048, 2048]]) test('checked loader transition from ' + before + ' to ' + after, async ({ page }) => {
  test.skip(!archive, 'Set VKB_FIRMWARE_ZIP to the original 2.20.C archive.');
  test.setTimeout(35000);
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  await invoke(page, 'format', before);
  await invoke(page, 'version', before === 1024 ? 0x1808 : 0x2040);
  await invoke(page, 'nextVersion', 0x220c);
  await invoke(page, 'nextSize', after);
  const click = (name: string) => button(page, name).click();
  await click('USB format · XT2');
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(before + ' bytes') }).click();
  await click('Connect controller');
  await page.getByLabel('Choose firmware file').setInputFiles(archive!);
  await page.getByRole('combobox', { name: 'Firmware image', exact: true }).selectOption({ index: 1 });
  await expect(page.getByText('Digest matched')).toBeVisible();
  await page.getByLabel(/I checked the hardware/).check();
  const start = button(page, 'Back up and start bootloader');
  await expect(start).toBeDisabled();
  expect(await invoke(page, 'state')).toMatchObject({ prepared: false, writes: 0, commands: [] });
  await click('Read device info');
  await expect(page.getByLabel(/I checked the hardware/)).not.toBeChecked();
  await page.getByLabel(/I checked the hardware/).check();
  const recovery = page.waitForEvent('download');
  await start.click();
  const zip = unzipSync(new Uint8Array(await readFile(await (await recovery).path())));
  const profiles = Object.entries(zip).filter(([key]) => key.endsWith('.cfg'));
  expect(profiles).toHaveLength(1);
  expect(profiles[0][1].byteLength).toBe(before);
  await click('Select bootloader');
  await page.getByRole('textbox', { name: 'Confirm firmware model' }).fill('Gladiator EVO');
  await click('Erase and install');
  const check = button(page, 'Read new USB format');
  await expect(check).toBeVisible({ timeout: 14000 });
  const sent = await invoke(page, 'features');
  if (before === 1024) {
    await changeUSB(page, 'future');
    await check.click();
    await expect(page.getByRole('dialog')).toContainText('No recognized Classic');
    await changeUSB(page, 'versionMismatch');
    await check.click();
    await expect(page.getByRole('dialog')).toContainText('version after restart does not match');
    expect(await invoke(page, 'features')).toBe(sent);
    await changeUSB(page, 'ok');
  }
  await check.click();
  await expect(page.locator('.work-page')).toContainText('Firmware 2.20.C verified after restart.');
  await expect(page.locator('.device-card')).toContainText(after === 4096 ? '· XT2' : '· XT');
  await click('Axes');
  await expect(button(page, 'Axis 16')).toBeVisible();
  expect(await invoke(page, 'state')).toMatchObject({ prepared: true, writes: 0, pages: 303, bootOpen: false, open: true });
});

test('an XT2 update loses permission when a refreshed inventory contradicts the current profile', async ({ page }) => {
  test.skip(!archive, 'Set VKB_FIRMWARE_ZIP to the original 2.20.C archive.');
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  await button(page, 'Connect controller').click();
  await page.getByLabel('Choose firmware file').setInputFiles(archive!);
  await page.getByRole('combobox', { name: 'Firmware image', exact: true }).selectOption({ index: 1 });
  await expect(page.getByText('Digest matched')).toBeVisible();
  const start = button(page, 'Back up and start bootloader');
  const risk = page.getByLabel(/I checked the hardware/);
  await button(page, 'Read onboard inventory').click();
  await risk.check();
  await expect(start).toBeEnabled();

  await changeUSB(page, 'versionMismatch');
  await button(page, 'Refresh onboard inventory').click();
  const failure = page.getByRole('dialog', { name: /complete operation/ });
  await expect(failure).toContainText('USB metadata does not match');
  await failure.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(start).toBeDisabled();
  await expect(page.getByText(/USB firmware version and configuration disagree/)).toBeVisible();
  await changeUSB(page, 'futurePrefix');
  await button(page, 'Read onboard inventory').click();
  await expect(page.getByText(/Unrecognized USB generation/)).toBeVisible();
  await risk.check();
  await expect(start).toBeDisabled();
  await changeUSB(page, 'ok');
  await button(page, 'Read onboard inventory').click();
  await expect(risk).not.toBeChecked();
  await risk.check();
  await expect(start).toBeEnabled();
  expect(await invoke(page, 'state')).toMatchObject({ prepared: false, pages: 0, writes: 0, commands: [] });
});
