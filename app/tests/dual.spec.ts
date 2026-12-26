import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { cfgEncrypt } from '../src/core/block';
import { curveNumberAt } from '../src/core/schema';
import { demoBlock } from '../src/core/mock';
import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const card = (page: Page, hand: 'Left' | 'Right') => page.getByRole('region', { name: hand + ' Gladiator' });
async function pairedFiles(page: Page, drafts = false) {
  const saved = page.waitForEvent('download');
  await button(page, drafts ? 'Save drafts (ZIP)' : 'Save originals (ZIP)').click();
  const file = await saved;
  expect(file.suggestedFilename()).toMatch(/dual-gladiators-.*\.zip$/);
  expect(file.suggestedFilename().includes('draft-')).toBe(drafts);
  const entries = unzipSync(new Uint8Array(await readFile(await file.path())));
  expect(Object.keys(entries)).toHaveLength(2);
  return entries;
}
async function switcher(page: Page) {
  if (await button(page, 'Open navigation').isVisible()) await button(page, 'Open navigation').click();
  await button(page, 'Switch controller').click();
}
async function home(page: Page) {
  await switcher(page);
  await button(page, 'Open another').click();
}

for (const width of [1440, 768, 390]) test('paired upright demos show separate live contacts and keep both drafts · ' + width, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: 960 });
  await page.goto('/?demo=dual');
  const left = card(page, 'Left'), right = card(page, 'Right');
  const trigger = (hand: typeof left) => hand.getByRole('button', { name: 'Main trigger' });
  const leftRead = left.locator('.dual-readings');
  const check = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(left).toContainText('Gladiator EVO L');
  await expect(right).toContainText('Gladiator EVO R');
  await expect(page.getByText('Upright', { exact: true })).toHaveCount(2);
  await expect(left.getByText('Normal')).toBeVisible();
  await check();
  await page.screenshot({ path: 'test-results/dual-' + width + '.png', fullPage: true });
  for (const hand of [left, right]) await hand.getByRole('button', { name: /Demo controls/ }).click();
  await left.getByRole('button', { name: 'Trigger 1', exact: true }).click();
  await expect(trigger(left)).toHaveClass(/lit/);
  await expect(trigger(right)).not.toHaveClass(/lit/);
  await expect(leftRead).toContainText('10 · Trigger 1');
  await right.getByRole('button', { name: 'A2', exact: true }).click();
  await expect(right.locator('.dual-readings')).toContainText('12 · A2');
  await expect(leftRead).toContainText('10 · Trigger 1');
  await left.getByRole('button', { name: 'Release all' }).click();
  await expect(trigger(left)).not.toHaveClass(/lit/);
  await expect(leftRead).toContainText('10 · Trigger 1');
  await button(page, 'Reset readings').click();
  await expect(leftRead).not.toContainText('Trigger 1');
  await check();
  await right.getByRole('button', { name: 'Release all' }).click();
  await right.getByRole('button', { name: 'A2', exact: true }).click();
  await right.locator('.dual-readings button').click();
  await expect(page.getByLabel('Line number')).toHaveValue('12');
  await expect(page.locator('.device-card b')).toContainText('EVO R');
  await switcher(page);
  await button(page, 'Dual Gladiators').click();
  await left.getByRole('button', { name: /Edit left axis 1 / }).click();
  const field = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await field.fill('5.5');
  await home(page);
  await button(page, 'Choose a demo controller').click();
  await page.getByRole('dialog').getByRole('button', { name: /Dual Gladiators/ }).click();
  await expect(left).toContainText('original profile');
  await expect(right).not.toContainText('original profile');
  await expect(page.getByRole('combobox', { name: /workspace/ })).toHaveCount(0);
  const archive = await pairedFiles(page);
  const b = demoBlock();
  expect(archive['demo-gladiator-right.cfg']).toEqual(cfgEncrypt(b));
  b[0x332] = 0x49;
  expect(archive['demo-gladiator-left.cfg']).toEqual(cfgEncrypt(b));
  const edited = await pairedFiles(page, true);
  expect(edited['demo-draft-gladiator-right.cfg']).toEqual(archive['demo-gladiator-right.cfg']);
  b[curveNumberAt(0) + 1] = 55;
  expect(edited['demo-draft-gladiator-left.cfg']).toEqual(cfgEncrypt(b));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await left.getByRole('button', { name: /Edit left axis 1 / }).click();
  await expect(field).toHaveValue('5.5');
  await home(page);
  await expect(page.locator('.workspace-list > div button')).toHaveCount(2);
  expect(errors).toEqual([]);
});

for (const mirrored of [true, false]) test(mirrored ? 'two USB grips with the same hand record are not paired by product name' :
  'dual USB view reads short taps, respects slot changes and keeps the other hand live after a disconnect', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/');
  await button(page, 'Connect controller').click();
  await expect(page.locator('.device-card b')).toContainText('EVO R');
  await home(page);
  if (!mirrored) await invoke(page, 'leftGrip');
  await invoke(page, 'other');
  await button(page, 'Connect controller').click();
  await expect(page.locator('.device-card b')).toContainText('EVO L');
  await switcher(page);
  if (mirrored) {
    await expect(button(page, 'Dual Gladiators')).toHaveCount(0);
    return;
  }
  const before = await invoke(page, 'features');
  await button(page, 'Dual Gladiators').click();
  const left = card(page, 'Left'), right = card(page, 'Right');
  await expect(left).toContainText('Normal');
  await expect(right).toContainText('Normal');
  const exported = await pairedFiles(page);
  expect(exported['gladiator-right.cfg']).toEqual(cfgEncrypt(demoBlock()));
  await invoke(page, 'tap', 10);
  await expect(right.locator('.dual-readings')).toContainText('Trigger 1');
  await expect(right.locator('.contact-check summary')).toContainText('1 of ');
  await expect(left.locator('.contact-check summary')).toContainText('0 of ');
  await expect(left.locator('.dual-readings')).not.toContainText('Trigger 1');
  await invoke(page, 'press', true);
  await expect(left.locator('.dual-contact.held')).toContainText('Trigger 1');
  await invoke(page, 'busSlot', false);
  await expect(right).toContainText('Slot 2 is active');
  await expect(right.locator('.contact-check')).toHaveCount(0);
  await expect(right.locator('.dual-readings')).not.toContainText('Trigger 1');
  await invoke(page, 'disconnect');
  await expect(right).toContainText('Disconnected');
  await expect(left.locator('.dual-contact.held')).toContainText('Trigger 1');
  await invoke(page, 'press', false);
  await expect(left.locator('.dual-contact.held')).toHaveCount(0);
  await expect(left.locator('.contact-check summary')).toContainText('1 of ');
  expect(await invoke(page, 'features')).toBe(before);
  expect(await invoke(page, 'busState')).toMatchObject({ writes: 0, open: true });
});

test('files are paired by grip even with misleading names, a disabled first module and multiple candidates', async ({ page }) => {
  await page.goto('/');
  const file = async (name: string, b: Uint8Array) => {
    await page.getByLabel('Choose profile file').setInputFiles({ buffer: Buffer.from(cfgEncrypt(b)),
      name: name + '.cfg', mimeType: 'application/octet-stream' });
    await expect(page.locator('.device-card b')).toContainText(name);
    await home(page);
  };
  const left = demoBlock().slice(0, 1024);
  left.copyWithin(0x340, 0x330, 0x340);
  left[0x332] = 0x40; left[0x342] = 0x49;
  await file('Right', left);
  await file('Left', demoBlock());
  const other = left.slice(); other[0x16] ^= 1;
  await file('Second', other);
  await button(page, 'Dual Gladiators').click();
  await expect(page.getByText('Offline files', { exact: false })).toBeVisible();
  await expect(card(page, 'Right')).toContainText('Left.cfg');
  await expect(page.getByLabel('Left workspace')).toHaveValue('1');
  await expect(button(page, 'Reset readings')).toHaveCount(0);
  await expect(page.locator('.dual-readings')).toHaveCount(0);
  expect((await pairedFiles(page))['gladiator-left.cfg']).toEqual(cfgEncrypt(left));
  await page.getByLabel('Left workspace').selectOption('3');
  expect((await pairedFiles(page))['gladiator-left.cfg']).toEqual(cfgEncrypt(other));
  await button(page, 'Workspaces').click();
  await button(page, 'Choose a demo controller').click();
  await page.getByRole('dialog').getByRole('button', { name: /Dual Gladiators/ }).click();
  const source = page.getByLabel('Controller source');
  await expect(source).toHaveValue('demo');
  await source.selectOption('file');
  await expect(card(page, 'Right')).toContainText('Left.cfg');
  await expect(page.locator('.dual-readings')).toHaveCount(0);
});

for (const width of [1440, 390]) test('open a backup ZIP directly as two offline sticks and keep the selected pair at ' + width, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: 940 });
  await page.goto('/?demo=dual');
  const pending = page.waitForEvent('download');
  await button(page, 'Save originals (ZIP)').click();
  const archive = await pending;
  const bytes = await readFile(await archive.path());
  const profiles = unzipSync(bytes);
  await button(page, 'Workspaces').click();
  await page.getByLabel('Choose profile file').setInputFiles({
    name: archive.suggestedFilename(), mimeType: 'application/zip', buffer: bytes,
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 ready');
  await expect(dialog).toContainText('Left · demo-gladiator-left');
  expect(await dialog.evaluate(d => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
  const open = button(page, 'Open in Dual Gladiators');
  await expect(open).toBeEnabled();
  await button(page, 'Deselect matching').click();
  await expect(open).toHaveCount(0);
  await button(page, 'Select matching').click();
  await open.click();
  await expect(page.getByLabel('Controller source')).toHaveValue('file');
  await expect(card(page, 'Left')).toContainText('demo-gladiator-left');
  await expect(card(page, 'Right')).toContainText('demo-gladiator-right');
  const saved = await pairedFiles(page);
  expect(saved['gladiator-left.cfg']).toEqual(profiles['demo-gladiator-left.cfg']);
  expect(saved['gladiator-right.cfg']).toEqual(profiles['demo-gladiator-right.cfg']);
  await button(page, 'Workspaces').click();
  await page.getByRole('button', { name: /Profile library/ }).click();
  await expect(dialog).toContainText('No profiles yet');
  await button(page, 'Close dialog').click();
  const item = (name: string, data: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) });
  await page.getByLabel('Choose profile file').setInputFiles([
    item('NotLeft.cfg', profiles['demo-gladiator-right.cfg']),
    item('NotRight.cfg', profiles['demo-gladiator-left.cfg']),
  ]);
  await open.click();
  await expect(page.getByLabel('Left workspace')).toHaveValue('5');
  await expect(page.getByLabel('Right workspace')).toHaveValue('6');
  await expect(card(page, 'Left')).toContainText('NotRight');
  await expect(card(page, 'Right')).toContainText('NotLeft');
  await page.getByLabel('Left workspace').selectOption('3');
  await button(page, 'Edit right stick').click();
  await switcher(page);
  await button(page, 'Dual Gladiators').click();
  await expect(page.getByLabel('Left workspace')).toHaveValue('3');
  await expect(page.getByLabel('Right workspace')).toHaveValue('6');
  await expect(page.locator('.dual-readings')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the paired shortcut requires exactly two valid opposite profiles and stays out of controller imports', async ({ page }) => {
  await page.goto('/');
  const right = demoBlock(), left = demoBlock();
  left[0x332] = 0x49;
  const item = (name: string, block: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(cfgEncrypt(block)) });
  const first = item('First.cfg', right), second = item('Second.cfg', right), third = item('Third.cfg', left);
  const open = button(page, 'Open in Dual Gladiators');
  await page.getByLabel('Choose profile file').setInputFiles([first, second]);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 ready');
  await expect(open).toHaveCount(0);
  await page.getByLabel('Choose VKB files').setInputFiles([first, second, third]);
  await expect(dialog).toContainText('3 ready');
  await expect(open).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: /Second/ }).uncheck();
  await expect(open).toBeEnabled();
  await button(page, 'Import selected copies').click();
  await expect(dialog).toContainText('Added 2');
  await button(page, 'Transfer library').click();
  await expect(open).toBeEnabled();
  await open.click();
  await expect(card(page, 'Right')).toContainText('First');
  await button(page, 'Edit left stick').click();
  await button(page, 'Profile library').click();
  await button(page, 'Transfer library').click();
  await expect(dialog).toContainText('2 of 2 selected');
  await expect(open).toHaveCount(0);
});

test('a contact check follows each layout, captures both edges and resets its baseline', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 950 });
  await page.goto('/?demo=dual');
  const left = card(page, 'Left'), right = card(page, 'Right');
  const summary = left.locator('.contact-check summary');
  const other = right.locator('.contact-check summary');
  await expect(summary).toContainText('0 of ');
  const count = Number((await other.innerText()).match(/of (\d+)/)![1]);
  await left.getByRole('button', { name: 'Grip and base' }).click();
  await button(page, 'Standard').click();
  await button(page, 'Use this layout').click();
  await expect(summary).toContainText('0 of ' + (count - 6));
  await expect(other).toContainText('0 of ' + count);
  await left.getByRole('button', { name: 'Demo controls' }).click();
  const trigger = left.getByRole('button', { name: 'Trigger 1', exact: true });
  await trigger.click();
  await summary.click();
  const checks = left.locator('.contact-check');
  const first = checks.locator('.contact-grid span').filter({ hasText: '10 · first stage' });
  await expect(first).toContainText('On only');
  await expect(checks).not.toContainText('Rapid-fire');
  await expect(checks).toContainText('34 · push');
  await trigger.click();
  await expect(summary).toContainText('1 of ');
  await expect(other).toContainText('0 of ');
  await expect(first).toHaveCount(0);
  await checks.getByRole('button', { name: 'Show all contacts' }).click();
  await expect(first).toContainText('Both ways');
  await checks.getByRole('button', { name: 'C1 · thumb button' }).click();
  await expect(left.locator('.dual-contacts h3')).toContainText('C1');
  await page.screenshot({ path: 'test-results/contact-check.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await trigger.click();
  await button(page, 'Reset readings').click();
  await expect(summary).toContainText('0 of ');
  if (!(await checks.locator('.contact-grid').first().isVisible())) await summary.click();
  await trigger.click();
  await expect(first).toContainText('Off only');
  await expect(summary).toContainText('0 of ');
});

test('reopen two edited drafts as offline profiles and stop a draft ZIP if a grip changes hands', async ({ page }) => {
  await page.goto('/?demo=dual');
  const act = (name: string) => button(page, name).click();
  const drafts = button(page, 'Save drafts (ZIP)');
  await expect(drafts).toHaveCount(0);
  for (const [hand, value] of [['Left', '3.8'], ['Right', '7.2']] as const) {
    await card(page, hand).getByRole('button', { name: /Edit .* axis 1 / }).click();
    await page.getByLabel('Anti-deadzone (%)', { exact: true }).fill(value);
    await switcher(page);
    await act('Dual Gladiators');
  }
  const pending = page.waitForEvent('download');
  await drafts.click();
  const zip = await pending;
  await act('Workspaces');
  await page.getByLabel('Choose profile file').setInputFiles({
    name: zip.suggestedFilename(), mimeType: 'application/zip', buffer: await readFile(await zip.path()),
  });
  await act('Open in Dual Gladiators');
  const saved = await pairedFiles(page);
  for (const [hand, value] of [['left', 38], ['right', 72]] as const) {
    const expected = demoBlock();
    if (hand === 'left') expected[0x332] ^= 1;
    expected[curveNumberAt(0) + 1] = value;
    expect(saved['gladiator-' + hand + '.cfg']).toEqual(cfgEncrypt(expected));
  }
  await expect(drafts).toHaveCount(0);
  await act('Edit right stick');
  await act('Profile library');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Choose profile file').setInputFiles({
    name: 'left.cfg', mimeType: 'application/octet-stream', buffer: Buffer.from(saved['gladiator-left.cfg']),
  });
  await dialog.getByLabel('Modules and grips').check();
  await act('Load into editor');
  await switcher(page);
  await act('Dual Gladiators');
  await drafts.click();
  await expect(page.getByRole('alert')).toContainText('Check the grip in the right draft');
  expect((await pairedFiles(page))['gladiator-right.cfg']).toEqual(saved['gladiator-right.cfg']);
});
