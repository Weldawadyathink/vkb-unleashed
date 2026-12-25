import { expect, test } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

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
  await expect(page.getByRole('columnheader', { name: 'Encoders' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Potentiometer . 3 buttons/ })).toContainText('02 43 00');
  await expect(page.getByRole('row', { name: /Encoder . 3 buttons/ })).toContainText('03 03 02');
  await page.getByRole('button', { name: 'Inspect module' }).click();
  await expect(page.getByText(/version 0x1234/)).toBeVisible();
  await page.getByRole('button', { name: 'Read slot' }).click();
  await expect(page.getByRole('heading', { name: 'Couldn’t complete operation' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Check device', exact: true }).click();
  await page.getByRole('button', { name: 'Check now', exact: true }).click();
  await expect(page.getByText('The controller matches the last read.')).toBeVisible();
});

for (const width of [1440, 390]) test('Gunfighter calibration groups follow module bindings at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/?demo=gunfighter&tab=calibrate');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('MCG · module 1').click();
  await expect(page.getByLabel('Axis 1', { exact: true })).not.toBeChecked();
  await expect(page.getByLabel('Axis 3', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Axis 9', { exact: true })).toHaveCount(0);
  await button('Select all').click();
  await button('Start calibration').click();
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('middle, armed position');
  await modal.getByRole('button', { name: 'Start calibration' }).click();
  await expect(modal).toContainText('Lift the trigger to safe');
  await page.screenshot({ path: 'test-results/cal-guide-' + width + '.png' });
  await button('Next group').click();
  await expect(modal).toContainText('extremes of X and Y');
  await button('Previous').click();
  expect(await modal.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await button('Cancel calibration').click();
  await button('Cancel and check').click();
  await expect(modal).toHaveCount(0);
});

test('WebHID calibrates only sensor 16 on a simulated 2.21.4 controller', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=calibrate');
  await invoke(page, 'extendedAxes');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await button('Clear selection').click();
  await page.getByLabel('Axis 16', { exact: true }).check();
  await button('Start calibration').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Selected sensors 16');
  await dialog.getByLabel(/understand the risks/).check();
  const backup = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Start calibration' }).click();
  expect((await backup).suggestedFilename()).toMatch(/\.cfg$/);
  await page.getByRole('checkbox', { name: /full range/ }).check();
  await button('Finish and read back').click();
  await expect(page.getByRole('main').getByText(/Calibration ended. Check/)).toBeVisible({ timeout: 12000 });
  const state = await invoke(page, 'state');
  expect(state.commands.map((x: any) => [x.name, x.arg])).toEqual([['axes', 32768], ['start', 0], ['finish', 0]]);
  await page.locator('.diff-list details summary').click();
  await expect(page.locator('.diff-grid')).toContainText('0x696');
});
