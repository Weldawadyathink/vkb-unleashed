import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadBlockFile } from '../src/core/block';
import { physicalEntry } from '../src/core/schema';

const dir = process.env.VKB_PROFILE_DIR;
const real = dir && join(dir, 'ARMA_Stick_Finale.cfg');
const cases = ['demo', ...(real && existsSync(real) ? [real] : [])];
for (const source of cases) test('default Shift routes follow physical line 29 to 35 · ' + (source === 'demo' ? 'demo' : 'published profile'), async ({ page }) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const field = (name: string) => page.getByLabel(name, { exact: true });
  if (source === 'demo') await page.goto('/?demo&tab=buttons');
  else {
    await page.goto('/');
    await field('Choose profile file').setInputFiles(source);
    await page.getByRole('navigation', { name: 'Controller tools' }).getByRole('button', { name: 'Buttons', exact: true }).click();
  }
  const check = async (line: string) => {
    await expect(field('Line number')).toHaveValue(line);
    await expect(field('SHIFT1 output line')).toHaveValue('0');
    await expect(field('SHIFT2 output line')).toHaveValue('0');
  };
  await field('Line number').fill('29');
  await check('29');
  const route = field('SHIFT2 output line');
  await route.fill('75');
  await route.press('Enter');
  await route.selectText();
  await route.pressSequentially('128');
  await route.press('Tab');
  await expect(route).toHaveValue('75');
  await route.fill('0');
  await route.press('Enter');
  await expect(page.locator('.work-page')).toContainText('9c 1c');
  await click('Edit range');
  await page.getByRole('combobox', { name: 'Operation' }).selectOption('copy');
  await page.getByRole('combobox', { name: 'Layer', exact: true }).selectOption('both');
  await field('Destination line').fill('35');
  await click('Apply to draft');
  await check('35');
  await click('Undo');
  await field('Line number').fill('29');
  await click('Button clipboard');
  await click('Copy selection');
  await field('Line number').fill('35');
  await click('Button clipboard');
  await click('Paste into draft');
  await check('35');
  await click('Save profile');
  const file = page.waitForEvent('download');
  await click('Export .cfg');
  const bytes = loadBlockFile(new Uint8Array(await readFile(await (await file).path())));
  for (const [line, value] of [[29, 28], [35, 34]]) {
    const offset = physicalEntry(line - 1);
    expect([...bytes.slice(offset, offset + 2)]).toEqual([128 | value, value]);
  }
});
