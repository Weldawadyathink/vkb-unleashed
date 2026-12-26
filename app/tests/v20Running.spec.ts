import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function open(page: Page) {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  await button(page, 'Choose controller').click();
  await button(page, 'Check generation').click();
  await page.getByLabel('Profile slot').selectOption('2');
  await button(page, 'Read V20 records').click();
  await page.getByLabel('Anti-deadzone (%)').fill('4.5');
  await button(page, 'Running profile').click();
  await expect(button(page, 'Switch to slot 2')).toBeDisabled();
  await button(page, 'Check active slot').click();
  await expect(page.getByText('Active slot 0', { exact: true })).toBeVisible();
}

for (const width of [1400, 390]) test('V20 switch confirmation and return preserve the draft at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 870 });
  await open(page);
  const tap = (name: string) => button(page, name).click();
  await tap('Switch to slot 2');
  const confirm = page.getByLabel(/I have checked this profile/);
  await expect(button(page, 'Activate slot 2')).toBeDisabled();
  await confirm.check();
  await page.getByLabel('Switch mode').selectOption('active');
  await expect(confirm).not.toBeChecked();
  await page.getByLabel('Switch mode').selectOption('temporary');
  await confirm.check();
  const dialog = page.getByRole('dialog');
  expect(await dialog.evaluate(d => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({ path: 'test-results/v20-running-' + width + '.png' });
  await tap('Activate slot 2');
  await expect(page.getByText('Active slot 2', { exact: true })).toBeVisible();
  await tap('Done');
  await expect(button(page, 'Review write')).toHaveCount(0);
  await expect(page.getByText(/Slot 2 is active/)).toBeVisible();
  await expect(page.getByLabel('Anti-deadzone (%)')).toHaveValue('4.5');
  await tap('Running profile');
  await tap('Check active slot');
  await tap('Switch to slot 0');
  await page.getByLabel('Switch mode').selectOption('active');
  await confirm.check();
  await tap('Activate slot 0');
  await expect(page.getByText('Active slot 0', { exact: true })).toBeVisible();
  await tap('Done');
  await expect(button(page, 'Review write')).toBeEnabled();
  await expect(page.getByLabel('Anti-deadzone (%)')).toHaveValue('4.5');
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, activations: [0x52, 0xa0], selectors: [2, 0], transfers: [] });
});

test('V20 profile activation stops on a hardware change during review', async ({ page }) => {
  await open(page);
  await button(page, 'Switch to slot 2').click();
  await page.getByLabel(/I have checked this profile/).check();
  await invoke(page, 'v20Active', 2);
  await button(page, 'Activate slot 2').click();
  await expect(page.getByRole('dialog')).toContainText('The active profile changed');
  await expect(button(page, 'Switch to slot 0')).toBeDisabled();
  await button(page, 'Done').click();
  await expect(button(page, 'Review write')).toHaveCount(0);
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, activations: [], transfers: [] });
});
