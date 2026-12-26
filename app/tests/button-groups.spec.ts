import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ngExample } from './v20Peer';

for (const width of [1440, 390]) test('V20 radio groups and alternate latches survive export and reload · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 880 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const at = 3072 + 2048;
  const bytes = Buffer.from(ngExample());
  bytes.set([0x5c, 0x3d, 0xa5, 0x5c, 0xff, 0x67], at);
  const open = async (buffer: Buffer) => {
    await page.goto('/');
    await page.getByLabel('Choose profile file').setInputFiles({ name: 'radio.bin', mimeType: 'application/octet-stream', buffer });
    await button('Buttons').click();
    await button('Physical').click();
    await field('Line').fill('1');
  };
  await open(bytes);
  await expect(field('Radio group')).toHaveValue('2');
  await expect(field('Master at startup')).toBeChecked();
  await expect(field('Alternate action')).not.toBeChecked();
  await field('Radio group').fill('7');
  await field('Master at startup').uncheck();
  await field('Alternate action').check();
  await button('Undo').click();
  await expect(field('Alternate action')).not.toBeChecked();
  await expect(field('Radio group')).toHaveValue('7');
  await button('Redo').click();
  await field('Line').fill('2');
  await expect(field('Start on')).toBeChecked();
  await expect(field('Pulse')).not.toBeChecked();
  await expect(field('Reset set')).toHaveValue('0');
  await field('Reset set').selectOption('2');
  await field('Start on').uncheck();
  await field('Pulse').check();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export/ }).click();
  const saved = await readFile(await (await pending).path());
  const expected = Buffer.from(bytes);
  expected[at + 1] = 0xde;
  expected[at + 4] = 0xe4;
  expect(saved).toEqual(expected);
  await open(saved);
  await expect(field('Radio group')).toHaveValue('7');
  await expect(field('Master at startup')).not.toBeChecked();
  await expect(field('Alternate action')).toBeChecked();
  await field('Line').fill('2');
  await expect(field('Reset set')).toHaveValue('2');
  await expect(field('Start on')).not.toBeChecked();
  await expect(field('Pulse')).toBeChecked();
  await button('Virtual').click();
  await expect(field('Virtual function').locator('option[value="alt"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

for (const ng of [true, false]) test('select a single startup contact, follow siblings and undo · ' + (ng ? 'V20' : 'XT2'), async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await page.goto(ng ? '/?demo=v20' : '/?demo&tab=buttons');
  if (ng) {
    await button('Buttons').click();
    await button('Physical').click();
  }
  const line = field(ng ? 'Line' : 'Line number');
  for (const n of [77, 78, 79]) {
    await line.fill(String(n));
    await page.getByRole('combobox', { name: ng ? 'Contact function' : 'Physical function', exact: true }).selectOption('radio');
    await field('Radio group').fill('5');
    if (n < 79) await field('Master at startup').check();
  }
  const group = page.getByRole('group', { name: 'Radio group 5 members' });
  await expect(group).toContainText('multiple startup selections');
  await field('Alternate action').check();
  await button('Use line 79 at startup').click();
  await expect(group).not.toContainText('multiple startup selections');
  await expect(field('Master at startup')).toBeChecked();
  await expect(field('Alternate action')).toBeChecked();
  await button('Undo').click();
  await expect(group).toContainText('multiple startup selections');
  await expect(field('Master at startup')).not.toBeChecked();
  await button('Redo').click();
  await group.getByRole('button', { name: 'Line 77' }).click();
  await expect(line).toHaveValue('77');
  await expect(field('Master at startup')).not.toBeChecked();
  await group.getByRole('button', { name: 'Line 79 · Startup · Alternate' }).click();
  await expect(line).toHaveValue('79');
  await expect(field('Master at startup')).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for (const ng of [true, false]) test('synchronize only matching pulse latches and active toggles · ' + (ng ? 'V20' : 'XT2'), async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await page.goto(ng ? '/?demo=v20' : '/?demo&tab=buttons');
  if (ng) {
    await button('Buttons').click();
    await button('Physical').click();
  }
  const line = field(ng ? 'Line' : 'Line number');
  const assign = async (n: number, fn: string) => {
    await line.fill(String(n));
    await page.getByRole('combobox', { name: ng ? 'Contact function' : 'Physical function', exact: true }).selectOption(fn);
  };
  await assign(77, 'alt');
  await field('Pulse').check();
  await field('Start on').check();
  await field('Reset set').selectOption('2');
  await assign(78, 'toggle');
  await assign(79, 'sync');
  await field('Synchronize mode').selectOption('1');
  await field('Toggles').check();
  await field('Alternate latches').check();
  const group = page.getByRole('group', { name: 'Synchronize contacts' });
  const toggle = group.getByRole('button', { name: 'Line 78 · Toggle' });
  const latch = group.getByRole('button', { name: 'Line 77 · Latch' });
  await expect(toggle).toBeVisible();
  await field('Sync set').selectOption({ label: 'Set 1' });
  await expect(latch).toHaveCount(0);
  await field('Sync set').selectOption({ label: 'Set 2' });
  await expect(latch).toBeVisible();
  await field('Alternate latches').uncheck();
  await expect(field('Sync set')).toHaveCount(0);
  await expect(latch).toHaveCount(0);
  await field('Synchronize mode').selectOption('0');
  await expect(field('Sync set')).toHaveValue('1');
  await expect(field('Toggles')).toHaveCount(0);
  await expect(toggle).toHaveCount(0);
  await expect(latch).toBeVisible();
  await button('Undo').click();
  await expect(field('Alternate latches')).not.toBeChecked();
  await expect(toggle).toBeVisible();
  await button('Redo').click();
  await latch.click();
  await expect(line).toHaveValue('77');
  await expect(field('Reset set')).toHaveValue('2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('old Set mode records need explicit repair and virtual Sync remains preserved', async ({ page }) => {
  const bytes = Buffer.from(ngExample());
  bytes.set([0x28, 0x5d, 0xc5], 3072 + 2048);
  bytes.set([0x28, 0x94, 0x36], 3072 + 2528);
  await page.goto('/');
  await page.getByLabel('Choose profile file').setInputFiles({ name: 'sync.bin', mimeType: 'application/octet-stream', buffer: bytes });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Buttons').click();
  await button('Physical').click();
  await page.getByLabel('Line', { exact: true }).fill('1');
  await button('Enable alternate latches').click();
  await expect(page.getByLabel('Sync set', { exact: true })).toHaveValue('3');
  await button('Virtual').click();
  await expect(page.getByLabel('Virtual function').locator('option:checked')).toContainText('Synchronize · preserved');
  await expect(page.getByLabel('Synchronize mode')).toHaveCount(0);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export/ }).click();
  const expected = Buffer.from(bytes);
  expected[3072 + 2049] |= 2;
  expect(await readFile(await (await pending).path())).toEqual(expected);
});
