/**
 * Keeps tests away from the real curryxu sites: their pages are answered inside the browser.
 */
import type { BrowserContext } from '@playwright/test'

const EXTERNAL_SITES = ['https://curryxu.com/**', 'https://mysecretary.curryxu.com/**']

export async function stubExternalSites(context: BrowserContext): Promise<void> {
  for (const pattern of EXTERNAL_SITES) {
    await context.route(pattern, (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>占位页</p>' }),
    )
  }
}
