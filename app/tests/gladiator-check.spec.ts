import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const hand = (page: Page, name: 'Left' | 'Right') => page.getByRole('region', { name: name + ' Gladiator' });

async function openPair(page: Page) {
  await virtualUsb(page);
  await page.goto('/');
  await button(page, 'Connect two Gladiators').click();
  await invoke(page, 'leftGrip');
  await button(page, 'Choose first stick').click();
  await invoke(page, 'other');
  await button(page, 'Choose left stick').click();
  await button(page, 'Open in Dual Gladiators').click();
  for (const name of ['Left', 'Right'] as const) await expect(hand(page, name)).toContainText('Normal');
}

test('captures travel between renders, keeps checks independent and clears on a short slot change', async ({ page }) => {
  await openPair(page);
  const left = hand(page, 'Left'), right = hand(page, 'Right');
  const before = await invoke(page, 'features');
  await right.locator('.travel-check summary').click();
  await expect(right.locator('.travel-check')).toContainText('mini-stick');
  await invoke(page, 'axisBurst', 2);
  await invoke(page, 'tap', 36);
  await expect(right.locator('.travel-check')).toContainText('1 of 6 reached both ends');
  await expect(right.locator('.travel-grid .complete')).toContainText('0.0% – 100.0%');
  await expect(left.locator('.travel-check')).toContainText('0 of 6');
  const review = button(page, 'Review both checks');
  await review.click();
  const modal = page.getByRole('dialog', { name: 'Both input checks' });
  await modal.getByText('Preview JSON').click();
  const preview = modal.locator('pre');
  await expect(preview).toContainText('rapid.fire.down');
  const text = await preview.textContent();
  await invoke(page, 'axisBurst', 0);
  await expect(right.locator('.travel-check')).toContainText('2 of 6');
  const pending = page.waitForEvent('download');
  await button(page, 'Save check JSON').click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe('gladiator-input-check.json');
  const content = await readFile(await file.path(), 'utf8');
  expect(content).toBe(text);
  const record = JSON.parse(content);
  expect(record.source).toBe('device');
  expect(record.right.contacts).toContainEqual({ control: 'rapid.fire.down', line: 36, state: 'Both ways' });
  expect(record.right.axes[2]).toMatchObject({ low: 0, high: 2047, latest: 1024, status: 'Both ends' });
  expect(record.right.axes[0].status).toBe('Waiting');
  expect(record.left.axes[2].status).toBe('Waiting');
  await button(page, 'Close').click();
  // Collect before the next animation frame can repaint an already stale monitor.
  await review.evaluate(el => {
    (window as any).usbTest.slotPulse();
    (el as HTMLButtonElement).click();
  });
  await expect(modal).toBeVisible();
  const fresh = JSON.parse((await modal.locator('pre').textContent())!);
  expect(fresh.right.axes[0].status).toBe('Waiting');
  expect(fresh.right.axes[2].status).toBe('Waiting');
  expect(fresh.right.contacts.every((c: { state: string }) => c.state === 'No change')).toBe(true);
  await button(page, 'Close').click();
  await expect(right.locator('.travel-check')).toContainText('0 of 6');
  await expect(right.locator('.contact-check')).toContainText('0 of ');
  await invoke(page, 'busSlot', false);
  await expect(right.locator('.travel-check')).toHaveCount(0);
  await review.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Wait for primary input' })).toBeVisible();
  await expect(modal).toHaveCount(0);
  await invoke(page, 'disconnect');
  await expect(review).toBeDisabled();
  await expect(left.locator('.travel-check')).toBeVisible();
  expect(await invoke(page, 'features')).toBe(before);
});

for (const width of [1440, 320]) test('demo exercise and reset travel on both hands at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  await page.goto('/?demo=dual');
  const left = hand(page, 'Left');
  await left.locator('.travel-check summary').click();
  await left.getByRole('button', { name: /Demo controls/ }).click();
  const axis = left.getByRole('slider').first();
  await axis.press('Home');
  await axis.press('End');
  await expect(left.locator('.travel-check')).toContainText('1 of 6');
  await left.getByRole('button', { name: 'Release all' }).click();
  await button(page, 'Reset readings').click();
  await expect(left.locator('.travel-check')).toContainText('0 of 6');
  await button(page, 'Review both checks').click();
  const report = page.getByRole('dialog', { name: 'Both input checks' });
  await expect(report).toContainText('Simulated input');
  await report.getByText('Preview JSON').click();
  expect(await report.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
