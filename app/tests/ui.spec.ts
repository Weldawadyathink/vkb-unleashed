import { test, expect } from '@playwright/test';

for (const width of [1440, 1024, 390]) {
  test('home and demo at ' + width, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.setViewportSize({ width, height: width === 1440 ? 940 : 850 });
    await page.goto('/');
    await expect(page).toHaveTitle('VKB Unleashed');
    await expect(page.getByRole('button', { name: 'Connect controller' })).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: 'test-results/home-' + width + '.png', fullPage: true });
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('button', { name: 'Try the demo' }).click();
    await expect(page.getByRole('heading', { name: 'Control map' })).toBeVisible();
    await page.screenshot({ path: 'test-results/map-' + width + '.png', fullPage: true });
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    expect(errors).toEqual([]);
  });
}
