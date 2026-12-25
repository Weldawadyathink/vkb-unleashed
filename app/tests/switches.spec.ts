import { expect, test } from '@playwright/test';

for (const width of [1360, 390]) test('configure SEM switches and undo both assignments together at ' + width, async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/?demo=gnx');
  await button('SEM switch setup').click();
  const d = page.getByRole('dialog');
  await expect(d.getByLabel('Flaps switch mode').locator('option[value="0"]')).toBeDisabled();
  await d.getByLabel('Flaps switch mode').selectOption('3');
  await d.getByLabel('Landing gear switch mode').selectOption('3');
  await expect(button('Apply to draft')).toBeDisabled();
  await d.getByLabel('Landing gear switch mode').selectOption('4');
  await expect(d).toContainText('Enable axis 5');
  expect(await d.evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
  await page.screenshot({ path: 'test-results/switches-' + width + '.png' });
  await button('Apply to draft').click();
  await expect(page.getByLabel('Edit axis 4 Rot X')).toBeVisible();
  await expect(page.getByLabel('Edit axis 5 Rot Y')).toBeVisible();
  await button('Undo').click();
  await expect(page.getByLabel('Edit axis 4 Rot X')).toHaveCount(0);
  await expect(page.getByLabel('Edit axis 5 Rot Y')).toHaveCount(0);
  await expect(button('Undo')).toBeDisabled();
});

test('STEM setup also works from the module settings and preserves register and LED counts', async ({ page }) => {
  await page.goto('/?demo=stecs&tab=device');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('Modules');
  await click('Module 3 STEM');
  await click('STEM switch setup');
  await page.getByLabel('Up / down switch mode').selectOption('6');
  await click('Apply to draft');
  await expect(page.getByLabel('Slot 1 role')).toHaveValue('1');
  await expect(page.getByLabel('Slot 1 axis')).toHaveValue('7');
  await expect(page.getByLabel('Register count')).toHaveValue('3');
  await expect(page.getByLabel('LED count')).toHaveValue('1');
  await click('STEM switch setup');
  await page.getByLabel('Up / down switch mode').selectOption('');
  await page.getByLabel(/Disable and hide/).check();
  await click('Apply to draft');
  await expect(page.getByLabel('Slot 1 role')).toHaveValue('0');
  await expect(page.getByLabel('Axis count')).toHaveValue('0');
});
