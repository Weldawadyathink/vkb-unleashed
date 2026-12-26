import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ngExample } from './v20Peer';

for (const width of [1360, 390]) test('V20 curve routing, shared gains, CSV and undo at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const b = Buffer.from(ngExample());
  b[3072 + 33] = 8;
  b[3072 + 45] = 8;
  b[3072 + 33 + 30 * 12] = 6;
  b.set([0x6c, 1, 31 << 2], 3072 + 0x800 + 3 * 2);
  b.set([0x69, 2 | 7 << 5, 0], 3072 + 0x9e0 + 3 * 4);
  await page.goto('/');
  await page.getByLabel('Choose profile file').setInputFiles({ name: 'curves.bin', mimeType: 'application/octet-stream', buffer: b });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await button('Edit curve 1').click();
  await expect(page.getByText(/31 assigned virtual axes · 2 enabled/)).toBeVisible();
  await field('Response preset').selectOption('60');
  await expect(field('10% travel')).not.toHaveValue('128');
  await expect(field('100% travel')).toHaveValue('128');
  await expect(button('Edit virtual axis 2')).toBeVisible();
  await expect(field('Copy destination').locator('option[value="7"]')).toBeDisabled();
  await expect(field('Copy destination').locator('option[value="6"]')).toBeDisabled();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/v20-curve-' + width + '.png', fullPage: true });
  await fits();
  const marker = page.locator('.curve svg ellipse').nth(4);
  await marker.scrollIntoViewIfNeeded();
  const pos = (await marker.boundingBox())!;
  await page.mouse.move(pos.x + pos.width / 2, pos.y + pos.height / 2);
  await page.mouse.down();
  await page.mouse.move(pos.x + pos.width / 2, pos.y - 18, { steps: 4 });
  await page.mouse.up();
  await expect(field('Response preset')).toHaveValue('custom');
  await button('Undo').click();
  await expect(field('Response preset')).toHaveValue('60');
  const exporting = page.waitForEvent('download');
  await button('Export curve').click();
  const path = await (await exporting).path();
  expect(await readFile(path, 'utf-8')).toContain('travel_percent,gain');
  await button('Flatten').click();
  await expect(field('10% travel')).toHaveValue('128');
  await field('Import curve CSV').setInputFiles(path);
  await expect(field('Response preset')).toHaveValue('60');
  await field('Copy destination').selectOption('3');
  await button('Copy gains').click();
  await expect(field('Curve')).toHaveValue('4');
  await expect(field('Response preset')).toHaveValue('60');
  await button('Undo').click();
  await expect(field('Response preset')).toHaveValue('0');
  await field('Curve').fill('1');
  await page.locator('summary').filter({ hasText: 'assigned virtual' }).click();
  await fits();
  await button('Axis 2 · On → 2').click();
  await expect(field('Virtual axis')).toHaveValue('2');
  await button('Edit curve 1').click();
  await button('Physical 3 · Crv1 · Axis 1').click();
  await expect(field('Line')).toHaveValue('3');
  await expect(field('Curve mode')).toHaveValue('0');
  await expect(field('Axis 3 index')).toHaveValue('31');
  await expect(field('Curve 1')).toHaveCount(0);
  await field('Curve mode').selectOption('1');
  await expect(field('Axis 1 index')).toHaveValue('0');
  await expect(field('Curve 1')).toHaveValue('1');
  await expect(field('Alternate action')).toBeChecked();
  await button('Undo').click();
  await expect(field('Axis 3 index')).toHaveValue('31');
  await button('Curves').click();
  await field('Curve').fill('7');
  await expect(button('Physical 3 · Crv1 · Axis 31')).toBeVisible();
  await field('Curve').fill('8');
  await button('Virtual 5 · Crv2 · Axis 2').click();
  await expect(field('Line')).toHaveValue('5');
  await expect(field('Curve mode')).toHaveValue('1');
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export/ }).click();
  const file = await readFile(await (await saving).path());
  const at = 3072 + 544;
  expect(file.subarray(0, at).equals(b.subarray(0, at))).toBe(true);
  expect(file.subarray(at + 10).equals(b.subarray(at + 10))).toBe(true);
  expect(file[at]).toBeLessThan(128);
});

test('a slow V20 curve import cannot overwrite a later edit or a newly selected curve', async ({ page }) => {
  await page.goto('/?demo=v20');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await button('Curves').click();
  await page.evaluate(() => {
    File.prototype.text = () => new Promise<string>(resolve => {
      (window as any).completeRead = () => resolve(Array.from({ length: 10 }, (_, i) => (i + 1) * 10 + ',73').join('\n'));
    });
  });
  for (const n of [0, 1]) {
    await field('Import curve CSV').setInputFiles({ name: 'old.csv', mimeType: 'text/csv', buffer: Buffer.from('old') });
    if (n) await field('Curve').fill('3');
    else await field('100% travel').fill('119');
    await page.evaluate(() => (window as any).completeRead());
    if (n) {
      await expect(field('100% travel')).toHaveValue('128');
      await field('Curve').fill('1');
    }
    await expect(field('100% travel')).toHaveValue('119');
  }
});
