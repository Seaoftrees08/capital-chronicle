import { defineConfig } from '@playwright/test';

const port = process.env.PLAYWRIGHT_PORT ?? '4181';
const url = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  timeout: 30_000,
  use: { baseURL: url, channel: process.env.PLAYWRIGHT_CHANNEL, trace: 'retain-on-failure' },
  webServer: {
    command: 'node build/server/main.js',
    url: `${url}/api/health`,
    env: { PORT: port, BIND_HOST: '127.0.0.1', CC_TEST: '1', CC_STORE: 'file', CC_PUBLIC: 'false', CC_ACCEPT_MATCHES: 'true', CC_DATA_PATH: `var/playwright-${port}.json` },
    reuseExistingServer: false,
  },
});
