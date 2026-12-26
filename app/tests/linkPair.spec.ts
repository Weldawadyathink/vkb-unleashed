import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const common = (source = '2234', target = '0125') =>
  '[Common]\r\nSource VID=231D\r\nSource PID=' + source + '\r\nTarget VID=231D\r\nTarget PID=' + target + '\r\n';
async function importPair(page: Page, source?: string, target?: string) {
  const text = common(source, target) + 'Target ID=secret\r\nAutoStart=1\r\nKbd1F=3\r\n[Target]\r\nTarget  Basic Reg=4\r\n';
  await page.getByLabel('Choose controller pair INI').setInputFiles({
    name: 'zLink2.ini', mimeType: 'text/plain', buffer: Buffer.from('\ufeff' + text, 'utf16le'),
  });
  const dialog = page.getByRole('dialog', { name: 'Review controller pair' });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText('secret');
  return dialog;
}
for (const width of [1360, 390]) test('review a VKB-Link pair, check both ends and export only the four model fields · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 910 });
  await page.goto('/?demo=gunfighter&tab=zlink');
  const click = (name: string) => button(page, name).click();
  await click('Connect GNX demo');
  const bad = await importPair(page, '2234', '0128');
  await expect(bad).toContainText('expects target 0128');
  await expect(button(page, 'Use pair')).toBeDisabled();
  await click('Cancel');
  const other = await importPair(page, '0234');
  await expect(other).toContainText('expects source 0234');
  await click('Cancel');
  const valid = await importPair(page);
  await expect(valid).toContainText('34.52');
  await click('Use pair');
  const download = page.waitForEvent('download');
  await click('Export controller pair');
  const file = await download;
  expect(file.suggestedFilename()).toBe('VKB-Link-pair.ini');
  expect(await readFile(await file.path(), 'utf8')).toBe(common());
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(button(page, 'Start Z-Link')).toBeEnabled();
  await click('Disconnect source');
  await click('Target setup');
  await expect(page.getByLabel('Source USB product ID')).toHaveValue('2234');
  await expect(page.getByLabel('Source USB product ID')).not.toBeEditable();
  await expect(page.getByLabel('First register')).toHaveValue('9');
  await click('Clear pair');
  await expect(page.getByLabel('Source USB product ID')).toBeEditable();
  await click('Connect controllers');
  await importPair(page, '0200');
  await click('Use pair');
  await click('Connect GNX demo');
  await expect(page.getByText(/expects source 0200/)).toBeVisible();
  await expect(button(page, 'Start Z-Link')).toBeDisabled();
  await click('Target setup');
  await expect(button(page, 'Add receiver to draft')).toBeDisabled();
  await page.screenshot({ path: 'test-results/pair-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('selecting a pair clears approval, blocks the wrong HID before reading and never auto-starts', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=zlink');
  await invoke(page, 'busSetup');
  const click = (name: string) => button(page, name).click();
  await click('Connect controller');
  await importPair(page, '2234', '0200');
  await click('Use pair');
  const reads = await invoke(page, 'features');
  await invoke(page, 'other');
  await click('Choose source device');
  await expect(page.getByRole('dialog')).toContainText('expects source 2234');
  expect(await invoke(page, 'features')).toBe(reads);
  await click('Close');
  await click('Clear pair');
  await invoke(page, 'other');
  await click('Choose source device');
  await page.getByLabel(/I have checked both profiles/).check();
  await expect(button(page, 'Start Z-Link')).toBeEnabled();
  await importPair(page, '0201', '0200');
  await click('Use pair');
  await expect(button(page, 'Start Z-Link')).toBeDisabled();
  expect(await invoke(page, 'busState')).toMatchObject({ count: 0, shifts: 0, writes: 0, open: true });
});
