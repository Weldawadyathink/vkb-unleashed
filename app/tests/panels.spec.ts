import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
for (const width of [1440, 390]) test('panel positions, orientation, live feedback and keyboard editing at ' + width, async ({ page }) => {
  const click = (name: string) => btn(page, name).click();
  await page.setViewportSize({ width, height: 930 });
  await page.goto('/?demo=gnx');
  await click('Panel diagram');
  const diagram = page.getByRole('region', { name: 'Panel diagram' });
  const capture = async (id: string, count: number) => {
    await expect(diagram.locator('svg.panel-face .hit')).toHaveCount(count);
    await diagram.screenshot({ path: 'test-results/panel-' + id + '-' + width + '.png' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  };
  await capture('thq', 11);
  await click('SEM · Slot 2');
  await capture('sem', 24);
  await expect(btn(page, 'Landing gear down · Line 30')).toContainText('DN');
  await page.getByLabel('Reverse landing gear labels').check();
  await expect(btn(page, 'Landing gear up · Line 30')).toContainText('UP');
  await click('FSM-GA · Slot 3');
  await capture('fsm', 24);
  await page.getByRole('button', { name: /Demo controls/ }).click();
  await page.getByLabel('Simulated contact').selectOption('33');
  await click('Press line 33');
  await expect(diagram.locator('.module-readout')).toContainText('Line 33');
  await expect(btn(page, 'HDG · Line 33').locator('.cap')).toHaveAttribute('fill', '#56e6ce');
  await click('Release line 33');
  await btn(page, 'HDG · Line 33').press('Enter');
  await expect(page.getByLabel('Line number')).toHaveValue('33');
  await page.goto('/?demo=stecs');
  await click('Panel diagram');
  await capture('atem', 13);
  await click('STECS throttle');
  await capture('throttle', 18);
  await click('STECS inserts');
  await expect(diagram.locator('svg.panel-face .hit')).toHaveCount(5);
  await click('Read grip modules');
  await capture('inserts', 20);
  await expect(btn(page, 'BRK up · Line 42')).toContainText('UP');
  await expect(btn(page, 'MB1 up · Line 47')).toContainText('UP');
  await click('STEM · Slot 3');
  await capture('stem', 24);
  await click('EN1 A · Line 73');
  await expect(page.getByLabel('Line number')).toHaveValue('73');
  await page.goto('/?demo=space');
  await click('Panel diagram');
  await capture('space', 29);
  await click('Hat 1 left · Line 21');
  await expect(page.getByLabel('Line number')).toHaveValue('21');
});

for (const model of ['gnx', 'stecs']) test('edit, export and print a module-specific binding layer on ' + model, async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 1030 });
  await page.goto('/?demo=' + model + '&tab=bindings');
  const click = (name: string) => btn(page, name).click();
  const gnx = model === 'gnx', line = gnx ? 30 : 73;
  const expected = gnx ? 'SEM · Slot 2' : 'STEM · Slot 3';
  await page.getByLabel('Sheet title').fill('Test flight');
  await page.getByLabel('Notes').fill('Check takeoff setup.\nRetract gear after departure.');
  await click('Panel diagram');
  if (gnx) {
    await click('Left lever · Axis 1');
    await expect(page.getByLabel('Axis 1 action')).toBeFocused();
    await page.getByLabel('Axis 1 action').fill('Propeller');
    await click('Panel diagram');
    await expect(page.locator('.diagram-paper')).toContainText('Propeller');
  }
  await page.getByLabel('Diagram panel').selectOption({ label: expected });
  await page.getByLabel('Diagram layer').selectOption('1');
  await click(gnx ? 'Landing gear down · Line 30' : 'EN1 A · Line 73');
  const action = page.getByLabel('Line ' + line + ' Shift 1 action');
  await expect(action).toBeFocused();
  await action.fill('Landing lights');
  await click('Panel diagram');
  await page.getByLabel('Diagram panel').selectOption({ label: expected });
  const diagram = page.getByRole('group', { name: 'Binding diagram for ' + expected });
  await expect(diagram).toContainText('Landing lights');
  await expect(diagram).toContainText('Retract gear after departure.');
  await expect(diagram.locator('.panel-action')).toHaveCount(24);
  await diagram.screenshot({ path: 'test-results/panel-sheet-' + model + '.png' });
  const event = page.waitForEvent('download');
  await click('Save PNG');
  const image = await event;
  expect(image.suggestedFilename()).toContain(gnx ? 'sem' : 'stem');
  const file = await readFile(await image.path());
  expect(file.readUInt32BE(16)).toBe(2560);
  expect(file.readUInt32BE(20)).toBe(1700);
  expect(file.length).toBeGreaterThan(80000);
  await image.saveAs('test-results/panel-png-' + model + '.png');
  const pdf = await page.pdf({ path: 'test-results/panel-' + model + '.pdf', preferCSSPageSize: true });
  expect(pdf.length).toBeGreaterThan(19000);
  await page.getByLabel('Diagram layer').selectOption('0');
  await expect(diagram).not.toContainText('Landing lights');
  await page.setViewportSize({ width: 390, height: 940 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for (const width of [1440, 390]) test('grip hats, folding trigger and replaceable contacts at ' + width, async ({ page }) => {
  const click = (name: string) => btn(page, name).click();
  await page.setViewportSize({ width, height: 930 });
  const diagram = page.getByRole('region', { name: 'Panel diagram' });
  for (const [demo, count, label, number] of [
    ['gunfighter', 21, 'Armed', 28], ['f14', 16, 'Weapon select 3', 15], ['scgm', 22, 'C1 left', 31],
  ] as const) {
    await page.goto('/?demo=' + demo);
    await click('Panel diagram');
    const targets = diagram.locator('svg.panel-face .hit');
    await expect(targets).toHaveCount(count);
    if (demo === 'gunfighter') {
      await diagram.screenshot({ path: 'test-results/panel-mcg-' + width + '.png' });
      await click('MCG levers · Slot 1');
      await expect(targets).toHaveCount(7);
    }
    if (demo === 'scgm') {
      await click('Read SCG-M R grip');
      await expect(targets).toHaveCount(27);
      await expect(btn(page, 'Mini-stick push · Line 13')).toContainText('PUSH');
    }
    await diagram.screenshot({ path: 'test-results/panel-' + demo + '-' + width + '.png' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await btn(page, label + ' · Line ' + number).press('Space');
    await expect(page.getByLabel('Line number')).toHaveValue(String(number));
  }
});
