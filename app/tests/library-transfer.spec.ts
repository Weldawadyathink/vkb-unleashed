import { expect, test, type Page } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt, withFixedCrc } from '../src/core/block';
import { emptyBank } from '../src/core/macros';
import { demoBlock } from '../src/core/mock';
import { unzipSync, zipSync } from 'fflate';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function save(page: Page, name: string, description: string) {
  await button(page, 'Save profile').click();
  await page.getByLabel('Profile name').fill(name);
  await page.getByLabel('Notes', { exact: true }).fill(description);
  await button(page, 'Save to library').click();
  await expect(page.getByText('Saved “' + name + '”', { exact: false })).toBeVisible();
}
async function transfer(page: Page) {
  await page.getByRole('button', { name: /Profile library/ }).click();
  await button(page, 'Transfer library').click();
}

test('move profiles and macro banks between isolated libraries and keep trusted copies separate', async ({ page, browser, baseURL }) => {
  await page.goto('/?demo');
  await save(page, 'Flight', 'Aircraft A');
  await save(page, 'Race', 'Vehicle B');
  await button(page, 'Close workspace').click();
  await page.getByRole('button', { name: /Macro editor/ }).click();
  await page.getByLabel('Step action', { exact: true }).selectOption('button');
  await page.getByLabel('Joystick button', { exact: true }).fill('34');
  await button(page, 'Save bank').click();
  await page.getByLabel('Bank name').fill('Gear');
  await button(page, 'Save to library').click();
  await expect(page.getByText(/Saved “Gear”/)).toBeVisible();
  await button(page, 'Back to home').click();
  await transfer(page);
  await expect(page.getByText('3 of 3 selected · 3 matching')).toBeVisible();
  await page.getByLabel('Filter transfer items').fill('Vehicle');
  await button(page, 'Deselect matching').click();
  await page.getByLabel('Filter transfer items').fill('');
  await expect(page.getByText('2 of 3 selected · 3 matching')).toBeVisible();
  const event = page.waitForEvent('download');
  await button(page, 'Export library ZIP').click();
  const file = await event;
  const buffer = await readFile(await file.path());
  expect(file.suggestedFilename()).toMatch(/^vkb-library-.*\.zip$/);
  const contents = unzipSync(buffer);
  const meta = JSON.parse(new TextDecoder().decode(contents['library.json']));
  expect(meta.items.map((p: any) => p.name).sort()).toEqual(['Flight', 'Gear']);
  expect(meta.items.every((p: any) => !p.verified && !p.unit)).toBe(true);

  const destination = await browser.newPage({ baseURL, viewport: { width: 390, height: 920 } });
  try {
    await destination.goto('/?demo');
    await save(destination, 'Flight', 'Existing local entry');
    await button(destination, 'Open navigation').click();
    await button(destination, 'Close workspace').click();
    await transfer(destination);
    const dest = (name: string) => button(destination, name);
    const upload = (data: Buffer) => destination.getByLabel('Choose library ZIP')
      .setInputFiles({ name: 'library.zip', mimeType: 'application/zip', buffer: data });
    await dest('Import').click();
    await upload(Buffer.alloc(555));
    await expect(destination.getByRole('alert')).toContainText(/unmodified|manifest/);
    await expect(dest('Import selected copies')).toHaveCount(0);
    await upload(buffer);
    await expect(destination.getByText('2 of 2 selected · 2 matching')).toBeVisible();
    const dialog = destination.getByRole('dialog');
    if (process.env.VKB_SCREENSHOTS) await destination.screenshot({ path: 'test-results/library-transfer.png' });
    expect(await dialog.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(el => el.clientWidth));
    await dest('Import selected copies').click();
    await expect(dialog).toContainText('Added 2 · Renamed 1 · Skipped 0');
    await expect(dialog).toContainText('Flight (2)');
    await expect(dialog).toContainText('Existing local entry');
    await expect(dialog).toContainText('Aircraft A');
    await expect(dialog).not.toContainText('Race');
    await dest('Transfer library').click();
    await dest('Import').click();
    await upload(buffer);
    await dest('Import selected copies').click();
    await expect(dialog).toContainText('Added 0 · Renamed 0 · Skipped 2');
    await dest('Close dialog').click();
    await destination.getByRole('button', { name: /Macro editor/ }).click();
    await dest('Macro files').click();
    await expect(destination.getByRole('dialog')).toContainText('Gear');
  } finally { await destination.close(); }
});

for (const width of [390, 1380]) test('review a folder, reject damaged entries and import only checked VKB files at ' + width, async ({ page }, info) => {
  const root = info.outputPath('my-old-install');
  const sub = join(root, 'NXT');
  await mkdir(sub, { recursive: true });
  const full = cfgEncrypt(demoBlock()), raw = withFixedCrc(demoBlock().slice(0, 2048));
  await Promise.all([
    writeFile(join(root, 'Cruise.cfg'), full), writeFile(join(sub, 'Cruise.BIN'), raw),
    writeFile(join(root, 'Spare.cfg.bak'), full), writeFile(join(sub, 'Gear.MCR'), emptyBank()),
    writeFile(join(root, 'Ignored.ini'), full), writeFile(join(root, 'Pair.bin'), Buffer.alloc(6144)),
    writeFile(join(sub, 'bad.cfg'), Buffer.alloc(4096)),
  ]);
  await page.setViewportSize({ width, height: 930 });
  await page.goto('/');
  const tap = (name: string) => button(page, name).click();
  const dialog = page.getByRole('dialog');
  await transfer(page);
  await tap('Import');
  const folder = page.getByLabel('Choose VKB folder');
  await folder.setInputFiles(root);
  await expect(dialog).toContainText('4 ready · 2 unreadable or unsupported · 1 ignored');
  await dialog.locator('.transfer-issues summary').click();
  await expect(dialog).toContainText('bad.cfg');
  await expect(dialog).toContainText('V20 editor');
  await expect(dialog).not.toContainText('Ignored.ini');
  await expect(dialog).not.toContainText('my-old-install');
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.VKB_SCREENSHOTS) await dialog.screenshot({ path: 'test-results/library-folder-' + width + '.png' });
  await tap('Library');
  await expect(dialog).toContainText('Profiles (0)');
  await expect(dialog).toContainText('Backups (0)');
  await tap('Transfer library');
  await tap('Import');
  await folder.setInputFiles(root);
  await expect(dialog).toContainText('4 of 4 selected');
  await page.getByLabel('Filter transfer items').fill('Spare');
  await tap('Deselect matching');
  await expect(dialog).toContainText('3 of 4 selected · 1 matching');
  await tap('Import selected copies');
  await expect(dialog).toContainText('Added 3 · Renamed 1 · Skipped 0');
  await expect(dialog).toContainText('Cruise (2)');
  await expect(dialog).toContainText('Backups (0)');
  await tap('Transfer library');
  await tap('Import');
  await folder.setInputFiles(root);
  await tap('Import selected copies');
  await expect(dialog).toContainText('Added 1 · Renamed 0 · Skipped 3');
  await tap('Backups (1)');
  const download = page.waitForEvent('download');
  await tap('Export Spare');
  expect((await readFile(await (await download).path())).equals(full)).toBe(true);
  await tap('Close dialog');
  await page.getByRole('button', { name: /Macro editor/ }).click();
  await tap('Macro files');
  await expect(dialog).toContainText('Gear');
});

test('review individual files, replace the selection and open the imported backups tab', async ({ page }) => {
  await page.goto('/');
  await transfer(page);
  await button(page, 'Import').click();
  const choose = page.getByLabel('Choose VKB files');
  const source = (name: string, buffer: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) });
  await choose.setInputFiles([source('temporary.cfg', cfgEncrypt(demoBlock())), source('bad.mcr', new Uint8Array(10))]);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('1 ready · 1 unreadable or unsupported');
  await choose.setInputFiles([source('invalid.cfg', new Uint8Array(4096))]);
  await expect(dialog).toContainText('0 ready · 1 unreadable or unsupported');
  await expect(button(page, 'Import selected copies')).toHaveCount(0);
  await choose.setInputFiles([source('Original.BAK', cfgEncrypt(demoBlock())), source('Spare.mcr.bak', emptyBank())]);
  await expect(dialog).toContainText('2 ready · 0 unreadable or unsupported');
  await button(page, 'Import selected copies').click();
  await expect(dialog).toContainText('Added 2');
  await expect(button(page, 'Backups (1)')).toHaveClass('on');
  await expect(button(page, 'Export Original')).toBeVisible();
  await expect(button(page, 'Profiles (0)')).toBeVisible();
});

test('a cancelled scan cannot replace a later review or write the library', async ({ page }) => {
  await page.addInitScript(() => {
    const WorkerClass = window.Worker;
    let held = false;
    window.Worker = class extends WorkerClass {
      postMessage(data: any) {
        if (data.mode !== 'files' || held) return super.postMessage(data);
        held = true;
        setTimeout(() => super.postMessage(data), 300);
      }
    };
  });
  await page.goto('/');
  await transfer(page);
  await button(page, 'Import').click();
  const choose = (name: string) => page.getByLabel('Choose VKB files').setInputFiles({
    name, mimeType: 'application/octet-stream', buffer: Buffer.from(cfgEncrypt(demoBlock())),
  });
  await choose('Discarded.cfg');
  await button(page, 'Cancel check').click();
  await choose('Actual.cfg');
  await expect(page.locator('.transfer-list')).toContainText('Actual');
  await button(page, 'Import selected copies').click();
  await expect(button(page, 'Profiles (1)')).toBeVisible();
  await expect(button(page, 'Export Actual')).toBeVisible();
  await expect(button(page, 'Export Discarded')).toHaveCount(0);
});

test('explicit profile ZIPs, loose profiles and protected recovery formats stay separate', async ({ page }) => {
  await page.goto('/');
  await transfer(page);
  await button(page, 'Import').click();
  const profile = cfgEncrypt(demoBlock());
  const files = (name: string, archive: Record<string, Uint8Array>) =>
    ({ name, mimeType: 'application/zip', buffer: Buffer.from(zipSync(archive)) });
  await page.getByLabel('Choose VKB files').setInputFiles([
    files('Flight.zip', { 'Speed/Throttle.cfg': profile, 'Flight.MCR': emptyBank(), 'readme.txt': new Uint8Array(80) }),
    files('Recover.zip', { 'manifest.json': Uint8Array.of(1), 'slot-0.cfg': profile }),
    files('Protected.zip', { 'library.json': Uint8Array.of(1), 'profiles/0001.cfg': profile }),
    { name: 'Stick.cfg', mimeType: 'application/octet-stream', buffer: Buffer.from(profile) },
  ]);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('3 ready · 2 unreadable or unsupported · 1 ignored');
  await dialog.locator('.transfer-issues summary').click();
  await expect(dialog).toContainText('Use Open library ZIP');
  await expect(dialog).toContainText('recovery archive tool');
  await button(page, 'Import selected copies').click();
  await expect(dialog).toContainText('Added 3');
  await expect(button(page, 'Profiles (2)')).toBeVisible();
  await expect(button(page, 'Export Stick')).toBeVisible();
  await expect(button(page, 'Export Throttle')).toBeVisible();
});
