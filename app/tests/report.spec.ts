import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

for (const width of [1440, 390]) test('assignment report, routes and draft comparison at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  const get = (name: string) => page.getByRole('button', { name, exact: true });
  const navigate = async (name: string) => {
    if (width < 720) await get('Open navigation').click();
    await get(name).click();
  };
  await page.goto('/?demo&tab=report');
  const table = page.getByRole('table', { name: 'Button assignments' });
  await expect(table.getByRole('cell', { name: /^Trigger 1/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Axis assignments' })).toBeVisible();
  await page.screenshot({ path: 'test-results/report-' + width + '.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const search = page.getByLabel('Search report');
  await search.fill('Trigger 1');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  const csv = page.waitForEvent('download');
  await get('Export CSV').click();
  const text = await readFile(await (await csv).path(), 'utf8');
  expect(text).toContain('"Button","10","Trigger 1"');
  expect(text.split('\r\n')).toHaveLength(3);
  await get('Edit line 10').click();
  await expect(page.getByLabel('Line number', { exact: true })).toHaveValue('10');
  await page.getByLabel('Joystick button', { exact: true }).fill('66');
  await navigate('Device report');
  await expect(page.getByText(/Editor draft/)).toBeVisible();
  await page.getByLabel('Records to include').selectOption('edited');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table).toContainText('Button 66');
  const file = page.waitForEvent('download');
  await get('JSON').click();
  const data = JSON.parse(await readFile(await (await file).path(), 'utf8'));
  expect(data).toMatchObject({ draft: true, buttons: [{ number: 10, logical: 'Button 66', changed: true }] });
  await page.getByLabel('Show original').check();
  await expect(table).not.toContainText('Button 66');
  await get('Edit axis 2').click();
  await expect(get('Axis 2')).toHaveAttribute('aria-pressed', 'true');
});

test('print media exposes the complete report and hides the workspace chrome', async ({ page }) => {
  await page.goto('/?demo&tab=report');
  await page.getByLabel('Records to include').selectOption('all');
  await page.getByLabel('Function details').check();
  await expect(page.getByRole('table', { name: 'Button assignments' }).locator('tbody tr')).toHaveCount(128);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect(page.locator('.report-actions')).toBeHidden();
  await expect(page.getByText(/VKB Unleashed · Device report/)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const pdf = await page.pdf({ path: 'test-results/device-report.pdf', format: 'A4', preferCSSPageSize: true });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(10000);
});
