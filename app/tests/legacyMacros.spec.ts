import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const controls = (page: Page) => ({
  button: (name: string) => page.getByRole('button', { name, exact: true }),
  field: (name: string) => page.getByLabel(name, { exact: true }),
  header: (name: RegExp) => page.locator('header.workspace-bar').getByRole('button', { name }),
  dialog: page.getByRole('dialog'),
});

for (const width of [390, 1440]) test('review an ambiguous bank, retain raw bytes and round trip a legacy library entry · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  await page.goto('/');
  const { button, field, dialog } = controls(page);
  const raw = Buffer.alloc(1024, 255);
  raw.set([0x7c, 0]);
  raw[0x3b0] = 0xa5;
  raw.fill(0xf1, 0x3b8, 0x3c0);
  raw[0x3b8] = 0x5b; // code 4 · 15 / 10
  raw[0x3b9] = 0xe5; // code 26 · 250 / 250
  raw[0x3ba] = 0xff; // code 0 · 6 / 10
  await field('Choose profile file').setInputFiles({ name: 'legacy.mcr', mimeType: 'application/octet-stream', buffer: raw });
  await expect(field('Enable macros')).not.toBeChecked();
  await button('Inspect timing format').click();
  await expect(dialog).toContainText('370 ms');
  await button('Read as legacy').click();
  await expect(field('Enable macros')).toBeChecked();
  await expect(button('Timing set 1')).toContainText('15 / 10');
  await expect(button('Timing set 2')).toContainText('250 / 250');
  await button('Undo').click();
  await expect(button('Timing format · Current')).toBeVisible();
  await button('Redo').click();
  await button('Timing format · Legacy').click();
  const table = page.getByRole('table', { name: 'Timing conversion preview' });
  await expect(table.getByRole('row')).toHaveCount(9);
  await expect(table.getByRole('row').nth(1)).toContainText('100 / 100 ms');
  await expect(table.getByRole('row').nth(3)).toContainText('Zero press');
  await dialog.screenshot({ path: 'test-results/legacy-times-' + width + '.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(button('Convert to current timing')).toBeDisabled();
  await page.getByLabel(/I reviewed the changes/).check();
  await button('Convert to current timing').click();
  await expect(field('Enable macros')).not.toBeChecked();
  await expect(field('Press (ms)')).toHaveValue('100');
  await button('Undo').click();
  await expect(field('Enable macros')).toBeChecked();
  await expect(field('Repeat interval')).toHaveValue('1');
  await button('Save bank').click();
  let file = page.waitForEvent('download');
  await button('Export .mcr').click();
  expect(await readFile(await (await file).path())).toEqual(raw);
  await field('Bank name').fill('Original Classic');
  await button('Save to library').click();
  await button('Back to home').click();
  await page.getByRole('button', { name: /Macro editor/ }).click();
  await button('Macro files').click();
  await expect(dialog).toContainText('Legacy');
  await button('Open').click();
  await expect(button('Step 1')).toContainText('25 ms');
  await button('Timing sets').click();
  await field('Repeat interval').selectOption('7');
  await field('Release interval').selectOption('3');
  await expect(button('Timing set 1')).toContainText('10 / 990');
  await button('Save bank').click();
  file = page.waitForEvent('download');
  await button('Export .mcr').click();
  const edited = await readFile(await (await file).path());
  raw[0x3b8] = 0x40;
  expect(edited).toEqual(raw);
});

test('compare a Classic bank, reject an incompatible draft and verify an explicit USB write', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=macros');
  const { button, field, header, dialog } = controls(page);
  await invoke(page, 'format', 1024);
  await invoke(page, 'version', 0x1852);
  await invoke(page, 'legacyBank');
  const before = await invoke(page, 'macroState');
  await button('USB format · XT2').click();
  await dialog.getByRole('button', { name: /1024 bytes/ }).click();
  await button('Connect controller').click();
  await expect(button('Timing format · Legacy')).toBeVisible();
  await header(/^Read/).click();
  await expect(dialog).toContainText('reads the bank twice');
  await button('Read into editor').click();
  await expect(page.getByText('Matches controller')).toBeVisible();
  await button('Timing format · Legacy').click();
  await page.getByLabel(/I reviewed the changes/).check();
  await button('Convert to current timing').click();
  await header(/^Review/).click();
  await expect(dialog).toContainText('needs legacy timing');
  await expect(button('Write macro bank')).toHaveCount(0);
  await button('Back to editor').click();
  await button('Undo').click();
  await expect(field('Repeat interval')).toHaveValue('1');
  await field('Repeat interval').selectOption('3');
  await field('Release interval').selectOption('2');
  await field('Enable macros').check();
  await header(/^Review/).click();
  await expect(dialog).toContainText('19 / 6 ms');
  await expect(dialog).toContainText('50 / 50 ms');
  await expect(button('Write macro bank')).toBeDisabled();
  await page.getByLabel(/I have reviewed all actions/).check();
  await button('Write macro bank').click();
  await expect(page.getByText('Macro bank written and verified byte for byte.')).toBeVisible();
  const after = await invoke(page, 'macroState');
  before.bank[0x3b8] = 0x51;
  before.bank[0x3b0] = 0xa5;
  expect(after).toEqual({ ...before, writes: 1 });
  await button('Macro files').click();
  await expect(dialog).toContainText('Before macro write');
  await expect(dialog).toContainText('Legacy');
  const ambiguous = Buffer.alloc(1024, 0xff);
  ambiguous[0x3b0] = 0xa5;
  await field('Choose macro file').setInputFiles({ name: 'current.mcr', mimeType: 'application/octet-stream', buffer: ambiguous });
  await expect(field('Enable macros')).not.toBeChecked();
  await expect(button('Timing format · Current')).toBeVisible();
  await header(/^Review/).click();
  await expect(dialog).toContainText('needs legacy timing');
  await button('Back to editor').click();
  expect(await invoke(page, 'macroState')).toEqual(after);
});
