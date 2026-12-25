import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL: 'http://127.0.0.1:4175', trace: 'retain-on-failure' },
  webServer: { command: 'npm run preview -- --port 4175 --strictPort --host 127.0.0.1', port: 4175 },
  workers: 2,
  retries: 0,
});
