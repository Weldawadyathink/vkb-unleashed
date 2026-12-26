import { expect, test, type Page } from '@playwright/test';

async function save(page: Page, title: string) {
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await page.getByLabel('Profile name').fill(title);
  await page.getByRole('button', { name: 'Save to library' }).click();
  await expect(page.getByText('Saved “' + title + '”', { exact: false })).toBeVisible();
}

async function edit(page: Page, value: string) {
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByRole('button', { name: /Main trigger first stage,/i }).click();
  await page.getByLabel('Button number').fill(value);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Main trigger first stage, Button ' + value, exact: true })).toBeVisible();
}

test('edit, undo, save, reopen offline, compare and export a controller profile', async ({ page }) => {
  await page.goto('/?demo');
  await edit(page, '62');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Main trigger first stage, Button 1', exact: true })).toBeVisible();
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByRole('button', { name: 'Main trigger first stage, Button 62', exact: true })).toBeVisible();
  await save(page, 'Racing');
  await page.getByRole('button', { name: 'Close workspace' }).click();
  await page.getByRole('button', { name: /Profile library/ }).click();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByText('Offline file')).toBeVisible();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Main trigger first stage, Button 62', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save profile' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .cfg' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/racing\.cfg$/);
  await page.getByRole('button', { name: 'Close workspace' }).click();
  await page.getByLabel('Choose profile file').setInputFiles(await file.path());
  await expect(page.getByText('Offline file')).toBeVisible();
  await page.getByRole('button', { name: 'Profile library' }).click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Compare and load' })).toBeVisible();
});

for (const closed of [false, true]) test(closed ? 'a game closing during preflight leaves settings and cooldown alone' :
  'game rule switches to a verified profile, only after arming and two matches', async ({ page }) => {
  await page.addInitScript(noLongerRunning => {
    Object.assign(window, { unleashed: {
      platform: 'linux', running: async () => noLongerRunning ? [] : ['Simulator'],
      watch: (_names: string[], callback: (matches: string[]) => void) => {
        const report = () => callback(['Simulator']);
        window.addEventListener('match-game', report);
        return () => window.removeEventListener('match-game', report);
      },
    } });
  }, closed);
  await page.goto('/?demo');
  await save(page, 'Flight');
  await edit(page, '62');
  await page.getByRole('button', { name: /Review/ }).click();
  await page.getByRole('button', { name: 'Write to demo' }).click();
  await expect(page.getByText('Written and verified after restart.')).toBeVisible();
  await page.getByRole('button', { name: /Game profiles/ }).click();
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByLabel('Executable name').fill('Simulator');
  await page.locator('dialog select').selectOption({ index: 1 });
  await page.getByLabel('Write to the controller automatically').check();
  await page.getByRole('button', { name: 'Save rule' }).click();
  await page.getByRole('button', { name: 'Start watching' }).click();
  await page.getByRole('button', { name: 'Enable for this session' }).click();
  await expect(page.getByText('Watching', { exact: true })).toBeVisible();
  const match = () => page.evaluate(() => window.dispatchEvent(new Event('match-game')));
  await match();
  await expect(page.getByText('Waiting for a matching game.')).toBeVisible();
  await match();
  if (closed) {
    await expect(page.getByRole('dialog')).toContainText('No settings were written.');
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Start watching' })).toBeVisible();
  } else {
    await expect(page.getByText('Simulator · Flight is active.')).toBeVisible();
    await page.getByRole('button', { name: 'Stop watching' }).click();
  }
  expect(await page.evaluate(() => Object.keys(localStorage).some(s => s.startsWith('vkb-unleashed:last-game-write:')))).toBe(!closed);
  await page.getByRole('button', { name: 'Control map' }).click();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Main trigger first stage, Button ' + (closed ? 62 : 1), exact: true })).toBeVisible();
});
