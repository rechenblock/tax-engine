import { defineConfig } from '@playwright/test';

/** The built page in Chrome, as GitHub Pages serves it. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: 'http://localhost:5181/tax-engine/', channel: 'chrome', locale: 'en-GB', colorScheme: 'light' },
  webServer: { command: 'npm run preview', url: 'http://localhost:5181/tax-engine/', reuseExistingServer: false },
});
