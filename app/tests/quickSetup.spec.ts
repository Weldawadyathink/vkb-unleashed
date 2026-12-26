import { expect, test } from '@playwright/test';
import { withFixedCrc } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { invoke, virtualUsb } from './usbFixture';

for (const width of [1440, 790, 390]) test('quick setup tracks real travel independently of draft edits at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 955 });
  await page.goto('/?demo&tab=setup');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const x = page.getByRole('group', { name: 'Output 1 · X', exact: true });
  const direction = x.getByLabel('Invert', { exact: true });
  const low = x.getByLabel('Centre (%)', { exact: true });
  const meter = x.getByRole('meter');
  await expect(low).toHaveValue('3');
  await expect(meter).toHaveAttribute('aria-valuenow', '50');
  await page.getByRole('button', { name: /Demo controls/ }).click();
  const slider = page.getByRole('slider', { name: '1 · X', exact: true });
  await slider.fill('900');
  await expect(meter).toHaveAttribute('aria-valuenow', '90');
  await slider.fill('0');
  await expect(meter).toHaveAttribute('aria-valuenow', '0');
  await expect(x).toContainText('0.0–90.0%');
  await expect(page.locator('.setup-movement button')).toHaveCount(1);
  await button('1 · X').click();
  await expect(x).toBeFocused();
  await direction.check();
  await low.fill('1.4');
  await low.press('Enter');
  await expect(meter).toHaveAttribute('aria-valuenow', '0');
  await page.getByRole('button', { name: /Demo controls/ }).click();
  await page.screenshot({ path: 'test-results/quick-setup-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await button('Undo').click();
  await expect(low).toHaveValue('3');
  await expect(direction).toBeChecked();
  await button('Redo').click();
  await expect(low).toHaveValue('1.4');
  await button('Clear ranges').click();
  await expect(button('1 · X')).toHaveCount(0);
  await button('Tune deadzones').click();
  await page.getByLabel('Centre amount').fill('0.8');
  await button('Apply to draft').click();
  await expect(low).toHaveValue('2.2');
  await button('Open axis 1').click();
  await expect(page.getByLabel('Inverted', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Deadzone, centre / low (%)')).toHaveValue('2.2');
});

test('an offline linked axis has no independently editable centre or mock measurements', async ({ page }) => {
  await page.goto('/?tab=setup');
  const data = demoBlock();
  data[0x45] |= 64;
  data[0x47] = 0;
  data[0x54] &= ~128;
  await page.getByLabel('Choose profile file').setInputFiles({
    name: 'linked.bin', buffer: Buffer.from(withFixedCrc(data)), mimeType: 'application/octet-stream',
  });
  await expect(page.getByText(/Offline profile. Live travel/)).toBeVisible();
  await expect(page.getByRole('meter')).toHaveCount(0);
  const y = page.getByRole('group', { name: /^Output 2 / });
  await expect(y.getByLabel('Centre (%)')).toHaveCount(0);
  await y.getByRole('button', { name: 'Shared with 1' }).click();
  await expect(page.getByRole('group', { name: /^Output 1 / })).toBeFocused();
  const throttle = page.getByRole('group', { name: /^Output 4 / });
  await expect(throttle.getByLabel('Low end (%)')).toHaveValue('0');
  await expect(throttle.getByLabel('High end (%)')).toHaveValue('3');
});

test('a legacy device requires the same draft consent and the live page sends no commands to write', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=setup');
  await invoke(page, 'format', 1024);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('USB format · XT2').click();
  await page.getByRole('dialog').getByRole('button', { name: /1024 bytes/ }).click();
  await button('Connect controller').click();
  const first = page.getByRole('group', { name: /^Output 1 / });
  await expect(first.getByRole('meter')).toBeVisible();
  const invert = first.getByLabel('Invert', { exact: true });
  await invert.click();
  await button('Unlock and edit').click();
  await expect(invert).toBeChecked();
  await button('Undo').click();
  await expect(invert).not.toBeChecked();
  expect(await invoke(page, 'state')).toMatchObject({ open: true, writes: 0 });
});
