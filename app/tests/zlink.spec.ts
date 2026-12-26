import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

for (const width of [1350, 390]) test('GNX sends to Gunfighter with simulated shift feedback at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  await page.goto('/?demo=gunfighter&tab=zlink');
  await button(page, 'Connect GNX demo').click();
  await expect(page.getByText(/GNX USB Controller · 2234/)).toBeVisible();
  await page.screenshot({ path: 'test-results/zlink-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await button(page, 'Start Z-Link').click();
  await expect(page.getByRole('dialog')).toContainText('Z-Link active');
  await button(page, 'Shift 2').click();
  await button(page, 'Sub 7').click();
  await expect(button(page, 'Sub 7')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.bus-stats b').last()).toHaveText('3');
  await page.getByText('Last output report').click();
  await expect(page.locator('.bus-frame')).toContainText(/58 a5 0a 34 22/i);
  await page.screenshot({ path: 'test-results/zlink-running-' + width + '.png', fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Disconnect source').click();
  await expect(button(page, 'Start Z-Link')).toBeDisabled();
});

test('Z-Link prepares source or receiver drafts, rejects register conflicts and supports undo', async ({ page }) => {
  await page.goto('/?demo=gladiator&tab=zlink');
  await button(page, 'Source setup').click();
  await expect(page.getByLabel('Source USB product ID')).toHaveValue('0200');
  await page.getByLabel('Global SubShift 1–7').check();
  await button(page, 'Apply to draft').click();
  await expect(page.getByText(/Draft configured/)).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(button(page, 'Apply to draft')).toBeEnabled();
  await button(page, 'Target setup').click();
  await page.getByLabel('First register').fill('2');
  await page.getByLabel('First register').blur();
  await expect(page.getByText(/overlap module/)).toBeVisible();
  await expect(button(page, 'Add receiver to draft')).toBeDisabled();
  await page.getByLabel('First register').fill('9');
  await page.getByLabel('First register').blur();
  await page.getByLabel(/GNX trim example/).check();
  await button(page, 'Add receiver to draft').click();
  await expect(page.getByText(/already receives/)).toBeVisible();
  await button(page, 'Connect controllers').click();
  await button(page, 'Connect GNX demo').click();
  await expect(button(page, 'Start Z-Link')).toBeDisabled();
  await expect(page.getByText(/Review your changes or discard/)).toBeVisible();
});

async function openPair(page: Page) {
  await virtualUsb(page);
  await page.goto('/?tab=zlink');
  await invoke(page, 'busSetup');
  await button(page, 'Connect controller').click();
  await expect(page.locator('.connection')).toHaveText('Connected');
  await button(page, 'Choose source device').click();
  await expect(page.getByRole('dialog')).toContainText('Choose a different controller');
  await button(page, 'Close').click();
  await invoke(page, 'other');
  await button(page, 'Choose source device').click();
  await page.getByLabel(/I have checked both profiles/).check();
}

test('WebHID forwards 0B, returns shifts, releases on stop, and detects loss of the source', async ({ page }) => {
  await openPair(page);
  await button(page, 'Start Z-Link').click();
  await expect(button(page, 'Stop Z-Link')).toBeVisible();
  await expect.poll(async () => (await invoke(page, 'busState')).count).toBeGreaterThan(1);
  await invoke(page, 'busShift', 0x4102);
  await expect.poll(async () => (await invoke(page, 'busState')).shifts).toBe(0x4102);
  await button(page, 'Stop Z-Link').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const result = await invoke(page, 'busState');
  expect(result.data.slice(0, 5)).toEqual([165, 10, 1, 2, 5]);
  expect(result.shifts).toBe(0);
  expect(result.writes).toBe(0);
  await button(page, 'Start Z-Link').click();
  await expect(button(page, 'Stop Z-Link')).toBeVisible();
  await invoke(page, 'lostSource');
  await expect(page.getByRole('dialog')).toContainText(/release global shifts|disconnected/i);
  await button(page, 'Close').click();
  await expect(button(page, 'Start Z-Link')).toBeDisabled();
});

test('WebHID refuses source profile drift without a single link packet', async ({ page }) => {
  await openPair(page);
  await invoke(page, 'sourceDrift');
  await button(page, 'Start Z-Link').click();
  await expect(page.getByRole('dialog')).toContainText(/configuration changed/);
  expect(await invoke(page, 'busState')).toMatchObject({ count: 0, shifts: 0, writes: 0 });
  await button(page, 'Close').click();
  await button(page, 'Disconnect source').click();
  await expect.poll(async () => (await invoke(page, 'busState')).open).toBe(false);
});

for (const width of [1350, 390]) test('single-controller switches and focused keyboard at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  await page.goto('/?demo=gnx&tab=zlink');
  await button(page, 'Host modifiers').click();
  await page.getByLabel('Host key 1').selectOption('Control');
  await page.getByLabel('Host key 2').selectOption('Shift');
  await page.getByLabel('Send modifier 2').selectOption('8');
  await page.screenshot({ path: 'test-results/modifier-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await button(page, 'Start modifier link').click();
  await expect(page.getByRole('dialog')).toContainText('Host modifiers active');
  await page.keyboard.down('ControlLeft');
  await page.keyboard.down('ControlRight');
  await page.keyboard.up('ControlLeft');
  await expect(button(page, 'Shift 1')).toContainText('Held');
  await button(page, 'Shift 1').click();
  await page.keyboard.up('ControlRight');
  await expect(button(page, 'Shift 1')).toContainText('Latched');
  await page.keyboard.down('Shift');
  await expect(button(page, 'Sub 7')).toContainText('Held');
  await page.screenshot({ path: 'test-results/modifier-active-' + width + '.png' });
  await button(page, 'Clear switches').click();
  await expect(button(page, 'Shift 1')).toContainText('Off');
  await expect(button(page, 'Sub 7')).toContainText('Held');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(button(page, 'Sub 7')).toContainText('Off');
  await page.keyboard.up('Shift');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('host modifier flags stay in the draft until reviewed and written', async ({ page }) => {
  await page.goto('/?demo=gladiator&tab=zlink');
  await button(page, 'Host modifiers').click();
  await expect(button(page, 'Start modifier link')).toBeDisabled();
  await expect(page.getByLabel('Host key 1')).toBeDisabled();
  await page.getByLabel('Global SubShift').check();
  await page.getByLabel('Host key 1').selectOption('Tab');
  await expect(page.getByLabel('Send modifier 1')).toHaveValue('2');
  await expect(button(page, 'Start modifier link')).toBeDisabled();
  await expect(page.getByText(/Review and write your changes/)).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('Global SubShift')).not.toBeChecked();
  await expect(page.getByLabel('Host key 1')).toBeDisabled();
});

test('WebHID single target sends only allowed shifts, neutralizes, then rejects profile drift', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=zlink');
  await invoke(page, 'busSetup');
  await invoke(page, 'other');
  await button(page, 'Connect controller').click();
  await button(page, 'Host modifiers').click();
  const start = button(page, 'Start modifier link');
  await expect(start).toBeDisabled();
  await page.getByLabel(/I have checked the controller/).check();
  await page.getByLabel('Host key 1').selectOption('Alt');
  await expect(start).toBeDisabled();
  await page.getByLabel(/I have checked the controller/).check();
  await start.click();
  await button(page, 'Sub 7').click();
  await page.keyboard.down('AltLeft');
  await expect.poll(async () => (await invoke(page, 'busState')).shifts).toBe(0x4001);
  await page.keyboard.up('AltLeft');
  await expect.poll(async () => (await invoke(page, 'busState')).shifts).toBe(0x4000);
  await button(page, 'Stop modifier link').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await invoke(page, 'busState')).toMatchObject({ count: 0, shifts: 0, writes: 0 });
  await invoke(page, 'sourceDrift');
  await start.click();
  await expect(page.getByRole('dialog')).toContainText(/configuration changed/);
  expect(await invoke(page, 'busState')).toMatchObject({ count: 0, shifts: 0, writes: 0 });
});

for (const source of [false, true]) test('WebHID stops routing on a slot change at the ' + (source ? 'source' : 'target'), async ({ page }) => {
  await openPair(page);
  await button(page, 'Start Z-Link').click();
  await expect(button(page, 'Stop Z-Link')).toBeVisible();
  await invoke(page, 'busShift', 0x4102);
  await expect.poll(async () => (await invoke(page, 'busState')).shifts).toBe(0x4102);
  await invoke(page, 'busSlot', source);
  await expect(page.getByRole('dialog')).toContainText((source ? 'Source' : 'Target') + ' reported slot 2');
  const end = await invoke(page, 'busState');
  expect(end).toMatchObject({ shifts: 0, writes: 0 });
  await invoke(page, 'press', true);
  await invoke(page, 'busShift', 3);
  await button(page, 'Close').click();
  await expect(button(page, 'Start Z-Link')).toBeDisabled();
  expect(await invoke(page, 'busState')).toEqual(end);
});

test('a running modifier session releases the source and clears approval on a slot change', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=zlink');
  await invoke(page, 'busSetup');
  await invoke(page, 'other');
  await button(page, 'Connect controller').click();
  await button(page, 'Host modifiers').click();
  await page.getByLabel(/I have checked the controller/).check();
  await button(page, 'Start modifier link').click();
  await button(page, 'Sub 7').click();
  await expect.poll(async () => (await invoke(page, 'busState')).shifts).toBe(0x4000);
  await invoke(page, 'busSlot', true);
  await expect(page.getByRole('dialog')).toContainText('Target reported slot 2');
  await button(page, 'Close').click();
  await expect(button(page, 'Start modifier link')).toBeDisabled();
  expect(await invoke(page, 'busState')).toMatchObject({ count: 0, shifts: 0, writes: 0 });
});
