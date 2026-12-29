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

/** 在光标处另起一行插入 `![](url)`；选中的文字不替换。放不下时什么也不改。 */
export function insertImage(input: HTMLTextAreaElement, url: string): boolean {
  const at = input.selectionEnd
  const before = input.value.slice(0, at)
  const after = input.value.slice(at)
  const lead = before && !before.endsWith('\n') ? '\n' : ''
  const trail = after.startsWith('\n') ? '' : '\n'
  const text = `${lead}![](${url})${trail}`
  if ([...input.value, ...text].length > LIMIT) return false
  change(input, text, at, at, 'end')
  // 后面本来就有换行时也停到下一行，接着打字不会挤在图片那一行
  if (!trail) input.setSelectionRange(input.selectionEnd + 1, input.selectionEnd + 1)
  return true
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

/** 第一处指向 `url` 的图片语法；第 1 组是方括号里的内容 */
function syntax(url: string): RegExp {
  const address = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(String.raw`!\[((?:\\.|[^\[\]\\\n])*)\]\(${address}(?:[ \t][^)\n]*)?\)`)
}

/** 这张图现在的描述；语法已经不在时为 null */
export function getAlt(body: string, url: string): string | null {
  const found = syntax(url).exec(body)
  return found ? found[1]!.replace(/\\([!-/:-@[-`{-~])/g, '$1') : null
}

export function setAlt(body: string, url: string, alt: string): string {
  const found = syntax(url).exec(body)
  if (!found) return body
  const written = alt.replace(/[[\]\r\n]/g, '').replace(/\\/g, '\\\\')
  const from = found.index + 2
  return body.slice(0, from) + written + body.slice(from + found[1]!.length)
}

/** 只删这一段语法；它独占一行时连这一行一起删 */
export function removeImage(body: string, url: string): string {
  const found = syntax(url).exec(body)
  if (!found) return body
  let start = found.index
  let end = start + found[0].length
  const alone = (start === 0 || body[start - 1] === '\n') && (body[end] ?? '\n') === '\n'
  if (alone && body[end] === '\n') end++
  else if (alone && start > 0) start--
  return body.slice(0, start) + body.slice(end)
}
