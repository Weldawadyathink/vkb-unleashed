import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const rule = (p: Page, game: RegExp) => p.getByRole('checkbox', { name: game });
async function start(p: Page, name: string) {
  await p.addInitScript(() => {
    Object.assign(window, { unleashed: { platform: 'linux', watch: () => () => {} } });
  });
  await p.goto('/?demo&tab=games');
  await button(p, 'Save profile').click();
  await p.getByLabel('Profile name').fill(name);
  await button(p, 'Save to library').click();
  await button(p, 'Read onboard profiles').click();
  await expect(p.getByText('2 stored profiles')).toBeVisible();
}

test('export automatic rules and import disabled copies with local profile and fresh slot checks', async ({ page, browser, baseURL }) => {
  const src = (name: string) => button(page, name);
  await start(page, 'Trainer');
  for (const [game, slot] of [['Fly.exe', false], ['Sim', true]] as const) {
    await src('Add rule').click();
    await page.getByLabel('Executable name').fill(game);
    if (slot) {
      await page.locator('dialog select').selectOption('slot:2');
      await src('Verify slot 2').click();
    } else {
      await page.locator('dialog select').selectOption({ index: 1 });
      await page.getByLabel('Write to the controller automatically').check();
    }
    await src('Save rule').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await expect(rule(page, /Fly.exe.*Automatic write/)).toBeChecked();
  await src('Transfer rules').click();
  const event = page.waitForEvent('download');
  await src('Export rules').click();
  const exported = await event;
  const body = await readFile(await exported.path(), 'utf8');
  expect(exported.suggestedFilename()).toBe('vkb-game-rules.json');
  expect(body).not.toMatch(/enabled|automatic|fingerprint|unit|verified/);
  const data = JSON.parse(body);
  expect(data.rules[0]).toMatchObject({ game: 'Fly.exe', type: 'library', name: 'Trainer' });
  expect(data.rules[1]).toEqual({ game: 'Sim', type: 'slot', slot: 2 });
  const target = await browser.newPage({ baseURL, viewport: { width: 990, height: 840 } });
  const dest = (name: string) => button(target, name);
  const upload = (text: string) => target.getByLabel('Choose game rules file')
    .setInputFiles({ name: 'rules.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  try {
    await start(target, 'Local');
    await dest('Transfer rules').click();
    await upload('{');
    await expect(target.getByRole('alert')).toContainText('Could not read');
    await upload(body);
    await expect(rule(target, /Fly.exe.*Trainer → Local.*Exact profile match/)).not.toBeChecked();
    await expect(rule(target, /Sim.*Verify this slot/)).toBeDisabled();
    await expect(dest('Import disabled rules')).toBeDisabled();
    await dest('Verify slot 2').click();
    await rule(target, /Sim.*Reviewed on this device/).check();
    await rule(target, /Fly.exe/).check();
    if (process.env.VKB_SCREENSHOTS) await target.screenshot({ path: 'test-results/game-transfer.png' });
    await dest('Import disabled rules').click();
    await expect(target.getByText(/Added 2 disabled rules/)).toBeVisible();
    await expect(rule(target, /Fly.exe.*Review first/)).not.toBeChecked();
    await expect(rule(target, /Sim.*On the fly/)).not.toBeChecked();
    await expect(dest('Start watching')).toBeDisabled();
    await dest('Transfer rules').click();
    await upload(body);
    await expect(target.getByText(/Already assigned here/)).toHaveCount(2);
    await expect(dest('Import disabled rules')).toBeDisabled();
    await dest('Close dialog').click();
    await dest('Edit rule for Sim').click();
    await expect(dest('Save rule')).toBeDisabled();
    await dest('Verify slot 2').click();
    await dest('Save rule').click();
    await expect(rule(target, /Sim.*On the fly/)).not.toBeChecked();
    await dest('Edit rule for Fly.exe').click();
    const executable = target.getByLabel('Executable name');
    await expect(executable).toHaveValue('Fly.exe');
    await executable.fill('SIM');
    await expect(dest('Save rule')).toBeDisabled();
    await executable.fill('Flight');
    await dest('Save rule').click();
    await expect(rule(target, /Flight.*Review first/)).not.toBeChecked();
    await rule(target, /Flight.*Review first/).check();
    await expect(dest('Start watching')).toBeEnabled();
    await target.reload();
    await expect(rule(target, /Flight.*Review first/)).toBeChecked();
    await expect(rule(target, /Sim.*On the fly/)).not.toBeChecked();
  } finally { await target.close(); }
});
