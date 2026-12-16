import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: '.',
  outputDir: '/tmp/ca-audit-browser-results',
  use: {
    baseURL: 'http://127.0.0.1:4391',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : undefined
  },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'npm run dev -- --host 127.0.0.1 --port 4391 --strictPort',
    env: { BROWSER: 'none', VITE_APP_TENANT_IDS: '4' },
    url: 'http://127.0.0.1:4391'
  }
});
