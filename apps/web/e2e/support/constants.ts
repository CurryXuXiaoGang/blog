/**
 * Shared e2e constants.
 *
 * This file is the single source of truth for the Playwright e2e service key.
 * playwright.config.ts imports it here for webServer.env.AUTH_API_SERVICE_KEY,
 * and all specs import it here — so a key rotation only needs one edit.
 */

/** Obviously-fake test key — only used in e2e; never deployed to production. */
export const E2E_SERVICE_KEY = 'e2e-test-service-key-for-playwright-only-aaaa'
