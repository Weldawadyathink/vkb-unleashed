import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync, zipSync } from 'fflate';
import { cfgEncrypt, withFixedCrc } from '../src/core/block';
import { crc32Stm32 } from '../src/core/bytes';
import { bindingFile } from '../src/core/bindings';
import { createCollection, readCollection } from '../src/core/collection';
import { controlNameFile, readControlNameFile } from '../src/core/controlNames';
import { emptyBank } from '../src/core/macros';
import { demoBlock } from '../src/core/mock';
import { readTemplates, templateFile } from '../src/core/ruleTransfer';
import { ngDemo } from '../src/core/v20Demo';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const label = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const upload = (data: Uint8Array) => ({ name: 'portable.zip', mimeType: 'application/zip', buffer: Buffer.from(data) });

async function example() {
  const { name, data } = ngDemo();
  const meta = { created: 100, updated: 120, device: 'Stick', description: '', backup: false };
  return createCollection([
    { ...meta, type: 'profile', name: 'Night ops', file: cfgEncrypt(withFixedCrc(demoBlock())) },
    { ...meta, type: 'macro', name: 'Engine start', file: emptyBank() },
    { type: 'v20', name, created: 123, demo: true, extension: 'bin', file: data, checksum: crc32Stm32(data) },
    { type: 'sheet', device: 'Throttle', modified: 123, file: bindingFile({ title: 'Shuttle', notes: '', actions: {
      a32: { control: 'Door', output: 'Slider', action: 'Open' },
    } }) },
    { type: 'names', label: 'Controller 1 · Stick', file: controlNameFile(new Map([[1, 'Main trigger']])) },
    { type: 'rules', label: 'Controller 1 · Stick', file: templateFile([{ type: 'slot', slot: 2, game: 'Game.exe' }]) },
  ]);
}

for (const width of [1440, 390]) test('move all four libraries together and keep controller files separate at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 926 });
  await page.goto('/');
  const click = (name: string) => button(page, name).click();
  const dialog = page.getByRole('dialog', { name: 'Library backup' });
  await click('Library backup');
  await expect(dialog).toContainText('No saved items yet');
  await label(page, 'Library backup ZIP').setInputFiles(upload(await example()));
  await expect(dialog).toContainText('4 selected in total');
  await expect(dialog.getByText('Main trigger', { exact: false })).toBeVisible();
  await expect(dialog.getByText('Game.exe', { exact: false })).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({ path: 'test-results/collection-' + width + '.png' });
  await label(page, 'Item type').selectOption('macro');
  await dialog.getByRole('checkbox', { name: /Engine start/ }).uncheck();
  await expect(dialog).toContainText('3 selected in total');
  await label(page, 'Item type').selectOption('');
  await label(page, 'Search saved items').fill('engine');
  await dialog.getByRole('checkbox', { name: /Select all/ }).check();
  await expect(dialog).toContainText('4 selected in total');
  await click('Import copies');
  await expect(dialog.getByText('Added 2 · Renamed 0 · Skipped 0')).toBeVisible();
  await expect(dialog.getByText('Added 1 · Renamed 0 · Skipped 0')).toHaveCount(2);
  await click('Import copies');
  await expect(dialog.getByText('Added 0 · Renamed 0 · Skipped 2')).toBeVisible();
  for (const [i, file] of ['names', 'rules'].entries()) {
    const incoming = page.waitForEvent('download');
    await button(page, 'Save JSON').nth(i).click();
    const downloaded = await incoming;
    expect(downloaded.suggestedFilename()).toContain(file);
    const bytes = await readFile(await downloaded.path());
    if (!i) expect(readControlNameFile(bytes).get(1)).toBe('Main trigger');
    else expect(readTemplates(bytes)[0].game).toBe('Game.exe');
  }
  await click('Back up saved copies');
  await expect(dialog).toContainText('4 selected in total');
  await expect(button(page, 'Save JSON')).toHaveCount(0);
  await expect(dialog).not.toContainText('Game.exe');
  await expect(dialog).not.toContainText('Main trigger');
  const saving = page.waitForEvent('download');
  await click('Save backup ZIP');
  const data = await readFile(await (await saving).path());
  const { items } = await readCollection(new Blob([data]));
  expect(items.map(row => row.type)).toEqual(['profile', 'macro', 'v20', 'sheet']);
  await click('Done');
  await label(page, 'Choose profile file').setInputFiles(upload(data));
  await expect(dialog).toContainText('4 selected in total');
  await expect(button(page, 'Import copies')).toBeEnabled();
  await click('Done');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('corrupt backups cannot reuse an earlier preview or add a partial library', async ({ page }) => {
  await page.goto('/');
  const data = await example();
  await label(page, 'Choose profile file').setInputFiles(upload(data));
  await expect(button(page, 'Import copies')).toBeEnabled();
  const entries = unzipSync(data);
  entries['sheet/0004.json'][17]++;
  await label(page, 'Library backup ZIP').setInputFiles(upload(zipSync(entries, { level: 0 })));
  await expect(page.getByRole('alert')).toContainText('checksum mismatch');
  await expect(button(page, 'Import copies')).toHaveCount(0);
  await button(page, 'Back up saved copies').click();
  await expect(page.getByRole('dialog')).toContainText('No saved items yet');
});

test('control labels stay out of the default backup and can be selected separately', async ({ page }) => {
  await page.goto('/?demo&tab=buttons');
  await button(page, 'Control names').click();
  await label(page, 'Local name').fill('Gear emergency override');
  await button(page, 'Save names').click();
  await button(page, 'Save profile').click();
  await label(page, 'Profile name').fill('Trial');
  await button(page, 'Save to library').click();
  await expect(page.getByText(/Saved “Trial”/)).toBeVisible();
  await button(page, 'Close workspace').click();
  await button(page, 'Library backup').click();
  const personal = page.getByRole('checkbox', { name: /Control names/ });
  await expect(personal).toBeVisible();
  await expect(personal).not.toBeChecked();
  const save = async () => {
    const waiting = page.waitForEvent('download');
    await button(page, 'Save backup ZIP').click();
    return readFile(await (await waiting).path());
  };
  const first = await save();
  expect(first.includes('Gear emergency override')).toBe(false);
  expect((await readCollection(new Blob([first]))).items.map(i => i.type)).toEqual(['profile']);
  await personal.check();
  const second = await save();
  expect(second.includes('Gear emergency override')).toBe(true);
  expect((await readCollection(new Blob([second]))).items.map(i => i.type)).toEqual(['profile', 'names']);
});

test('a full-size library preview limits DOM rows while selecting every matching item', async ({ page }) => {
  test.setTimeout(58000);
  const bank = emptyBank();
  const data = await createCollection(Array.from({ length: 4096 }, (_, index) => ({
    type: 'macro' as const, name: 'Bank ' + index, file: bank, device: index % 2 ? 'Left' : 'Right',
    created: 1000, updated: 1000, description: '', backup: false,
  })));
  await page.goto('/');
  await label(page, 'Choose profile file').setInputFiles(upload(data));
  const dialog = page.getByRole('dialog', { name: 'Library backup' });
  await expect(dialog).toContainText('4096 selected in total', { timeout: 20000 });
  await expect(dialog.locator('.collection-row')).toHaveCount(40);
  await button(page, 'Clear selection').click();
  await label(page, 'Search saved items').fill('right');
  await dialog.getByRole('checkbox', { name: 'Select all matching (2048)' }).check();
  await expect(dialog).toContainText('2048 selected in total');
  await expect(dialog.locator('.collection-row')).toHaveCount(40);
  await button(page, 'Show more items').click();
  await expect(dialog.locator('.collection-row')).toHaveCount(80);
  await label(page, 'Search saved items').fill('Bank 4095');
  await expect(dialog.locator('.collection-row')).toHaveCount(1);
  await expect(dialog.getByRole('checkbox', { name: /Bank 4095/ })).not.toBeChecked();
  await button(page, 'Done').click();
});
