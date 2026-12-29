import { defineConfig, devices } from '@playwright/test'

// Default env values point at the dev ports so a developer can run individual
// Playwright tests against a locally running stack without going through make e2e.
// scripts/e2e.sh overrides these when running the full compose-backed suite.
// Tests read process.env directly; Playwright 1.66 does not expose a top-level
// 'env' config option, so defaults are set here by writing to process.env.
process.env['API_BASE_URL'] ??= 'http://localhost:8000/api/v1'
// E2E_COMPOSE_* vars have no meaningful local default; tests enforce their presence
// via requireEnv, which throws if they are absent.

const WEB_PORT = 3100

export default defineConfig({
  testDir: './e2e',
  outputDir: 'test-results',
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }]],

  workers: 1,

  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // The interface follows the browser's language; the specs read the Chinese one.
    locale: 'zh-CN',
  },

  // projects is an array so downstream changes can append more (D15).
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  // webServer is an array so downstream changes can add additional servers (D15).
  // make e2e builds the app before invoking Playwright, so next start is correct.
  webServer: [
    {
      command: `pnpm exec next start --port ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      // Why: reuseExistingServer: true silently tests a stale server on
      // 3100 locally; always start fresh so test results are deterministic.
      reuseExistingServer: false,
      // The browser cannot reach host.docker.internal, the address the api and the fake login
      // service are given.
      env: { AUTH_SERVICE_URL: 'http://localhost:5175' },
      stdout: 'pipe',
      stderr: 'pipe',
    },
    // The fake login service; the api container reaches it through
    // host.docker.internal (scripts/e2e.sh).
    {
      command: 'node e2e/fake-auth/server.mjs',
      url: 'http://127.0.0.1:5175/api/auth/jwks.json',
      reuseExistingServer: false,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
})
