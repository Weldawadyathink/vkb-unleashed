import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { cfgEncrypt, loadBlockFile } from '../src/core/block';
import { physicalEntry } from '../src/core/schema';
import { brakeProfile } from './brakeFixture';

test('preserve an unlisted short press through nearby edits, replacement and undo', async ({ page }) => {
  const original = loadBlockFile(new Uint8Array(await brakeProfile()));
  const at = physicalEntry(33);
  original.set([0x2e, 0xe8], at); // MCG Ultimate, firmware 2.11.8
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await page.goto('/');
  await field('Choose profile file').setInputFiles({ name: 'MCG.cfg', mimeType: 'application/octet-stream',
    buffer: Buffer.from(cfgEncrypt(original)) });
  await page.getByRole('navigation', { name: 'Controller tools' }).getByRole('button', { name: 'Buttons', exact: true }).click();
  await field('Line number').fill('34');
  await expect(field('Short press').locator('option:checked')).toHaveText('Stored value 3');
  await expect(page.getByText('Outside the listed choices. Kept until changed.', { exact: true })).toBeVisible();
  await field('Start in hat mode').uncheck();
  await expect(field('Short press')).toHaveValue('3');
  await field('Short press').selectOption('1');
  await expect(page.getByText('Outside the listed choices. Kept until changed.', { exact: true })).toHaveCount(0);
  await button('Undo').click();
  await expect(field('Short press')).toHaveValue('3');
  await button('Save profile').click();
  const downloaded = page.waitForEvent('download');
  await button('Export .cfg').click();
  const exported = await readFile(await (await downloaded).path());
  original[at + 1] &= 127;
  expect(exported).toEqual(Buffer.from(cfgEncrypt(original)));
});
