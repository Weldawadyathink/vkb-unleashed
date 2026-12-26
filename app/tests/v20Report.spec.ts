import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const report = (p: Page) => button(p, 'Report').click();
const row = (p: Page, name: string) => p.getByRole('table', { name }).locator('tbody tr');
async function save(p: Page, name: string) {
  const waiting = p.waitForEvent('download');
  await button(p, name).click();
  const file = await waiting;
  return readFile(await file.path(), 'utf8');
}

for (const width of [1440, 390]) test('V20 assignment report with separate layers, original view and filtered exports at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  await page.goto('/?demo=v20');
  await report(page);
  const buttons = row(page, 'Button assignments');
  const axes = row(page, 'Axis assignments');
  const logic = row(page, 'Boolean logic');
  await expect(buttons).toHaveCount(32);
  await expect(axes).toHaveCount(4);
  await expect(logic).toHaveCount(1);
  await expect(buttons.nth(3)).toContainText('Auto · 26 · Line 26');
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({ path: 'test-results/ng-report-' + width + '.png' });
  await button(page, 'Edit virtual line 8').click();
  await expect(page.getByRole('heading', { name: 'Virtual line 8' })).toBeVisible();
  await report(page);
  await button(page, 'Edit physical contact 5').click();
  await expect(page.getByRole('heading', { name: 'Physical contact 5' })).toBeVisible();
  await report(page);
  await button(page, 'Edit Boolean record 1').click();
  await expect(page.getByRole('heading', { name: 'Record 1' })).toBeVisible();
  await report(page);
  await button(page, 'Edit axis 3').click();
  await expect(page.getByLabel('Logical axis', { exact: true })).toHaveValue('3');
  await page.getByLabel('Anti-deadzone (%)').fill('7.1');
  await report(page);
  await button(page, 'Edit line 26').click();
  await page.getByLabel('Output', { exact: true }).selectOption('button');
  await page.getByLabel('Joystick button', { exact: true }).fill('72');
  await report(page);
  await page.getByLabel('Records to include').selectOption('edited');
  await expect(buttons).toHaveCount(2);
  await expect(axes).toHaveCount(1);
  await expect(logic).toHaveCount(0);
  const json = JSON.parse(await save(page, 'JSON'));
  expect(json).toMatchObject({ format: 'V20', scope: 'edited', draft: true, firmware: '2.20.C' });
  expect(json.buttons).toMatchObject([{ number: 4, shift1: 'Button 72 · Line 26' }, { number: 26, logical: 'Button 72' }]);
  expect(json.axes).toMatchObject([{ number: 3, anti: '7.1%' }]);
  await page.getByLabel('Search report').fill('Unit 1');
  await expect(buttons).toHaveCount(1);
  const csv = await save(page, 'Export CSV');
  expect(csv).toContain('"Virtual function","Logical output"');
  expect(csv).toContain('"Button 72 · Line 26"');
  expect(csv).not.toContain('"Button","26"');
  await page.getByLabel('Show original').check();
  await expect(page.locator('.device-report')).not.toContainText('Button 72');
  await expect(buttons.nth(3)).toContainText('Auto · 26 · Line 26');
});

test('V20 prints every configured layer, axis and rule without the workspace navigation', async ({ page }) => {
  await page.goto('/?demo=v20');
  await report(page);
  await page.getByLabel('Records to include').selectOption('all');
  await page.getByLabel('Function details').check();
  await expect(row(page, 'Button assignments')).toHaveCount(128);
  await expect(row(page, 'Axis assignments')).toHaveCount(32);
  await expect(row(page, 'Boolean logic')).toHaveCount(30);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.workspace-bar')).toBeHidden();
  await expect(page.locator('.report-actions')).toBeHidden();
  await expect(page.getByText(/VKB Unleashed · Device report/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'V20 tools' })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const pdf = await page.pdf({ path: 'test-results/ng-report.pdf', format: 'A4', preferCSSPageSize: true });
  expect(pdf.length).toBeGreaterThan(10000);
});
