import { expect, test } from '@playwright/test';

test('guided axis calibration holds the workspace, cancels and verifies a partial finish', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto('/?demo&tab=calibrate');
  const start = page.getByRole('button', { name: 'Start calibration' });
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(start).toBeDisabled();
  await page.getByLabel('Axis 1', { exact: true }).check();
  const begin = async () => {
    await start.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Start calibration' }).click();
    await expect(page.getByRole('heading', { name: 'Calibration in progress' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Finish and read back' })).toBeDisabled();
  };
  await begin();
  await page.getByRole('button', { name: 'Cancel calibration' }).click();
  await page.getByRole('button', { name: 'Cancel and check' }).click();
  await expect(page.getByRole('main').getByText('Cancelled. Stored settings match the original.')).toBeVisible();
  await begin();
  await page.getByRole('checkbox', { name: /full range/ }).check();
  await page.getByRole('button', { name: 'Finish and read back' }).click();
  await expect(page.getByRole('main').getByText(/Calibration ended. Check/)).toBeVisible();
  await expect(page.locator('.diff-list details')).toHaveCount(1);
  await page.locator('.diff-list details summary').click();
  await expect(page.locator('.diff-grid')).toContainText('0x080');
  expect(errors).toEqual([]);
});

test('inspect service statistics, active memory and unit inventory', async ({ page }) => {
  await page.goto('/?demo&tab=diagnostics');
  await page.getByRole('button', { name: 'Request statistics' }).click();
  await expect(page.getByRole('columnheader', { name: 'Bus errors' })).toBeVisible();
  await page.getByRole('button', { name: 'Compare RAM' }).click();
  await expect(page.getByText('Matches the stored configuration.')).toBeVisible();
  await page.getByRole('button', { name: 'Read units' }).click();
  await expect(page.getByRole('columnheader', { name: 'Registers' })).toBeVisible();
  await page.getByRole('button', { name: 'Inspect module' }).click();
  await expect(page.getByText(/version 0x1234/)).toBeVisible();
  await page.getByRole('button', { name: 'Read slot' }).click();
  await expect(page.getByRole('heading', { name: 'Couldn’t complete operation' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Check device', exact: true }).click();
  await page.getByRole('button', { name: 'Check now', exact: true }).click();
  await expect(page.getByText('The controller matches the last read.')).toBeVisible();
});
