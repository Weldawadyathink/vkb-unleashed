import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { unzipSync, zipSync } from 'fflate';
import { invoke, virtualUsb } from './usbFixture';
import { ngExample } from './v20Peer';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function enter(page: Page) {
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
}
async function read(page: Page, mismatch = false, slot = 2) {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  if (mismatch) await page.evaluate(() => (window as any).stringTest.mode('versionMismatch'));
  await enter(page);
  await button(page, 'Choose controller').click();
  await button(page, 'Check generation').click();
  await page.getByLabel('Profile slot').selectOption(String(slot));
  await button(page, 'Read V20 records').click();
  await expect(button(page, 'Back up all slots')).toBeEnabled();
}

for (const width of [1360, 390]) test('V20 stable backup to offline import and duplicate check · ' + width, async ({ page, browser }) => {
  await page.setViewportSize({ width, height: 920 });
  await read(page);
  const click = (name: string) => button(page, name).click();
  const input = page.getByLabel('Anti-deadzone (%)');
  await input.fill('8.6');
  await click('Back up all slots');
  await expect(page.getByRole('dialog')).toContainText('slots 0, 2');
  await expect(page.getByLabel('Include the shared macro bank')).toHaveCount(0);
  await click('Cancel');
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, reads: [0, 9216] });
  await click('Back up all slots');
  await click('Read all slots');
  await expect(button(page, 'Save V20 backup ZIP')).toBeVisible({ timeout: 12000 });
  await expect(page.getByText(/Original records saved to the V20 library/)).toContainText('slots 0, 2');
  await expect(input).toHaveValue('8.6');
  await expect(button(page, 'Review write')).toBeEnabled();
  expect(await invoke(page, 'v20Status')).toMatchObject({
    open: false, writes: 0, sent: 0, commands: [], transfers: [],
    reads: [0, 9216, 0, 9216, 0, 3072, 0, 3072, 0, 9216],
  });
  const download = page.waitForEvent('download');
  await click('Save V20 backup ZIP');
  const zip = await readFile(await (await download).path());
  const files = unzipSync(zip);
  expect(files['macros.mcr']).toBeUndefined();
  for (const slot of [0, 2]) {
    const expected = ngExample();
    expected[3083] = slot;
    expect(files['slot-' + slot + '.bin']).toEqual(expected);
  }
  const context = await browser.newContext({ viewport: { width, height: 920 } });
  try {
    const other = await context.newPage();
    await other.goto(page.url());
    await enter(other);
    await button(other, 'V20 library').click();
    const picker = other.getByLabel('Choose V20 backup ZIP');
    await expect(other.getByText('No V20 copies saved yet.')).toBeVisible();
    const load = (buffer: Buffer) => picker.setInputFiles({ name: 'v20.zip', mimeType: 'application/zip', buffer });
    files['slot-0.bin'][16]++;
    await load(Buffer.from(zipSync(files, { level: 0 })));
    await expect(other.getByRole('dialog').getByRole('alert')).toContainText('checksum mismatch');
    await expect(other.getByRole('article')).toHaveCount(0);
    await load(zip);
    const dialog = other.getByRole('dialog', { name: 'Review V20 backup' });
    await expect(dialog).toContainText('slot-2.bin');
    expect(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await other.screenshot({ path: 'test-results/ng-archive-' + width + '.png' });
    await button(other, 'Import offline copies (2)').click();
    await expect(other.getByRole('article')).toHaveCount(2);
    await load(zip);
    await expect(button(other, 'Import offline copies (0)')).toBeDisabled();
    await button(other, 'Cancel').click();
    await other.getByRole('article').filter({ hasText: 'slot 2' }).getByText('Open').click();
    await expect(other.getByLabel('Anti-deadzone (%)')).toHaveValue('0');
    await expect(button(other, 'Review write')).toHaveCount(0);
    await expect(button(other, 'Back up all slots')).toHaveCount(0);
  } finally { await context.close(); }
});

test('V20 backup rejects a device swap without adding library copies', async ({ page }) => {
  await read(page);
  await button(page, 'Back up all slots').click();
  await invoke(page, 'v20Swap');
  await button(page, 'Read all slots').click();
  await expect(page.getByRole('alert')).toContainText('different controller');
  await expect(button(page, 'Save V20 backup ZIP')).toHaveCount(0);
  await button(page, 'Compare').click();
  await button(page, 'Compare saved copy').click();
  await expect(page.getByText('No V20 copies saved yet.')).toBeVisible();
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, transfers: [], reads: [0, 9216] });
});

test('version mismatch leaves backup available and disables writes even when the draft changes', async ({ page }) => {
  await read(page, true);
  await expect(page.getByText(/The stored revision differs/)).toBeVisible();
  await page.getByLabel('Anti-deadzone (%)').fill('5.2');
  await expect(button(page, 'Review write')).toHaveCount(0);
  await expect(button(page, 'Back up all slots')).toBeEnabled();
});

test('a verified all-slot ZIP survives a failure saving local copies', async ({ page }) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      if (name === 'vkb-unleashed-v20') throw new DOMException('Local storage disabled.', 'SecurityError');
      return open.call(this, name, version);
    };
  });
  await read(page);
  await button(page, 'Back up all slots').click();
  await button(page, 'Read all slots').click();
  await expect(page.getByRole('alert')).toContainText('Save the ZIP before closing', { timeout: 12000 });
  const event = page.waitForEvent('download');
  await button(page, 'Save V20 backup ZIP').click();
  const files = unzipSync(await readFile(await (await event).path()));
  expect(files['slot-0.bin']).toEqual(ngExample());
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, transfers: [], sent: 0 });
});

test('V20 optional shared bank stays separate from draft, slot imports and write approval', async ({ page, browser }) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 390, height: 860 });
  await read(page, false, 0);
  const click = (name: string) => button(page, name).click();
  await click('Macros');
  await page.getByLabel('Step action').selectOption('button');
  await page.getByLabel('Joystick button').fill('25');
  await click('Back up all slots');
  const option = page.getByLabel('Include the shared macro bank');
  await expect(option).not.toBeChecked();
  await option.check();
  await click('Cancel');
  await click('Back up all slots');
  await expect(option).not.toBeChecked();
  await option.check();
  await click('Read all slots');
  await expect(page.getByText('Shared bank saved to Macro files.')).toBeVisible({ timeout: 15000 });
  await expect(page.getByLabel('Joystick button')).toHaveValue('25');
  await expect(button(page, 'Review macro write')).toBeDisabled();
  expect(await invoke(page, 'v20Status')).toMatchObject({
    open: false, writes: 0, sent: 0, commands: [], transfers: [], bankReads: 2, bankWrites: 0,
  });
  await click('Macro files');
  await expect(page.getByRole('dialog')).toContainText('V20 backup ·');
  await click('Close dialog');
  const download = page.waitForEvent('download');
  await click('Save V20 backup ZIP');
  const buffer = await readFile(await (await download).path());
  const files = unzipSync(buffer);
  expect(files['macros.mcr']).toEqual(new Uint8Array(1024).fill(255).fill(0x8a, 944, 960));
  const context = await browser.newContext({ viewport: { width: 390, height: 860 } });
  try {
    const other = await context.newPage();
    await other.goto(page.url());
    await enter(other);
    await button(other, 'V20 library').click();
    // Go through the button. The hidden input exists before IndexedDB
    // supplies the local copies needed to check for duplicate imports.
    const load = async () => {
      const picker = other.waitForEvent('filechooser');
      await button(other, 'Open V20 backup ZIP').click();
      await (await picker).setFiles({ name: 'all.zip', mimeType: 'application/zip', buffer });
    };
    await load();
    const review = other.getByRole('dialog', { name: 'Review V20 backup' });
    await expect(review).toContainText('Shared macro bank');
    expect(await review.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await other.screenshot({ path: 'test-results/v20-archive-macros.png' });
    const exported = other.waitForEvent('download');
    await button(other, 'Export .mcr').click();
    expect(await readFile(await (await exported).path())).toEqual(Buffer.from(files['macros.mcr']));
    await button(other, 'Save macro bank').click();
    await expect(review).toContainText('Saved to Macro files.');
    await button(other, 'Cancel').click();
    await expect(other.getByText('No V20 copies saved yet.')).toBeVisible();
    await load();
    await button(other, 'Save macro bank').click();
    await expect(review).toContainText('Already in Macro files.');
    await button(other, 'Import offline copies (2)').click();
    await expect(other.getByRole('article')).toHaveCount(2);
    await other.getByRole('article').first().getByText('Open').click();
    await button(other, 'Macros').click();
    await button(other, 'Macro files').click();
    await expect(other.locator('.bank-file')).toHaveCount(1);
    await expect(other.locator('.bank-file')).toContainText('V20 macros ·');
    await expect(other.locator('.bank-file')).not.toContainText('Backup');
  } finally { await context.close(); }
});
