import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const tool = (p: Page, name: string) => p.getByRole('group', { name: 'V20 tools' }).getByRole('button', { name, exact: true }).click();
const state = (p: Page) => invoke(p, 'v20Status');

async function open(page: Page, section = 'Buttons', slot = 0) {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  await button(page, 'Choose controller').click();
  await button(page, 'Check generation').click();
  await page.getByLabel('Profile slot').selectOption(String(slot));
  await button(page, 'Read V20 records').click();
  await tool(page, section);
  await expect(button(page, 'Watch buttons')).toBeEnabled();
  const before = await invoke(page, 'features');
  await button(page, 'Watch buttons').click();
  await expect(page.getByText('Live slot 0', { exact: true })).toBeVisible();
  await expect(button(page, 'Review write')).toHaveCount(0);
  return before;
}

for (const width of [1440, 390]) test('V20 button lights follow fast taps, layers and the active slot at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 980 });
  const before = await open(page);
  await button(page, 'Physical').click();
  const follow = page.getByLabel('Select what I press');
  const line = page.getByLabel('Line', { exact: true });
  await follow.check();
  await invoke(page, 'tap', 118);
  await expect(line).toHaveValue('118');
  await expect(button(page, 'Last contact 118')).toBeVisible();
  const lookup = page.getByLabel('Filter button records');
  await lookup.fill('118');
  await invoke(page, 'tap', 16);
  await expect(button(page, 'Last contact 16')).toBeVisible();
  await expect(lookup).toHaveValue('118');
  await expect(line).toHaveValue('118');
  await button(page, 'Last contact 16').click();
  await expect(lookup).toHaveValue('');
  await expect(line).toHaveValue('16');
  await invoke(page, 'trigger', true);
  await expect(line).toHaveValue('10');
  await expect(page.locator('.ng-lines .held')).toHaveCount(1);
  await expect(button(page, 'Open active physical 10')).toBeVisible();
  await invoke(page, 'busShift', 1);
  await expect(page.locator('.ng-live')).toContainText('Shift 1');
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await page.locator('.ng-live').screenshot({ path: 'test-results/v20-watch-' + width + '.png' });
  await invoke(page, 'v20Active', 2);
  await expect(page.locator('.ng-live')).toContainText('You are editing slot 0');
  await expect(follow).toBeDisabled();
  await expect(button(page, 'Last contact 10')).toHaveCount(0);
  await invoke(page, 'tap', 3);
  await expect(button(page, 'Last contact 3')).toBeVisible();
  await expect(line).toHaveValue('10');
  await invoke(page, 'trigger', false);
  await expect(page.locator('.ng-lines .held')).toHaveCount(0);
  await button(page, 'Stop watching').click();
  await expect(page.getByText(/Running profile unconfirmed/)).toBeVisible();
  await expect(button(page, 'Review write')).toHaveCount(0);
  await expect(page.locator('.ng-live')).toHaveCount(0);
  expect(await invoke(page, 'features')).toBe(before);
  expect(await state(page)).toMatchObject({ open: false, commands: [], activations: [], writes: 0, transfers: [], sent: 0 });
  await invoke(page, 'v20Active', 0);
  await button(page, 'Running profile').click();
  await button(page, 'Check active slot').click();
  await expect(page.getByText('Active slot 0', { exact: true })).toBeVisible();
  await button(page, 'Close dialog').click();
  await expect(button(page, 'Review write')).toBeDisabled();
});

test('V20 virtual and logical lights use separate offsets and stop on leaving the editors', async ({ page }) => {
  const before = await open(page);
  await invoke(page, 'v20Lights', true);
  await button(page, 'Open active virtual 47').click();
  await expect(page.getByRole('heading', { name: 'Virtual line 47' })).toBeVisible();
  await expect(page.locator('.ng-lines .held')).toHaveCount(1);
  await button(page, 'Open active logical 128').click();
  await expect(page.getByRole('heading', { name: 'Logical line 128' })).toBeVisible();
  await expect(page.locator('.ng-lines .held')).toHaveCount(1);
  await invoke(page, 'v20Lights', false);
  await expect(page.locator('.ng-lines .held')).toHaveCount(0);
  await tool(page, 'Axes');
  await expect(button(page, 'Controller check')).toBeEnabled();
  expect(await invoke(page, 'features')).toBe(before);
  expect(await state(page)).toMatchObject({ open: false, sent: 0, transfers: [] });
  await button(page, 'Back up all slots').click();
  await button(page, 'Cancel').click();
});

test('V20 shows Boolean activity and never keeps a disconnected handle', async ({ page }) => {
  const before = await open(page, 'Boolean', 2);
  await expect(page.locator('.ng-live')).toContainText('You are editing slot 2');
  await invoke(page, 'v20Lights', true);
  await expect(page.getByRole('heading', { name: 'Record 1 Active' })).toBeVisible();
  await invoke(page, 'v20Lights', false);
  await expect(page.getByRole('heading', { name: 'Record 1 Active' })).toHaveCount(0);
  await invoke(page, 'disconnect');
  await expect(button(page, 'Stop watching')).toHaveCount(0);
  await expect(page.locator('.ng-live')).toHaveCount(0);
  await expect(page.getByText(/USB disconnected|Controller disconnected/)).toBeVisible();
  expect(await invoke(page, 'features')).toBe(before);
  expect(await state(page)).toMatchObject({ open: false, sent: 0, transfers: [] });
});
