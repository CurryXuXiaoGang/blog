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

/**
 * 在 `at`（默认是光标处，有选区时是它末尾）另起一行插入 `![](url)`，不替换任何文字。
 * 不是插在光标处时，光标留在作者那里。放不下时什么也不改。
 */
export function insertImage(
  input: HTMLTextAreaElement,
  url: string,
  at = input.selectionEnd,
): boolean {
  const before = input.value.slice(0, at)
  const after = input.value.slice(at)
  const lead = before && !before.endsWith('\n') ? '\n' : ''
  const trail = after.startsWith('\n') ? '' : '\n'
  const text = `${lead}![](${url})${trail}`
  if ([...input.value, ...text].length > LIMIT) return false
  const { selectionStart, selectionEnd, selectionDirection } = input
  const atCaret = at === selectionEnd
  change(input, text, at, at, atCaret ? 'end' : 'preserve')
  // 正好插在选区开头时浏览器会把它算进选区
  if (!atCaret && at === selectionStart && selectionEnd > at) {
    input.setSelectionRange(at + text.length, selectionEnd + text.length, selectionDirection)
  }
  // 后面本来就有换行时也停到下一行，接着打字不会挤在图片那一行
  if (atCaret && !trail) input.setSelectionRange(input.selectionEnd + 1, input.selectionEnd + 1)
  return true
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

/** 删掉这张图的每一处语法；独占一行时连这一行一起删 */
export function removeImage(body: string, url: string): string {
  let next = body
  for (let found = syntax(next, url); found; found = syntax(next, url)) {
    let { start, end } = found
    const alone = (start === 0 || next[start - 1] === '\n') && (next[end] ?? '\n') === '\n'
    if (alone && next[end] === '\n') end++
    else if (alone && start > 0) start--
    next = next.slice(0, start) + next.slice(end)
  }
  return next
}
