import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadBlockFile, withFixedCrc } from '../src/core/block';
import { curvePoints, setGains } from '../src/core/curve';
import { demoBlock } from '../src/core/mock';
import { curveNumberAt, logicalAxisBase, physicalAxisBase } from '../src/core/schema';
import { button, file, save } from './pairedFiles';

const y = logicalAxisBase(1);
async function compare(page: Page, left: Uint8Array, right: Uint8Array) {
  await page.goto('/');
  await page.getByLabel('Choose profile file').setInputFiles([file('L.cfg', left), file('R.cfg', right)]);
  await button(page, 'Open in Dual Gladiators').click();
  await button(page, 'Compare controls').click();
  await button(page, 'Axes · 1 different').click();
  await page.getByLabel('Differences only').check();
  await expect(page.locator('.paired-axis')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Axis 2' })).toContainText('Inverted');
}
for (const width of [1440, 390, 320]) test('review selected axis differences and undo the whole edit at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  const left = demoBlock(), right = demoBlock();
  left[0x332] ^= 1;
  left[physicalAxisBase(1) + 4] ^= 25;
  left[y + 3] = 34;
  left[y + 4] = 15;
  const edit = (b: Uint8Array) => {
    b[y] ^= 64;
    b[curveNumberAt(1) + 1] = 17;
    setGains(b, 1, curvePoints(35));
  };
  edit(left);
  setGains(right, 1, curvePoints(60));
  await compare(page, left, right);
  const act = (name: string) => button(page, name).click();
  const copy = (field: string) => page.getByLabel('Copy axis 2 ' + field + ' to right');
  await copy('Direction').check();
  await page.getByLabel('Copy axis settings').selectOption('left');
  await expect(button(page, 'Review axis copy (0)')).toBeDisabled();
  await page.getByLabel('Copy axis settings').selectOption('right');
  await expect(page.locator('.paired-axis')).toHaveCount(1);
  for (const label of ['Direction', 'Anti-deadzone', 'Active curve gains']) await copy(label).check();
  await page.screenshot({ path: 'test-results/compare-axes-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await act('Review axis copy (3)');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Normal → Inverted');
  await expect(dialog).not.toContainText('Centre deadzone');
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await act('Load into right editor');
  await expect(page.getByRole('heading', { name: 'Axis 2 · Y' })).toBeVisible();
  await expect(page.locator('.device-card b')).toHaveText('R');
  const expected = right.slice();
  edit(expected);
  expect(await save(page)).toEqual(withFixedCrc(expected));
  if (await dialog.isVisible()) await act('Close dialog');
  await act('Undo');
  expect(await save(page)).toEqual(withFixedCrc(right));
});

test('compare different firmware and open the highlighted axis without copying', async ({ page }) => {
  const left = demoBlock(), right = demoBlock();
  left[0x332] ^= 1;
  left[y] ^= 64;
  left[8]--;
  await compare(page, left, right);
  await expect(page.getByText('A copy needs the same controller type', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Copy axis settings')).toHaveCount(0);
  await button(page, 'Edit left axis 2').click();
  await expect(page.getByRole('heading', { name: 'Axis 2 · Y' })).toBeVisible();
  await expect(page.locator('.device-card b')).toHaveText('L');
  expect(await save(page)).toEqual(withFixedCrc(left));
});

test('match only Y direction in two public Premium EVO profiles', async ({ page }) => {
  const names = ['Left stick 18Dec RCtrl modifier and Y invert.cfg', 'Right stick 18Dec RCtrl modifier.cfg']
    .map(f => join(process.env.VKB_PROFILE_DIR ?? '', f));
  test.skip(!names.every(f => existsSync(f)), 'Optional EVO profile pair');
  const [left, right] = await Promise.all(names.map(async f => loadBlockFile(new Uint8Array(await readFile(f)))));
  await compare(page, left, right);
  await page.getByLabel('Copy axis 2 Direction to right').check();
  await button(page, 'Review axis copy (1)').click();
  await button(page, 'Load into right editor').click();
  const expected = right.slice();
  expected[y] ^= 64;
  expect(await save(page)).toEqual(withFixedCrc(expected));
});
