import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) test('T-Link routes manual and focused input and releases on focus loss at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  await page.goto('/?demo&tab=link');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const checkWidth = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await field('Basic register').fill('5');
  await expect(button('Line 33 →')).toBeVisible();
  await field('Precision · ACCU source').selectOption('key');
  await field('Precision · ACCU key').press('KeyP');
  await field('Precision · ACCU target').fill('1');
  await expect(button('Start link')).toBeDisabled();
  await field('Precision · ACCU target').fill('2');
  await button('Save routing').click();
  await expect(page.getByText(/Saved link settings/)).toBeVisible();
  await page.reload();
  await expect(field('Precision · ACCU key')).toHaveValue('KeyP');
  await expect(field('Basic register')).toHaveValue('5');
  await checkWidth();
  await page.screenshot({ path: 'test-results/link-' + width + '.png', fullPage: true });
  await button('Start link').click();
  const brake = button('Hold Brake'), precision = page.locator('.link-holds [role=status]');
  await brake.hover();
  await page.mouse.down();
  await expect(brake).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.down('KeyP');
  await expect(precision).toContainText('Pressed');
  await checkWidth();
  await page.screenshot({ path: 'test-results/link-active-' + width + '.png' });
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await expect(brake).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(precision).toContainText('Released');
  await page.keyboard.up('KeyP');
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Sent a neutral button report/)).toBeVisible();
  await button('Start link').click();
  await expect(button('Stop link')).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('T-Link ends cleanly on lost gamepad and corrupted saved routes never crash the workspace', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { id: 'Pedal test', index: 1, connected: true, buttons: [{ pressed: true }] };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, pad] });
    window.addEventListener('gamepaddisconnected', () => { pad.connected = false; });
  });
  await page.goto('/?demo&tab=link');
  await page.getByRole('button', { name: 'Save routing' }).click();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(name => name.startsWith('vkb-unleashed:link:'));
    if (!key) throw new Error('No saved link');
    localStorage.setItem(key, '{"register":1,"routes":[null,null]}');
  });
  await page.reload();
  await page.getByLabel('Brake source').selectOption('pad');
  const start = page.getByRole('button', { name: 'Start link' });
  await expect(start).toBeDisabled();
  await page.getByLabel('Source gamepad').selectOption('1');
  await page.getByLabel('Brake input').fill('2');
  await expect(start).toBeDisabled();
  await page.getByLabel('Brake input').fill('1');
  await start.click();
  await expect(page.locator('.link-holds [role=status]')).toContainText('Pressed');
  await page.evaluate(() => window.dispatchEvent(new Event('gamepaddisconnected')));
  await expect(page.getByRole('dialog')).toContainText('Source gamepad disconnected');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(start).toBeDisabled();
});
