import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { readDiagram } from '../src/core/diagramIni';

const upload = (page: Page, content: string) => page.getByLabel('VKB diagram INI', { exact: true }).setInputFiles({
  name: 'Diagram private name.ini', mimeType: 'text/plain', buffer: Buffer.from(content),
});
const sample = '[DevID]\r\nDevID=Private\r\n[Diagram]\r\nLine10=Shoot\r\nLine11=Radio\r\n' +
  '[Diagram2]\r\nLine10=Landing lights\r\n[Axes]\r\nAxis2=風 · Pitch\r\n';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const select = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

for (const width of [1440, 390]) test('import diagram sections, undo, and export selected physical lines at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  await page.goto('/?demo&tab=bindings');
  const click = (name: string) => button(page, name).click();
  const normal = field(page, 'Line 10 Normal action');
  await normal.fill('Keep');
  await field(page, 'Sheet title').fill('Training');
  await click('VKB diagram INI');
  const dialog = page.getByRole('dialog');
  await upload(page, sample);
  await expect(dialog).toContainText('2 selected · 0 replacements');
  await expect(dialog).not.toContainText('Private');
  await expect(field(page, 'Import Line10')).not.toBeChecked();
  await field(page, 'Import Line10').check();
  await expect(dialog).toContainText('3 selected · 1 replacement');
  await select(page, 'Source diagram').selectOption('2');
  await expect(dialog).toContainText('1 selected · 0 replacements');
  await expect(dialog).toContainText('Landing lights');
  await select(page, 'Source diagram').selectOption('1');
  await field(page, 'Include shared axis labels').uncheck();
  await expect(dialog).toContainText('1 selected · 0 replacements');
  await field(page, 'Include shared axis labels').check();
  await page.screenshot({ path: 'test-results/ini-labels-' + width + '.png' });
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await click('Apply labels');
  await expect(normal).toHaveValue('Keep');
  await expect(field(page, 'Line 11 Normal action')).toHaveValue('Radio');
  await expect(field(page, 'Axis 2 action')).toHaveValue('風 · Pitch');
  await click('Undo');
  await expect(page.locator('.sheet-table tbody tr')).toHaveCount(1);
  await expect(normal).toHaveValue('Keep');
  await click('Redo');
  await click('VKB diagram INI');
  await click('Export INI');
  await expect(dialog).toContainText('3 labels');
  const download = page.waitForEvent('download');
  await click('Save diagram INI');
  const file = await download;
  expect(file.suggestedFilename()).toBe('VKB-Diagram-Normal.ini');
  const text = await readFile(await file.path());
  expect(text.toString('utf16le')).not.toMatch(/Training|Private/);
  const labels = readDiagram(text);
  expect(labels.diagrams.get(1)).toEqual(new Map([[10, 'Keep'], [11, 'Radio']]));
  expect(labels.axes.get(2)).toBe('風 · Pitch');
});

test('reject stale files and translate shifted lines on V20 without changing axis numbers', async ({ page }) => {
  const click = (name: string) => button(page, name).click();
  await page.goto('/?demo=v20');
  await click('Bindings');
  await click('VKB diagram INI');
  await upload(page, sample);
  await expect(button(page, 'Apply labels')).toBeEnabled();
  await upload(page, '[Diagram]\nLine5=x\nLine5=y');
  await expect(page.getByRole('alert')).toContainText('more than once');
  await expect(button(page, 'Apply labels')).toHaveCount(0);
  await upload(page, '[Diagram]\nLine5=Boost\n[Axes]\nAxis2=Pitch');
  await select(page, 'Line numbering').selectOption('shifted');
  await select(page, 'Sheet layer').selectOption('1');
  await expect(page.locator('.diagram-labels')).toContainText('Line 4');
  await click('Apply labels');
  await expect(field(page, 'Line 4 Shift 1 action')).toHaveValue('Boost');
  await expect(field(page, 'Line 4 Normal action')).toHaveValue('');
  await expect(field(page, 'Axis 2 action')).toHaveValue('Pitch');
});
