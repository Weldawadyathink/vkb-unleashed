import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { savePlot } from './traceImage';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
const input = (page: Page) => page.getByLabel('Choose input recording');
const csv = 'time_ms,report_id,hex_data\n0,1,01 00\n500,1,ff 01\n550,1,88 00\n';
const layout = JSON.stringify({ vendorId: 0x231d, collections: [{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [
  { reportSize: 8, reportCount: 1, usages: [0x10030], logicalMinimum: 0, logicalMaximum: 255 },
  { reportSize: 1, reportCount: 8, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90008 },
] }] }] });

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Controller tester/ }).click();
}

for (const width of [1440, 390]) test('offline USB replay, short presses, rewind and timing at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 975 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'hid', { value: undefined }));
  await start(page);
  const capture = file('sample.csv', csv);
  await input(page).setInputFiles(capture);
  await expect(page.getByText(/Raw USB input/)).toBeVisible();
  await expect(page.getByText('Recorded USB inputs')).toBeVisible();
  await expect(page.locator('.packets')).toContainText('01 00');
  await button(page, 'Controllers').click();
  await input(page).setInputFiles([file('descriptor.json', layout), capture]);
  const x = page.getByRole('meter', { name: 'X', exact: true });
  await expect(x).toHaveAttribute('aria-valuenow', '1');
  await button(page, 'Next sample').click();
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'true');
  await expect(x).toHaveAttribute('aria-valuenow', '255');
  if (process.env.VKB_SCREENSHOTS) await page.screenshot({ path: 'test-results/replay-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await button(page, 'Previous sample').click();
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('Playback speed').selectOption('4');
  await button(page, 'Play').click();
  await expect(button(page, 'Replay')).toBeEnabled();
  await expect(x).toHaveAttribute('aria-valuenow', '136');
  await button(page, 'Axis plots').click();
  await savePlot(page, 'axes', 1, 'replay-' + width);
  await button(page, 'Event log').click();
  await expect(page.getByRole('table')).toContainText('50.0 ms');
  await button(page, 'Timing').click();
  await expect(page.getByText('2 measured intervals')).toBeVisible();
  await button(page, 'First sample').click();
  await expect(page.getByText(/Waiting for two readings/)).toBeVisible();
  await button(page, 'Last sample').click();
  await expect(page.getByText('2 measured intervals')).toBeVisible();
  await button(page, 'Controllers').click();
  await button(page, 'Home').click();
});

test('opens a saved capture after unplugging and never reopens or changes the device', async ({ page }) => {
  await virtualUsb(page);
  await start(page);
  await button(page, 'Choose USB device').click();
  await button(page, 'Capture').click();
  await invoke(page, 'trigger', true);
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'true');
  await invoke(page, 'trigger', false);
  await invoke(page, 'disconnect');
  await expect(page.locator('.connection')).toHaveText('Disconnected');
  const result = page.waitForEvent('download');
  await button(page, 'Save replay').click();
  const recording = await readFile(await (await result).path());
  expect(recording.toString()).not.toContain('Gladiator');
  page.once('dialog', d => d.accept());
  await button(page, 'Controllers').click();
  await input(page).setInputFiles({ name: 'sample.vkbtest', mimeType: 'application/octet-stream', buffer: recording });
  await expect(page.getByText('Offline replay')).toBeVisible();
  await button(page, 'Last sample').click();
  await button(page, 'Event log').click();
  await expect(page.getByRole('table')).toContainText('Release');
  await button(page, 'Controllers').click();
  expect(await invoke(page, 'state')).toMatchObject({ open: false, writes: 0, commands: [] });
});

test('shows a recoverable parsing error and then reads an Input monitor service report', async ({ page }) => {
  await start(page);
  await input(page).setInputFiles(file('bad.csv', csv + '100,1,kk'));
  await expect(page.getByRole('alert')).toContainText('sample 4');
  const monitor = 'time_ms,report_id,length,hex_data\r\n10,8,5,13 02 01 ff 00';
  await input(page).setInputFiles(file('vkb-input.csv', monitor));
  await expect(button(page, 'Replay')).toBeDisabled();
  await button(page, 'Input monitor').click();
  await expect(page.getByText(/Encoder positions/)).toContainText('255');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('plays older Gamepad CSV without WebHID and can stop during a long pause', async ({ page }) => {
  await start(page);
  const game = 'time_ms,source,axes,button_levels\n0,Gamepad,0 1,0\n90000,Gamepad,-1 0,0.7';
  await input(page).setInputFiles(file('game.csv', game));
  await expect(page.getByText(/Playback treats 50%/)).toBeVisible();
  await button(page, 'Play').click();
  await button(page, 'Pause').click();
  await page.getByLabel('Recording position').press('End');
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('meter', { name: 'Axis 1' })).toHaveAttribute('aria-valuenow', '-1');
  await expect(button(page, 'USB reports')).toHaveCount(0);
});

test('opens a dropped CSV directly from Home and releases it after returning to Controllers', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Connect controller').waitFor();
  await page.evaluate(text => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([text], 'raw.csv', { type: 'text/csv' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }));
  }, csv);
  await expect(page.getByText('Offline replay')).toBeVisible();
  await button(page, 'Controllers').click();
  await expect(button(page, 'Open recording')).toBeEnabled();
  await button(page, 'Home').click();
  await page.getByRole('button', { name: /Controller tester/ }).click();
  await expect(button(page, 'Open recording')).toBeEnabled();
});

test('a saved plot includes only selected traces and separates movement across delivery gaps', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await start(page);
  const records = Array.from({ length: 201 }, (_, n) => {
    const t = n / 100 * Math.PI * 2;
    const axes = [Math.sin(t), Math.cos(t), ...Array.from({ length: 7 }, (_, i) => (2 + i) * Math.sin(t / 2) / 10)];
    return [n * 20 + (n >= 100 ? 400 : 0), 'Gamepad', axes.map(a => a.toFixed(5)).join(' '), 0].join(',');
  });
  await input(page).setInputFiles(file('motion.csv', ['time_ms,source,axes,button_levels', ...records].join('\n')));
  await button(page, 'Last sample').click();
  await button(page, 'Axis plots').click();
  await page.getByLabel('Choose traces independently').check();
  for (const i of [3, 4, 5, 6, 7, 9]) await page.getByLabel(i + ' · Axis ' + i, { exact: true }).check();
  await expect(page.getByLabel('8 · Axis 8', { exact: true })).toBeDisabled();
  const lines = page.getByRole('img', { name: 'Input history' }).locator('path[stroke]');
  expect(new Set(await lines.evaluateAll(paths => paths.map(path => path.getAttribute('stroke')))).size).toBe(8);
  await expect(lines.first()).toHaveAttribute('d', /M.+L.+M.+L/);
  await expect(page.getByRole('img', { name: 'Stick position' }).locator('path[stroke]')).toHaveAttribute('d', /M.+L.+M.+L/);
  await savePlot(page, 'axes', 8, 'sweep');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const plotted = page.waitForEvent('download');
  await button(page, 'Save traces CSV').click();
  const traces = await readFile(await (await plotted).path(), 'utf8');
  expect(traces).toContain('4400.000,1,Gamepad,9,50.0000');
  expect(traces).not.toContain(',Gamepad,8,');
  await button(page, '2 s').click();
  await expect(lines.first()).toHaveAttribute('d', /^M[^M]+$/);
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = cb => cb(null); });
  await button(page, 'Save plot PNG').click();
  await expect(page.getByText(/Could not encode/)).toBeVisible();
  await expect(button(page, 'Save traces CSV')).toBeEnabled();
});

for (const width of [1440, 390]) test('distinguish repeated button, axis and hat labels across virtual joysticks at ' + width, async ({ page }) => {
  const fields = [
    { reportSize: 8, reportCount: 1, usages: [0x10030], logicalMinimum: 0, logicalMaximum: 255 },
    { reportSize: 8, reportCount: 1, usages: [0x10039], logicalMinimum: 0, logicalMaximum: 7 },
    { reportSize: 1, reportCount: 8, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90008 },
  ];
  const virtual = JSON.stringify({ vendorId: 0x231d, productId: 0x200, collections: [1, 2].map(reportId => ({
    usagePage: 1, usage: 4, inputReports: [{ reportId, items: fields }],
  })) });
  const lines = 'time_ms,report_id,hex_data\n0,1,10 08 01\n110,2,AF 00 01\n115,1,10 08 00\n190,2,FF 03 00\n';
  await page.setViewportSize({ width, height: 1010 });
  await start(page);
  await input(page).setInputFiles([file('dual.json', virtual), file('dual.csv', lines)]);
  const show = page.getByRole('combobox', { name: 'Show controls' });
  const first = button(page, 'Button 1 · 0x01'), second = button(page, 'Button 1 · 0x02');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  await button(page, 'Next sample').click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('meter', { name: 'X · 0x02' })).toHaveAttribute('aria-valuenow', '175');
  await expect(page.getByRole('meter', { name: 'X · 0x01' })).toHaveAttribute('aria-valuenow', '16');
  await second.click();
  await expect(page.getByText('Button 1 · 0x02 · Pressed')).toBeVisible();
  await page.screenshot({ path: 'test-results/dual-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await show.selectOption('2');
  await expect(first).toHaveCount(0);
  await button(page, 'Next sample').click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await show.selectOption('1');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Last press 115.0 ms')).toBeVisible();
  await button(page, 'Previous sample').click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Next sample').click();
  await button(page, 'Next sample').click();
  await button(page, 'Event log').click();
  await expect(page.locator('tbody')).toContainText('Hat 1 · 0x02');
  const log = page.waitForEvent('download');
  await button(page, 'Save events CSV').click();
  const events = await readFile(await (await log).path(), 'utf8');
  expect(events).toContain('Button 1 · 0x01,Release,115.000');
  expect(events).toContain('Button 1 · 0x02,Release,80.000');
});

for (const width of [1440, 390]) test('high-resolution hats use the full USB word in the editor, event log and a replay at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 930 });
  await virtualUsb(page);
  await page.goto('/?tab=live');
  await page.evaluate(async () => {
    const [device] = await navigator.hid.getDevices();
    const report = device.collections[0].inputReports![0];
    Object.assign(report.items![2], {
      unitSystem: 'english-rotation', unitFactorLengthExponent: 1, unitExponent: -2,
      physicalMinimum: 0, physicalMaximum: 35999, logicalMinimum: 0, logicalMaximum: 35999,
    });
    (window as any).pov = 9000;
    device.addEventListener('inputreport', e => {
      if (e.reportId !== 1) return;
      for (const at of [32, 34, 36, 38]) e.data.setUint16(at, at === 36 ? (window as any).pov : 65535, true);
    });
  });
  await button(page, 'Connect controller').click();
  const hat = page.locator('.hats > div').filter({ hasText: 'Hat 3' });
  await expect(hat).toContainText('90° · 9000');
  await button(page, 'Capture input').click();
  await expect(button(page, 'Descriptor JSON')).toBeDisabled();
  await page.evaluate(() => { (window as any).pov = 9016; });
  await expect(hat).toContainText('90.16° · 9016');
  await page.locator('.hats').screenshot({ path: 'test-results/hats-' + width + '.png' });
  await button(page, 'Events').click();
  await expect(page.getByText('90.16° · 9016', { exact: true })).toBeVisible();
  await expect(page.getByText('90° · 9000', { exact: true })).toBeVisible();
  await page.evaluate(() => { (window as any).pov = 65535; });
  await expect(page.getByText('Centre', { exact: true }).first()).toBeVisible();
  await button(page, 'Stop capture').click();
  const save = async (action: RegExp) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: action }).click();
    const saved = await pending;
    return file(saved.suggestedFilename(), await readFile(await saved.path(), 'utf-8'));
  };
  const json = await save(/^Descriptor JSON$/), csv = await save(/^CSV ·/);
  expect(json.buffer.toString()).toContain('english-rotation');
  expect(json.buffer.toString()).not.toContain('Gladiator');
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await start(page);
  await input(page).setInputFiles([json, csv]);
  await expect(hat).toContainText('90° · 9000');
  await button(page, 'Play').click();
  await expect(hat).toContainText('Centre');
  await button(page, 'Event log').click();
  await expect(page.getByText('90.16° · 9016', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
});
