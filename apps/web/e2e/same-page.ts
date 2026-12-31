/**
 * Whether two server-rendered documents of one page say the same. The head and the body are
 * rendered side by side, so the order in which they reach the data Next appends for React is not
 * fixed: the rows of that data are compared sorted, everything else as it is.
 */
import { expect } from '@playwright/test'

const FLIGHT = /<script>(self\.__next_f\.push\([\s\S]*?\))<\/script>/g

function split(html: string): { markup: string; rows: string[] } {
  let data = ''
  const markup = html.replace(FLIGHT, (_, call: string) => {
    const chunk = JSON.parse(call.slice(call.indexOf('(') + 1, -1)) as unknown[]
    // [0] opens the stream and carries nothing; [1, text] is a piece of it.
    data += typeof chunk[1] === 'string' ? chunk[1] : JSON.stringify(chunk)
    return ''
  })
  return { markup, rows: data.split('\n').sort() }
}

export function expectSamePage(actual: string, expected: string): void {
  const [a, b] = [split(actual), split(expected)]
  expect(a.markup).toBe(b.markup)
  expect(a.rows).toEqual(b.rows)
}
