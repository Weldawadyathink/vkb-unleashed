import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const list = (page: Page) => page.getByRole('region', { name: 'Open workspaces' });
async function picker(page: Page) {
  if (await button(page, 'Open navigation').isVisible()) await button(page, 'Open navigation').click();
  await button(page, 'Switch controller').click();
  await expect(list(page)).toBeVisible();
}
async function home(page: Page) {
  await picker(page);
  await button(page, 'Open another').click();
  await expect(button(page, 'Try the demo')).toBeVisible();
}
async function choose(page: Page, name: RegExp) {
  await button(page, 'Choose a demo controller').click();
  await page.getByRole('dialog').getByRole('button', { name }).click();
  await expect(page.locator('.device-card b')).toHaveText(name);
}
const axis = (page: Page) => page.getByLabel('Anti-deadzone (%)', { exact: true });

for (const width of [1440, 390]) test('controller drafts and undo histories stay separate at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 880 });
  await page.goto('/?demo&tab=axes');
  const field = axis(page);
  await field.fill('4.5');
  await home(page);
  await expect(list(page)).toContainText('Unsaved');
  await choose(page, /STECS Standard/);
  await field.fill('7.5');
  await picker(page);
  await expect(list(page).getByText('Unsaved')).toHaveCount(2);
  await expect(list(page).getByRole('button', { name: /STECS/ })).toHaveAttribute('aria-current', 'true');
  expect(await page.getByRole('dialog').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.screenshot({ path: 'test-results/switch-' + width + '.png' });
  await list(page).getByRole('button', { name: /Gladiator/ }).click();
  await expect(field).toHaveValue('4.5');
  await page.locator('h1').click();
  await page.keyboard.press('Control+z');
  await expect(field).not.toHaveValue('4.5');
  await home(page);
  await expect(list(page).getByText('Unsaved')).toHaveCount(1);
  await list(page).getByRole('button', { name: /STECS/ }).click();
  await expect(field).toHaveValue('7.5');
  await home(page);
  await button(page, 'Try the demo').click();
  await expect(button(page, 'Redo')).toBeEnabled();
  await button(page, 'Redo').click();
  await expect(field).toHaveValue('4.5');
  await picker(page);
  await expect(list(page).getByRole('button')).toHaveCount(2);
});

test('switching preserves macro edits without sharing the bank or active history', async ({ page }) => {
  await page.goto('/?demo&tab=macros');
  const macros = page.getByLabel('Enable macros', { exact: true });
  await macros.check();
  await home(page);
  await choose(page, /Omni L/);
  await expect(macros).not.toBeChecked();
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Close workspace').click();
  await expect(list(page).getByRole('button')).toHaveCount(1);
  await list(page).getByRole('button', { name: /Gladiator.*Unsaved/ }).click();
  await expect(macros).toBeChecked();
  await button(page, 'Undo').click();
  await expect(macros).not.toBeChecked();
});

test('two USB workspaces share no owner, including picker reuse, link setup and unplugging', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=axes');
  const connect = button(page, 'Connect controller');
  await connect.click();
  await axis(page).fill('6');
  await home(page);
  await expect(page.getByRole('heading', { name: 'Available controllers' })).toHaveCount(0);
  await connect.click();
  await expect(axis(page)).toHaveValue('6');
  await home(page);
  await invoke(page, 'other');
  await connect.click();
  await expect(page.locator('.device-card b')).toHaveText(/EVO L/);
  expect(await invoke(page, 'state')).toMatchObject({ open: true, sourceOpen: true });
  await button(page, 'T-Link').click();
  await page.getByLabel('Brake source').selectOption('vkb');
  await button(page, 'Choose source device').click();
  await expect(page.getByRole('button', { name: /Use #1 · Gladiator EVO R/ })).toBeDisabled();
  await expect(page.locator('.link-start')).toContainText('Review or discard the source profile changes');
  await expect(button(page, 'Start link')).toBeDisabled();
  expect(await invoke(page, 'state')).toMatchObject({ open: true, sourceOpen: true });
  await invoke(page, 'disconnect');
  await picker(page);
  await expect(list(page).getByRole('button', { name: /EVO R/ })).toContainText('Disconnected');
  await button(page, 'Close dialog').click();
  await button(page, 'Disconnect').click();
  await expect(list(page).getByRole('button')).toHaveCount(1);
  expect(await invoke(page, 'state')).toMatchObject({ open: false, sourceOpen: false, writes: 0 });
  await list(page).getByRole('button').click();
  await expect(axis(page)).toHaveValue('6');
  await expect(button(page, 'Reconnect')).toBeVisible();
});

for (const together of [false, true]) test(together ? 'check and start both controllers together, then stop all watching' :
  'a single game start activates reviewed slots on two controllers in turn', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { unleashed: {
      platform: 'linux', running: async () => ['Simulator'],
      watch: (_names: string[], callback: (matches: string[]) => void) => {
        const report = () => callback(['Simulator']);
        window.addEventListener('match-game', report);
        return () => window.removeEventListener('match-game', report);
      },
    } });
  });
  await page.goto('/?demo&tab=games');
  const arm = async () => {
    await button(page, 'Read onboard profiles').click();
    await expect(page.getByText('2 stored profiles')).toBeVisible();
    await button(page, 'Add rule').click();
    await page.getByLabel('Executable name').fill('Simulator');
    await page.locator('dialog select').selectOption('slot:2');
    await button(page, 'Verify slot 2').click();
    await button(page, 'Save rule').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if (together) return;
    await button(page, 'Start watching').click();
    await button(page, 'Enable for this session').click();
    await expect(button(page, 'Stop watching')).toBeVisible();
  };
  await arm();
  await home(page);
  await choose(page, /Omni L/);
  await arm();
  if (together) {
    await picker(page);
    await button(page, 'Manage game detection').click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Start watching' })).toBeDisabled();
    await button(page, 'Select all ready').click();
    await expect(page.getByText('Switch to slot 2')).toHaveCount(2);
    await page.screenshot({ path: 'test-results/group-controllers.png' });
    await page.setViewportSize({ width: 390, height: 920 });
    await page.screenshot({ path: 'test-results/group-controllers-phone.png' });
    expect(await page.getByRole('dialog').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.setViewportSize({ width: 1360, height: 920 });
    await button(page, 'Start watching · 2').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(button(page, 'Stop watching')).toBeVisible();
  }
  for (let i = 0; i < 2; i++) await page.evaluate(() => window.dispatchEvent(new Event('match-game')));
  const active = 'Simulator · Slot 2 is active.';
  await expect(page.getByText(active)).toBeVisible();
  await picker(page);
  await expect(list(page).getByText(active)).toHaveCount(2);
  if (together) {
    await button(page, 'Manage game detection').click();
    await button(page, 'Stop all watching').click();
    await expect(page.getByRole('dialog').getByText(/Return to slot 0/)).toHaveCount(2);
    await button(page, 'Close').click();
    await picker(page);
    await expect(list(page).getByText(active)).toHaveCount(0);
    await expect(list(page).getByText('Game detection', { exact: true })).toHaveCount(0);
    return;
  }
  await list(page).getByRole('button', { name: /EVO R/ }).click();
  await expect(page.getByText(active)).toBeVisible();
  await button(page, 'Stop watching').click();
  await picker(page);
  await expect(list(page).getByText(active)).toHaveCount(1);
});
