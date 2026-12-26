import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { savePlot } from './traceImage';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const card = (page: Page, n: number) => page.getByRole('region', { name: new RegExp('^Controller ' + n + ' ·') });
const axis = (page: Page, n: number) => page.getByRole('combobox', { name: 'Controller ' + n + ' axis' });
const table = (page: Page) => page.getByRole('table', { name: 'Combined controller events' });
async function enter(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Controller tester/ }).click();
  await button(page, 'Compare controllers').click();
}

for (const width of [1410, 390]) test('simultaneous USB controllers, short taps, common pause and independent disconnect · ' + width, async ({ page }) => {
  const failures: string[] = [];
  page.on('pageerror', e => failures.push(e.message));
  await page.setViewportSize({ width, height: 910 });
  await virtualUsb(page);
  await enter(page);
  const fit = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await invoke(page, 'other');
  const right = page.getByRole('button', { name: /Gladiator EVO R.*Interface/ });
  const left = page.getByRole('button', { name: /Gladiator EVO L.*Interface/ });
  await expect(left).toBeVisible();
  await right.click();
  await expect(right).toBeDisabled();
  await expect(card(page, 1).getByRole('meter')).toHaveAttribute('aria-valuenow', '50.01');
  await left.click();
  await expect(card(page, 2)).toContainText('Receiving');
  await axis(page, 2).selectOption('2');
  await expect(card(page, 2).getByRole('meter')).toHaveAttribute('aria-valuenow', '25.01');
  await button(page, '10 s').click();
  const paths = page.getByRole('img', { name: 'Controller comparison' }).locator('path[stroke]');
  await expect(paths).toHaveCount(2);
  await expect(paths.nth(1)).toHaveAttribute('d', /M.*L/);
  await expect(table(page)).toHaveCount(0);
  await invoke(page, 'tap', 10);
  await invoke(page, 'press', true);
  await expect(table(page)).toContainText('Release');
  await expect(table(page)).toContainText('2 · USB');
  await expect(card(page, 2)).toContainText('Held · Button 1');
  await expect(card(page, 1)).toContainText('Held · None');
  await fit();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/controller-comparison-' + width + '.png', fullPage: true });
  await button(page, 'Pause all').click();
  await savePlot(page, 'comparison', 2, 'compare-' + width);
  const traceDownload = page.waitForEvent('download');
  await button(page, 'Save traces CSV').click();
  const traces = await readFile(await (await traceDownload).path(), 'utf-8');
  expect(traces).toContain('time_ms,channel,source,axis,travel_percent');
  expect(traces).toContain(',1,USB,1,50.012');
  expect(traces).toContain(',2,USB,3,25.006');
  const frozen = await paths.first().getAttribute('d');
  await invoke(page, 'trigger', true);
  await expect(card(page, 1)).toContainText('Paused');
  await expect(card(page, 1)).toContainText('Held · None');
  await expect(paths.first()).toHaveAttribute('d', frozen!);
  await button(page, 'Resume all').click();
  await expect(card(page, 1)).toContainText('Held · Button 1');
  await invoke(page, 'trigger', false);
  await invoke(page, 'lostSource');
  await expect(card(page, 2)).toContainText('Disconnected');
  await expect(card(page, 2)).toContainText('Last inputs · Button 1');
  await expect(card(page, 1)).toContainText('Receiving');
  const file = page.waitForEvent('download');
  await button(page, 'Save events CSV').click();
  const csv = await readFile(await (await file).path(), 'utf-8');
  expect(csv).toContain('time_ms,channel,source,control,event,duration_ms');
  expect(csv).toContain(',1,USB,Button 1,Release,');
  expect(csv).toContain(',2,USB,Button 1,Press,');
  expect(csv).not.toContain('Gladiator');
  const times = csv.trim().split(/\r?\n/).slice(1).map(s => Number(s.split(',')[0]));
  expect(times).toEqual([...times].sort((a, b) => a - b));
  await card(page, 1).locator('summary').click();
  await expect(card(page, 1).getByRole('meter')).toHaveCount(9);
  await fit();
  await button(page, 'Remove controller 2').click();
  await expect(table(page)).not.toContainText('2 · USB');
  await button(page, 'Reset measurements').click();
  await expect(card(page, 1)).toContainText('0 of 128 buttons tested');
  await button(page, 'Controllers').click();
  await expect(button(page, 'Compare controllers')).toBeVisible();
  expect(await invoke(page, 'state')).toMatchObject({ open: false, sourceOpen: false, commands: [], writes: 0 });
  expect(await invoke(page, 'features')).toBe(0);
  expect(failures).toEqual([]);
});

test('Gamepad comparison retains the other slot and releases a replaced device without WebHID', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hid', { configurable: true, value: undefined });
    const pads = [null, ...['Side stick', 'Pedals'].map((id, i) => ({
      index: i + 1, id, connected: true, axes: [0, -0.75], buttons: [{ pressed: false, value: 0 }],
    }))];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    Object.assign(window, { pads });
  });
  await enter(page);
  await page.getByRole('button', { name: /Side stick.*Slot 2/ }).click();
  await page.getByRole('button', { name: /Pedals.*Slot 3/ }).click();
  await expect(card(page, 2)).toContainText('Receiving');
  await page.evaluate(() => {
    (window as any).pads[2].id = 'Replacement';
    (window as any).pads[1].buttons[0] = { pressed: true, value: 1 };
    (window as any).pads[1].axes[0] = 0.5;
  });
  await expect(card(page, 2)).toContainText('Disconnected');
  await expect(card(page, 1).getByRole('meter')).toHaveAttribute('aria-valuenow', '75');
  await expect(table(page)).toContainText('1 · Gamepad');
  await button(page, 'Reset measurements').click();
  await expect(card(page, 2)).toHaveCount(0);
  await button(page, 'Add controller').click();
  await page.getByRole('button', { name: /Replacement.*Slot 3/ }).click();
  await expect(card(page, 2)).toContainText('Replacement');
  await button(page, 'Remove controller 1').click();
  await button(page, 'Remove controller 2').click();
  await expect(page.getByText('Add an input source')).toBeVisible();
});

test('chooser cancellation and duplicate picks preserve the open tester and never close another handle', async ({ page }) => {
  await virtualUsb(page);
  await enter(page);
  const pick = button(page, 'Choose another USB device');
  await invoke(page, 'cancel');
  await pick.click();
  await expect(pick).toBeEnabled();
  await expect(card(page, 1)).toHaveCount(0);
  await pick.click();
  await expect(card(page, 1)).toContainText('Receiving');
  await pick.click();
  await expect(page.getByRole('alert')).toContainText('already listed');
  expect(await invoke(page, 'state')).toMatchObject({ open: true });
  await button(page, 'Controllers').click();
  expect(await invoke(page, 'state')).toMatchObject({ open: false });
  expect(await invoke(page, 'features')).toBe(0);
});

test('disconnect while opening or navigating back cannot leave an orphaned HID handle', async ({ page }) => {
  await virtualUsb(page);
  await enter(page);
  await page.evaluate(async () => {
    const d = (await navigator.hid.getDevices())[0];
    const open = d.open.bind(d);
    d.open = async () => {
      await open();
      await new Promise<void>(resolve => { (window as any).finishOpening = resolve; });
    };
  });
  const pick = button(page, 'Choose another USB device');
  await pick.click();
  await page.waitForFunction(() => !!(window as any).finishOpening);
  await invoke(page, 'disconnect');
  await page.evaluate(() => { (window as any).finishOpening(); delete (window as any).finishOpening; });
  await expect(page.getByRole('alert')).toContainText('disconnected while opening');
  await expect(card(page, 1)).toHaveCount(0);
  await invoke(page, 'reconnect');
  await pick.click();
  await page.waitForFunction(() => !!(window as any).finishOpening);
  await button(page, 'Controllers').click();
  await page.evaluate(() => (window as any).finishOpening());
  await expect.poll(() => invoke(page, 'state')).toMatchObject({ open: false });
  expect(await invoke(page, 'features')).toBe(0);
});
