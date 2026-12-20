import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'
import { vi } from 'vitest'

// @testing-library/react checks `typeof afterEach === 'function'` at module load
// time to decide whether to auto-cleanup. Because vitest does not inject globals
// (globals: true is not set), RTL's auto-cleanup is skipped. Manually register it here.
afterEach(() => {
  cleanup()
})

// @testing-library/react registers an asyncWrapper that drains the microtask
// queue using setTimeout(fn, 0) + jest.advanceTimersByTime(0). The jest check
// always returns false in Vitest because Vitest's global APIs do not include
// a `jest` alias. When Vitest fake timers are active, the wrapped setTimeout
// is never advanced, causing userEvent actions to hang.
//
// Override with a wrapper that detects Vitest fake timers via the `.clock`
// property that @sinonjs/fake-timers (used by Vitest) adds to setTimeout.
configure({
  asyncWrapper: async (cb) => {
    const result = await cb()
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
      // Advance Vitest fake timers (if active) to fire the 0ms timeout above
      if ('clock' in setTimeout) {
        vi.advanceTimersByTime(0)
      }
    })
    return result
  },
})
