import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    ...(process.env['CI'] ? {} : { channel: 'chrome' }),
    headless: true,
    launchOptions: { args: ['--no-sandbox'] },
  },
  webServer: {
    command: 'python3 -m http.server 4173',
    url: 'http://127.0.0.1:4173/prototypes/enrollment/index.html',
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
