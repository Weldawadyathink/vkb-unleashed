import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

async function fixture(page: Page) {
  await page.addInitScript(() => {
    const transfers: string[] = [], filters: unknown[] = [];
    const bus = new EventTarget();
    const controller = (productName: string, productId: number, feature: number) => {
      const device = {
        vendorId: 0x231d, productName, productId, serialNumber: 'secret serial', opened: false,
        collections: [{ usagePage: 0xff00, usage: 1,
          featureReports: [{ reportId: 89, items: [{ reportSize: 1, reportCount: feature, strings: ['secret name'] }] }],
          outputReports: [{ reportId: 88, items: [{ reportSize: 8, reportCount: 63 }] }],
        }],
      };
      for (const key of ['open', 'close', 'forget', 'sendReport', 'addEventListener', 'sendFeatureReport', 'receiveFeatureReport'])
        Object.assign(device, { [key]: async () => { transfers.push(key); throw Error('No transfers expected'); } });
      return device;
    };
    const granted = controller('MCG Personal', 0x1234, 1024);
    const first = controller('Recovery mode', 0x0916, 2176);
    const other = { ...controller('Other brand', 0x1234, 1024), vendorId: 227 };
    let visible = [first, other, controller('Partial report', 0x200, 1023), controller('Old loader', 0x0912, 2176),
      controller('Early loader', 0x0911, 1024)];
    let cancelled = false, delayed = false, fail = false;
    let resume: (() => void) | undefined;
    const hid = Object.assign(bus, {
      async getDevices() {
        if (fail) { fail = false; throw Error('Could not list USB devices'); }
        const result = visible.slice();
        if (delayed) {
          delayed = false;
          await new Promise<void>(resolve => { resume = resolve; });
        }
        return result;
      },
      async requestDevice(options: unknown) {
        filters.push(options);
        if (cancelled) { cancelled = false; return []; }
        visible.push(granted);
        return [granted];
      },
    });
    Object.defineProperty(navigator, 'hid', { value: hid, configurable: true });
    Object.assign(window, { inspectUsb: {
      state: () => ({ transfers, filters }),
      cancel: () => { cancelled = true; },
      delayed: () => { delayed = true; },
      fail: () => { fail = true; },
      remove: () => { visible = visible.filter(d => d !== first); bus.dispatchEvent(Object.assign(new Event('disconnect'), { device: first })); },
      resume: () => resume?.(),
    } });
  });
}
const run = (page: Page, action: string) => page.evaluate(key => (window as any).inspectUsb[key](), action);

for (const width of [1440, 390]) test('USB inspection can grant, export and refresh without opening any interface at ' + width, async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width, height: 935 });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('USB interfaces').click();
  const dialog = page.getByRole('dialog', { name: 'USB interfaces' });
  const partial = dialog.locator('section').filter({ hasText: 'Partial report' });
  await expect(dialog.getByText('4 visible')).toBeVisible();
  await expect(dialog).not.toContainText('Other brand');
  await expect(dialog).toContainText('231D:0916');
  await expect(dialog).toContainText('Recovery layout matches the 272-byte');
  const early = dialog.locator('section').filter({ hasText: '231D:0911' });
  await expect(early).toContainText('older bootloader is unsupported');
  await expect(early).not.toContainText('Configuration layout matches');
  await expect(early).not.toContainText('Link output 0x58');
  await expect(partial).toContainText('Expected one complete 128-byte');
  await partial.locator('summary').click();
  await expect(partial.getByRole('cell', { name: '1023' })).toBeVisible();
  await expect(partial.getByRole('cell', { name: '128' })).toBeVisible();
  expect(await dialog.evaluate(d => d.scrollWidth - d.clientWidth)).toBe(0);
  expect(await partial.locator('.table-scroll').evaluate(d => d.scrollWidth - d.clientWidth)).toBe(0);
  await dialog.screenshot({ path: 'test-results/interfaces-' + width + '.png' });
  await run(page, 'cancel');
  await button('Choose VKB device').click();
  await expect(button('Choose VKB device')).toBeEnabled();
  await expect(dialog).not.toContainText('MCG Personal');
  await button('Choose VKB device').click();
  const current = dialog.locator('section').filter({ hasText: 'MCG Personal' });
  await expect(current).toContainText('Link output 0x58');
  await expect(current).toContainText('Configuration layout matches');
  const file = page.waitForEvent('download');
  await current.getByRole('button', { name: 'Export descriptor' }).click();
  const bytes = await readFile(await (await file).path(), 'utf8');
  expect(bytes).not.toMatch(/Personal|strings|secret|serial|productName/);
  expect(JSON.parse(bytes)).toMatchObject({ vendorId: 0x231d, productId: 0x1234 });
  await run(page, 'delayed');
  await button('Refresh list').click();
  await run(page, 'remove');
  await expect(dialog).not.toContainText('Recovery mode');
  await run(page, 'resume');
  await expect(dialog.getByText('4 visible')).toBeVisible();
  await expect(dialog).not.toContainText('Recovery mode');
  await run(page, 'fail');
  await button('Refresh list').click();
  await expect(dialog).toContainText('Could not list USB devices');
  await button('Refresh list').click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await button('Close dialog').click();
  await expect(page.getByRole('button', { name: /MCG Personal/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Early loader/ })).toHaveCount(0);
  expect(await run(page, 'state')).toEqual({ transfers: [], filters: Array(2).fill({ filters: [{ vendorId: 0x231d }] }) });
});

test('inspect old saved JSON offline, including nested and missing fields, without trusting previous results', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'hid', { value: undefined }));
  await page.goto('/?usb');
  const dialog = page.getByRole('dialog', { name: 'USB interfaces' });
  await expect(dialog).toContainText('Live USB inspection needs');
  await expect(dialog.getByRole('button', { name: 'Choose VKB device' })).toHaveCount(0);
  const open = async (text: string) => page.getByLabel('Choose descriptor JSON').setInputFiles({
    name: 'report.json', mimeType: 'application/json', buffer: Buffer.from(text),
  });
  await open('{');
  await expect(dialog).toContainText('Invalid USB descriptor');
  await open(' '.repeat(1024 * 1024 + 1));
  await expect(dialog).toContainText('1 MiB');
  await open(JSON.stringify({ vendorId: 0x231d, productId: 512, productName: 'Private name', reports: [{ id: 89, bytes: 128 }],
    collections: [{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [] }],
      children: [{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [{ reportSize: 2, reportCount: 4 }] }] }] }] }));
  await expect(dialog).toContainText('No feature report 0x59');
  await expect(dialog).not.toContainText('Private name');
  await expect(dialog).toContainText('nested');
  await expect(dialog.getByRole('cell', { name: '—' })).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Remove file' }).click();
  await expect(dialog).not.toContainText('Saved descriptor');
});

test('USB inspection stays available when the wrong configuration interface was selected', async ({ page }) => {
  await virtualUsb(page); await page.goto('/');
  await invoke(page, 'featureBytes', 272);
  await page.getByRole('button', { name: 'Connect controller' }).click();
  await page.getByRole('button', { name: 'Inspect USB' }).click();
  await expect(page.getByRole('dialog')).toContainText('Expected one complete 128-byte');
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, open: false });
});

test('connected diagnostics export works in offline inspection without leaking controller names', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=diagnostics');
  await page.getByRole('button', { name: 'Connect controller' }).click();
  const panel = page.locator('.hid-view');
  await expect(panel).toContainText('Configuration layout matches');
  const file = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export JSON' }).click();
  const bytes = await readFile(await (await file).path());
  expect(bytes.toString()).not.toMatch(/productName|Gladiator|serial|token|unitLabel|strings/);
  expect(await invoke(page, 'state')).toMatchObject({ writes: 0, commands: [], open: true });
  await page.goto('/?usb');
  await page.getByLabel('Choose descriptor JSON').setInputFiles({
    name: 'vkb.json', mimeType: 'application/json', buffer: bytes,
  });
  const restored = page.locator('.hid-view').filter({ hasText: 'Saved descriptor' });
  await expect(restored).toContainText('Configuration layout matches');
  await expect(restored.getByRole('cell', { name: '1024' })).toBeVisible();
});
