import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const diff = `local diff = {
  ["axisDiffs"] = {
    ["a2001cdnil"] = { ["name"]="Pitch", ["changed"]={ [1]={ ["key"]="JOY_Y", ["filter"]={ ["invert"]=true } } } }
  },
  ["keyDiffs"] = {
    ["d1"] = { ["name"]="Fire", ["added"]={ [1]={ ["key"]="JOY_BTN1" } } },
    ["d2"] = { ["name"]="Gear", ["added"]={ [1]={ ["key"]="JOY_BTN2", ["reformers"]={ [1]="LAlt" } } } },
    ["d3"] = { ["name"]="Old action", ["removed"]={ [1]={ ["key"]="JOY_BTN3" } } },
    ["d4"] = { ["name"]="Manual", ["added"]={ [1]={ ["key"]="JOY_BTN201" } } },
  },
} return diff`;
const upload = (page: Page, text = diff) => field(page, 'DCS joystick profile').setInputFiles({
  name: 'Joystick {1234}.diff.lua', mimeType: 'text/plain', buffer: Buffer.from(text),
});
for (const width of [1440, 390]) test('preview DCS actions, keep existing notes and undo as one edit at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 910 });
  const click = (name: string) => button(page, name).click();
  const normal = field(page, 'Line 10 Normal action');
  await page.goto('/?demo&tab=bindings');
  await field(page, 'Sheet title').fill('Sortie');
  await normal.fill('Existing note');
  await click('Import DCS bindings');
  await upload(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('4 added or changed · 1 removed');
  await expect(dialog).toContainText('1 selected in all');
  await expect(dialog).toContainText('Existing note');
  await expect(dialog).toContainText('Game modifier');
  await expect(dialog).toContainText('No direct match');
  await expect(dialog).not.toContainText('1234');
  await expect(dialog).not.toContainText('Old action');
  await page.screenshot({ path: 'test-results/dcs-' + width + '.png' });
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await field(page, 'DCS actions').selectOption('removed');
  await expect(dialog).toContainText('Old action');
  await expect(button(page, 'Place Old action')).toHaveCount(0);
  await field(page, 'DCS actions').selectOption('bindings');
  await click('Place Fire');
  await expect(button(page, 'Use this label')).toBeDisabled();
  await page.getByLabel(/Replace the existing note/).check();
  await click('Use this label');
  await expect(dialog).toContainText('Replaces · Existing note');
  await click('Place LAlt + Gear');
  await expect(field(page, 'Sheet action')).toHaveValue('LAlt + Gear');
  await click('Use this label');
  await click('Place Manual');
  await page.getByRole('combobox', { name: 'Sheet control', exact: true }).selectOption('b11.1');
  await field(page, 'Sheet action').fill('Cockpit lights');
  await expect(dialog).toContainText('No direct match');
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await click('Use this label');
  await expect(dialog).toContainText('4 selected in all');
  await click('Apply to sheet');
  await expect(field(page, 'Controls to show')).toHaveValue('actions');
  await expect(normal).toHaveValue('Fire');
  await expect(field(page, 'Axis 2 action')).toHaveValue('Pitch');
  await expect(field(page, 'Line 9 Normal action')).toHaveValue('LAlt + Gear');
  await expect(field(page, 'Line 11 Shift 1 action')).toHaveValue('Cockpit lights');
  await click('Undo');
  await expect(normal).toHaveValue('Existing note');
  await expect(field(page, 'Axis 2 action')).toHaveCount(0);
  await expect(field(page, 'Sheet title')).toHaveValue('Sortie');
  await expect(page.locator('.sheet-table tbody tr')).toHaveCount(1);
  await click('Redo');
  await expect(normal).toHaveValue('Fire');
  await click('Save sheet');
  await click('Save locally');
  await expect(page.getByText(/Saved “Sortie”/)).toBeVisible();
});

test('changing DCS files clears stale selections, including on a malformed file', async ({ page }) => {
  await page.goto('/?demo=v20');
  await button(page, 'Bindings').click();
  await button(page, 'Import DCS bindings').click();
  await upload(page);
  await expect(page.getByRole('dialog')).toContainText('2 selected in all');
  await upload(page, diff + ' os.execute("x")');
  await expect(page.getByRole('alert')).toContainText('Unexpected content');
  await expect(button(page, 'Apply to sheet')).toHaveCount(0);
  await upload(page);
  await button(page, 'Clear all').click();
  await expect(button(page, 'Apply to sheet')).toBeDisabled();
  await button(page, 'Reset all choices').click();
  await button(page, 'Apply to sheet').click();
  await expect(field(page, 'Line 1 Normal action')).toHaveValue('Fire');
  await expect(field(page, 'Axis 2 action')).toHaveValue('Pitch');
});

test('large DCS files render one page at a time, search all pages and keep choices', async ({ page }) => {
  await page.goto('/?demo&tab=bindings');
  await button(page, 'Import DCS bindings').click();
  const entries = Array.from({ length: 4000 }, (_, i) =>
    '["d' + i + '"]={["name"]="Item ' + (i + 1) + '",["added"]={[1]={["key"]="JOY_BTN1"}}},').join('');
  await upload(page, 'return {["keyDiffs"]={' + entries + '}}');
  await expect(page.getByRole('dialog')).toContainText('4000 added or changed');
  await expect(page.locator('.dcs-row')).toHaveCount(18);
  await expect(button(page, 'Apply to sheet')).toBeDisabled();
  await button(page, 'Next').click();
  await expect(button(page, 'Place Item 19')).toBeVisible();
  await field(page, 'Find DCS action').fill('Item 4000');
  await button(page, 'Place Item 4000').click();
  await button(page, 'Use this label').click();
  await field(page, 'Find DCS action').fill('');
  await field(page, 'DCS actions').selectOption('selected');
  await expect(page.locator('.dcs-row')).toHaveCount(1);
  await button(page, 'Apply to sheet').click();
  await expect(field(page, 'Line 10 Normal action')).toHaveValue('Item 4000');
});
