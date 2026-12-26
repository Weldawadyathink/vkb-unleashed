import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const diagram = (page: Page) => page.getByRole('group', { name: 'Stick diagram', exact: true });

for (const [width, look] of [[1024, 'standard-right'], [768, 'omni-right'], [390, 'standard-left'], [320, 'omni-left']] as const) {
  test('select and edit a compact stick at ' + width + ' · ' + look, async ({ page }) => {
    await page.setViewportSize({ width, height: 874 });
    await page.goto('/?demo&look=' + look);
    const map = diagram(page);
    await expect(map.locator('.stickart .lines')).toBeAttached();
    const selectors = map.getByRole('button');
    await expect(selectors).toHaveCount(12);
    const rects = await selectors.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
    for (const [i, rect] of rects.entries()) {
      expect(rect.width).toBeGreaterThanOrEqual(40);
      expect(rect.height).toBeGreaterThanOrEqual(35);
      for (const other of rects.slice(i + 1)) {
        expect(rect.right <= other.left || other.right <= rect.left ||
          rect.bottom <= other.top || other.bottom <= rect.top).toBe(true);
      }
    }
    const group = page.getByLabel('Control group', { exact: true });
    await expect(group).toHaveValue('trigger');
    await button(page, 'A1 · mini-stick').click();
    await expect(group).toHaveValue('a1');
    await expect(page.getByRole('button', { name: /A1 · mini-stick .*Switches/ })).toHaveCount(1);
    await page.screenshot({ path: 'test-results/compact-' + look + '.png', fullPage: true });
    await button(page, 'Rapid-fire trigger').click();
    await expect(group).toHaveValue('rapid');
    await expect(page.getByRole('button', { name: /Rapid-fire trigger up,/ })).toBeVisible();
    await group.selectOption('trigger');
    await button(page, 'Control names').click();
    await expect(page.getByLabel('Physical line', { exact: true })).toHaveValue('10');
    await button(page, 'Close dialog').click();
    await button(page, 'Main trigger first stage, Button 1').click();
    await page.getByLabel('Button number').fill('62');
    await button(page, 'Done').click();
    await expect(page.getByRole('button', { name: /Main trigger first stage, Button 62/ })).toBeVisible();
    await button(page, 'Undo').click();
    await expect(button(page, 'Main trigger first stage, Button 1')).toBeVisible();
    await button(page, 'Show axes').click();
    await page.getByRole('button', { name: /^Stick X/ }).click();
    await expect(page.getByRole('dialog', { name: 'Axis settings' })).toBeVisible();
    await button(page, 'Done').click();
    await button(page, 'List').click();
    await expect(map).toHaveCount(0);
    await expect(button(page, 'Main trigger first stage, Button 1')).toBeVisible();
    await button(page, 'Diagram').click();
    await expect(map).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.setViewportSize({ width: 1440, height: 920 });
    await expect(page.getByRole('img', { name: 'The stick and what each of its controls sends' })).toBeVisible();
    await expect(map).toHaveCount(0);
  });
}
