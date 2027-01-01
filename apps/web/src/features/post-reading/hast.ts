import type { toJsxRuntime } from 'hast-util-to-jsx-runtime'

// hast types come from the converter's signature: @types/hast is not a direct dependency.
export type Root = Extract<Parameters<typeof toJsxRuntime>[0], { type: 'root' }>
export type Node = Root | Root['children'][number]
export type Element = Extract<Node, { type: 'element' }>

export function elements(node: Node): Element[] {
  const children = 'children' in node ? (node.children as Node[]) : []
  const below = children.flatMap(elements)
  return node.type === 'element' ? [node, ...below] : below
}

/** The address of an uploaded image says how large it is (design D2). */
export const SITE_IMAGE = /^\/media\/[0-9a-f]{32}-(\d+)x(\d+)\.(jpg|png|webp|gif)$/
