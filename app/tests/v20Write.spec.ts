import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';
import { ngExample } from './v20Peer';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const state = (page: Page) => invoke(page, 'v20Status');
const label = (page: Page, name: string) => page.getByLabel(name, { exact: true });
async function start(page: Page) {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
}
async function edit(page: Page, global = false) {
  await start(page);
  await button(page, 'Choose controller').click();
  await button(page, 'Check generation').click();
  await page.getByRole('combobox', { name: 'Profile slot' }).selectOption('2');
  await button(page, 'Read V20 records').click();
  await expect(button(page, 'Review write')).toBeDisabled();
  await label(page, 'Anti-deadzone (%)').fill('9.7');
  if (global) {
    await button(page, 'Device').click();
    await label(page, 'Logical buttons').fill('96');
  }
}
async function approve(page: Page, global = false) {
  await button(page, 'Review write').click();
  await page.getByText(/I have a separate original/).waitFor();
  const submit = button(page, 'Write and verify');
  await expect(submit).toBeDisabled();
  const prompt = page.getByLabel('Type WRITE ' + (global ? 'SHARED' : '2') + ' to confirm');
  await prompt.fill('WRITE 0');
  await page.getByLabel(/I have a separate original/).check();
  await expect(submit).toBeDisabled();
  await prompt.fill(global ? 'WRITE SHARED' : 'WRITE 2');
  await expect(submit).toBeEnabled();
}

for (const width of [1440, 390]) test('V20 live review, raw backup, confirmation and readback at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 930 });
  const global = width === 1440;
  await edit(page, global);
  const download = page.waitForEvent('download');
  await button(page, 'Original .bin').click();
  const initial = Buffer.from(ngExample());
  initial[3083] = 2;
  expect((await readFile(await (await download).path())).equals(initial)).toBe(true);
  await approve(page, global);
  await button(page, 'Cancel').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ open: false, sent: 0 });
  await approve(page, global);
  await page.locator('summary', { hasText: 'Inspect' }).click();
  const rows = page.getByRole('dialog').getByRole('table', { name: 'Changed settings' });
  await expect(rows).toContainText('Anti-deadzone (%)');
  if (global) await expect(rows).toContainText('Logical buttons');
  await expect(page.locator('dialog .ng-changes')).toContainText('0x1A3');
  expect(await page.locator('dialog').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({ path: 'test-results/v20-write-' + width + '.png' });
  await button(page, 'Write and verify').click();
  await expect(page.getByText(/Both records matched/)).toBeVisible({ timeout: 13000 });
  expect(await state(page)).toMatchObject({ open: false, sent: global ? 50 : 25,
    transfers: global ? [0, 9216] : [9216], writes: 0, commands: [] });
  await expect(button(page, 'Review write')).toHaveCount(0);
  await button(page, 'Compare').click();
  await button(page, 'Compare saved copy').click();
  const backup = page.getByRole('article').filter({ hasText: 'slot 2' });
  await expect(backup).toHaveCount(1);
  await expect(page.getByRole('article')).toHaveCount(global ? 2 : 1);
  const saved = page.waitForEvent('download');
  await backup.getByRole('button', { name: /Export/ }).click();
  expect((await readFile(await (await saved).path())).equals(initial)).toBe(true);
  await backup.getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByText(/changed bytes?\. Addresses/)).toContainText(global ? '2 changed' : '1 changed');
  await button(page, 'Open another pair').click();
  await button(page, 'V20 library').click();
  await backup.getByRole('button', { name: 'Open' }).click();
  await expect(button(page, 'Review write')).toHaveCount(0);
  await expect(label(page, 'Anti-deadzone (%)')).toHaveValue('0');
});

for (const [event, reason] of [['v20Swap', /different controller/], ['v20Drift', /profile changed/],
  ['v20Reject', /incomplete.*flash write error/], ['v20BadReadback', /readback differs/]] as const) {
  test('V20 refuses stale or failed transfers and preserves the draft · ' + event, async ({ page }) => {
    const attempted = event === 'v20Reject' || event === 'v20BadReadback';
    await edit(page, true);
    await approve(page, true);
    await invoke(page, event);
    await button(page, 'Write and verify').click();
    await expect(page.getByRole('alert').filter({ hasText: reason })).toBeVisible({ timeout: 13000 });
    expect(await state(page)).toMatchObject({ open: false, sent: attempted ? 50 : 0 });
    await expect(button(page, 'Review write')).toHaveCount(attempted ? 0 : 1);
    await expect(page.getByText(/Unsaved/)).toBeVisible();
    await expect(page.getByText(/Original records saved/)).toHaveCount(attempted ? 1 : 0);
    await button(page, 'Axes').click();
    await expect(label(page, 'Anti-deadzone (%)')).toHaveValue('9.7');
  });
}

test('V20 cannot proceed after disconnect or a mismatched USB descriptor', async ({ page }) => {
  await edit(page);
  await approve(page);
  await page.evaluate(() => (window as any).stringTest.mode('versionMismatch'));
  await button(page, 'Write and verify').click();
  await expect(page.getByText(/No configuration write was sent.*USB details/)).toBeVisible();
  await approve(page);
  await invoke(page, 'disconnect');
  await expect(button(page, 'Write and verify')).toBeDisabled();
  await page.keyboard.press('Escape');
  await invoke(page, 'reconnect');
  await expect(button(page, 'Review write')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ open: false, sent: 0 });
});

test('saved V20 drafts stay offline across a reload, with search, export and deletion', async ({ page }) => {
  await page.goto('/');
  const buffer = Buffer.from(ngExample());
  await page.getByLabel('Choose profile file').setInputFiles({ name: 'local.bin', mimeType: 'application/octet-stream', buffer });
  await label(page, 'Anti-deadzone (%)').fill('3.5');
  await button(page, 'Save to library').click();
  await label(page, 'Profile name').fill('New ship');
  await button(page, 'Save copy').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(/Unsaved/)).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  await button(page, 'V20 library').click();
  await label(page, 'Find V20 copies').fill('Unknown');
  await expect(page.getByText('No matching copies.')).toBeVisible();
  await label(page, 'Find V20 copies').fill('ship');
  const save = page.waitForEvent('download');
  await button(page, 'Export New ship').click();
  buffer[3072 + 419] = 35;
  expect((await readFile(await (await save).path())).equals(buffer)).toBe(true);
  await button(page, 'Open').click();
  await expect(label(page, 'Anti-deadzone (%)')).toHaveValue('3.5');
  await expect(button(page, 'Review write')).toHaveCount(0);
  await button(page, 'Open another pair').click();
  await button(page, 'V20 library').click();
  page.once('dialog', d => d.accept());
  await button(page, 'Delete New ship').click();
  await expect(page.getByText('No V20 copies saved yet.')).toBeVisible();
});

test('backups unavailable in private browsing block a V20 transfer', async ({ page }) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      if (name === 'vkb-unleashed-v20') throw new DOMException('Local storage is disabled.', 'SecurityError');
      return open.call(this, name, version);
    };
  });
  await edit(page);
  await approve(page);
  await button(page, 'Write and verify').click();
  await expect(page.getByText(/No configuration write was sent.*Local storage/)).toBeVisible({ timeout: 7000 });
  expect(await state(page)).toMatchObject({ open: false, sent: 0, transfers: [] });
  await expect(page.getByText(/Unsaved/)).toBeVisible();
});

test('restore the edited axis section of a live V20 backup into the original slot and undo it', async ({ page }) => {
  await edit(page, true);
  await button(page, 'Save to library').click();
  await label(page, 'Profile name').fill('Training');
  await button(page, 'Save copy').click();
  await expect(page.getByText('Saved locally')).toBeVisible();
  await approve(page, true);
  await button(page, 'Write and verify').click();
  await expect(page.getByText(/Both records matched/)).toBeVisible({ timeout: 13000 });
  const reread = async () => {
    await button(page, 'Open another pair').click();
    await button(page, 'Choose controller').click();
    await button(page, 'Check generation').click();
    await page.getByRole('combobox', { name: 'Profile slot' }).selectOption('2');
    await button(page, 'Read V20 records').click();
    await button(page, 'Compare').click();
  };
  const compare = async (name: string) => {
    await button(page, 'Compare saved copy').click();
    await page.getByRole('article').filter({ hasText: name }).getByRole('button', { name: 'Compare' }).click();
  };
  await reread();
  await compare('slot 0');
  await expect(page.getByText(/Compare only/)).toBeVisible();
  await expect(button(page, 'Restore sections')).toHaveCount(0);
  await compare('slot 2');
  await button(page, 'Restore sections').click();
  const dialog = page.getByRole('dialog');
  await expect(button(page, 'Apply to draft')).toBeDisabled();
  await page.getByLabel(/Axis settings ·/).check();
  await expect(dialog.getByRole('table')).toContainText('Anti-deadzone');
  await expect(dialog.getByRole('table')).not.toContainText('Logical buttons');
  await page.screenshot({ path: 'test-results/v20-restore.png' });
  await button(page, 'Apply to draft').click();
  await expect(page.getByRole('heading', { name: 'Compare with the original' })).toBeVisible();
  await expect(page.getByText(/1 changed byte\./)).toBeVisible();
  await button(page, 'Axes').click();
  await expect(label(page, 'Anti-deadzone (%)')).toHaveValue('0');
  await button(page, 'Device').click();
  await expect(label(page, 'Logical buttons')).toHaveValue('96');
  await button(page, 'Undo').click();
  await button(page, 'Axes').click();
  await expect(label(page, 'Anti-deadzone (%)')).toHaveValue('9.7');
  await invoke(page, 'v20Swap');
  await reread();
  await compare('Training');
  await expect(page.getByText(/Compare only/)).toBeVisible();
  await expect(button(page, 'Restore sections')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ transfers: [0, 9216], open: false });
});

test('selecting sections offline only transfers supported bits and never authorizes USB', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 940 });
  await page.goto('/');
  const original = Buffer.from(ngExample());
  await label(page, 'Choose profile file').setInputFiles({ name: 'open.bin', mimeType: 'application/octet-stream', buffer: original });
  const other = Buffer.from(original);
  other[3072 + 32] = 0xff;
  other[0] = 240;
  other[3072 + 544] = 15;
  await button(page, 'Compare').click();
  await label(page, 'Compare file').setInputFiles({ name: 'other.bin', mimeType: 'application/octet-stream', buffer: other });
  await button(page, 'Restore sections').click();
  await page.getByLabel(/Axis settings ·/).check();
  await expect(page.getByText(/Protected bits differ in 2/)).toBeVisible();
  expect(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button(page, 'Apply to draft').click();
  await expect(button(page, 'Review write')).toHaveCount(0);
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export/ }).click();
  original[3072 + 32] = 0xf4;
  expect((await readFile(await (await file).path())).equals(original)).toBe(true);
});

test('a new Boolean feedback loop appears in the live confirmation before any transfer', async ({ page }) => {
  await edit(page);
  await button(page, 'Boolean').click();
  await label(page, 'Boolean function').selectOption('1');
  await label(page, 'Input 1 layer').selectOption('6');
  await label(page, 'Input 1 number').fill('1');
  await button(page, 'Compare').click();
  await expect(page.getByText(/Boolean 1 · Feedback loop/)).toBeVisible();
  await button(page, 'Review write').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/Boolean 1 · Feedback loop/)).toBeVisible();
  await expect(button(page, 'Write and verify')).toBeDisabled();
  await button(page, 'Cancel').click();
  await expect(dialog).toHaveCount(0);
  expect(await state(page)).toMatchObject({ open: false, sent: 0, transfers: [] });
});

async function reboot(page: Page) {
  await button(page, 'Restart controller').click();
  await expect(button(page, 'Restart now')).toBeDisabled();
  await page.getByLabel(/I am ready to interrupt/).check();
  await button(page, 'Restart now').click();
  await expect(button(page, 'Check after restart')).toBeVisible();
  await expect.poll(() => state(page)).toMatchObject({ connected: true, restarts: 1 });
}

async function verify(page: Page) {
  await button(page, 'Check after restart').click();
  await button(page, 'Verify stored settings').click();
}

test('V20 restart verifies shared and alternate storage on the same device and opens a clean editor', async ({ page }) => {
  await edit(page, true);
  await approve(page, true);
  await button(page, 'Write and verify').click();
  await expect(page.getByText(/Both records matched/)).toBeVisible({ timeout: 13000 });
  await expect(button(page, 'Check after restart')).toHaveCount(0);
  await reboot(page);
  await invoke(page, 'cancel');
  await button(page, 'Check after restart').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await invoke(page, 'other');
  await button(page, 'Check after restart').click();
  await expect(page.getByRole('alert')).toContainText('different USB product');
  await verify(page);
  await expect(page.getByText(/All checked records match.*Slots 0, 2/)).toBeVisible();
  await button(page, 'Open fresh read').click();
  await expect(button(page, 'Review write')).toBeDisabled();
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(label(page, 'Anti-deadzone (%)')).toHaveValue('9.7');
  await button(page, 'Device').click();
  await expect(label(page, 'Logical buttons')).toHaveValue('96');
  expect(await state(page)).toMatchObject({ restarts: 1, transfers: [0, 9216], open: false });
});

test('V20 restart keeps an unsaved draft separate, detects differences and refuses a swapped unit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 830 });
  await edit(page);
  await button(page, 'Restart controller').click();
  await button(page, 'Cancel').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ sent: 0, open: false, restarts: 0 });
  await reboot(page);
  await invoke(page, 'v20Drift');
  await verify(page);
  await expect(page.getByText(/Stored settings differ/)).toBeVisible();
  await expect(button(page, 'Open fresh read')).toBeDisabled();
  await expect(page.locator('dialog .ng-changes')).toContainText('0x015');
  expect(await page.locator('dialog').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/v20-return.png' });
  const save = page.waitForEvent('download');
  await button(page, 'Save returned .bin').click();
  const raw = await readFile(await (await save).path());
  expect(raw[0x15]).toBe(1);
  expect(raw[3072 + 419]).toBe(0);
  await button(page, 'Return to draft').click();
  await expect(label(page, 'Anti-deadzone (%)')).toHaveValue('9.7');
  await invoke(page, 'v20Swap');
  await verify(page);
  await expect(page.getByText(/different controller/)).toBeVisible();
  await expect(button(page, 'Open fresh read')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ sent: 0, open: false, restarts: 1 });
});

test('V20 verification is also available after writing and manually cycling the controller', async ({ page }) => {
  await edit(page);
  await approve(page);
  await button(page, 'Write and verify').click();
  await expect(page.getByText(/Both records matched/)).toBeVisible({ timeout: 13000 });
  await invoke(page, 'disconnect');
  await invoke(page, 'reconnect');
  await verify(page);
  await expect(page.getByText(/All checked records match.*Slots 2/)).toBeVisible();
  await button(page, 'Return to draft').click();
  expect(await state(page)).toMatchObject({ restarts: 0, transfers: [9216], open: false });
});
