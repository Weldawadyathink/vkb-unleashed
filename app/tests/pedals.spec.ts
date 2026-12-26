import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt, loadBlockFile } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { logicalAxisBase, physicalAxisBase } from '../src/core/schema';

for (const width of [1440, 390]) test('detect, preview, swap and undo a pedal setup at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 950 });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?demo=rudder&tab=link');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const select = (name: string) => page.getByRole('combobox', { name, exact: true });
  const modal = page.getByRole('dialog');
  await expect(page.getByText('Brake line 1', { exact: true })).toBeVisible();
  await field('Basic register').fill('16');
  await expect(page.getByText(/does not control the detected pair/)).toBeVisible();
  await button('Route brake to line 1').click();
  await expect(field('Basic register')).toHaveValue('1');
  await expect(field('Precision · ACCU target')).toHaveValue('122');
  await button('Set up brakes').click();
  await expect(button('Apply to draft')).toBeDisabled();
  await select('Hidden input').selectOption('2');
  await expect(modal).toContainText('Use four distinct axes');
  await select('Hidden input').selectOption('3');
  await select('Brake mode').selectOption('7');
  await field('Threshold (%)').fill('12');
  await field('Preview yaw').fill('56');
  await expect(modal.locator('.pedal-preview b')).toHaveText(['50%', '100%']);
  await field('Brake pressed').uncheck();
  await expect(modal.locator('.pedal-preview b')).toHaveText(['0%', '0%']);
  await field('Brake pressed').check();
  await button('Swap sides').click();
  await expect(select('Minus brake')).toHaveValue('2');
  await expect(button('Apply to draft')).toBeEnabled();
  expect(await modal.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.screenshot({ path: 'test-results/pedals-' + width + '.png' });
  await button('Apply to draft').click();
  await expect(page.getByText('BrakeV 3', { exact: true })).toBeVisible();
  await expect(page.getByText(/Starting a link uses stored/)).toBeVisible();
  await button('Undo').click();
  await expect(page.getByText('BrakeV', { exact: true })).toBeVisible();
  await expect(page.getByText(/Starting a link uses stored/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(errors).toEqual([]);
});

test('a verified change to the demo reverses left and right brake responses on the live link', async ({ page }) => {
  await page.goto('/?demo=rudder&tab=link');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Set up brakes').click();
  await button('Swap sides').click();
  await button('Apply to draft').click();
  await page.locator('header.workspace-bar').getByRole('button', { name: /Review/ }).click();
  await button('Write to demo').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button('Start link').click();
  await page.getByRole('slider', { name: /Simulated yaw/ }).press('End');
  await button('Hold Brake').hover();
  await page.mouse.down();
  await expect(page.getByText('Y · 4095', { exact: true })).toBeVisible();
  await expect(page.getByText('Z · 0', { exact: true })).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('Y · 0', { exact: true })).toBeVisible();
  await button('Stop link').click();
});

function leverProfile() {
  const b = demoBlock();
  b.set([0x9d, 0xa0, 0x0c, 255], 0);
  b.set([0x18, 0x21], 8);
  b[0x1e] = 9;
  b.set([0xb6, 2, 11, 30, 10, 0, 0, 0], logicalAxisBase(6));
  b.set([0x17, 7, 11, 30, 10, 0, 0, 0], logicalAxisBase(7));
  b.set([0, 0, 0, 128, 160, 161, 0, 4], physicalAxisBase(7));
  b.set([0x37, 3, 10, 0, 0, 0x2e, 8, 0], logicalAxisBase(8));
  b.set([0x37, 4, 10, 0, 0, 0xae, 8, 0], logicalAxisBase(9));
  return Buffer.from(cfgEncrypt(b));
}

const example = process.env.VKB_PROFILE_DIR && join(process.env.VKB_PROFILE_DIR, 'VKBsim Gunfighter MCG Ultimate Differential Braking.cfg');
for (const width of [1440, 390]) test('adjust an MCG lever on outputs 9 and 10 without changing sensor or button data at ' + width, async ({ page }) => {
  const profile = example && existsSync(example) ? await readFile(example) : leverProfile();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await page.setViewportSize({ width, height: 910 });
  await page.goto('/?tab=link');
  await page.getByLabel('Choose profile file').setInputFiles({
    name: 'MCG.cfg', mimeType: 'application/octet-stream', buffer: profile,
  });
  await expect(page.getByText(/You can set up brakes in this draft/)).toBeVisible();
  await expect(page.getByText(/Yaw 7 · Input 8 · Outputs 9 and 10/)).toBeVisible();
  await expect(page.getByText(/does not control the detected pair/)).toHaveCount(0);
  await button('Set up brakes').click();
  await expect(field('Use an existing brake axis')).toBeChecked();
  await expect(field('Brake line')).toHaveCount(0);
  await expect(button('Apply to draft')).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Minus brake' })).toHaveValue('8');
  await expect(page.getByRole('combobox', { name: 'Plus brake' })).toHaveValue('9');
  await field('Threshold (%)').fill('15');
  await field('Brake fully applied').uncheck();
  await expect(page.locator('.pedal-preview b')).toHaveText(['0%', '0%']);
  const dialog = page.getByRole('dialog');
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await dialog.screenshot({ path: 'test-results/lever-' + width + '.png' });
  await button('Apply to draft').click();
  await expect(page.getByText(/Starting a link uses stored/)).toHaveCount(0);
  await button('Save profile').click();
  const file = page.waitForEvent('download');
  await button('Export .cfg').click();
  const expected = loadBlockFile(new Uint8Array(profile));
  expected[0x620] = expected[0x628] = 15;
  expect(await readFile(await (await file).path())).toEqual(Buffer.from(cfgEncrypt(expected)));
});
