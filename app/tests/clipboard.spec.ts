import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

async function second(page: Page) {
  if (await button(page, 'Open navigation').isVisible()) await button(page, 'Open navigation').click();
  await button(page, 'Switch controller').click();
  await button(page, 'Open another').click();
  await button(page, 'Choose a demo controller').click();
  await page.getByRole('dialog').getByRole('button', { name: /Omni L/ }).click();
}

for (const width of [1440, 390]) test('copy paired assignments across workspaces and undo only the paste at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/?demo&tab=buttons');
  const click = (name: string) => button(page, name).click();
  await click('Button clipboard');
  await expect(field(page, 'First line')).toHaveValue('1');
  await expect(field(page, 'Last line')).toHaveValue('2');
  await click('Copy selection');
  await second(page);
  await field(page, 'Line number').fill('127');
  await expect(field(page, 'Physical function')).toHaveValue('button');
  await click('Button clipboard');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Gladiator EVO R · #1');
  await expect(dialog).toContainText('Omni L · #2');
  await field(page, 'Destination line').fill('126');
  await expect(dialog).toContainText('odd-numbered line');
  await expect(button(page, 'Paste into draft')).toBeDisabled();
  await field(page, 'Destination line').fill('127');
  await expect(dialog.locator('.diff-list')).toBeVisible();
  await page.screenshot({ path: 'test-results/button-paste-' + width + '.png' });
  expect(await dialog.evaluate(d => d.scrollWidth - d.clientWidth)).toBe(0);
  await click('Paste into draft');
  await expect(field(page, 'Physical function')).toHaveValue('encoder');
  await page.locator('h1').click();
  await page.keyboard.press('Control+z');
  await expect(field(page, 'Physical function')).toHaveValue('button');
  await click('Button clipboard');
  await click('Clear clipboard');
  await expect(button(page, 'Paste into draft')).toHaveCount(0);
  await click('Cancel');
  await page.reload();
  await click('Button clipboard');
  await expect(button(page, 'Copy selection')).toBeVisible();
});

test('Boolean clipboard previews and pastes an independent timing record', async ({ page }) => {
  const click = (name: string) => button(page, name).click();
  await page.goto('/?demo&tab=buttons');
  await click('Boolean logic');
  await click('Record 30');
  await field(page, 'Boolean function').selectOption('2');
  await click('Boolean clipboard');
  await click('Copy selection');
  await click('Record 29');
  await expect(field(page, 'Boolean function')).toHaveValue('0');
  await click('Boolean clipboard');
  await click('Paste into draft');
  await expect(field(page, 'Boolean function')).toHaveValue('2');
  await click('Undo');
  await expect(field(page, 'Boolean function')).toHaveValue('0');
});

test('lighting clipboard copies colors and triggers without changing the source', async ({ page }) => {
  const click = (name: string) => button(page, name).click();
  await page.goto('/?demo&tab=leds');
  await click('Rule 2');
  const value = '17';
  await field(page, 'Trigger').selectOption(value);
  await click('Color 1 preset Amber');
  const pattern = await page.locator('.binary-summary code').textContent();
  await click('Lighting clipboard');
  await click('Copy selection');
  await second(page);
  await click('Rule 1');
  await expect(field(page, 'Trigger')).not.toHaveValue(value);
  await click('Lighting clipboard');
  await click('Paste into draft');
  await expect(field(page, 'Trigger')).toHaveValue(value);
  await expect(page.locator('.binary-summary code')).toHaveText(pattern!);
  await click('Undo');
  await expect(field(page, 'Trigger')).not.toHaveValue(value);
});
