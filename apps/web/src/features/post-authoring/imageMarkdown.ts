/** 正文里本站图片语法的插入与改动（design D9、D17）。改动都经输入框写回，走自动保存的同一条路。 */

/** 与接口和 Field 一样按字符数算，一个表情算一个 */
const LIMIT = 100_000

/** 像输入一样改掉一段：React 只从事件得知脚本做的改动 */
function change(
  input: HTMLTextAreaElement,
  text: string,
  start: number,
  end: number,
  mode: SelectionMode,
) {
  input.setRangeText(text, start, end, mode)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** 删掉这张图时，要跟着收掉什么 */
export type Added = {
  /** 插入让正文多了几个空行；图片占掉作者的一个空行时是 -1 */
  lines: number
  /** 插入时它后面的第一行文字；后面没有文字时为 undefined */
  next: string | undefined
}

/** 一段插进正文的图：插完的正文、下一张该插的位置，和删它时要用的 */
export type Inserted = { text: string; end: number; added: Added }

const BLANK = /^[ \t]*$/
const blanks = (text: string) => text.split('\n').filter((line) => BLANK.test(line)).length
/** 比较两行是不是同一行：图片的描述改了不算 */
const bare = (line: string | undefined) => line?.replace(/!\[[^\]]*\]/g, '![]')

/**
 * 在 `at`（默认是光标处，有选区时是它末尾）插入 `![](url)`，前后各留一个空行（已有的不再加），
 * 不替换任何文字。下一张从空行后面接着插；插在光标处时光标也停在那里，否则光标留在作者那里。
 * 放不下时什么也不改，返回 null。
 */
export function insertImage(
  input: HTMLTextAreaElement,
  url: string,
  at = input.selectionEnd,
): Inserted | null {
  const old = input.value
  const before = old.slice(0, at)
  const after = old.slice(at)
  const lead =
    !before || /(^|\n)[ \t]*\n$/.test(before) ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const trail = /^\n[ \t]*\n/.test(after) ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const image = `![](${url})`
  const text = `${lead}${image}${trail}`
  if ([...old, ...text].length > LIMIT) return null
  const { selectionStart, selectionEnd, selectionDirection } = input
  const atCaret = at === selectionEnd
  change(input, text, at, at, atCaret ? 'end' : 'preserve')
  // 越过图片后面的空行。按自己拼出来的正文算：在 React 提交过程中改输入框，值要等下一次画面才换过来
  const written = `${before}${text}${after}`
  const imageEnd = at + lead.length + image.length
  const end = imageEnd + /^\n[ \t]*\n/.exec(written.slice(imageEnd))![0].length
  if (atCaret) input.setSelectionRange(end, end)
  // 正好插在选区开头时浏览器会把它算进选区
  else if (at === selectionStart && selectionEnd > at) {
    input.setSelectionRange(at + text.length, selectionEnd + text.length, selectionDirection)
  }
  const next = after.split('\n').find((line) => !BLANK.test(line))
  return { text: written, end, added: { lines: blanks(written) - blanks(old), next } }
}

/** 找落点时两边各比这么多个字 */
const CONTEXT = 200

/**
 * 原来在 `then` 里的位置 `at`，正文改成 `now` 以后在哪里：前后的文字对得最多的地方，
 * 一样多时取离原处近的。前后都改过也认得出来。不落在图片语法中间。
 */
export function shifted(then: string, now: string, at: number): number {
  let best = 0
  let most = -1
  for (let to = 0; to <= now.length; to++) {
    let left = 0
    while (left < Math.min(at, to, CONTEXT) && then[at - 1 - left] === now[to - 1 - left]) left++
    let right = 0
    const rest = Math.min(then.length - at, now.length - to, CONTEXT)
    while (right < rest && then[at + right] === now[to + right]) right++
    const same = left + right
    if (same > most || (same === most && Math.abs(to - at) < Math.abs(best - at))) {
      best = to
      most = same
    }
  }
  for (const found of now.matchAll(/!\[[^\n]*?\]\([^)\n]*\)/g)) {
    const end = found.index + found[0].length
    if (found.index < best && best < end) return end
  }
  return best
}

/** 把输入框改成 `next`，只动不同的那一段，光标留在原处 */
export function replaceBody(input: HTMLTextAreaElement, next: string): void {
  const now = input.value
  if (now === next) return
  let start = 0
  while (start < now.length && now[start] === next[start]) start++
  let end = 0
  while (
    end < Math.min(now.length, next.length) - start &&
    now.at(-1 - end) === next.at(-1 - end)
  ) {
    end++
  }
  change(input, next.slice(start, next.length - end), start, now.length - end, 'preserve')
}

/** 这个位置前面有奇数个反斜杠：它被转义了 */
function escaped(text: string, at: number): boolean {
  let slashes = 0
  while (text[at - 1 - slashes] === '\\') slashes++
  return slashes % 2 === 1
}

/** `]` 在 `close` 处，往回找与它配对的 `[`；方括号里可以再有成对的方括号，不跨行 */
function opening(body: string, close: number): number | null {
  let depth = 0
  for (let at = close; at >= 0 && body[at] !== '\n'; at--) {
    if ((body[at] !== '[' && body[at] !== ']') || escaped(body, at)) continue
    depth += body[at] === ']' ? 1 : -1
    if (depth === 0) return at
  }
  return null
}

/** 从 `from` 起第一处指向 `url` 的图片语法：整段与方括号里内容的起止位置 */
function syntax(body: string, url: string, from = 0) {
  const address = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const target = new RegExp(String.raw`\]\(${address}(?:[ \t][^)\n]*)?\)`, 'g')
  target.lastIndex = from
  for (let found = target.exec(body); found; found = target.exec(body)) {
    const altEnd = found.index
    const open = escaped(body, altEnd) ? null : opening(body, altEnd)
    if (open !== null && body[open - 1] === '!') {
      return { start: open - 1, altStart: open + 1, altEnd, end: target.lastIndex }
    }
  }
  return null
}

/** 这张图现在的描述（第一处的）；语法已经不在时为 null */
export function getAlt(body: string, url: string): string | null {
  const found = syntax(body, url)
  if (!found) return null
  return body.slice(found.altStart, found.altEnd).replace(/\\([!-/:-@[-`{-~])/g, '$1')
}

/** 改这张图的每一处描述 */
export function setAlt(body: string, url: string, alt: string): string {
  // 会被当成记号的字符写成转义，读者那边读到的还是原样
  const written = alt.replace(/[[\]\r\n]/g, '').replace(/[\\`*_~<&]/g, '\\$&')
  let next = body
  for (let found = syntax(next, url); found;) {
    next = next.slice(0, found.altStart) + written + next.slice(found.altEnd)
    found = syntax(next, url, found.altStart + written.length + 1)
  }
  return next
}

/** 插进正文的一张图；`added` 会随别的图被删而改 */
type Placed = { url?: string; added?: Added }

/** 删掉独占一行的第 `at` 行图片，连同插入它时多出来的空行。不删任何有文字的行。 */
function collect(body: string, at: number, url: string, inserted: readonly Placed[]): string {
  const added = inserted.find((each) => each.url === url)!.added!
  const lines = body.split('\n')
  lines.splice(at, 1)
  let from = at
  while (from > 0 && BLANK.test(lines[from - 1]!)) from--
  let to = at
  while (to < lines.length && BLANK.test(lines[to]!)) to++
  const run = to - from
  const rest = Math.max(0, run - added.lines)
  let keep = rest
  // 后面的文字不是插入时就在那里的（后来写的，或是另一张图）：两段之间仍留一个空行
  if (from > 0 && to < lines.length && bare(lines[to]) !== bare(added.next)) {
    keep = Math.max(rest, Math.min(run, 1))
    // 这次没收掉的，记给后面那张图，删它时一起收
    const heir = inserted.find((each) => each.url && lines[to]!.includes(`](${each.url}`))
    if (heir?.added) heir.added.lines += keep - (run - added.lines)
  }
  if (keep < run) lines.splice(from + keep, run - keep)
  else lines.splice(to, 0, ...Array<string>(keep - run).fill(''))
  return lines.join('\n')
}

/**
 * 删掉这张图的每一处语法；独占一行时连这一行一起删。本页插入的那张（在 `inserted` 里），
 * 第一处独占一行的还收掉插入时多出来的空行。
 */
export function removeImage(body: string, url: string, inserted: readonly Placed[] = []): string {
  let next = body
  let added = inserted.find((each) => each.url === url)?.added
  for (let found = syntax(next, url); found; found = syntax(next, url)) {
    let { start, end } = found
    const alone = (start === 0 || next[start - 1] === '\n') && (next[end] ?? '\n') === '\n'
    if (alone && added) {
      next = collect(next, next.slice(0, start).split('\n').length - 1, url, inserted)
      added = undefined
      continue
    }
    if (alone && next[end] === '\n') end++
    else if (alone && start > 0) start--
    next = next.slice(0, start) + next.slice(end)
  }
  return next
}
