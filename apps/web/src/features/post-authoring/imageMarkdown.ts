/** 正文里本站图片语法的插入与改动（design D9、D17）。改动都经输入框写回，走自动保存的同一条路。 */
import remarkParse from 'remark-parse'
import { unified } from 'unified'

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
  /** 插入时它前面、后面最近的那行文字（没有时为 undefined），和两者之间原有几个空行 */
  prev: string | undefined
  next: string | undefined
  gap: number
}

/** 一段插进正文的图：插完的正文、下一张该插的位置，和删它时要用的 */
export type Inserted = { text: string; end: number; added: Added }

const BLANK = /^[ \t]*$/
const blanks = (text: string) => text.split('\n').filter((line) => BLANK.test(line)).length
/** 比较两行是不是同一行：图片的描述改了不算 */
const bare = (line: string | undefined) => line?.replace(/!\[[^\]]*\]/g, '![]')

/** 语法树节点里用得到的部分 */
type Block = {
  type: string
  position?: { start: { offset?: number }; end: { offset?: number } }
  children?: Block[]
}

/** `at` 是否落在这一块或它里面某个代码块的中间 */
function inCode(node: Block, at: number): boolean {
  const { start, end } = node.position!
  if (node.type === 'code') return at > start.offset! && at < end.offset!
  return node.children?.some((child) => inCode(child, at)) ?? false
}

/** 代码块用 ``` 或 ~~~ 开了头、还没收尾：它一直延续到正文末尾 */
function unclosed(source: string): boolean {
  const fence = /^(`{3,}|~{3,})/.exec(source)?.[1]
  if (!fence) return false
  const lines = source.trimEnd().split('\n')
  const last = lines.at(-1)!.trim()
  return lines.length < 2 || !(last.startsWith(fence) && last === fence[0]!.repeat(last.length))
}

/**
 * 光标在列表或代码块里时，插在整个列表或代码块后面：插在中间会把列表拆成两段、把图写进代码。
 * 没写完的代码块后面没有地方，插在它前面。别处原样返回 `at`。
 */
function outsideBlocks(body: string, at: number): number {
  for (const block of unified().use(remarkParse).parse(body).children) {
    const { start, end } = block.position!
    const from = body.lastIndexOf('\n', start.offset! - 1) + 1
    if (at <= from) break
    if (block.type === 'code' && unclosed(body.slice(start.offset, end.offset))) return from
    if (at < end.offset! && (block.type === 'list' || inCode(block, at))) return end.offset!
  }
  return at
}

/**
 * 在 `at`（默认是光标处，有选区时是它末尾）插入 `![](url)`，前后各留一个空行（已有的不再加），
 * 不替换任何文字。下一张从空行后面接着插；插在光标处时光标也停在那里，否则光标留在作者那里。
 * `at` 在列表或代码块里时，实际插在它外面（见 `outsideBlocks`）。放不下时什么也不改，返回 null。
 */
export function insertImage(
  input: HTMLTextAreaElement,
  url: string,
  at = input.selectionEnd,
): Inserted | null {
  const old = input.value
  const { selectionStart, selectionEnd, selectionDirection } = input
  const atCaret = at === selectionEnd
  at = outsideBlocks(old, at)
  const before = old.slice(0, at)
  const after = old.slice(at)
  const lead =
    !before || /(^|\n)[ \t]*\n$/.test(before) ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const trail = /^\n[ \t]*\n/.test(after) ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const image = `![](${url})`
  const text = `${lead}${image}${trail}`
  if ([...old, ...text].length > LIMIT) return null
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
  return {
    text: written,
    end,
    added: { lines: blanks(written) - blanks(old), ...around(before, after) },
  }
}

/** 插入处前后的文字与原有空行。光标那一行被分成 `before` 的末段和 `after` 的首段 */
function around(before: string, after: string) {
  const above = before.split('\n')
  const below = after.split('\n')
  let trailing = 0
  while (trailing < above.length && BLANK.test(above[above.length - 1 - trailing]!)) trailing++
  let leading = 0
  while (leading < below.length && BLANK.test(below[leading]!)) leading++
  return {
    prev: above[above.length - 1 - trailing],
    next: below[leading],
    // 两边都数到了光标那一行，减掉一次
    gap: Math.max(0, trailing + leading - 1),
  }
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

/** 本页插进正文的一张图 */
type Placed = { url?: string; added?: Added }
/** 删掉一张以后，紧跟着它插的那张图的记录要换成这一份 */
type Inherit = (url: string, added: Added) => void

/** 独占一行的 `url` 图片在第几行 */
function standalone(body: string, url: string): number[] {
  const found: number[] = []
  for (let each = syntax(body, url); each; each = syntax(body, url, each.end)) {
    const { start, end } = each
    const alone = (start === 0 || body[start - 1] === '\n') && (body[end] ?? '\n') === '\n'
    if (alone) found.push(body.slice(0, start).split('\n').length - 1)
  }
  return found
}

/** 第 `at` 行上下最近的文字，和中间那一段空行的起止（不含第 `at` 行本身） */
function neighbours(lines: string[], at: number) {
  const rest = lines.toSpliced(at, 1)
  let from = at
  while (from > 0 && BLANK.test(rest[from - 1]!)) from--
  let to = at
  while (to < rest.length && BLANK.test(rest[to]!)) to++
  return { rest, from, to, prev: rest[from - 1], next: rest[to] }
}

const unchanged = (now: ReturnType<typeof neighbours>, added: Added) =>
  bare(now.prev) === bare(added.prev) && bare(now.next) === bare(added.next)

/**
 * 删掉插进来的那一行图片，连同插入时多出来的空行；不删任何有文字的行，也不删作者的空行。
 * 同一张图抄成几行时，前后文字和插入时一样的那行算插进来的，认不出时算第一行。
 */
function collect(
  body: string,
  url: string,
  inserted: readonly Placed[],
  inherit?: Inherit,
): string {
  const added = inserted.find((each) => each.url === url)?.added
  const found = added ? standalone(body, url) : []
  if (!added || found.length === 0) return body
  const lines = body.split('\n')
  const at = found.find((each) => unchanged(neighbours(lines, each), added)) ?? found[0]!
  const now = neighbours(lines, at)
  const { rest, from, to, prev, next } = now
  const run = to - from
  const ours = Math.max(0, run - added.lines)
  const between = prev !== undefined && next !== undefined
  // 前后都没动过：回到原来的空行数。动过了：两段文字之间至少留一个
  const keep = unchanged(now, added)
    ? Math.max(added.gap, ours)
    : Math.max(ours, between ? Math.max(added.gap, 1) : 0)
  // 后面紧跟着的是接在它后面插的图：这次没收掉的和原来的前文记给那一张
  const heir = inserted.find((each) => each.url && next?.includes(`](${each.url}`))
  if (heir?.added && bare(heir.added.prev) === bare(lines[at]) && bare(prev) === bare(added.prev)) {
    const extra = heir.added.lines + keep - (run - added.lines)
    inherit?.(heir.url!, { ...heir.added, lines: extra, prev: added.prev, gap: added.gap })
  }
  if (keep < run) rest.splice(from + keep, run - keep)
  else rest.splice(to, 0, ...Array<string>(keep - run).fill(''))
  return rest.join('\n')
}

/**
 * 删掉这张图的每一处语法；独占一行时连这一行一起删。本页插入的那张（在 `inserted` 里），
 * 还收掉插入时多出来的空行。
 */
export function removeImage(
  body: string,
  url: string,
  inserted: readonly Placed[] = [],
  inherit?: Inherit,
): string {
  let next = collect(body, url, inserted, inherit)
  for (let found = syntax(next, url); found; found = syntax(next, url)) {
    let { start, end } = found
    const alone = (start === 0 || next[start - 1] === '\n') && (next[end] ?? '\n') === '\n'
    if (alone && next[end] === '\n') end++
    else if (alone && start > 0) start--
    next = next.slice(0, start) + next.slice(end)
  }
  return next
}
