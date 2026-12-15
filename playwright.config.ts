import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4319'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  forbidOnly: !!process.env.CI,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    browserName: 'chromium',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    // Create the database only in the server process, never while loading this config in a worker.
    command: [
      'set -eu',
      'FOLD_DATA_DIR=$(mktemp -d "${TMPDIR:-/tmp}/fold-e2e.XXXXXXXX")',
      'export FOLD_DATA_DIR',
      'trap \'rm -rf -- "$FOLD_DATA_DIR"\' EXIT',
      "trap 'exit 0' TERM INT",
      'node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 4319',
    ].join('\n'),
    url: baseURL,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 60_000,
  },
})
