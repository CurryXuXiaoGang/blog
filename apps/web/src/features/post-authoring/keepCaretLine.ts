/** 作者在正文框里时，让他眼里的东西留在原处（design D34）。 */

/** 页面太短、滚不过去时先垫高，作者离开正文框后收回 */
export function scrollPage(by: number) {
  const page = document.documentElement
  const height = window.scrollY + page.clientHeight + by
  if (by > 0 && height > page.scrollHeight) page.style.minHeight = `${Math.ceil(height)}px`
  window.scrollBy({ top: by, behavior: 'instant' })
}

export const hasRoom = () => document.documentElement.style.minHeight !== ''

export function releaseRoom() {
  document.documentElement.style.minHeight = ''
}

/** 影响折行和行高的样式，量光标时照抄 */
const COPIED = [
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'overflowWrap',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'tabSize',
  'textIndent',
  'textTransform',
  'whiteSpace',
  'wordBreak',
  'wordSpacing',
] as const

/** 光标那一行离窗口顶部多远。输入框不告诉光标在哪，用一个样式相同的块照排一遍来量 */
function caretTop(input: HTMLTextAreaElement): number {
  const style = getComputedStyle(input)
  const copy = document.createElement('div')
  for (const name of COPIED) copy.style[name] = style[name]
  Object.assign(copy.style, {
    position: 'absolute',
    top: '0',
    left: '0',
    visibility: 'hidden',
    boxSizing: 'border-box',
    width: `${input.clientWidth}px`,
  })
  const mark = document.createElement('span')
  // 末尾的零宽空格让空的最后一行也占高度
  copy.append(
    input.value.slice(0, input.selectionEnd),
    mark,
    `${input.value.slice(input.selectionEnd)}\u200b`,
  )
  document.body.append(copy)
  const line = mark.offsetTop
  copy.remove()
  return input.getBoundingClientRect().top + input.clientTop + line - input.scrollTop
}

/**
 * 改正文时光标那一行在屏幕上不动：先滚输入框里面，滚不够的部分滚页面。
 * 作者不在正文框里时什么也不做。
 */
export function keepCaretLine<T>(input: HTMLTextAreaElement, change: () => T): T {
  if (document.activeElement !== input) return change()
  const before = caretTop(input)
  const result = change()
  const moved = caretTop(input) - before
  const was = input.scrollTop
  input.scrollTop = was + moved
  const left = moved - (input.scrollTop - was)
  if (Math.abs(left) >= 0.5) scrollPage(left)
  return result
}
