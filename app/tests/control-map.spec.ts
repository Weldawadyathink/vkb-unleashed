import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) test('choose a throttle, identify modular hats and edit the last pressed direction at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 916 });
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const check = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.goto('/');
  await button('Choose a demo controller').click();
  await expect(page.locator('.demo-choices button')).toHaveCount(10);
  await check();
  await page.screenshot({ path: 'test-results/choose-' + width + '.png' });
  await button(/^STECS Standard/).click();
  await expect(button('Read grip modules')).toBeVisible();
  await expect(button(/^Edit line 42 BRK/)).toHaveCount(0);
  await button('Read grip modules').click();
  await expect(button(/^Edit line 42 BRK up/)).toBeVisible();
  await check();
  await page.screenshot({ path: 'test-results/throttle-' + width + '.png' });
  const input = page.getByLabel('Search control map');
  await input.fill('EN1');
  await expect(button(/^Edit line 73 EN1 A/)).toBeVisible();
  await expect(button(/^Edit line 42 BRK/)).toHaveCount(0);
  await input.clear();
  await button(/Demo controls/).click();
  await page.getByLabel('Simulated contact').selectOption('42');
  await button('Press line 42').click();
  await expect(button(/^Edit line 42 BRK up/)).toHaveClass(/is-held/);
  await button('Release line 42').click();
  await expect(button(/^Edit line 42 BRK up/)).not.toHaveClass(/is-held/);
  await check();
  await button('Edit last press · 42').click();
  await expect(page.getByLabel('Line number')).toHaveValue('42');
  await expect(page.getByRole('heading', { name: 'BRK up' })).toBeVisible();
});

test('SEM mounting affects labels across editors without modifying the draft', async ({ page }) => {
  await page.goto('/?demo=gnx');
  await expect(page.getByRole('region', { name: 'THQ' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'FSM-GA' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Edit line 30 Landing gear down/ })).toBeVisible();
  await page.getByLabel('Reverse landing gear labels').check();
  await expect(page.getByRole('button', { name: /^Edit line 30 Landing gear up/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Device report', exact: true }).click();
  await expect(page.getByRole('row').filter({ has: page.getByLabel('Edit line 30', { exact: true }) })).toContainText('Landing gear up');
});

test('illustrated view and all contacts are available together on the left omni demo', async ({ page }) => {
  await page.goto('/?demo=omni');
  await expect(page.getByText(/Left-hand stick on an Omni Throttle adapter/)).toBeVisible();
  await page.getByRole('button', { name: 'All controls' }).click();
  await page.getByLabel('All 128 lines').check();
  await expect(page.locator('.map-group button')).toHaveCount(128);
  await page.getByRole('button', { name: 'Stick diagram' }).click();
  await expect(page.getByText(/Left-hand stick on an Omni Throttle adapter/)).toBeVisible();
});

test('other grip families and the T-Rudder example have working input maps', async ({ page }) => {
  for (const [model, label] of [['gunfighter', 'Fire 2'], ['f14', 'Weapon select 4'], ['space', 'Pointer up']]) {
    await page.goto('/?demo=' + model);
    await expect(page.locator('.map-group button b', { hasText: label })).toBeVisible();
  }
  await page.goto('/?demo=rudder');
  await page.getByRole('button', { name: /Demo controls/ }).click();
  await page.getByRole('button', { name: 'Linked brake', exact: true }).click();
  await expect(page.getByLabel('Edit axis 2 Y')).toContainText('100.0%');
  await page.getByRole('slider', { name: /Yaw/ }).press('End');
  await expect(page.getByLabel('Edit axis 2 Y')).toContainText('0.0%');
  await expect(page.getByLabel('Edit axis 3 Z')).toContainText('100.0%');
  await page.getByRole('button', { name: 'T-Link' }).click();
  await page.getByRole('button', { name: 'Start link' }).click();
  await page.getByRole('slider', { name: /Simulated yaw/ }).press('End');
  const brake = page.getByRole('button', { name: 'Hold Brake' });
  await brake.hover();
  await page.mouse.down();
  await expect(page.getByText('Z · 4095', { exact: true })).toBeVisible();
  await expect(page.getByText('Y · 0', { exact: true })).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('Z · 0', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stop link' }).click();
});

for (const width of [1440, 390]) test('SCG-M insert read updates the map and diagnostics at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 916 });
  await page.goto('/?demo=scgm');
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
  await expect(button(/^Edit line 29 C1 down/)).toHaveCount(0);
  await button('Read SCG-M R grip').click();
  await expect(page.getByText('A1 · Mini-stick + push')).toBeVisible();
  await expect(page.getByText('C1 · 4-way hat + push')).toBeVisible();
  await expect(button(/^Edit line 29 C1 down/)).toBeVisible();
  await expect(button(/^Edit line 13 Mini-stick push/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({ path: 'test-results/scgm-' + width + '.png' });
  if (width > 800) {
    await button('Diagnostics').click();
    await button('Inspect module').click();
    await expect(page.getByText(/version 0x1320/)).toBeVisible();
    await expect(page.getByText(/163 buttons/)).toHaveCount(0);
  }
});
