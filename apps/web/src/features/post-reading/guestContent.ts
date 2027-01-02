import type { Lang } from '@/lib/i18n/lang'
import { translate } from '@/lib/i18n/messages'
import { siteUrl } from '@/lib/page-metadata'
import { elements, SITE_IMAGE, type Element, type Root } from './hast'

/** What an element may hold. */
type Content = Element['children'][number]

/** An http(s) address as the browser reads it from `base`; null for any other. */
function webAddress(value: unknown, base: string): URL | null {
  if (typeof value !== 'string' || !URL.canParse(value, base)) return null
  const url = new URL(value, base)
  return /^https?:$/.test(url.protocol) ? url : null
}

/** The address, if it names a host of its own rather than a place on this site. */
function fullAddress(src: unknown): string | null {
  const nowhere = 'relative.invalid'
  const url = webAddress(src, `${new URL(siteUrl()).protocol}//${nowhere}/`)
  return url && url.hostname !== nowhere ? url.href : null
}

/** Characters that take a place in the text and show nothing; U+2800 is the blank of Braille. */
const UNSEEN = /[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\u2800]/gu

/**
 * Puts what stands in for each image that is not shown: a link to it that says it was an image,
 * in the post's language, or only its description where it names no address to link to.
 */
function replaceImages(tree: Root, language: Lang): void {
  /** What took the place of an image with an address. */
  const stoodIn = new WeakSet<Content>()

  function inWords({ properties }: Element, inLink: boolean): Content {
    const href = fullAddress(properties.src)
    const alt = String(properties.alt ?? '')
    const said = alt.replace(UNSEEN, '') ? alt : (href ?? '')
    const text: Content = {
      type: 'text',
      value: href ? translate(language, 'imageLink') + said : said,
    }
    if (!href) return text
    const stand: Content = inLink
      ? text
      : { type: 'element', tagName: 'a', properties: { href }, children: [text] }
    stoodIn.add(stand)
    return stand
  }

  /** Whether a stand-in is the first, or the last, thing this shows. */
  function standsAt(node: Content, end: 0 | -1): boolean {
    if (stoodIn.has(node)) return true
    const inner = node.type === 'element' ? node.children.at(end) : undefined
    return inner !== undefined && standsAt(inner, end)
  }

  /** A space where one stand-in would run into the next. */
  const apart = (children: Content[]) =>
    children.flatMap((child, index): Content[] => {
      const before = children[index - 1]
      return before && standsAt(before, -1) && standsAt(child, 0)
        ? [{ type: 'text', value: ' ' }, child]
        : [child]
    })

  function withoutImages(child: Content, inLink: boolean): Content[] {
    if (child.type !== 'element') return [child]
    // Nothing but a browser reads it, and only to find another image.
    if (child.tagName === 'source') return []
    if (child.tagName === 'img')
      return SITE_IMAGE.test(String(child.properties.src)) ? [child] : [inWords(child, inLink)]

    const { href, id, name } = child.properties
    const isLink = child.tagName === 'a' && href !== undefined
    child.children = apart(child.children.flatMap((each) => withoutImages(each, inLink || isLink)))
    if (child.tagName !== 'a' || isLink) return [child]
    // An anchor that leads nowhere is no link, but may not hold one either: what it held comes
    // after it, and it stays, empty, where links to its name arrive.
    const held = child.children
    if (!held.flatMap(elements).some((el) => el.tagName === 'a')) return [child]
    child.children = []
    return id === undefined && name === undefined ? held : [child, ...held]
  }

  tree.children = apart(
    tree.children.flatMap((child) => (child.type === 'doctype' ? [] : withoutImages(child, false))),
  )
}

/**
 * For a post by anyone but the site owner, already sanitised: opening it must not make the
 * reader's browser ask another site for anything, nor this site for more than uploaded images.
 * Links to other sites say that a guest wrote them, and do not tell where the reader came from.
 */
export function guestContent(tree: Root, language: Lang): void {
  replaceImages(tree, language)
  const site = new URL(siteUrl())
  for (const el of elements(tree)) {
    if (el.tagName !== 'a') continue
    const url = webAddress(el.properties.href, site.href)
    if (url && url.host !== site.host)
      el.properties.rel = ['nofollow', 'ugc', 'noopener', 'noreferrer']
  }
}
