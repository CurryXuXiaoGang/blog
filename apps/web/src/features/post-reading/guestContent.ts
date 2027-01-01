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

/** What stands in for an image that is not shown: a link to it, or only its description. */
function inWords({ properties }: Element, inLink: boolean): Content {
  const href = fullAddress(properties.src)
  const alt = String(properties.alt ?? '')
  const text: Content = { type: 'text', value: alt.trim() ? alt : (href ?? '') }
  if (!href || inLink) return text
  return { type: 'element', tagName: 'a', properties: { href }, children: [text] }
}

function withoutImages(child: Content, inLink: boolean): Content[] {
  if (child.type !== 'element') return [child]
  // Nothing but a browser reads it, and only to find another image.
  if (child.tagName === 'source') return []
  if (child.tagName === 'img')
    return SITE_IMAGE.test(String(child.properties.src)) ? [child] : [inWords(child, inLink)]

  const { href, id, name } = child.properties
  const isLink = child.tagName === 'a' && href !== undefined
  child.children = child.children.flatMap((each) => withoutImages(each, inLink || isLink))
  if (child.tagName !== 'a' || isLink) return [child]
  // An anchor that leads nowhere is no link, but may not hold one either: what it held comes
  // after it, and it stays, empty, where links to its name arrive.
  const held = child.children
  if (!held.flatMap(elements).some((el) => el.tagName === 'a')) return [child]
  child.children = []
  return id === undefined && name === undefined ? held : [child, ...held]
}

/**
 * For a post by anyone but the site owner, already sanitised: opening it must not make the
 * reader's browser ask another site for anything, nor this site for more than uploaded images.
 * Links to other sites say that a guest wrote them, and do not tell where the reader came from.
 */
export function guestContent(tree: Root): void {
  tree.children = tree.children.flatMap((child): Root['children'] =>
    child.type === 'doctype' ? [child] : withoutImages(child, false),
  )
  const site = new URL(siteUrl())
  for (const el of elements(tree)) {
    if (el.tagName !== 'a') continue
    const url = webAddress(el.properties.href, site.href)
    if (url && url.host !== site.host)
      el.properties.rel = ['nofollow', 'ugc', 'noopener', 'noreferrer']
  }
}
