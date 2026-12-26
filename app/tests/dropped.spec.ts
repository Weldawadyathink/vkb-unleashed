import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { createArchive } from '../src/core/backup';
import { cfgEncrypt, withFixedCrc } from '../src/core/block';
import { crc32Stm32 } from '../src/core/bytes';
import { createLibraryZip } from '../src/core/libraryTransfer';
import { emptyBank } from '../src/core/macros';
import { demoBlock } from '../src/core/mock';
import { createNgArchive } from '../src/core/v20Archive';
import { createNgLibraryZip } from '../src/core/v20Transfer';
import { ngExample } from './v20Peer';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const profile = () => cfgEncrypt(withFixedCrc(demoBlock()));
async function drop(page: Page, files: Record<string, Uint8Array>) {
  await button(page, 'Connect controller').waitFor();
  await page.evaluate(list => {
    const dataTransfer = new DataTransfer();
    for (const [name, data] of list) dataTransfer.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }));
  }, Object.entries(files).map(([name, bytes]) => [name, Buffer.from(bytes).toString('base64')]));
}

test('review loose profiles, archives and macro banks without importing until asked', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await drop(page, { 'First.cfg': profile(), 'Fighter.zip': zipSync({ 'nested/Second.cfg': profile() }), 'Gear.mcr': emptyBank() });
  await expect(dialog).toContainText('3 of 3 selected');
  await expect(dialog).toContainText('First');
  await expect(dialog).toContainText('Second');
  await expect(dialog).toContainText('Gear');
  await button(page, 'Library').click();
  await expect(dialog).toContainText('No profiles yet');
  await button(page, 'Transfer library').click();
  await expect(dialog).not.toContainText('3 of 3 selected');
  await button(page, 'Close dialog').click();
  await drop(page, { 'Fighter.ZIP': zipSync({ 'nested/Second.cfg': profile() }) });
  await expect(dialog).toContainText('1 of 1 selected');
  await button(page, 'Import selected copies').click();
  await expect(dialog).toContainText('Added 1');
  await expect(dialog).toContainText('Second');
  await button(page, 'Close dialog').click();
  await drop(page, { 'Gear.mcr.bak': emptyBank() });
  await expect(button(page, 'Save bank')).toBeVisible();
});

test('renamed standard library and recovery archives use their own validators', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  const file = await createLibraryZip([{ type: 'profile', backup: false, created: 100, updated: 100, name: 'Airliner',
    description: 'Stored with metadata', device: 'Stick', file: profile() }]);
  await drop(page, { 'renamed.zip': file });
  await expect(dialog).toContainText('1 of 1 selected');
  await expect(dialog).toContainText('Airliner');
  await button(page, 'Close dialog').click();
  const backup = await createArchive({ name: 'Controls', created: new Date().toISOString(), productId: 0x0200,
    inventory: true, simulated: true, profiles: new Map([[0, withFixedCrc(demoBlock())]]) });
  await drop(page, { 'anything.zip': backup });
  await expect(page.getByRole('dialog', { name: 'Import recovery archive' })).toBeVisible();
  await expect(dialog).toContainText('Controls');
  await button(page, 'Close dialog').click();
  await drop(page, { 'invalid.zip': zipSync({ 'slot-0.cfg': profile() }, { level: 0 }) });
  await expect(dialog).toContainText('needs a manifest');
  await expect(button(page, 'Import selected copies')).toHaveCount(0);
});

test('V20 drops route loose pairs and both types of archives to offline previews', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  const file = ngExample(), alt = ngExample();
  alt[3075]++;
  await drop(page, { 'several.bin': file, 'more.bin': alt });
  await expect(dialog).toContainText('2 of 2 selected');
  await expect(dialog).toContainText('Transfer V20 library');
  await button(page, 'Close dialog').click();
  const backup = await createNgArchive([{ slot: 0, data: file }], 0x220c);
  await drop(page, { 'renamed.zip': backup });
  await expect(dialog).toContainText('Review V20 backup');
  await expect(button(page, 'Import offline copies (1)')).toBeEnabled();
  await button(page, 'Cancel').click();
  await expect(dialog).toContainText('No V20 copies saved yet.');
  await button(page, 'Close dialog').click();
  const zip = await createNgLibraryZip([{ created: 100, name: 'Descent', extension: 'bin', file, checksum: crc32Stm32(file) }]);
  await drop(page, { 'pair.zip': zip });
  await expect(dialog).toContainText('1 of 1 selected');
  await button(page, 'Import selected copies').click();
  await expect(dialog).toContainText('Added 1');
  await button(page, 'Open').click();
  await expect(button(page, 'Open another pair')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a renamed historical ZIP is checked before offering loose profile import', async ({ page }) => {
  const folder = process.env.VKB_FIRMWARE_HISTORY;
  test.skip(!folder);
  await page.goto('/');
  await drop(page, { 'renamed.zip': await readFile(join(folder!, 'Gl_v1_81_7.zip')) });
  await expect(page.getByRole('dialog', { name: 'Firmware guide' })).toContainText('Gl_v1_81_7.zip');
  await expect(page.getByRole('dialog')).toContainText('1.81.7 · Historical package');
});

test('the home picker can inspect multiple files, reject mixed tools and reopen the same ZIP', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 886 });
  await page.goto('/');
  const input = page.getByLabel('Choose profile file', { exact: true });
  const upload = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
  const a = upload('Primary.cfg', profile()), b = upload('Other.cfg', profile());
  const dialog = page.getByRole('dialog');
  await input.setInputFiles([a, upload('Sample.dtb', emptyBank())]);
  await expect(page.getByText('Open one detent database at a time.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await input.setInputFiles([a, b]);
  await expect(dialog).toContainText('2 of 2 selected');
  expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
  await button(page, 'Close dialog').click();
  const zip = upload('Files.zip', zipSync({ 'Profile.cfg': profile() }));
  for (let attempt = 0; attempt < 2; attempt++) {
    await input.setInputFiles(zip);
    await expect(dialog).toContainText('1 of 1 selected');
    await button(page, 'Close dialog').click();
  }
  await input.setInputFiles(upload('Saved.mcr.bak', emptyBank()));
  await expect(button(page, 'Save bank')).toBeVisible();
});
