import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const emit = (page: Page, detail: string[]) => page.evaluate(data =>
  window.dispatchEvent(new CustomEvent('games', { detail: data })), detail);
async function open(page: Page) {
  await virtualUsb(page);
  await page.addInitScript(() => {
    let current: string[] = [];
    Object.assign(window, { unleashed: {
      running: async (names: string[]) => current.filter(n => names.includes(n)),
      platform: 'darwin',
      usbStrings: async () => ({ version: 0x220c, values: { 8: 'NJoy32', 12: 'V20 Test', 15: 'MD-', 19: '#0105', 22: '00000190Glide' } }),
      chooseGame: async () => 'Simulator',
      watch: (_names: string[], notify: (names: string[]) => void, pause: () => void) => {
        const update = (e: Event) => notify(current = (e as CustomEvent).detail);
        window.addEventListener('games', update);
        window.addEventListener('stop-games', pause);
        return () => {
          window.removeEventListener('games', update);
          window.removeEventListener('stop-games', pause);
        };
      },
    } });
  });
  await page.goto('/');
  await invoke(page, 'v20');
  await invoke(page, 'v20GameProfile', 43);
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  await btn(page, 'Choose controller').click();
  await btn(page, 'Check generation').click();
  await btn(page, 'Read V20 records').click();
  await btn(page, 'Game profiles').click();
  await expect(btn(page, 'Add rule')).toBeEnabled();
}
async function add(page: Page, slot: number) {
  await btn(page, 'Add rule').click();
  if (slot) await btn(page, 'Choose game').click();
  else await page.getByLabel('When all matched games close').check();
  await page.getByRole('combobox', { name: 'Stored profile', exact: true }).selectOption(String(slot));
  await expect(btn(page, 'Save rule')).toBeDisabled();
  if (slot) await expect(page.getByRole('dialog').getByText(/Anti-deadzone/).first()).toBeVisible();
  await page.getByLabel('I reviewed slot ' + slot + ' for automatic switching.').check();
  await btn(page, 'Save rule').click();
  await expect(btn(page, 'Add rule')).toBeEnabled();
}

test('V20 desktop detection switches into a verified profile and back with no flash transfers', async ({ page }) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 1320, height: 850 });
  await open(page);
  await add(page, 2);
  await add(page, 0);
  await btn(page, 'Done').click();
  await btn(page, 'Game profiles').click();
  await expect(page.getByRole('dialog')).toContainText('Glide');
  await btn(page, 'Start watching').click();
  await btn(page, 'Enable for this session').click();
  await expect(page.getByText('Watching', { exact: true })).toBeVisible({ timeout: 9000 });
  await emit(page, ['Simulator']);
  expect((await invoke(page, 'v20Status')).activations).toEqual([]);
  await emit(page, ['Simulator']);
  await expect(page.getByText('Simulator · Active slot 2')).toBeVisible();
  await expect(btn(page, 'Add rule')).toBeDisabled();
  await page.getByRole('dialog').screenshot({ path: 'test-results/v20-games.png' });
  await emit(page, []); await emit(page, []);
  await expect(page.getByText('When games close · Active slot 0')).toBeVisible();
  await btn(page, 'Stop watching').click();
  await btn(page, 'Done').click();
  expect(await invoke(page, 'v20Status')).toMatchObject({ activations: [82, 80], transfers: [], open: false });
});

test('V20 rules require a fresh review after drift and desktop detection stays off', async ({ page }) => {
  test.setTimeout(32000);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await add(page, 2);
  await invoke(page, 'v20GameProfile', 54);
  await btn(page, 'Start watching').click();
  await btn(page, 'Enable for this session').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('or the primary changed', { timeout: 9000 });
  await expect(btn(page, 'Start watching')).toBeEnabled();
  expect(await dialog.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await btn(page, 'Remove Simulator').click();
  await expect(btn(page, 'Start watching')).toBeDisabled();
  await btn(page, 'Done').click();
  await page.getByLabel('Anti-deadzone (%)').fill('3.7');
  await expect(btn(page, 'Game profiles')).toBeDisabled();
  expect(await invoke(page, 'v20Status')).toMatchObject({ activations: [], transfers: [], open: false });
});

test('move V20 rules without copying authorizations or accepting imported fingerprints', async ({ page }) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 390, height: 900 });
  await open(page);
  await add(page, 2);
  await btn(page, 'Transfer rules').click();
  const dl = page.waitForEvent('download');
  await btn(page, 'Export rules').click();
  const raw = await readFile(await (await dl).path(), 'utf8');
  expect(raw).not.toMatch(/unit|enabled|fingerprint|automatic|Glide|verified/);
  const body = JSON.parse(raw);
  expect(body.rules).toEqual([{ type: 'slot', game: 'Simulator', slot: 2 }]);
  body.rules.push(
    { type: 'slot', game: 'Alternate', slot: 2, fingerprint: 'e'.repeat(64), enabled: true },
    { type: 'slot', game: '', slot: 0 },
    { type: 'slot', game: 'Ghost', slot: 7 },
    { type: 'library', game: 'Other', name: 'Trainer', sha256: 'f'.repeat(64) });
  const load = () => page.getByLabel('Choose game rules file').setInputFiles({
    name: 'rules.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(body)),
  });
  const before = await invoke(page, 'v20Status');
  await load();
  const check = (name: RegExp) => page.getByRole('checkbox', { name });
  await expect(check(/Simulator.*Already assigned/)).toBeDisabled();
  await expect(check(/Other.*V20 rules require/)).toBeDisabled();
  await expect(check(/Ghost.*missing/)).toBeDisabled();
  await expect(check(/Alternate.*Verify/)).toBeDisabled();
  expect((await invoke(page, 'v20Status')).reads).toEqual(before.reads);
  await btn(page, 'Verify stored profiles').click();
  await expect(check(/Alternate.*Reviewed/)).toBeEnabled({ timeout: 9000 });
  await check(/Alternate/).check();
  await expect(btn(page, 'Import disabled rules')).toBeEnabled();
  await load();
  await expect(btn(page, 'Import disabled rules')).toBeDisabled();
  await expect(check(/Alternate.*Verify/)).not.toBeChecked();
  await btn(page, 'Verify stored profiles').click();
  await expect(check(/Alternate.*Reviewed/)).toBeEnabled({ timeout: 9000 });
  await check(/Alternate/).check();
  await check(/When games close/).check();
  const dialog = page.getByRole('dialog');
  expect(await dialog.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({ path: 'test-results/v20-game-transfer.png' });
  await btn(page, 'Import disabled rules').click();
  await expect(dialog).toContainText('Added 2 disabled rules');
  await expect(check(/Alternate/)).not.toBeChecked();
  await expect(check(/When games close/)).not.toBeChecked();
  await expect(check(/Simulator/)).toBeChecked();
  await check(/Alternate/).check();
  await btn(page, 'Start watching').click();
  await btn(page, 'Enable for this session').click();
  await expect(btn(page, 'Stop watching')).toBeVisible({ timeout: 9000 });
  await btn(page, 'Stop watching').click();
  await btn(page, 'Done').click();
  expect(await invoke(page, 'v20Status')).toMatchObject({ activations: [], transfers: [], open: false });
});

async function startHidden(page: Page) {
  await open(page);
  await add(page, 2);
  await btn(page, 'Start watching').click();
  await btn(page, 'Enable for this session').click();
  await btn(page, 'Keep watching and go home').click();
  const workspace = page.getByRole('region', { name: 'Open workspaces' }).getByRole('button', { name: /^V20/ });
  await expect(workspace).toContainText('Game detection');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  return workspace;
}

test('desktop V20 switches in the background while another controller is open, then stops on close', async ({ page }) => {
  test.setTimeout(42000);
  const workspace = await startHidden(page);
  await btn(page, 'Try the demo').click();
  await expect(btn(page, 'Save profile')).toBeVisible();
  await emit(page, ['Simulator']); await emit(page, ['Simulator']);
  await expect.poll(async () => (await invoke(page, 'v20Status')).activations).toEqual([82]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await btn(page, 'Switch controller').click();
  await expect(workspace).toContainText('Simulator · Active slot 2');
  await workspace.click();
  await expect(page.getByRole('dialog')).toContainText('Active slot 2');
  await btn(page, 'Stop and close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await btn(page, 'Switch controller').click();
  await expect(workspace).not.toContainText('Game detection');
  await expect(workspace).not.toContainText('Active slot');
  expect(await invoke(page, 'v20Status')).toMatchObject({ activations: [82], transfers: [], open: false });
});

test('desktop Stop All Game Detection reaches a hidden V20 watcher', async ({ page }) => {
  test.setTimeout(38000);
  await page.setViewportSize({ width: 390, height: 900 });
  const workspace = await startHidden(page);
  await page.evaluate(() => window.dispatchEvent(new Event('stop-games')));
  await expect(workspace).not.toContainText('Game detection');
  await expect.poll(async () => (await invoke(page, 'v20Status')).open).toBe(false);
  await emit(page, ['Simulator']); await emit(page, ['Simulator']);
  await workspace.click();
  await expect(btn(page, 'Game profiles')).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await invoke(page, 'v20Status')).toMatchObject({ activations: [], transfers: [], open: false });
});

test('a hidden V20 watcher flags a changed slot and never activates it', async ({ page }) => {
  test.setTimeout(38000);
  const workspace = await startHidden(page);
  await invoke(page, 'v20GameProfile', 54);
  await emit(page, ['Simulator']); await emit(page, ['Simulator']);
  await expect(workspace.locator('.needs-attention')).toBeVisible({ timeout: 9000 });
  await expect(workspace).not.toContainText('Game detection');
  await workspace.click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await btn(page, 'Done').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await invoke(page, 'v20Status')).toMatchObject({ activations: [], transfers: [], open: false });
});

test('the workspace Stop all watching button includes background V20 sessions', async ({ page }) => {
  test.setTimeout(38000);
  const workspace = await startHidden(page);
  await btn(page, 'Manage game detection').click();
  await expect(page.getByRole('dialog')).toContainText('Waiting for a matching game');
  await btn(page, 'Stop all watching').click();
  await expect(page.getByRole('dialog')).toContainText('Game detection is off');
  await btn(page, 'Close').click();
  await expect(workspace).not.toContainText('Game detection');
  await expect.poll(async () => (await invoke(page, 'v20Status')).open).toBe(false);
  await emit(page, ['Simulator']); await emit(page, ['Simulator']);
  await workspace.click();
  await expect(btn(page, 'Game profiles')).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await invoke(page, 'v20Status')).toMatchObject({ activations: [], transfers: [], open: false });
});
