import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const list = (page: Page) => page.getByRole('region', { name: 'Open workspaces' });
const pairs = (page: Page) => list(page).getByRole('button', { name: /^V20/ });
async function switcher(page: Page) {
  if (await button(page, 'Open navigation').isVisible()) await button(page, 'Open navigation').click();
  await button(page, 'Switch controller').click();
  await expect(list(page)).toBeVisible();
}
async function home(page: Page) {
  await switcher(page);
  await button(page, 'Open another').click();
  await expect(button(page, 'Try the demo')).toBeVisible();
}

for (const width of [1440, 390]) test('two V20 drafts and a standard draft have independent histories at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 940 });
  const input = page.getByLabel('Input 2 number', { exact: true });
  await page.goto('/?demo=v20');
  await button(page, 'Boolean record 1').click();
  await input.fill('8');
  await home(page);
  await expect(pairs(page)).toContainText('Unsaved');
  await button(page, 'Choose a demo controller').click();
  await page.getByRole('button', { name: /^NJoy32 V20/ }).click();
  await button(page, 'Boolean record 1').click();
  await expect(input).toHaveValue('2');
  await input.fill('4');
  await home(page);
  await expect(pairs(page)).toHaveCount(2);
  await button(page, 'Try the demo').click();
  await expect(button(page, 'Save profile')).toBeVisible();
  await switcher(page);
  await expect(list(page).getByText('Unsaved')).toHaveCount(2);
  await pairs(page).first().click();
  await expect(input).toHaveValue('8');
  await page.locator('h1').click();
  await page.keyboard.press('Control+z');
  await expect(input).toHaveValue('2');
  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await switcher(page);
  await expect(list(page).getByText('Unsaved')).toHaveCount(1);
  expect(await page.getByRole('dialog').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await pairs(page).last().click();
  await expect(input).toHaveValue('4');
  await button(page, 'Back to home').click();
  await button(page, 'Discard and close').click();
  await expect(pairs(page)).toHaveCount(1);
  await pairs(page).click();
  await button(page, 'Redo').click();
  await expect(input).toHaveValue('8');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('V20 retains a single USB owner between operations and reports a hidden disconnect', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  await invoke(page, 'v20Axes');
  const choose = async () => {
    await page.getByRole('button', { name: /USB format/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^V20/ }).click();
    await button(page, 'Choose controller').click();
  };
  await choose();
  await button(page, 'Check generation').click();
  await button(page, 'Read V20 records').click();
  await button(page, 'Watch axes').click();
  await expect(button(page, 'Stop watching')).toBeVisible();
  const before = await invoke(page, 'features');
  await home(page);
  await expect.poll(() => invoke(page, 'v20Status')).toMatchObject({ open: false });
  await expect(pairs(page)).toContainText('Connected');
  await button(page, 'Connect controller').click();
  await expect(button(page, 'Watch axes')).toBeEnabled();
  await home(page);
  await choose();
  await expect(button(page, 'Watch axes')).toBeEnabled();
  await home(page);
  await expect(pairs(page)).toHaveCount(1);
  await invoke(page, 'disconnect');
  await expect(pairs(page)).toContainText('Disconnected');
  await pairs(page).click();
  await expect(button(page, 'Watch axes')).toHaveCount(0);
  await expect(page.getByText(/Controller disconnected. Export your draft/)).toBeVisible();
  expect(await invoke(page, 'features')).toBe(before);
  expect(await invoke(page, 'v20Status')).toMatchObject({ commands: [], transfers: [], activations: [], writes: 0 });
});
