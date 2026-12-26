import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function setup(page: Page, width = 1440, debian = false) {
  await page.setViewportSize({ width, height: width === 760 ? 580 : 960 });
  await page.addInitScript(deb => {
    const app: DesktopUpdateState = {
      version: '0.3.0', target: deb ? { os: 'linux', cpu: 'arm64', native: false, suffix: 'linux-arm64.deb' } : { os: 'macos', cpu: 'arm64', native: true },
      automatic: false, previews: true, checking: false, checked: 0, available: false, error: '', failure: '',
    };
    let change: (s: DesktopUpdateState) => void, menu: () => void;
    const copy = () => structuredClone(app);
    function send(patch: Partial<DesktopUpdateState>) {
      Object.assign(app, patch);
      change(copy());
      return copy();
    }
    const updates: DesktopUpdates = {
      get: async () => copy(),
      check: async () => send({
        checked: Date.now(), available: app.previews,
        latest: app.previews ? { version: '0.4.0', preview: true, name: deb ? 'VKB-Unleashed-0.4.0-linux-arm64.deb' : 'VKB-Unleashed-0.4.0-macos-arm64.zip',
          size: 120546268, digest: 'sha256:' + 'ca7b'.repeat(16) } : undefined,
      }),
      preferences: async (automatic, previews) => send({ automatic, previews, available: false, latest: undefined, checked: 0 }),
      download: async () => send({ progress: 25 }), cancel: async () => send({ progress: undefined }),
      notes: async () => { document.body.dataset.notes = 'opened'; return copy(); },
      reveal: async () => { document.body.dataset.reveal = 'shown'; return copy(); },
      subscribe(fn, show) { change = fn; menu = show; return () => {}; },
    };
    Object.assign(window, { unleashed: { platform: deb ? 'linux' : 'darwin', updates }, showUpdates: () => menu(),
      saveDownload: () => send({ progress: undefined, downloaded: app.latest?.name }) });
  }, debian);
  await page.goto('/');
  await expect(button(page, 'App updates')).toBeVisible();
}

test('web users get the desktop downloads page and never see desktop-only preferences', async ({ page }) => {
  await page.goto('/');
  await expect(button(page, 'Get desktop app')).toBeVisible();
  await expect(button(page, 'App updates')).toHaveCount(0);
});

for (const width of [1440, 760]) test('desktop update UI controls download, verification and reveal at ' + width, async ({ page }) => {
  await setup(page, width);
  await button(page, 'App updates').click();
  await expect(page.getByText(/Apple Silicon · Running x64 in translation/)).toBeVisible();
  const auto = page.getByLabel('Check automatically once a day');
  await expect(auto).not.toBeChecked();
  await auto.check();
  await button(page, 'Check for updates').click();
  await expect(page.getByText(/VKB-Unleashed-0.4.0-macos-arm64.zip/)).toBeVisible();
  await expect(page.getByText(/Installation is manual/)).toBeVisible();
  await button(page, 'Close dialog').click();
  await button(page, 'Update available').click();
  await expect(auto).toBeChecked();
  await button(page, 'Release notes').click();
  await expect(page.locator('body')).toHaveAttribute('data-notes', 'opened');
  await button(page, 'Download and verify').click();
  await expect(page.getByText('Downloading · 25%')).toBeVisible();
  await expect(button(page, 'Close dialog')).toBeDisabled();
  await expect(auto).toBeDisabled();
  await page.keyboard.press('Escape');
  await button(page, 'Cancel download').click();
  await expect(button(page, 'Close dialog')).toBeEnabled();
  await button(page, 'Download and verify').click();
  await page.evaluate(() => (window as any).saveDownload());
  await expect(page.getByText(/Size and SHA-256 verified/)).toBeVisible();
  await page.getByText('GitHub archive checksum').click();
  const dialog = page.getByRole('dialog');
  expect(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
  if (process.env.VKB_SCREENSHOTS) await page.screenshot({ path: 'test-results/updates-' + width + '.png' });
  await button(page, 'Show in folder').click();
  await expect(page.locator('body')).toHaveAttribute('data-reveal', 'shown');
  await page.getByLabel('Include preview releases').uncheck();
  await button(page, 'Check for updates').click();
  await expect(page.getByText(/No stable releases found/)).toBeVisible();
  await button(page, 'Close dialog').click();
  await expect(button(page, 'App updates')).toBeVisible();
});

test('a Debian installation offers a package with explicit installation instructions', async ({ page }) => {
  await setup(page, 760, true);
  await button(page, 'App updates').click();
  await expect(page.getByText('Debian / Ubuntu · ARM64')).toBeVisible();
  await button(page, 'Check for updates').click();
  await expect(page.getByText(/linux-arm64.deb/)).toBeVisible();
  await expect(page.getByText(/Installation is manual/)).toBeVisible();
  await button(page, 'Download and verify').click();
  await page.evaluate(() => (window as any).saveDownload());
  await expect(page.getByRole('dialog')).toContainText('Open the .deb file with your package manager');
  await expect(page.getByRole('dialog')).not.toContainText('Extract');
  await page.getByText('GitHub package checksum').click();
  await expect(page.getByText('sha256:', { exact: false })).toBeVisible();
});

test('desktop Help menu respects other open dialogs and works inside an editor', async ({ page }) => {
  await setup(page);
  await button(page, 'Choose a demo controller').click();
  await page.evaluate(() => (window as any).showUpdates());
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(button(page, 'Check for updates')).toHaveCount(0);
  await button(page, 'Close dialog').click();
  await button(page, 'Try the demo').click();
  await expect(button(page, 'Axes')).toBeVisible();
  await page.evaluate(() => (window as any).showUpdates());
  await button(page, 'Check for updates').click();
  await button(page, 'Close dialog').click();
  await expect(button(page, 'Axes')).toBeVisible();
});
