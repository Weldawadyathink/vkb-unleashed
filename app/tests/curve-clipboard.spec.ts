import { expect, test, type Page } from '@playwright/test';
import { ngExample } from './v20Peer';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
async function sidebar(page: Page, action: string) {
  if (await button(page, 'Open navigation').isVisible()) await button(page, 'Open navigation').click();
  await button(page, action).click();
}
async function axes(page: Page, name: string) {
  await button(page, name).click();
  await sidebar(page, 'Axes');
  await button(page, 'Response curves').click();
}
for (const width of [1440, 390]) test('copy an independent curve between hands, then paste into V20 · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 990 });
  await page.goto('/?demo=dual');
  await axes(page, 'Edit left stick');
  const gain = field(page, 'Gain at 50%');
  const enabled = field(page, 'Apply response curve');
  await gain.fill('67');
  await expect(page.getByText(/Estimated output falls/)).toContainText('40–50%');
  await button(page, 'Copy response gains').click();
  await gain.fill('85');
  await sidebar(page, 'Switch controller');
  await button(page, 'Dual Gladiators').click();
  await axes(page, 'Edit right stick');
  const before = await gain.inputValue();
  const state = await enabled.isChecked();
  const assignment = await field(page, 'Assigned curve').inputValue();
  await button(page, 'Compare and paste').click();
  const preview = page.getByRole('dialog', { name: 'Compare response gains' });
  await expect(preview).toContainText('Gladiator EVO L');
  await expect(preview).toContainText('Gladiator EVO R');
  await expect(preview.getByRole('img')).toBeVisible();
  await expect(preview).toContainText('40–50%');
  await expect(preview.getByRole('row').filter({ hasText: '50%' })).toContainText('67');
  await page.screenshot({ path: 'test-results/gain-compare-' + width + '.png' });
  expect(await preview.evaluate(d => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
  await button(page, 'Cancel').click();
  await expect(gain).toHaveValue(before);
  await button(page, 'Compare and paste').click();
  await button(page, 'Paste gains into draft').click();
  await expect(gain).toHaveValue('67');
  await expect(enabled).toBeChecked({ checked: state });
  await expect(field(page, 'Assigned curve')).toHaveValue(assignment);
  await button(page, 'Compare and paste').click();
  await expect(button(page, 'Paste gains into draft')).toBeDisabled();
  await page.keyboard.press('Escape');
  await button(page, 'Undo').click();
  await expect(gain).toHaveValue(before);
  await sidebar(page, 'Switch controller');
  await button(page, 'Open another').click();
  await page.getByLabel('Choose profile file').setInputFiles({
    name: 'ng.bin', mimeType: 'application/octet-stream', buffer: Buffer.from(ngExample()),
  });
  await button(page, 'Edit curve 1').click();
  const point = field(page, '50% travel');
  const old = await point.inputValue();
  await button(page, 'Compare and paste').click();
  await button(page, 'Paste gains into draft').click();
  await expect(point).toHaveValue('67');
  await button(page, 'Undo').click();
  await expect(point).toHaveValue(old);
  await button(page, 'Clear copy').click();
  await expect(button(page, 'Compare and paste')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
