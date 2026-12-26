import { join } from 'node:path';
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
for (const recovery of [true, false]) test('hardware guide clears approvals when a physical detail changes, recovery = ' + recovery, async ({ page }) => {
  test.skip(!archive, 'Set VKB_FIRMWARE_ZIP to use the official 2.20.C archive.');
  const width = recovery ? 390 : 1440;
  await page.setViewportSize({ width, height: 920 });
  await virtualUsb(page);
  await page.goto(recovery ? '/' : '/?tab=firmware');
  await page.getByRole('button', { name: recovery ? 'Firmware recovery' : 'Connect controller' }).click();
  await page.getByLabel('Choose firmware file').setInputFiles(archive!);
  const field = (name: string) => page.getByRole('combobox', { name, exact: true });
  const image = field('Firmware image');
  await field('Hardware family').selectOption('guide');
  await expect(image).toBeDisabled();
  await field('Device family').selectOption({ label: 'Gladiator NXT or EVO' });
  await field('Controls beside the base throttle').selectOption('1');
  await expect(image).toBeDisabled();
  await field('Grip connection').selectOption('0');
  await expect(image.locator('option')).toHaveCount(2);
  if (recovery) expect(await image.evaluate(el => el.clientWidth / el.parentElement!.clientWidth)).toBeGreaterThan(.95);
  await expect(image).toHaveValue('');
  await image.selectOption({ index: 1 });
  await expect(page.getByText(/EVO base with/)).toBeVisible();
  const accept = page.getByLabel(/I checked the hardware/);
  await accept.check();
  const start = page.getByRole('button', { name: recovery ? 'Choose bootloader for recovery' : 'Back up and start bootloader' });
  await expect(start).toBeEnabled();
  await field('Grip connection').selectOption('1');
  await expect(page.getByText('Digest matched')).toHaveCount(0);
  await image.selectOption({ index: 1 });
  await expect(page.getByText(/Requires an Omni/)).toBeVisible();
  await expect(accept).not.toBeChecked();
  await expect(start).toBeDisabled();
  await page.screenshot({ path: 'test-results/hardware-guide-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await field('Device family').selectOption({ label: 'BlackBox' });
  await expect(image).toBeDisabled();
  await field('Box and boot button').selectOption('2');
  await expect(image.locator('option')).toHaveCount(2);
  await image.selectOption({ index: 1 });
  await expect(page.getByText(/Verify the black BlackBox with a red button/)).toBeVisible();
  await accept.check();
  if (!recovery) {
    await expect(page.getByText(/does not match the connected controller family/)).toBeVisible();
    await expect(start).toBeDisabled();
  }
  await field('Hardware family').selectOption('');
  await expect(image.locator('option')).toHaveCount(55);
  await expect(image).toHaveValue('');
  expect(await invoke(page, 'state')).toMatchObject({ prepared: false, pages: 0 });
});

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

const folder = process.env.VKB_FIRMWARE_NEXT;
const developer = (subdir = 'Gladiator_NXT_series', model = 'Gladiator_EVO') =>
  join(folder!, subdir, '_' + model + '_v2_22_9.vkb');

test('rehearse a newer firmware file without claiming it is installed', async ({ page }) => {
  test.skip(!folder, 'Set VKB_FIRMWARE_NEXT to the 2.22.9 directory.');
  await page.goto('/?demo&tab=firmware');
  await page.getByLabel('Choose firmware file').setInputFiles(developer());
  await expect(page.getByText(/Developer firmware\. Confirm/)).toBeVisible();
  await expect(page.getByText(/Firmware 2.22.9 · Gladiator/)).toBeVisible();
  await page.getByRole('button', { name: 'Rehearse update' }).click();
  await expect(page.getByText(/Rehearsal only/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Erase and install' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Confirm firmware model' }).fill('Gladiator EVO');
  await page.getByRole('button', { name: 'Run rehearsal' }).click();
  await expect(page.locator('.work-page')).toContainText('Its installed version is unchanged.');
  await expect(page.locator('.work-page')).toContainText('Installed 2.20.C');
});

test('refuses wrong devices and downgrades before sending any bootloader command', async ({ page }) => {
  test.skip(!folder, 'Set VKB_FIRMWARE_NEXT to the 2.22.9 directory.');
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  await invoke(page, 'version', 0x2229);
  await page.getByRole('button', { name: 'Connect controller' }).click();
  const input = page.getByLabel('Choose firmware file');
  const start = page.getByRole('button', { name: 'Back up and start bootloader' });
  await input.setInputFiles(developer('STECS', 'STECS_Unified'));
  await expect(page.getByText(/does not match the connected controller family/)).toBeVisible();
  await page.getByLabel(/I checked the hardware/).check();
  await expect(start).toBeDisabled();
  if (archive) {
    await input.setInputFiles(archive);
    await page.getByRole('combobox', { name: 'Firmware image', exact: true }).selectOption({ index: 1 });
    await expect(page.getByText(/Downgrades are unavailable/)).toBeVisible();
    await expect(start).toBeDisabled();
  }
  await input.setInputFiles(developer());
  await expect(page.getByText(/Developer firmware\. Confirm/)).toBeVisible();
  await expect(start).toBeDisabled();
  await page.getByLabel(/I checked the hardware/).check();
  await expect(start).toBeEnabled();
  expect(await invoke(page, 'state')).toMatchObject({ prepared: false, restarted: false, pages: 0 });
});

for (const correct of [true, false]) test('checks a simulated firmware upgrade against the selected version, correct = ' + correct, async ({ page }) => {
  test.skip(!folder, 'Set VKB_FIRMWARE_NEXT to the 2.22.9 directory.');
  test.setTimeout(35000);
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  await invoke(page, 'version', 0x2214);
  await invoke(page, 'nextVersion', correct ? 0x2229 : 0x2228);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await page.getByLabel('Choose firmware file').setInputFiles(developer());
  await expect(page.getByText(/Developer firmware\. Confirm/)).toBeVisible();
  await page.getByLabel(/I checked the hardware/).check();
  await button('Back up and start bootloader').click();
  await button('Select bootloader').click();
  await expect(page.getByRole('dialog').getByText(/Developer firmware/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Confirm firmware model' }).fill('Gladiator EVO');
  await button('Erase and install').click();
  if (correct) await expect(page.locator('.work-page')).toContainText('Firmware 2.22.9 verified after restart.', { timeout: 14000 });
  else await expect(page.getByRole('dialog')).toContainText(/Firmware version after restart does not match/, { timeout: 14000 });
  expect(await invoke(page, 'state')).toMatchObject({ prepared: true, restarted: true, pages: 308, bootOpen: false });
});

test('a custom device name needs physical identification for a single firmware file', async ({ page }) => {
  test.skip(!folder, 'Set VKB_FIRMWARE_NEXT to the 2.22.9 directory.');
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  await invoke(page, 'unmarked', false);
  await page.getByRole('button', { name: 'Connect controller' }).click();
  const start = page.getByRole('button', { name: 'Back up and start bootloader' });
  const risk = page.getByLabel(/I checked the hardware/);
  const select = (name: string) => page.getByRole('combobox', { name, exact: true });
  await page.getByLabel('Choose firmware file').setInputFiles(developer());
  await expect(page.getByText('Digest matched')).toBeVisible();
  await risk.check();
  await expect(start).toBeDisabled();
  await select('Device family').selectOption({ label: 'Gladiator NXT or EVO' });
  await select('Controls beside the base throttle').selectOption('1');
  await select('Grip connection').selectOption('1');
  await risk.check();
  await expect(start).toBeDisabled();
  await select('Grip connection').selectOption('0');
  await expect(risk).not.toBeChecked();
  await risk.check();
  await expect(start).toBeEnabled();
  await select('Device family').selectOption({ label: 'STECS' });
  await expect(risk).not.toBeChecked();
  await expect(start).toBeDisabled();
  expect(await invoke(page, 'state')).toMatchObject({ commands: [], prepared: false, pages: 0 });
});

test('a Gunfighter base revision alone cannot identify the BlackBox revision', async ({ page }) => {
  test.skip(!archive);
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  await invoke(page, 'unmarked', true);
  await page.getByRole('button', { name: 'Connect controller' }).click();
  await page.getByLabel('Choose firmware file').setInputFiles(archive!);
  const select = (name: string) => page.getByRole('combobox', { name, exact: true });
  const start = page.getByRole('button', { name: 'Back up and start bootloader' });
  const risk = page.getByLabel(/I checked the hardware/);
  await expect(select('Hardware family')).toHaveValue('guide');
  await select('Hardware family').selectOption('BlackBox MK3');
  await select('Firmware image').selectOption({ index: 1 });
  await expect(page.getByText('Digest matched')).toBeVisible();
  await risk.check();
  await expect(start).toBeDisabled();
  await select('Device family').selectOption({ label: 'BlackBox' });
  await select('Box and boot button').selectOption('1');
  await risk.check();
  await expect(start).toBeDisabled();
  await select('Box and boot button').selectOption('2');
  await risk.check();
  await expect(start).toBeEnabled();
  await select('Hardware family').selectOption('guide');
  await expect(start).toBeDisabled();
  await expect(select('Device family')).toHaveValue('-1');
  await select('Device family').selectOption({ label: 'BlackBox' });
  await select('Box and boot button').selectOption('2');
  await select('Firmware image').selectOption({ index: 1 });
  await expect(page.getByText('Digest matched')).toBeVisible();
  await risk.check();
  await expect(start).toBeEnabled();
  expect(await invoke(page, 'state')).toMatchObject({ commands: [], prepared: false, pages: 0 });
});

test('the reported USB platform cannot silently override a different named family', async ({ page }) => {
  test.skip(!archive);
  await virtualUsb(page);
  await page.goto('/?tab=firmware');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await page.getByLabel('Choose firmware file').setInputFiles(archive!);
  await page.getByRole('combobox', { name: 'Firmware image', exact: true }).selectOption({ index: 1 });
  await expect(page.getByText('Digest matched')).toBeVisible();
  await page.evaluate(() => (window as any).stringTest.mode('wrongFamily'));
  await button('Read onboard inventory').click();
  await expect(page.getByText(/indicate different hardware/)).toBeVisible();
  await page.getByLabel(/I checked the hardware/).check();
  await expect(button('Back up and start bootloader')).toBeDisabled();
  expect(await invoke(page, 'state')).toMatchObject({ commands: [], prepared: false, pages: 0 });
});
