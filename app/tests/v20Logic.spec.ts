import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ngExample } from './v20Peer';

for (const width of [1440, 390]) test('V20 Boolean rules follow both LED tables and all three line layers at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 927 });
  const buffer = Buffer.from(ngExample());
  buffer[9] = 0xa1;
  for (const at of [270 + 31 * 6, 3072 + 1016 + 19 * 6]) buffer.set([7, 0, 4, 36, 30, 6], at);
  buffer[3072 + 1136 + 239] = 192;
  await page.goto('/');
  await page.getByLabel('Choose profile file').setInputFiles({ name: 'logic.bin', mimeType: 'application/octet-stream', buffer });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const click = (name: string) => button(name).click();
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const heading = async (name: string) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await click('Boolean');
  await click('Record 30');
  await expect(page.getByText(/LED event uses this inactive/)).toBeVisible();
  await field('Boolean function').selectOption('2');
  await field('Input 1 number').fill('114');
  await field('Input 2 layer').selectOption('2');
  await field('Input 2 number').fill('105');
  await field('Output layer').selectOption('1');
  await field('Output number').fill('128');
  await field('Invert input 1').check();
  await page.locator('.logic-truth summary').click();
  await click('Test off on gives on');
  await expect(page.locator('.logic-truth summary')).toContainText('Test inputs → On');
  await expect(page.getByRole('button', { name: /Arrange|Color group|Copy record/ })).toHaveCount(0);
  await expect(field('Enable timed output')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({ path: 'test-results/logic-ng-' + width + '.png', fullPage: true });
  for (const [link, title] of [['Physical 114', 'Physical contact 114'], ['Logical 105', 'Logical line 105'], ['Virtual 128', 'Virtual line 128']]) {
    await click(link); await heading(title); await click('Boolean'); await heading('Record 30');
  }
  for (const [link, title] of [['Shared rule 32', 'Rule 32'], ['Profile rule 20', 'Rule 20']]) {
    await click(link); await heading(title);
    await click('Open Boolean record 30'); await heading('Record 30');
  }
  await click('Clear record');
  await expect(field('Boolean function')).toHaveValue('0');
  await click('Undo');
  await expect(field('Boolean function')).toHaveValue('2');
  await click('Record 1');
  await field('Boolean function').selectOption('15');
  await field('Input axis').fill('32');
  await field('Second threshold (%)').fill('80');
  await click('Compare');
  await field('Filter changed settings').fill('Boolean 1');
  await expect(page.getByRole('table')).toContainText('Input axis');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export/ }).click();
  buffer.set([31, 50, 80, 255, 0, 192, 3, 0], 3072 + 1136);
  buffer.set([113, 104, 2, 127, 16, 134, 0, 192], 3072 + 1136 + 29 * 8);
  expect((await readFile(await (await download).path())).equals(buffer)).toBe(true);
});
