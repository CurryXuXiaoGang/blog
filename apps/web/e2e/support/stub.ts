/**
 * Playwright fixture that starts the auth stub server once per worker and
 * resets it before each test.
 *
 * Usage: import { test } from 'e2e/support/stub'
 */
import { test as base } from '@playwright/test'
import { startAuthStub } from '../../src/testing/auth-stub/server'
import type { AuthStub } from '../../src/testing/auth-stub/server'

// Worker-scoped fixture: one stub instance per worker, shared across tests in that worker
type WorkerFixtures = { authStub: AuthStub }

// Test-scoped fixture: resets stub before each test
type TestFixtures = { stub: AuthStub }

export const test = base.extend<TestFixtures, WorkerFixtures>({
  // Worker-scoped: start once per worker on port 4101
  authStub: [
    async ({}, use) => {
      const stub = await startAuthStub({ port: 4101 })
      await use(stub)
      await stub.close()
    },
    { scope: 'worker', auto: true },
  ],

  // Test-scoped: expose stub to tests and reset before each one
  stub: [
    async ({ authStub }, use) => {
      authStub.reset()
      await use(authStub)
    },
    { scope: 'test', auto: true },
  ],
})

export { expect } from '@playwright/test'
