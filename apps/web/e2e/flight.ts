/**
 * A page as the server answered it, whatever order its parts were finished in.
 *
 * Next sends the data for the browser in numbered rows (React's "Flight" format): `id:payload`.
 * Rows are written, and numbered, as they are ready, so two answers with the same content can
 * differ in both. The rows are therefore numbered anew in the order they are referred to from row
 * 0, and the references follow. Rows nothing refers to come after, ordered by what they say.
 */

/** One row: `tag` is the letters before a JSON value; `text` is set for a length-counted text. */
type Row = { tag: string; value?: unknown; text?: string }

/**
 * A whole JSON string that points at a row: "$1a", "$L1a", "$@1a", "$Q1a", "$1a:props:children".
 * Only a reference is written so: a text that starts with "$" is sent with a second "$".
 */
const REFERENCE = /^(\$[L@QWKFBih]?)([0-9a-f]+)(:.*)?$/s

function readRows(data: string): Map<string, Row[]> {
  const bytes = Buffer.from(data)
  const rows = new Map<string, Row[]>()
  let at = 0
  let loose = 0
  while (at < bytes.length) {
    const colon = bytes.indexOf(':', at)
    if (colon < 0) throw new Error(`not a row: ${bytes.toString('utf8', at, at + 80)}`)
    // A hint has no number and nothing can refer to it: each is a row of its own.
    const id = bytes.toString('utf8', at, colon) || `:${loose++}`
    let row: Row
    if (bytes[colon + 1] === 'T'.charCodeAt(0)) {
      const comma = bytes.indexOf(',', colon)
      const length = parseInt(bytes.toString('utf8', colon + 2, comma), 16)
      at = comma + 1 + length
      row = { tag: 'T', text: bytes.toString('utf8', comma + 1, at) }
    } else {
      const newline = bytes.indexOf('\n', colon)
      const end = newline < 0 ? bytes.length : newline
      const payload = bytes.toString('utf8', colon + 1, end)
      at = end + 1
      const tag = /^(?:[A-Z][A-Za-z]?)?/.exec(payload)![0]
      const json = payload.slice(tag.length)
      row = json ? { tag, value: JSON.parse(json) } : { tag }
    }
    rows.set(id, [...(rows.get(id) ?? []), row])
  }
  return rows
}

/** The value with every reference to one of `rows` replaced by what `name` makes of its id. */
function rename(value: unknown, rows: Map<string, Row[]>, name: (id: string) => string): unknown {
  if (typeof value === 'string') {
    const [, marker, id, path = ''] = REFERENCE.exec(value) ?? []
    return id !== undefined && rows.has(id) ? `${marker}${name(id)}${path}` : value
  }
  if (Array.isArray(value)) return value.map((item) => rename(item, rows, name))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, rename(item, rows, name)]),
    )
  }
  return value
}

const written = ({ tag, value, text }: Row) =>
  tag + (text ?? (value === undefined ? '' : JSON.stringify(value)))

function numbered(data: string): string[] {
  const rows = readRows(data)
  const numbers = new Map<string, number>()
  const order: string[] = []
  const lines: string[] = []
  const number = (id: string) => {
    if (!numbers.has(id)) {
      numbers.set(id, numbers.size)
      order.push(id)
    }
    return numbers.get(id)!.toString(16)
  }
  let done = 0
  /** Writes out the rows numbered so far, and those they refer to. */
  const follow = () => {
    for (; done < order.length; done += 1) {
      const id = order[done]!
      for (const row of rows.get(id)!) {
        const value = rename(row.value, rows, number)
        lines.push(`${done.toString(16)}:${written({ ...row, value })}`)
      }
    }
  }
  if (rows.has('0')) number('0')
  follow()
  // Ordered by what they say, with no number in it.
  const said = (id: string) =>
    rows
      .get(id)!
      .map((row) => written({ ...row, value: rename(row.value, rows, () => '') }))
      .join('\n')
  const rest = [...rows.keys()].map((id) => [said(id), id] as const)
  for (const [, id] of rest.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    number(id)
    follow()
  }
  return lines
}

export function asAnswered(html: string): string[] {
  let data = ''
  // A nonce is new with every answer, whoever asks.
  const markup = html
    .replace(/ nonce="[^"]*"/g, '')
    .replace(
      /<script>self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)<\/script>/g,
      (_, chunk: string) => {
        data += JSON.parse(chunk) as string
        return ''
      },
    )
  return [markup, ...numbered(data)]
}
