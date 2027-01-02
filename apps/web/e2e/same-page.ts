/**
 * Whether two server-rendered documents of one page say the same. The head and the body are
 * rendered side by side, so the order in which they reach the data Next appends for React is not
 * fixed, and with it neither the order of the rows of that data nor the numbers they get. The
 * markup is compared as it is; in the data, rows are renumbered in the order row 0 leads to them.
 * Data that cannot be read is an error, never skipped.
 */
import { expect } from '@playwright/test'

const FLIGHT = /<script>(self\.__next_f\.push\([\s\S]*?\))<\/script>/g
/** "$1f", "$L1f" and the like, or "$1f:props:children" for a part of a row. "$$…" is plain text. */
const REFERENCE = /^\$([L@QWKBhFi]?)([0-9a-f]+)((?::[^:]+)*)$/
type Row = { tag: string; value: unknown }

function split(html: string): { markup: string; data: Buffer; other: unknown[] } {
  let data = ''
  const other: unknown[] = []
  const markup = html.replace(FLIGHT, (_, call: string) => {
    const chunk = JSON.parse(call.slice(call.indexOf('(') + 1, -1)) as unknown[]
    // [1, text] is a piece of the stream; anything else is kept as it is.
    if (chunk[0] === 1 && typeof chunk[1] === 'string') data += chunk[1]
    else other.push(chunk)
    return ''
  })
  return { markup, data: Buffer.from(data), other }
}

function check(readable: boolean, what: string): asserts readable {
  if (!readable) throw new Error(`读不懂的页面数据：${what}`)
}

/**
 * Rows are "id:tag json\n", except text rows, "id:T<bytes in hex>,text", which end by length. A
 * stream takes several rows under one number, some with no json; they stay in their order.
 */
function parse(data: Buffer): { rows: Map<string, Row[]>; hints: Row[] } {
  const rows = new Map<string, Row[]>()
  const hints: Row[] = []
  let at = 0
  while (at < data.length) {
    const colon = data.indexOf(':', at)
    const id = data.toString('utf8', at, colon)
    check(colon !== -1 && /^[0-9a-f]*$/.test(id), '行没有编号')
    let row: Row
    if (data[colon + 1] === 'T'.charCodeAt(0)) {
      const comma = data.indexOf(',', colon)
      const length = data.toString('utf8', colon + 2, comma)
      check(comma !== -1 && /^[0-9a-f]+$/.test(length), '长文本行没有长度')
      at = comma + 1 + parseInt(length, 16)
      check(at <= data.length, '长文本行没写完')
      row = { tag: 'T', value: data.toString('utf8', comma + 1, at) }
    } else {
      const end = data.indexOf('\n', colon)
      check(end !== -1, '行没写完')
      const match = /^([rx]$|[A-Z]*)(.*)$/.exec(data.toString('utf8', colon + 1, end))
      check(match !== null && match[0] !== '', '空行或无法分解的行')
      row = { tag: match[1]!, value: match[2] ? JSON.parse(match[2]) : undefined }
      at = end + 1
    }
    // A resource hint has no number.
    if (id === '') hints.push(row)
    else rows.set(id, [...(rows.get(id) ?? []), row])
  }
  return { rows, hints }
}

/**
 * The rows `start` leads to, numbered by when they are first met. Rows already in `known` keep
 * their number and are not listed again. A path such as ":props:title" is compared as written.
 */
function walk(rows: Map<string, Row[]>, start: string, known = new Map<string, number>()) {
  const numbers = new Map(known)
  const queue: string[] = []

  function number(id: string): number {
    if (!numbers.has(id)) {
      numbers.set(id, numbers.size)
      queue.push(id)
    }
    return numbers.get(id)!
  }

  function renumber(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(renumber)
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renumber(item)]))
    }
    if (typeof value !== 'string') return value
    // "$#" is how a renumbered reference is written here; the data must not already hold one.
    check(!value.startsWith('$#'), value)
    const [, kind, id, path] = REFERENCE.exec(value) ?? []
    // A reference to a row that is not there stays as written.
    if (id === undefined || !rows.has(id)) return value
    return `$#${kind}${number(id)}${path}`
  }

  number(start)
  const list: Row[][] = []
  // The queue grows while it is read.
  for (let i = 0; i < queue.length; i++) {
    // The value of a text row is the text itself, whatever it looks like.
    list.push(
      rows
        .get(queue[i]!)!
        .map(({ tag, value }) => ({ tag, value: tag === 'T' ? value : renumber(value) })),
    )
  }
  return { list, numbers }
}

/** What the data says without its numbers: row 0, then every row that row 0 does not lead to. */
function content(data: Buffer): { root: Row[][]; rest: string[]; hints: string[] } {
  const { rows, hints } = parse(data)
  check(rows.has('0'), '没有第 0 行')
  const { list, numbers } = walk(rows, '0')
  const rest = [...rows.keys()]
    .filter((id) => !numbers.has(id))
    .map((id) => JSON.stringify(walk(rows, id, numbers).list))
  return { root: list, rest: rest.sort(), hints: hints.map((row) => JSON.stringify(row)).sort() }
}

export function expectSamePage(actual: string, expected: string): void {
  const [a, b] = [split(actual), split(expected)]
  expect(a.markup).toBe(b.markup)
  expect(a.other).toEqual(b.other)
  expect(content(a.data)).toEqual(content(b.data))
}
