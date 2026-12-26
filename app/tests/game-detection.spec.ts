import { expect, test } from '@playwright/test';

for (const width of [1360, 390]) test('choose a game and test rule priority without arming at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 940 });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    const choices: Array<string | undefined> = ['Flight Sim.exe', undefined, 'Other.exe'];
    Object.assign(window, { unleashed: {
      platform: 'linux', chooseGame: async () => choices.shift(),
      running: async (names: string[]) => {
        if (names[0] === 'Denied') throw new Error('no access');
        return names.filter(name => ['Flight Sim.exe', 'Other.exe'].includes(name)).reverse();
      },
      watch: () => { throw new Error('Tests must not start watching'); },
    } });
  });
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const field = page.getByLabel('Executable name', { exact: true });
  await page.goto('/?demo&tab=games');
  await btn('Save profile').click();
  await page.getByLabel('Profile name').fill('Cruise');
  await btn('Save to library').click();
  await btn('Add rule').click();
  await expect(btn('Test match')).toBeDisabled();
  await field.fill('../sim');
  await expect(btn('Test match')).toBeDisabled();
  await field.fill('Denied');
  await btn('Test match').click();
  await expect(dialog).toContainText('Check system permissions');
  await field.fill('Missing');
  await btn('Test match').click();
  await expect(dialog).toContainText('No match.');
  await btn('Choose game').click();
  await expect(field).toHaveValue('Flight Sim.exe');
  await expect(dialog).not.toContainText('No match.');
  await btn('Choose game').click();
  await expect(field).toHaveValue('Flight Sim.exe');
  await btn('Test match').click();
  await expect(dialog).toContainText('Running now · Flight Sim.exe');
  await dialog.locator('select').selectOption({ index: 1 });
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.screenshot({ path: 'test-results/game-check-' + width + '.png' });
  await btn('Save rule').click();
  await btn('Add rule').click();
  await btn('Choose game').click();
  await expect(field).toHaveValue('Other.exe');
  await dialog.locator('select').selectOption({ index: 1 });
  await btn('Save rule').click();
  await btn('Test rules').click();
  await expect(page.getByText('First match · Flight Sim.exe · Also running · Other.exe')).toBeVisible();
  await btn('Raise priority of Other.exe').click();
  await expect(page.getByText(/First match/)).toHaveCount(0);
  await btn('Test rules').click();
  await expect(page.getByText('First match · Other.exe · Also running · Flight Sim.exe')).toBeVisible();
  await page.getByRole('checkbox', { name: /Other.exe/ }).uncheck();
  await btn('Test rules').click();
  await expect(page.getByText('First match · Flight Sim.exe', { exact: true })).toBeVisible();
  await expect(btn('Start watching')).toBeEnabled();
  await expect(btn('Stop watching')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/game-list-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(errors).toEqual([]);
});
