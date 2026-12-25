import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'
import { vi } from 'vitest'

// Explicit cleanup in case RTL's auto-cleanup heuristic is ever skipped.
afterEach(() => {
  cleanup()
})

// RTL's asyncWrapper does not advance Vitest fake timers; override to drain
// the queue via the .clock property that @sinonjs/fake-timers adds to setTimeout.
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
