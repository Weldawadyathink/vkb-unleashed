import { expect, test } from '@playwright/test';
import { cfgEncrypt } from '../src/core/block';
import { demoBlock } from '../src/core/mock';

for (const width of [1440, 390]) test('inspect a changed profile byte, move and undo at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 880 });
  await page.goto('/?demo=gladiator&tab=axes');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Deadzone, centre / low (%)', { exact: true }).fill('4');
  if (await button('Open navigation').isVisible()) await button('Open navigation').click();
  await button('Block map').click();
  const grid = page.getByRole('grid', { name: 'Profile bytes' });
  const info = page.locator('.where');
  const selected = grid.locator('[aria-selected="true"]');
  await expect(grid.locator('.byte')).toHaveCount(4096);
  await expect(page.getByText('1 changed byte', { exact: true })).toBeVisible();
  await button('Next change').click();
  await expect(grid).toBeFocused();
  await expect(selected).toHaveClass(/chg/);
  await expect(info).toContainText('Logical axes');
  await expect(info).toHaveText(/Original 0x[0-9a-f]{2} \([01]{8}\).*Draft 0x[0-9a-f]{2} \([01]{8}\)/);
  const changed = Number(await selected.getAttribute('data-offset'));
  expect(changed).toBeGreaterThanOrEqual(8);
  await grid.press('ArrowRight');
  await expect(selected).toHaveAttribute('data-offset', String(changed + 1));
  await button('Previous change').click();
  await expect(selected).toHaveAttribute('data-offset', String(changed));
  const jump = page.getByLabel('Hex address');
  await jump.fill('0x31C');
  await jump.press('Enter');
  await expect(info).toContainText('0x31c · Folding trigger');
  const columns = await grid.locator('.hexrow').first().locator('.byte').count();
  await grid.press('ArrowDown');
  await expect(selected).toHaveAttribute('data-offset', String(0x31c + columns));
  // On narrow screens the long caption at 0x324 used to move the grid
  // under a stationary pointer hovering the short caption at 0x328.
  const top = () => grid.evaluate(el => el.getBoundingClientRect().top + window.scrollY);
  const originalTop = await top();
  await grid.locator('[data-offset="804"]').hover();
  await expect(info).toContainText('Undocumented bytes after trigger');
  expect(await top()).toBe(originalTop);
  await grid.locator('[data-offset="808"]').hover();
  await expect(info).toContainText('Brake lever');
  expect(await top()).toBe(originalTop);
  await grid.locator('[data-offset="808"]').click();
  await expect(info).toContainText('0x328 · Brake lever');
  await grid.press('Control+End');
  await expect(selected).toHaveAttribute('data-offset', '4095');
  await grid.press('ArrowRight');
  await expect(selected).toHaveAttribute('data-offset', '4095');
  await grid.press('Control+Home');
  await expect(selected).toHaveAttribute('data-offset', '0');
  await grid.press('Control+z');
  await expect(button('Next change')).toBeDisabled();
  await expect(grid.locator('.chg')).toHaveCount(0);
  expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('limit addresses to the opened Classic profile and restore selection after previewing', async ({ page }) => {
  await page.goto('/?tab=block');
  await page.getByLabel('Choose profile file').setInputFiles({
    name: 'classic.cfg', mimeType: 'application/octet-stream', buffer: Buffer.from(cfgEncrypt(demoBlock().slice(0, 1024))),
  });
  const address = page.getByLabel('Hex address');
  for (const value of ['400', '31c!', '-1', '0x', '']) {
    await address.fill(value);
    await address.press('Enter');
    await expect(address).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toContainText('0x3ff');
  }
  await address.fill('3ff');
  await address.press('Enter');
  const info = page.locator('.where');
  await expect(info).toContainText('0x3ff');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.locator('[data-offset="815"]').hover();
  await expect(info).toContainText('Configured serial number');
  await address.hover();
  await expect(info).toContainText('0x3ff');
});
