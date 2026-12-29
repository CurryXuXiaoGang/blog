import { toJsxRuntime } from 'hast-util-to-jsx-runtime'
import type { ReactNode } from 'react'
import { Fragment, jsx, jsxs } from 'react/jsx-runtime'
import rehypeHighlight from 'rehype-highlight'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import CodeBlock from './CodeBlock'

export type TocItem = { id: string; text: string; depth: 2 | 3 }

// hast types come from the converter's signature: @types/hast is not a direct dependency.
type Root = Extract<Parameters<typeof toJsxRuntime>[0], { type: 'root' }>
type Node = Root | Root['children'][number]
type Element = Extract<Node, { type: 'element' }>

// GitHub's allow list, only ever tightened. The id/name clobber prefix stays on.
// No `source srcset`: only its first candidate would be checked for `javascript:`.
const PREFIX = 'user-content-'
const schema = {
  ...defaultSchema,
  clobberPrefix: PREFIX,
  // Drop the content too, otherwise a stylesheet shows up as page text.
  strip: ['script', 'style'],
  attributes: { ...defaultSchema.attributes, source: [] },
}

function elements(node: Node): Element[] {
  const children = 'children' in node ? (node.children as Node[]) : []
  const below = children.flatMap(elements)
  return node.type === 'element' ? [node, ...below] : below
}

/** `lineBreak` is what a <br> stands for: nothing in a heading, a new line in copied code. */
function textOf(node: Node, lineBreak = ''): string {
  if (node.type === 'text') return node.value
  if (node.type === 'element' && node.tagName === 'br') return lineBreak
  const children = 'children' in node ? (node.children as Node[]) : []
  return children.map((child) => textOf(child, lineBreak)).join('')
}

/**
 * The HTML parser drops the first line break that follows <pre>, even one inside a tag it
 * feeds in between, such as <code>. Give every <pre> a line break of its own to lose.
 */
function spareLineBreaks(tree: Root) {
  for (const el of elements(tree)) {
    if (el.tagName === 'pre') el.children.unshift({ type: 'text', value: '\n' })
  }
}

/** Before the first parse: only the <pre> made from Markdown is an element by then. */
function guardPre() {
  return spareLineBreaks
}

/** rehype-raw again, under its own name: unified would merge a second `use` into the first. */
function rebuild() {
  const reparse = rehypeRaw()
  return (tree: Root, file: Parameters<typeof reparse>[1]) => {
    spareLineBreaks(tree)
    return reparse(tree as Parameters<typeof reparse>[0], file)
  }
}

/**
 * React repeats a leading line break only when it is all a <pre> holds. Beside other nodes it
 * would end up right after the tag in the server HTML, where the browser drops it.
 */
function wrapPreStart() {
  return (tree: Root) => {
    for (const el of elements(tree)) {
      const [first, ...rest] = el.children
      if (el.tagName !== 'pre' || first?.type !== 'text') continue
      if (rest.length === 0 || !first.value.startsWith('\n')) continue
      el.children[0] = { type: 'element', tagName: 'span', properties: {}, children: [first] }
    }
  }
}

/** The page title is the only h1: if the body has one, every heading moves down a level. */
function demoteHeadings() {
  return (tree: Root) => {
    const all = elements(tree)
    if (!all.some((el) => el.tagName === 'h1')) return
    for (const el of all) {
      const level = /^h([1-6])$/.exec(el.tagName)?.[1]
      if (level) el.tagName = `h${Math.min(Number(level) + 1, 6)}`
    }
  }
}

/** The address of an uploaded image says how large it is (design D2). */
const SITE_IMAGE = /^\/media\/[0-9a-f]{32}-(\d+)x(\d+)\.(jpg|png|webp|gif)$/

/**
 * So that the page keeps room for the image before it is here. A size the author gave stays; with
 * only one side given, in pixels, the other follows the ratio in the address.
 */
function reserveRoom(img: Element) {
  const size = SITE_IMAGE.exec(String(img.properties.src))
  if (!size) return
  const [w, h] = [Number(size[1]), Number(size[2])]
  const { width, height } = img.properties
  const pixels = (value: unknown) => /^\d+$/.test(String(value))
  if (width === undefined && height === undefined)
    Object.assign(img.properties, { width: w, height: h })
  else if (height === undefined && pixels(width)) img.properties.height = (Number(width) * h) / w
  else if (width === undefined && pixels(height)) img.properties.width = (Number(height) * w) / h
}

/** Lazy, sized images, names for task list checkboxes, and decoded footnote ids. */
function annotate() {
  return (tree: Root) => {
    for (const el of elements(tree)) {
      if (el.tagName === 'img') {
        el.properties.loading = 'lazy'
        reserveRoom(el)
      }
      if (el.tagName === 'input')
        el.properties.ariaLabel = el.properties.checked ? '已完成' : '未完成'
      // Footnote ids arrive percent-encoded; store them decoded, like every other id.
      const { id } = el.properties
      if (typeof id === 'string' && id.startsWith(`${PREFIX}footnote-`))
        el.properties.id = decodeFragment(id)
    }
  }
}

function decodeFragment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Slugs for headings, then every heading id made non-empty and unique on the page. */
function headingIds() {
  const slug = rehypeSlug({ prefix: PREFIX })
  // A heading with no letters or digits slugs to nothing, or to the counter alone.
  const empty = new RegExp(`^${PREFIX}(-\\d+)?$`)
  return (tree: Root) => {
    const all = elements(tree)
    const headings = all.filter((el) => /^h[1-6]$/.test(el.tagName))
    const authored = headings.filter((el) => el.properties.id !== undefined)
    const taken = new Set(all.filter((el) => !headings.includes(el)).map((el) => el.properties.id))
    slug(tree)
    // Ids written by the author (and the footnote label) keep their name ahead of slugs.
    for (const el of new Set([...authored, ...headings])) {
      let base = String(el.properties.id)
      if (empty.test(base)) base = `${PREFIX}section`
      let id = base
      for (let n = 1; taken.has(id); n++) id = `${base}-${n}`
      taken.add(id)
      el.properties.id = id
    }
  }
}

/** Sanitising prefixes ids and names but not the links to them; point those links at the new ids. */
function repairAnchors() {
  return (tree: Root) => {
    const all = elements(tree)
    const targets = new Set(all.flatMap((el) => [el.properties.id, el.properties.name]))
    for (const el of all) {
      const href = el.properties.href
      if (el.tagName !== 'a' || typeof href !== 'string' || !href.startsWith('#')) continue
      const id = decodeFragment(href.slice(1))
      if (!targets.has(id) && targets.has(PREFIX + id)) {
        el.properties.href = `#${PREFIX}${href.slice(1)}`
      }
    }
  }
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, {
    allowDangerousHtml: true,
    // Sanitising adds `user-content-` to these ids; a second one here would double it.
    clobberPrefix: 'footnote-',
    footnoteLabel: '脚注',
    footnoteBackLabel: (index: number, rereference: number) =>
      `返回引用 ${index + 1}${rereference > 1 ? `-${rereference}` : ''}`,
  })
  .use(guardPre)
  .use(rehypeRaw)
  .use(rehypeSanitize, schema)
  // Unwrapping math or svg can leave blocks inside <p>, which the browser rearranges and React
  // then rejects. Build the tree by the HTML rules once more; nodes are not re-read as text.
  .use(rebuild)
  .use(demoteHeadings)
  .use(annotate)
  .use(headingIds)
  .use(repairAnchors)
  .use(rehypeHighlight)
  .use(wrapPreStart)

function tableOfContents(tree: Root): TocItem[] {
  return elements(tree).flatMap((el): TocItem[] => {
    const { id } = el.properties
    const depth = el.tagName === 'h2' ? 2 : el.tagName === 'h3' ? 3 : null
    // The footnote section's own heading is not part of the article outline.
    if (!depth || typeof id !== 'string' || id === `${PREFIX}footnote-label`) return []
    return [{ id, text: textOf(el), depth }]
  })
}

/** Markdown to sanitised React elements: on the server, and in the browser for the preview. */
export async function renderMarkdown(
  source: string,
  /** `imageSrc` says where each image is to be read from, instead of its own address. */
  { imageSrc }: { imageSrc?: (src: string) => string } = {},
): Promise<{ content: ReactNode; toc: TocItem[] }> {
  const tree = (await processor.run(processor.parse(source))) as Root
  const content = toJsxRuntime(tree, {
    Fragment,
    jsx,
    jsxs,
    passNode: true,
    components: {
      img: ({ node, src, alt, ...props }) => {
        void node // hast node, not a DOM attribute
        const from = typeof src === 'string' && imageSrc ? imageSrc(src) : src
        // eslint-disable-next-line @next/next/no-img-element -- the body's own image, as written
        return <img {...props} src={from} alt={alt} />
      },
      pre: ({ node, children }) => {
        const code = node && elements(node).find((el) => el.tagName === 'code')
        const language = [code?.properties.className]
          .flat()
          .map(String)
          .find((name) => name.startsWith('language-'))
          ?.slice('language-'.length)
        return (
          <CodeBlock code={node ? textOf(node, '\n').replace(/\n$/, '') : ''} language={language}>
            {children}
          </CodeBlock>
        )
      },
      table: ({ node, ...props }) => {
        void node // hast node, not a DOM attribute
        return (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- horizontally scrollable content must be keyboard-scrollable, required by axe scrollable-region-focusable
          <div role="group" aria-label="表格" tabIndex={0} style={{ overflowX: 'auto' }}>
            <table {...props} />
          </div>
        )
      },
    },
  })
  return { content, toc: tableOfContents(tree) }
}
