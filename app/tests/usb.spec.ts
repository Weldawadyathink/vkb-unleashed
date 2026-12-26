import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

async function connect(page: Page, tab: string) {
  await virtualUsb(page);
  await page.goto('/?tab=' + tab);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await expect(page.locator('.connection')).toHaveText('Connected');
  return button;
}

test('WebHID review detects drift, verifies a backed-up write and checks the same unit after restart', async ({ page }) => {
  const button = await connect(page, 'axes');
  const field = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await field.fill('4.5');
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  await invoke(page, 'drift');
  await button('Write to controller').click();
  const failure = page.getByRole('dialog', { name: /complete operation/ });
  await expect(failure).toContainText('changed since it was read');
  expect((await invoke(page, 'state')).writes).toBe(0);
  await failure.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Check now' }).click();
  await button('Load controller settings').click();
  await field.fill('4.5');
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  const download = page.waitForEvent('download');
  await button('Write to controller').click();
  expect((await download).suggestedFilename()).toMatch(/\.cfg$/);
  await expect(page.getByText('Written and verified after restart.')).toBeVisible({ timeout: 12000 });
  await expect(field).toHaveValue('4.5');
  expect(await invoke(page, 'state')).toMatchObject({ writes: 1, open: true });
  await button('Profile library').click();
  await button('Backups (1)').click();
  await expect(page.getByText(/Before write/).first()).toBeVisible();
});

test('a stale spare cannot conceal a changed primary during review', async ({ page }) => {
  const button = await connect(page, 'axes');
  const field = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await field.fill('4.5');
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  await invoke(page, 'staleSelector');
  await invoke(page, 'drift');
  await button('Write to controller').click();
  const failure = page.getByRole('dialog', { name: /complete operation/ });
  await expect(failure).toContainText('primary profile differs');
  await failure.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(button('Write to controller')).toBeDisabled();
  await page.getByRole('dialog').getByRole('button', { name: 'Check now' }).click();
  await button('Load controller settings').click();
  await button('Check device').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Check now' }).click();
  await expect(page.getByText('The controller matches the last read.')).toBeVisible();
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [
    { name: 'profile', arg: 0 }, { name: 'profile', arg: 0 }, { name: 'profile', arg: 0 },
  ] });
});

test('a late check never confirms an interrupted write from the spare on a new page', async ({ page }) => {
  const button = await connect(page, 'axes');
  await page.getByLabel('Anti-deadzone (%)', { exact: true }).fill('4.5');
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  await button('Write to controller').click();
  await page.waitForFunction(() => (window as any).usbTest.state().writes === 1);
  await page.reload();
  await invoke(page, 'pendingOnSpare');
  await button('Connect controller').click();
  await expect(page.getByText('An earlier write needs review.')).toBeVisible();
  expect(await invoke(page, 'state')).toMatchObject({ commands: [{ name: 'profile', arg: 0 }], writes: 0 });
  expect(await invoke(page, 'active')).toMatchObject({ selector: 0, reported: 0 });
  await expect(page.getByLabel('Anti-deadzone (%)', { exact: true })).not.toHaveValue('4.5');
  await button('Dismiss').click();
  expect(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('vkb-unleashed:unchecked-write:')))).toBe(false);
});

test('WebHID reconnect refuses another unit, preserves the active draft, and checks the original', async ({ page }) => {
  const button = await connect(page, 'axes');
  const field = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await field.fill('8');
  await invoke(page, 'disconnect');
  await expect(page.locator('.connection')).toHaveText('Disconnected');
  await button('Reconnect').click();
  await invoke(page, 'other');
  await page.getByRole('dialog').getByRole('button', { name: 'Reconnect' }).click();
  const failure = page.getByRole('dialog', { name: /complete operation/ });
  await expect(failure).toContainText('different physical controller');
  expect((await invoke(page, 'state')).sourceOpen).toBe(false);
  await failure.getByRole('button', { name: 'Close', exact: true }).click();
  await invoke(page, 'lostSource'); await invoke(page, 'reconnect');
  await page.getByRole('dialog').getByRole('button', { name: 'Reconnect' }).click();
  await expect(page.getByText('The controller matches the last read.')).toBeVisible();
  await button('Close dialog').click();
  await expect(page.locator('.connection')).toHaveText('Connected');
  await expect(field).toHaveValue('8');
  expect((await invoke(page, 'state')).writes).toBe(0);
});

test('WebHID T-Link rejects a loopback and drives and releases from a second device', async ({ page }) => {
  const button = await connect(page, 'link');
  await page.getByLabel('Brake source').selectOption('vkb');
  await button('Choose source device').click();
  await expect(page.getByText(/Choose a different controller/)).toBeVisible();
  await expect(button('Start link')).toBeDisabled();
  await invoke(page, 'other');
  await button('Choose source device').click();
  await page.getByLabel(/My target supports T-Link/).check();
  await button('Start link').click();
  await expect(button('Stop link')).toBeVisible();
  await invoke(page, 'press', true);
  await expect(page.locator('.link-holds [role=status]')).toContainText('Pressed');
  await expect.poll(async () => (await invoke(page, 'state')).link[1]).toBe(1);
  await invoke(page, 'lostSource');
  await expect(page.getByRole('dialog')).toContainText('Source controller disconnected.');
  expect((await invoke(page, 'state')).link).toEqual(Array(16).fill(0));
});

test('T-Link releases held virtual buttons and clears approval on a target slot change', async ({ page }) => {
  const button = await connect(page, 'link');
  await page.getByLabel('Brake source').selectOption('vkb');
  await invoke(page, 'other');
  await button('Choose source device').click();
  await page.getByLabel(/My target supports T-Link/).check();
  await button('Start link').click();
  await expect(button('Stop link')).toBeVisible();
  await invoke(page, 'press', true);
  await expect.poll(async () => (await invoke(page, 'state')).link[1]).toBe(1);
  await invoke(page, 'busSlot', false);
  await expect(page.getByRole('dialog')).toContainText('Target reported slot 2');
  await button('Close').click();
  await expect(button('Start link')).toBeDisabled();
  expect((await invoke(page, 'state')).link).toEqual(Array(16).fill(0));
});

test('a bootloader-sized report on a normal PID never reaches the configuration protocol', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/');
  const connect = page.getByRole('button', { name: 'Connect controller', exact: true });
  await invoke(page, 'featureBytes', 272);
  await connect.click();
  await expect(page.getByText(/128-byte configuration report/)).toBeVisible();
  expect(await invoke(page, 'features')).toBe(0);
  expect((await invoke(page, 'state')).open).toBe(false);
  await invoke(page, 'featureBytes', 128);
  await connect.click();
  await expect(page.locator('.connection')).toHaveText('Connected');
  expect(await invoke(page, 'features')).toBeGreaterThan(0);
});

test('a stalled USB read closes the handle, blocks writes and keeps the draft through a verified reconnect', async ({ page }) => {
  const button = await connect(page, 'axes');
  const field = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await field.fill('8');
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  const review = page.getByRole('dialog', { name: 'Review changes' });
  const failure = page.getByRole('dialog', { name: /complete operation/ });
  const reconnect = review.getByRole('button', { name: 'Reconnect' });
  const check = review.getByRole('button', { name: 'Check now' });
  await check.click();
  await expect(review).toContainText('The controller matches the last read.');
  await page.evaluate(async () => {
    const [d] = await navigator.hid.getDevices();
    const receive = d.receiveFeatureReport.bind(d);
    d.receiveFeatureReport = async () => {
      d.receiveFeatureReport = receive;
      return new Promise<DataView>(() => {});
    };
  });
  await check.click();
  await expect(failure).toContainText('stopped answering');
  await failure.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(review).toContainText('The USB session ended');
  await expect(review).not.toContainText('matches the last read');
  await expect(check).toBeDisabled();
  await expect(button('Write to controller')).toBeDisabled();
  await expect(page.locator('.connection')).toHaveText('Disconnected');
  const features = await invoke(page, 'features');
  await reconnect.click();
  await expect(failure).toContainText('still pending');
  await failure.getByRole('button', { name: 'Close', exact: true }).click();
  expect(await invoke(page, 'features')).toBe(features);
  await invoke(page, 'disconnect');
  await invoke(page, 'reconnect');
  await reconnect.click();
  await expect(review).toContainText('The controller matches the last read.');
  await expect(button('Write to controller')).toBeEnabled();
  await button('Close dialog').click();
  await expect(field).toHaveValue('8');
  await expect(page.locator('.connection')).toHaveText('Connected');
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, open: true });
});

test('check slot 0 on demand and compare the actual primary even if the previous selection still matches', async ({ page }) => {
  const button = await connect(page, 'axes');
  const field = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await field.fill('4.5');
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Review changes' });
  const check = (label: string) => dialog.getByRole('button', { name: label, exact: true }).click();
  await invoke(page, 'staleSelector');
  await invoke(page, 'drift');
  await check('Check now');
  await expect(dialog).toContainText('This comparison covers the selected slot');
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [] });
  await check('Check primary slot');
  await expect(dialog).toContainText('The previous selection returned different settings');
  await expect(dialog).toContainText('Slot 0 differs from the last read');
  await expect(button('Write to controller')).toBeDisabled();
  await expect(button('Load controller settings')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(field).toHaveValue('4.5');
  await page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
  await check('Check primary slot');
  await expect(dialog).not.toContainText('previous selection returned different');
  await expect(button('Load controller settings')).toBeVisible();
  await invoke(page, 'withoutChecksum');
  await check('Check primary slot');
  const failure = page.getByRole('dialog', { name: /complete operation/ });
  await expect(failure).toContainText('checksum');
  await failure.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toContainText('The check did not finish');
  await expect(button('Load controller settings')).toHaveCount(0);
  await expect(button('Write to controller')).toBeDisabled();
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [
    { name: 'profile', arg: 0 }, { name: 'profile', arg: 0 },
  ] });
});

test('manually select and check slot 0 with no draft edits', async ({ page }) => {
  const button = await connect(page, 'axes');
  await button('Check device').click();
  await button('Check primary slot').click();
  await expect(page.getByText('The primary profile matches the last read.')).toBeVisible();
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [{ name: 'profile', arg: 0 }] });
});
