import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { cfgEncrypt } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { ngExample } from './v20Peer';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
async function open(page: Page, data: Uint8Array, ng = false) {
  await page.goto('/');
  await field(page, 'Choose profile file').setInputFiles({
    name: ng ? 'Modern.bin' : 'Physical.cfg', mimeType: 'application/octet-stream',
    buffer: Buffer.from(ng ? data : cfgEncrypt(data)),
  });
  if (!ng && page.viewportSize()!.width < 720) await button(page, 'Open navigation').click();
  await button(page, ng ? 'Device' : 'Device settings').click();
  await button(page, 'POV hats').click();
}

for (const width of [390, 1440]) test('physical hat overlap, diagonal reservation and direct line selection at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 914 });
  const b = demoBlock();
  b.set([0x13, 0x22], 8);
  b.set([0x82, 0x2c, 6, 0x7c, 0x81, 0xc8, 0x21, 0x79], 0x34);
  await open(page, b);
  await field(page, 'Hat output').selectOption({ label: 'Buttons P' });
  await expect(field(page, 'Hat output')).toHaveValue('7');
  await expect(page.getByText('Hats 1 and 2 share physical line 125.')).toBeVisible();
  await expect(page.getByText('The button range extends', { exact: false })).toBeVisible();
  await field(page, 'Diagonal buttons').selectOption('1');
  await expect(page.getByText('Physical lines 125–128', { exact: false })).toBeVisible();
  await expect(page.getByText('The button range extends', { exact: false })).toHaveCount(0);
  await field(page, 'First button').fill('113');
  await expect(page.getByText(/share physical/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await button(page, 'Inspect line 113').click();
  await expect(field(page, 'Line number')).toHaveValue('113');
  await button(page, 'Save profile').click();
  const wait = page.waitForEvent('download');
  await button(page, 'Export .cfg').click();
  b.set([0x82, 0xec, 0x66, 0x70], 0x34);
  const saved = await readFile(await (await wait).path());
  expect(saved.equals(Buffer.from(cfgEncrypt(b)))).toBe(true);
});

test('mouse source is limited to mouse outputs and shares the Numpad center bit on XT2', async ({ page }) => {
  const b = demoBlock();
  b.set([0x25, 0x22], 8);
  b.set([0x82, 0x2c, 6, 9], 0x34);
  await open(page, b);
  await field(page, 'Hat output').selectOption('4');
  await field(page, 'Mouse source').selectOption({ label: 'PA Normal' });
  await field(page, 'Hat output').selectOption('3');
  await expect(field(page, 'Mouse source')).toHaveCount(0);
  await expect(field(page, 'Center position')).toHaveValue('1');
  await field(page, 'POV type').selectOption('0');
  await expect(field(page, 'Hat output')).toHaveCount(0);
  await field(page, 'POV type').selectOption('2');
  await expect(field(page, 'Hat output')).toHaveValue('0');
});

test('V20 keeps its own hat table and links the correct button layer', async ({ page }) => {
  const b = ngExample();
  b.set([0x25, 0x22], 6);
  await open(page, b, true);
  await field(page, 'POV type').selectOption('2');
  await expect(field(page, 'Hat output').locator('option[value="7"]')).toHaveCount(0);
  await field(page, 'Hat output').selectOption('5');
  await field(page, 'Mouse source').selectOption('1');
  await field(page, 'Hat output').selectOption('1');
  await field(page, 'First button').fill('72');
  await button(page, 'Inspect line 72').click();
  await expect(page.getByRole('heading', { name: 'Virtual line 72' })).toBeVisible();
});
