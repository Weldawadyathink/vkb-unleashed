import { expect, test, type Page } from '@playwright/test';
import { virtualUsb, invoke } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const connect = (page: Page) => button(page, 'Connect controller').click();
const confirm = (page: Page) => button(page, 'Choose same device').click();
const diagnostic = (page: Page) => page.evaluate(() => (window as any).stringTest.state());

async function auto(page: Page) {
  await page.goto('/?tab=diagnostics');
  await button(page, 'USB format · XT2').click();
  await page.getByRole('button', { name: /Detect from USB/ }).click();
  await expect(button(page, 'USB format · Auto')).toBeVisible();
}

for (const [size, name] of [[1024, 'Classic'], [2048, 'XT'], [4096, 'XT2']] as const)
  test('automatic profile format selects ' + name + ' using independent USB permission', async ({ page }) => {
    await virtualUsb(page);
    await auto(page);
    if (size !== 4096) await invoke(page, 'format', size);
    await connect(page);
    await expect(page.getByRole('dialog')).toContainText('Check USB format');
    expect(await invoke(page, 'features')).toBe(0);
    expect((await diagnostic(page)).reads).toEqual([]);
    await confirm(page);
    await expect(page.locator('.device-card small')).toContainText('· ' + name);
    await expect(page.getByText('Cruise', { exact: true })).toBeVisible();
    expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: true });
    const info = await diagnostic(page);
    expect(info.reads).toContain(12);
    expect(info.opened).toBe(false);
  });

test('automatic connection cancels, rejects ambiguous and unrecognized devices and never probes V20 with an XT command', async ({ page }) => {
  await virtualUsb(page);
  await auto(page);
  await connect(page);
  await button(page, 'Cancel').click();
  await expect(button(page, 'Connect controller')).toBeEnabled();
  expect(await invoke(page, 'state')).toMatchObject({ open: false });
  for (const [mode, reason] of [['cancel', 'No USB device selected'], ['other', 'same VKB product'],
    ['two', 'Multiple USB devices'], ['busy', 'cannot open'], ['future', 'No recognized USB generation'], ['ok', 'reports V20']]) {
    await page.evaluate(mode => (window as any).stringTest.mode(mode), mode);
    if (mode === 'ok') await invoke(page, 'v20');
    await connect(page);
    await confirm(page);
    await expect(page.getByRole('alert')).toContainText(reason);
    expect(await invoke(page, 'state')).toMatchObject({ open: false, writes: 0 });
    expect(await invoke(page, 'features')).toBe(0);
    expect((await diagnostic(page)).opened).toBe(false);
  }
});

test('desktop auto reads the selected product with the USB helper and fails closed on version mismatch', async ({ page }) => {
  await virtualUsb(page);
  await page.addInitScript(() => {
    Object.assign(window, { mismatched: true, unleashed: {
      platform: 'linux', usbStrings: async (pid: number, mode: string) => {
        if (pid !== 0x200 || mode !== 'info') throw new Error('Unexpected device query.');
        return { version: (window as any).mismatched ? 0x2180 : 0x220c,
          values: { 8: 'NJoy32 Desktop', 12: 'XT2', 15: 'MD-', 19: '#0101', 20: '00000190Desktop slot' } };
      },
    } });
  });
  await auto(page);
  await connect(page);
  await expect(page.getByRole('alert')).toContainText('firmware version and configuration disagree');
  expect(await invoke(page, 'state')).toMatchObject({ open: false, writes: 0 });
  await page.evaluate(() => (window as any).mismatched = false);
  await connect(page);
  await expect(page.locator('.device-card small')).toContainText('· XT2');
  await expect(page.getByText('Desktop slot', { exact: true })).toBeVisible();
  expect((await diagnostic(page)).reads).toEqual([]);
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0 });
});
