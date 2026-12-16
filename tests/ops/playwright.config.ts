import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: '.',
  testMatch: ['home.spec.ts'],
  outputDir: '/tmp/ops-home-browser-results',
  use: {
    baseURL: 'http://127.0.0.1:4399',
    timezoneId: 'UTC',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : undefined
  },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'npm run dev -- --host 127.0.0.1 --port 4399 --strictPort',
    env: { BROWSER: 'none' },
    url: 'http://127.0.0.1:4399',
    timeout: 120000,
    reuseExistingServer: !process.env.CI
  }
});
