/** 正文明显不是所选语言时说出来（design D11）：只提醒，不替作者改。 */
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Lang } from '@/lib/i18n/lang'

type Node = { type: string; value?: string; alt?: string | null; children?: Node[] }

/** 原样写的 HTML 里读者当文字看的部分：去掉注释、整段代码与脚本，再去掉标签 */
const NOT_PROSE =
  /<!--[\s\S]*?(?:-->|$)|<(pre|code|script|style)\b[\s\S]*?(?:<\/\1\s*>|$)|<\/?[A-Za-z](?:"[^"]*"|'[^']*'|[^<>"'])*>/gi

/** 段落里的行内 HTML，开、闭标签各是一个节点，代码是夹在中间的兄弟节点 */
const CODE_OPEN = /^<code(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?>$/i
const CODE_CLOSE = /^<\/code\s*>$/i

const isTag = (node: Node, tag: RegExp) => node.type === 'html' && tag.test(node.value!)

/** 去掉成对的行内代码标签之间的节点；没有闭合的不算代码，后面的字读者照样看得到 */
function outsideCode(nodes: Node[]) {
  const kept: Node[] = []
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!
    const end = isTag(node, CODE_OPEN)
      ? nodes.findIndex((each, at) => at > i && isTag(each, CODE_CLOSE))
      : -1
    if (end < 0) kept.push(node)
    else i = end
  }
  return kept
}

/** 网址只到第一个非 ASCII 字符，后面紧跟的汉字照算 */
const URL_TEXT = /(?:https?:\/\/|www\.)[!-~]*/gi

/** 代码与引用定义在语法树里没有子节点和这里取的字段，链接只取链接文字 */
function prose(node: Node): string {
  if (node.type === 'text') return node.value!.replace(URL_TEXT, ' ')
  if (node.type === 'html') return node.value!.replace(NOT_PROSE, ' ')
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? ''
  return outsideCode(node.children ?? [])
    .map(prose)
    .join(' ')
}

function count(markdown: string) {
  const text = prose(unified().use(remarkParse).parse(markdown))
  return {
    markdown,
    han: text.match(/\p{Script=Han}/gu)?.length ?? 0,
    words: text.match(/[A-Za-z]+(['’-][A-Za-z]+)*/g)?.length ?? 0,
  }
}

/** 确认框留着时页面每次重画都会再问同一篇正文，长文不必每次重新解析 */
let last: ReturnType<typeof count> | undefined

/** 正文看起来是哪种语言，仅当它和所选的明显不符；语言未知时不判断 */
export function languageMismatch(bodyMarkdown: string, language: Lang | undefined): Lang | null {
  if (!language) return null
  if (last?.markdown !== bodyMarkdown) last = count(bodyMarkdown)
  const { han, words } = last
  if (language === 'zh') return words >= 30 && han * 10 < words ? 'en' : null
  return han >= 100 && han > words ? 'zh' : null
}
