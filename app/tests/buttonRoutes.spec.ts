import { test, expect, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

function controls(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const panel = page.getByRole('region', { name: 'Modifier outputs' });
  return { button, field, panel };
}

for (const width of [1440, 390]) test('follow modifier outputs and the defining Boolean record at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const { field, panel, button } = controls(page);
  await page.goto('/?demo&tab=buttons');
  await field('Line number').fill('61');
  await field('Physical function').selectOption('modal');
  await expect(panel).toContainText('Set up modal switch 1');
  await button('Boolean logic').click();
  await field('Boolean function').selectOption('16');
  await field('Positions').fill('4');
  await field('Shift layer').selectOption('1');
  await field('Shift number').fill('12');
  await button('ButtonM on line 61').click();
  await expect(panel).toContainText('Shift from Physical 12');
  await expect(panel.locator('.button-route')).toHaveCount(8);
  await expect(panel).toContainText('Position 4 + Shift');
  await expect(panel).toContainText('Line 69 · Auto · 69');
  await panel.screenshot({ path: 'test-results/routes-' + width + '.png' });
  await field('Find line').fill('nothing matches these');
  await panel.getByRole('button', { name: /^Line 69 ·/ }).click();
  await expect(field('Line number')).toHaveValue('69');
  await expect(field('Find line')).toHaveValue('');
  await expect(field('Show lines')).toHaveValue('all');
  await field('Logical output').selectOption('none');
  await panel.getByRole('button', { name: 'ButtonM on line 61' }).click();
  await expect(panel).toContainText('Line 69 · No function');
  await button('Undo').click();
  await expect(panel).toContainText('Line 69 · Auto · 69');
  await button('Open Boolean record 1').click();
  await field('Neutral position').check();
  await button('ButtonM on line 61').click();
  await expect(panel).toContainText('Line 61 · Auto · 61');
  await expect(panel).toContainText('Check on hardware');
  await field('Alternate output line').fill('127');
  await expect(panel).toContainText('Out of range');
  await expect(panel.getByRole('button', { name: /Out of range/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('separate live Shift and SubShift matches from output reports and stop on a slot change', async ({ page }) => {
  await virtualUsb(page);
  const { field, panel, button } = controls(page);
  await page.goto('/?tab=buttons');
  await button('Connect controller').click();
  await field('Line number').fill('5');
  await field('Physical function').selectOption('buttonX');
  await button('Unlock and edit').click();
  await field('SubShift 7 output line').fill('45');
  await field('Use SHIFT1').check();
  await field('Use SHIFT2').check();
  await invoke(page, 'busShift', 1 + (1 << 14));
  const active = panel.locator('.button-route').filter({ hasText: 'Modifiers match' });
  await expect(active).toContainText('Shift 1 + SubShift 7');
  await expect(active).toContainText('Line 47');
  await expect(active).not.toContainText('Virtual on');
  await invoke(page, 'v20Lights', true);
  await expect(active).toContainText('Virtual on');
  await invoke(page, 'busShift', 2);
  await expect(active).toContainText('Line 48');
  await expect(active).not.toContainText('Virtual on');
  await expect(panel).toContainText('Virtual on');
  await invoke(page, 'busShift', 3);
  await expect(active).toHaveCount(0);
  await invoke(page, 'busSlot', false);
  await expect(page.getByText(/Slot 2 is active/).first()).toBeVisible();
  await expect(panel).not.toContainText('Virtual on');
  await expect(panel).toContainText('Line 47');
  expect((await invoke(page, 'state')).writes).toBe(0);
});
