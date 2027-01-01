/**
 * Whether two server-rendered documents of one page say the same. The head and the body are
 * rendered side by side, so the order in which they reach the data Next appends for React is not
 * fixed, and with it neither the order of the rows of that data nor the numbers they get. The
 * markup is compared as it is; the data is compared from row 0, each reference replaced by what it
 * points to.
 */
import { expect } from '@playwright/test'

const FLIGHT = /<script>(self\.__next_f\.push\([\s\S]*?\))<\/script>/g
/** "$1f", "$L1f" and the like, or "$1f:props:children" for a part of a row. "$$…" is plain text. */
const REFERENCE = /^\$([L@QWKBhFi]?)([0-9a-f]+)((?::[^:]+)*)$/
/** Where a part such as "props" sits in an element written as ["$", type, key, props]. */
const ELEMENT: Record<string, number> = { type: 1, key: 2, props: 3 }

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
    let row: Row
    if (data[colon + 1] === 'T'.charCodeAt(0)) {
      const comma = data.indexOf(',', colon)
      const end = comma + 1 + parseInt(data.toString('utf8', colon + 2, comma), 16)
      row = { tag: 'T', value: data.toString('utf8', comma + 1, end) }
      at = end
    } else {
      const end = data.indexOf('\n', colon)
      const [, tag, json] = /^([rx]$|[A-Z]*)(.*)$/.exec(data.toString('utf8', colon + 1, end))!
      row = { tag: tag!, value: json ? JSON.parse(json) : undefined }
      at = end + 1
    }
    // A resource hint has no number.
    if (id === '') hints.push(row)
    else rows.set(id, [...(rows.get(id) ?? []), row])
  }
  return { rows, hints }
}

/** What the data says without its numbers: row 0, then every row that row 0 does not lead to. */
function content(data: Buffer): { root: unknown; rest: string[] } {
  const { rows, hints } = parse(data)
  const reached = new Set<string>()
  const done = new Map<string, unknown>()
  const open = new Set<string>()

  function expand(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(expand)
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expand(item)]))
    }
    if (typeof value !== 'string') return value
    const [, kind, id, path] = REFERENCE.exec(value) ?? []
    // A reference to a row that is not there stays as written.
    if (id === undefined || !rows.has(id)) return value
    return { reference: kind, to: follow(id, path!) }
  }

  /** The part of a row's value at `path`, going through any reference met on the way. */
  function part(value: unknown, path: string): unknown {
    let target = value
    for (const name of path.split(':').slice(1)) {
      const [, , id, rest] = (typeof target === 'string' && REFERENCE.exec(target)) || []
      if (id !== undefined && rows.has(id)) target = part(rows.get(id)![0]!.value, rest!)
      const element = Array.isArray(target) && target[0] === '$'
      target = (target as Record<string, unknown>)[element ? (ELEMENT[name] ?? name) : name]
    }
    return target
  }

  function follow(id: string, path: string): unknown {
    const key = id + path
    if (open.has(key)) return 'itself'
    if (!done.has(key)) {
      open.add(key)
      reached.add(id)
      done.set(
        key,
        rows.get(id)!.map(({ tag, value }) => ({ tag, value: expand(part(value, path)) })),
      )
      open.delete(key)
    }
    return done.get(key)
  }

  const root = follow('0', '')
  const unreached = [...rows.keys()].filter((id) => !reached.has(id))
  const rest = [
    ...unreached.map((id) => follow(id, '')),
    ...hints.map(({ tag, value }) => ({ tag, value: expand(value) })),
  ]
  return { root, rest: rest.map((row) => JSON.stringify(row)).sort() }
}

export function expectSamePage(actual: string, expected: string): void {
  const [a, b] = [split(actual), split(expected)]
  expect(a.markup).toBe(b.markup)
  expect(a.other).toEqual(b.other)
  expect(content(a.data)).toEqual(content(b.data))
}
