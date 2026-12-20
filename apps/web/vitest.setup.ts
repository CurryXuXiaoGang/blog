import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

// @testing-library/react checks `typeof afterEach === 'function'` at module load
// time to decide whether to auto-cleanup. Because vitest does not inject globals
// (globals: true is not set), RTL's auto-cleanup is skipped. Manually register it here.
afterEach(() => {
  cleanup()
})
