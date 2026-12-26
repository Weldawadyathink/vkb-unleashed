import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { unzipSync, zipSync } from 'fflate';
import { writeNgFile } from '../src/core/v20File';
import { ngExample } from './v20Peer';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const input = (name: string, file: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(file) });

for (const width of [390, 1400]) test('transfer a V20 library with a demo, raw pair and .cfg to an empty device at ' + width, async ({ page, browser, baseURL }) => {
  const tap = (name: string) => button(page, name).click();
  await page.setViewportSize({ width, height: 930 });
  await page.goto('/?demo=v20');
  await tap('Save to library');
  await page.getByLabel('Profile name', { exact: true }).fill('Training');
  await tap('Save copy');
  await tap('Open another pair');
  await tap('V20 library');
  await tap('Transfer V20 library');
  await tap('Import');
  const raw = ngExample(), cfg = writeNgFile(raw);
  await page.getByLabel('Choose V20 files').setInputFiles([
    input('Pilot-v20.bin', raw), input('Pilot.cfg.bak', cfg), input('legacy.cfg', new Uint8Array(4096)),
  ]);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 ready · 1 unreadable or unsupported');
  await dialog.locator('.transfer-issues summary').click();
  await expect(dialog).toContainText('legacy.cfg');
  expect(await dialog.evaluate(d => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  await tap('Import selected copies');
  await expect(dialog).toContainText('Added 2 · Renamed 1 · Skipped 0');
  await tap('Transfer V20 library');
  await expect(dialog).toContainText('3 of 3 selected');
  await page.getByLabel('Filter transfer items').fill('demo');
  await expect(dialog).toContainText('3 of 3 selected · 1 matching');
  const pending = page.waitForEvent('download');
  await tap('Export V20 library ZIP');
  const saved = await pending;
  expect(saved.suggestedFilename()).toContain('vkb-v20-library-');
  const bytes = await readFile(await saved.path());
  const members = unzipSync(bytes);
  const manifest = JSON.parse(new TextDecoder().decode(members['library.json']));
  expect(manifest.items).toHaveLength(3);
  for (const row of manifest.items) {
    expect(row).not.toHaveProperty('id');
    expect(row).not.toHaveProperty('mark');
    if (row.demo) expect(row.name).toBe('Training');
    else expect(members[row.path]).toEqual(row.name === 'Pilot' ? raw : cfg);
  }
  const other = await browser.newPage({ baseURL, viewport: { width, height: 930 } });
  try {
    const press = (name: string) => button(other, name).click();
    await other.goto('/');
    await other.getByRole('button', { name: /USB format/ }).click();
    await other.getByRole('button', { name: /V20/ }).click();
    await press('V20 library');
    await press('Transfer V20 library');
    await press('Import');
    const picker = other.getByLabel('Choose V20 library ZIP');
    members[manifest.items[0].path][1000] ^= 1;
    await picker.setInputFiles(input('damaged.zip', zipSync(members, { level: 0 })));
    await expect(other.getByRole('dialog').getByRole('alert')).toContainText('checksum mismatch');
    await expect(button(other, 'Import selected copies')).toHaveCount(0);
    await picker.setInputFiles(input('checked.zip', bytes));
    await expect(other.getByRole('dialog')).toContainText('3 of 3 selected');
    if (process.env.VKB_SCREENSHOTS) await other.getByRole('dialog').screenshot({ path: 'test-results/v20-library-' + width + '.png' });
    await press('Import selected copies');
    await expect(other.getByRole('dialog')).toContainText('Added 3 · Renamed 0 · Skipped 0');
    await press('Transfer V20 library');
    await press('Import');
    await picker.setInputFiles(input('again.zip', bytes));
    await press('Import selected copies');
    await expect(other.getByRole('dialog')).toContainText('Added 0 · Renamed 0 · Skipped 3');
    const exportFile = other.waitForEvent('download');
    await press('Export Pilot (2)');
    expect((await readFile(await (await exportFile).path())).equals(cfg)).toBe(true);
    await other.getByRole('article').filter({ hasText: 'Training' }).getByText('Open').click();
    await expect(other.getByText(/Offline example with invented values/)).toBeVisible();
    await expect(button(other, 'Review write')).toHaveCount(0);
  } finally { await other.close(); }
});
