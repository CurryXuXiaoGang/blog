import { defineConfig, devices } from '@playwright/test'
import { E2E_SERVICE_KEY } from './e2e/support/constants'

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

  // Sequential execution so the shared auth stub (port 4101) is not contested.
  workers: 1,

  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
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
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        // Auth stub runs on 4101 during e2e; stub.ts fixture starts it, Next.js calls it
        AUTH_API_BASE_URL: 'http://127.0.0.1:4101/api',
        // Obviously-fake test key — imported from e2e/support/constants.ts
        AUTH_API_SERVICE_KEY: E2E_SERVICE_KEY,
        SITE_ORIGIN: `http://localhost:${WEB_PORT}`,
        TRUSTED_PROXY_HOPS: '1',
      },
    },
  ],
})
