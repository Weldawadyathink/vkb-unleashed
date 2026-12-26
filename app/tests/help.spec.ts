import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const help = (page: Page) => page.getByRole('dialog', { name: 'Help' });
const current = (page: Page) => help(page).getByLabel('Jump to section');

for (const width of [1440, 768, 390]) test('help search, section links and keyboard navigation at ' + width, async ({ page }) => {
  const network: string[] = [];
  page.on('request', request => network.push(request.url()));
  await page.setViewportSize({ width, height: 865 });
  await page.goto('/');
  await button(page, 'Getting started').click();
  const guide = help(page);
  const search = guide.getByLabel('Search help');
  await expect(current(page)).toHaveValue('START');
  await page.evaluate(() => document.fonts.ready);
  await expect(guide).toHaveJSProperty('open', true);
  expect(await guide.evaluate(d => d.scrollWidth - d.clientWidth)).toBe(0);
  await page.screenshot({ path: 'test-results/help-' + width + '.png' });
  const reader = guide.getByRole('region', { name: 'Help article' });
  await reader.evaluate(area => { area.scrollTop = area.scrollHeight; });
  await expect(current(page)).not.toHaveValue('START');
  await current(page).selectOption('START');
  await expect(reader.locator('h3').first()).toBeInViewport();
  await button(page, 'device permissions').click();
  await expect(current(page)).toHaveValue('LINUX#linux-usb-access');
  await expect(guide.locator('h3[data-current]')).toBeInViewport();
  await expect(guide.getByText(/SUBSYSTEM=="hidraw"/)).toBeVisible();
  await button(page, 'Back in help').click();
  await expect(current(page)).toHaveValue('START');
  await search.fill('Guided calibration');
  await expect(guide.getByRole('region', { name: 'Help results' })).toBeVisible();
  await page.screenshot({ path: 'test-results/search-' + width + '.png' });
  await search.press('Enter');
  await expect(current(page)).toHaveValue('AXES#guided-calibration');
  await expect(guide.locator('h3[data-current]')).toBeInViewport();
  await button(page, 'Back in help').click();
  await expect(search).toHaveValue('Guided calibration');
  await search.fill('absent-query-7654321');
  await expect(guide.getByRole('status')).toHaveText('0 matching sections');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(guide).toBeVisible();
  if (width > 740) await guide.getByRole('navigation').getByRole('button', { name: 'App updates' }).click();
  else await guide.getByLabel('Help topic', { exact: true }).selectOption('UPDATES');
  await current(page).selectOption('UPDATES#install-the-verified-download');
  await expect(guide.locator('h3[data-current]')).toHaveText('Install the verified download');
  await expect(guide.locator('h3[data-current]')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(guide).toHaveCount(0);
  await expect(button(page, 'Getting started')).toBeFocused();
  expect(network.some(url => url.includes('absent-query') || url.startsWith('https://'))).toBe(false);
});

test('the workspace help shortcut opens the relevant tool and respects existing dialogs', async ({ page }) => {
  await page.goto('/?demo&tab=calibrate');
  await expect(page.getByRole('heading', { name: 'Calibration', exact: true })).toBeVisible();
  await page.keyboard.press('F1');
  await expect(current(page)).toHaveValue('AXES#guided-calibration');
  await page.keyboard.press('Escape');
  await button(page, 'Lighting').click();
  await button(page, 'Help').click();
  await expect(current(page)).toHaveValue('LIGHTING');
  await button(page, 'Close dialog').click();
  await button(page, 'Save profile').click();
  await page.getByLabel('Profile name').fill('Private draft');
  await page.keyboard.press('F1');
  await expect(help(page)).toHaveCount(0);
  await expect(page.getByLabel('Profile name')).toHaveValue('Private draft');
});

test('standalone editors open contextual help without losing a draft on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await page.goto('/');
  await button(page, 'New detent database').click();
  await page.getByLabel('Database name').fill('Flights');
  await button(page, 'Help').click();
  await expect(current(page)).toHaveValue('DETENTS#manage-a-tecs-database');
  await button(page, 'Close dialog').click();
  await expect(page.getByLabel('Database name')).toHaveValue('Flights');
  await page.goto('/?demo=v20');
  await button(page, 'Curves').click();
  await page.keyboard.press('F1');
  await expect(current(page)).toHaveValue('V20#edit-a-shared-curve');
  await expect(help(page).locator('h3[data-current]')).toBeInViewport();
  await page.screenshot({ path: 'test-results/help-v20.png' });
});

test('the handbook is lazy and all bundled topics fit a narrow dialog', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.goto('/');
  const loaded = () => page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('Handbook-')));
  expect(await loaded()).toBe(false);
  await button(page, 'Getting started').click();
  const guide = help(page);
  const topic = guide.getByLabel('Help topic', { exact: true });
  await expect(topic).toBeVisible();
  expect(await loaded()).toBe(true);
  const ids = await topic.locator('option').evaluateAll(options => options.map(o => (o as HTMLOptionElement).value));
  expect(ids.length).toBeGreaterThanOrEqual(22);
  for (const id of ids) {
    await topic.selectOption(id);
    await expect(current(page)).toHaveValue(id);
    for (const area of [guide, guide.getByRole('region', { name: 'Help article' })]) {
      expect(await area.evaluate(d => d.scrollWidth - d.clientWidth), id).toBe(0);
    }
  }
});

test('the desktop menu opens a single guide and does not replace another dialog', async ({ page }) => {
  await page.addInitScript(() => {
    const subscriptions = new Set<() => void>();
    (window as any).unleashed = {
      platform: 'darwin',
      onHelp(fn: () => void) { subscriptions.add(fn); return () => subscriptions.delete(fn); },
    };
    (window as any).openGuide = () => { for (const handler of subscriptions) handler(); };
  });
  const open = () => page.evaluate(() => (window as any).openGuide());
  await page.goto('/');
  await button(page, 'Choose a demo controller').click();
  await open();
  await expect(help(page)).toHaveCount(0);
  await button(page, 'Close dialog').click();
  await open();
  await expect(current(page)).toHaveValue('START');
  await open();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await button(page, 'Close dialog').click();
  await button(page, 'Try the demo').click();
  await button(page, 'Buttons').click();
  await open();
  await expect(current(page)).toHaveValue('BUTTONS');
  await button(page, 'Close dialog').click();
  await expect(button(page, 'Save profile')).toBeEnabled();
});
