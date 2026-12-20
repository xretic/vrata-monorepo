// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from '@playwright/test';
import { ORIGINS, PORTS } from './backend/settings.ts';

const ci = process.env['CI'] !== undefined;

export default defineConfig({
  testDir: 'tests',
  timeout: 30_000,
  forbidOnly: ci,
  // A test that passes only the second time hides a bug.
  retries: 0,
  workers: 4,
  fullyParallel: true,
  reporter: ci ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: ORIGINS.auth,
    // The certificate is made by backend/prepare.ts and no browser trusts it.
    ignoreHTTPSErrors: true,
    locale: 'en-US',
    trace: 'retain-on-failure',
    // CI installs Playwright's own Chromium; a laptop uses the Chrome it has.
    ...(ci ? {} : { channel: 'chrome' }),
  },
  webServer: {
    command: 'node backend/stack.ts',
    url: `http://127.0.0.1:${String(PORTS.ready)}/`,
    reuseExistingServer: !ci,
    timeout: 60_000,
  },
});
