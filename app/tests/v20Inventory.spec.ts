import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

async function open(page: Page, invalid = false) {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  await invoke(page, 'v20Inventory', invalid);
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Choose controller').click();
  await button('Check generation').click();
  await page.getByRole('combobox', { name: 'Profile slot' }).selectOption('2');
  const toggle = page.getByLabel('Also read unit inventory');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await button('Read V20 records').click();
  return button;
}

for (const width of [1360, 390]) test('read V20 unit counts and apply one choice without a USB write · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const button = await open(page);
  await expect(page.getByText(/Unit inventory · 2 reported/)).toBeVisible();
  await button('Compare units').click();
  await button('Compare inventory').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Encoder + 3 buttons');
  await expect(button('Review units (0)')).toBeDisabled();
  await button('Select all changes').click();
  await dialog.getByRole('checkbox', { name: 'Unit 1', exact: true }).uncheck();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/v20-inventory-' + width + '.png' });
  await button('Review units (1)').click();
  await expect(dialog).toContainText('shared controller record');
  await expect(dialog).toContainText('2 changed bytes');
  await button('Change selection').click();
  await button('Review units (1)').click();
  await button('Apply to draft').click();
  await button('Unit 24 · Encoder + 3 buttons').click();
  await expect(page.getByLabel('Buttons', { exact: true }).and(page.getByRole('spinbutton'))).toHaveValue('3');
  await expect(page.getByLabel('Encoders', { exact: true })).toHaveValue('1');
  await expect(button('Unit 1 · None')).toBeVisible();
  await button('Undo').click();
  await expect(button('Unit 24 · None')).toBeVisible();
  await expect(button('Review write')).toBeDisabled();
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, unitReads: 1, selectors: [2, 0], reads: [0, 9216], transfers: [] });
});

test('optional unit reads are scoped to the selected controller', async ({ page }) => {
  const button = await open(page, true);
  await expect(page.getByRole('alert').filter({ hasText: 'Unit inventory failed' })).toBeVisible();
  await button('Disconnect').click();
  await button('Choose controller').click();
  await button('Check generation').click();
  await expect(page.getByLabel('Also read unit inventory')).not.toBeChecked();
});

test('a damaged unit list cannot replace counts and the base V20 read can be retried', async ({ page }) => {
  const button = await open(page, true);
  await expect(page.getByRole('alert').filter({ hasText: 'Unit inventory failed' })).toContainText('CRC-16');
  await page.getByLabel('Also read unit inventory').uncheck();
  await button('Read V20 records').click();
  await button('Units').click();
  await expect(button('Compare inventory')).toHaveCount(0);
  await expect(button('Unit 24 · None')).toBeVisible();
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, unitReads: 1, selectors: [2, 0, 2, 0], transfers: [] });
});
