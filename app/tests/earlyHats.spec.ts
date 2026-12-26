import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt, CLASSIC_SIZE, loadBlockFile } from '../src/core/block';
import { demoBlock } from '../src/core/mock';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });

async function open(page: Page, name: string, version: number, hats: number[]) {
  const path = process.env.VKB_PROFILE_DIR && join(process.env.VKB_PROFILE_DIR, name);
  const b = demoBlock().slice(0, CLASSIC_SIZE);
  b.set([version, version >> 8], 8);
  b[0x1e] = 1;
  b.set(hats, 0x34);
  const buffer = path && existsSync(path) ? await readFile(path) : Buffer.from(cfgEncrypt(b));
  await page.goto('/');
  await field(page, 'Choose profile file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await button(page, 'Device settings').click();
  await button(page, 'POV hats').click();
  return loadBlockFile(new Uint8Array(buffer));
}
async function compare(page: Page, expected: Uint8Array) {
  await button(page, 'Save profile').click();
  const wait = page.waitForEvent('download');
  await button(page, 'Export .cfg').click();
  const saved = await readFile(await (await wait).path());
  expect(saved.equals(Buffer.from(cfgEncrypt(expected)))).toBe(true);
}

test('the 1.81.7 profile leaves the later record area alone', async ({ page }) => {
  const original = await open(page, 'GL_A7_B22_HAT1_0.cfg', 0x1817, [0x20, 0, 0x73, 0x78, 0x37, 0x37, 0x37, 0x37]);
  await expect(page.getByText(/predate the separate hat editor/)).toBeVisible();
  await expect(field(page, 'Hat output')).toHaveCount(0);
  await compare(page, original);
});

test('a 0.79.99 Gunfighter profile uses direct cross-byte axis numbers', async ({ page }) => {
  const expected = await open(page, 'BB_GF-KG12_def(1_85_2)0_79_99.cfg', 0x1852, [128, 4, 0, 1, 128, 4, 0, 1]);
  await expect(field(page, 'First axis')).toHaveValue('1');
  await expect(field(page, 'Hat output')).toHaveCount(0);
  await field(page, 'First axis').fill('6');
  await field(page, 'Dead zone (%)').fill('27');
  expected.set([0, 7, 27], 0x34);
  await compare(page, expected);
});

test('a 1.88 hat retains the early direction count and neighboring flags', async ({ page }) => {
  const expected = await open(page, 'legacy.cfg', 0x1880, [0x20, 0, 0x73, 0x78, 0, 0, 0, 0]);
  await expect(field(page, 'Hat output').locator('option')).toHaveCount(4);
  await expect(field(page, 'Hat output').locator('option:checked')).toHaveText('POV');
  await expect(field(page, 'Dead zone (%)')).toHaveValue('15');
  await field(page, 'Hat output').selectOption('1');
  await expect(field(page, 'First button')).toHaveValue('121');
  await expect(page.getByText(/Virtual lines 121–124/)).toBeVisible();
  await field(page, 'Button directions').selectOption('0');
  await expect(page.getByText(/Virtual lines 121–128/)).toBeVisible();
  await field(page, 'Dead zone (%)').fill('25');
  expected.set([0x40, 0x35], 0x35);
  await compare(page, expected);
});
