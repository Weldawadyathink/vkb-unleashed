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

for (const [model, width, grip] of [['stecs', 390, 'Throttle grip'], ['space', 1440, 'Space grip']] as const) {
  test(model + ' full calibration uses physical base markers and keeps partial guidance separate', async ({ page }) => {
    await page.setViewportSize({ width, height: 880 });
    await page.goto('/?demo=' + model + '&tab=calibrate');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog');
    const marker = (n: number) => dialog.getByRole('img', { name: 'Throttle target ' + n + ' percent' });
    await button('Start calibration').click();
    await expect(marker(50)).toBeVisible();
    await expect(dialog).toContainText('STEM up/down');
    await dialog.getByRole('button', { name: 'Start calibration' }).click();
    await expect(marker(0)).toBeVisible();
    const labelHeights = await marker(0).locator('span').evaluateAll(labels => labels.map(label => label.clientHeight));
    expect(new Set(labelHeights).size).toBe(1);
    await dialog.locator('.calibration-guide').screenshot({ path: 'test-results/throttle-guide-' + model + '.png' });
    await button('Next step').click();
    await expect(marker(100)).toBeVisible();
    await button('Previous').click();
    await expect(marker(0)).toBeVisible();
    await button('Next step').click();
    await button('Next step').click();
    await expect(dialog).toContainText(grip);
    expect(await dialog.evaluate(d => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
    await button('Cancel calibration').click();
    await button('Cancel and check').click();
    await expect(dialog).toHaveCount(0);
    await button('Clear selection').click();
    await page.getByLabel('Axis 1', { exact: true }).check();
    await button('Start calibration').click();
    await expect(marker(50)).toHaveCount(0);
    await expect(dialog).toContainText('Selected sensors 1');
    await button('Cancel').click();
  });
}

test('unplugging the calibration target releases the dialog without sending a final command', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=calibrate');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await button('Start calibration').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/understand the risks/).check();
  await dialog.getByRole('button', { name: 'Start calibration' }).click();
  await expect(button('Cancel calibration')).toBeVisible();
  await invoke(page, 'lostSource');
  await expect(button('Cancel calibration')).toBeVisible();
  await invoke(page, 'disconnect');
  await expect(dialog).toContainText('USB disconnected during calibration');
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(button('Start calibration')).toBeDisabled();
  await expect(page.getByText(/Calibration was interrupted/)).toBeVisible();
  expect((await invoke(page, 'state')).commands.map((x: { name: string }) => x.name)).toEqual(['profile', 'start']);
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
  expect(state.commands.map((x: any) => [x.name, x.arg])).toEqual([['profile', 0], ['axes', 32768], ['start', 0], ['finish', 0]]);
  await page.locator('.diff-list details summary').click();
  await expect(page.locator('.diff-grid')).toContainText('0x696');
});

for (const demo of [true, false]) test('NXT inspection restarts without applying a configuration, demo = ' + demo, async ({ page }) => {
  const width = demo ? 390 : 1440;
  await page.setViewportSize({ width, height: 880 });
  if (!demo) await virtualUsb(page);
  await page.goto(demo ? '/?demo=gnx&tab=calibrate' : '/?tab=calibrate');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  if (!demo) await button('Connect controller').click();
  await button('Scan modules').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('restart the controller');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  if (!demo) expect((await invoke(page, 'state')).commands).toEqual([]);
  await button('Scan modules').click();
  if (!demo) {
    await expect(button('Find and show modules')).toBeDisabled();
    await dialog.getByLabel(/understand the risks/).check();
  }
  const file = demo ? undefined : page.waitForEvent('download');
  await button('Find and show modules').click();
  if (file) expect((await file).suggestedFilename()).toMatch(/\.cfg$/);
  await expect(page.getByRole('main').getByText(/NXT scan complete/)).toBeVisible({ timeout: 12000 });
  const results = page.getByRole('table').filter({ hasText: 'Detected slot' });
  await expect(results.getByRole('row')).toHaveCount(demo ? 4 : 2);
  expect(await results.evaluate(el => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
  await expect(results.getByRole('row').nth(1).getByRole('cell')).toHaveText(demo ?
    ['1', 'THQ', '17.20', '2', '1'] : ['1', 'SCG', '17.11', '—', '1']);
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({ path: 'test-results/module-scan-' + width + '.png' });
  if (!demo) expect(await invoke(page, 'state')).toMatchObject({
    commands: [{ name: 'profile', arg: 0 }, { name: 'units', arg: 0x30 }, { name: 'restart', arg: 0 }], writes: 0, open: true,
  });
});

test('sensor sampling, fast peaks, stream interruption and reset over WebHID', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=diagnostics');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Connect controller').click();
  await button('Read sensors once').click();
  const panel = page.locator('.bus-statistics');
  const sample = panel.getByText('One-time sample').locator('..');
  await expect(sample.locator('.pill')).toHaveText(['0', '0', '0', '0', '—', '—', '—', '—']);
  await expect(panel.getByRole('table')).toHaveCount(0);
  await button('Request statistics').click();
  const first = panel.getByRole('row').nth(1);
  await expect(first.getByRole('cell').nth(1)).toHaveText('0');
  await invoke(page, 'streamErrors', false);
  await invoke(page, 'errorBurst');
  await panel.getByRole('button', { name: 'Peak', exact: true }).click();
  await expect(first.getByRole('cell')).toHaveText(['1', '50 high', 'SCG', '63%']);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/sensor-stats.png' });
  await panel.getByRole('button', { name: 'Latest' }).click();
  await expect(first.getByRole('cell').nth(1)).toHaveText('0');
  await expect(panel.getByText(/No new statistics/)).toBeVisible({ timeout: 6000 });
  await panel.getByRole('button', { name: 'Reset statistics' }).click();
  await expect(panel.getByText(/Waiting for service/)).toBeVisible();
  await invoke(page, 'streamErrors', true);
  await expect(first.getByRole('cell').nth(1)).toHaveText('0');
  await panel.getByRole('button', { name: 'Average' }).click();
  await expect(first.getByRole('cell')).toHaveText(['1', '0', 'SCG', '0%']);
  expect(await invoke(page, 'state')).toMatchObject({
    commands: [{ name: 'sensorLevels', arg: 0 }, { name: 'statistics', arg: 5 }], writes: 0,
  });
});

test('factory reset protects a pending macro bank while ordinary calibration stays available', async ({ page }) => {
  await page.goto('/?demo&tab=macros');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Step action').selectOption('button');
  await page.getByLabel('Joystick button').fill('24');
  await button('Calibration').click();
  await expect(button('Restore defaults')).toBeDisabled();
  await expect(button('Start calibration')).toBeEnabled();
  await button('Save macro bank').click();
  await page.getByLabel('Bank name').fill('First bank');
  await button('Save to library').click();
  await button('Calibration').click();
  await expect(button('Restore defaults')).toBeEnabled();
  await button('Macros').click();
  await expect(page.locator('.macro-preview')).toContainText('Button 24');
});

test('game detection can be stopped directly before recalibration or factory reset', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, {
    unleashed: { platform: 'linux', watch: () => () => document.documentElement.dataset.stopped = 'yes' },
  }));
  await page.goto('/?demo&tab=games');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Save profile').click();
  await page.getByLabel('Profile name').fill('Airliner');
  await button('Save to library').click();
  await button('Add rule').click();
  await page.getByLabel('Executable name', { exact: true }).fill('FlightSim.exe');
  await page.getByRole('dialog').locator('select').selectOption({ index: 1 });
  await button('Save rule').click();
  await button('Start watching').click();
  await button('Calibration').click();
  await expect(button('Start calibration')).toBeDisabled();
  await expect(button('Restore defaults')).toBeDisabled();
  await button('Stop watching').click();
  await expect(page.locator('html')).toHaveAttribute('data-stopped', 'yes');
  await expect(button('Start calibration')).toBeEnabled();
  await expect(button('Restore defaults')).toBeEnabled();
});

for (const [model, hand, width] of [['gladiator', 'Right', 1440], ['left', 'Left', 390]] as const)
  test('Gladiator calibration shows only the selected controls on the ' + hand + ' hand', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?demo=' + model + '&tab=calibrate');
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const current = dialog.locator('.calibration-guide');
    const caption = hand + ' Gladiator · Space Combat';
    await expect(page.getByText(caption, { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ has: page.getByLabel('Axis 4', { exact: true }) })).toContainText('Base wheel');
    await click('Start calibration');
    await expect(dialog).toContainText(caption);
    await expect(dialog).toContainText('A1 mini-stick');
    await dialog.getByRole('button', { name: 'Start calibration' }).click();
    await expect(current).toContainText('Stick X and Y');
    await expect(dialog).toContainText(caption);
    await click('Next step');
    await expect(current).toContainText('Base wheel');
    await expect(current).toContainText('Sensors 4');
    await expect(current).toContainText('encoder');
    await click('Next step');
    await expect(current).toContainText('Grip twist');
    await expect(current).toContainText('Sensors 3');
    await click('Next step');
    await expect(current).toContainText('A1 mini-stick');
    await expect(current).toContainText('Sensors 5, 6');
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    await expect(page.getByRole('button', { name: 'Finish and read back' })).toBeDisabled();
    await page.screenshot({ path: 'test-results/cal-evo-' + width + '.png' });
    await click('Cancel calibration');
    await click('Cancel and check');
    await expect(dialog).toHaveCount(0);
    await click('Clear selection');
    await page.getByLabel('Axis 6', { exact: true }).check();
    await click('Start calibration');
    await expect(dialog).toContainText('A1 mini-stick');
    await expect(dialog).not.toContainText(/twist|wheel|Stick X/);
    await dialog.getByRole('button', { name: 'Start calibration' }).click();
    await expect(current).toContainText('up and down');
    await expect(current).not.toContainText('left and right');
    await expect(dialog).not.toContainText('Next step');
    await click('Cancel calibration');
    await click('Cancel and check');
    await expect(dialog).toHaveCount(0);
  });
