// WCAG contrast-ratio utilities used by tokens.test.ts and other tests.
// All maths follow WCAG 2.1 / 2.2 definitions exactly.

export type Rgba = { r: number; g: number; b: number; a: number }

/** Parse `#rrggbb` or `rgba(r, g, b, a)` into an Rgba struct. */
export function parseColor(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  if (hex) {
    return { r: parseInt(hex[1], 16), g: parseInt(hex[2], 16), b: parseInt(hex[3], 16), a: 1 }
  }
  const rgba = value.match(/^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/)
  if (rgba) {
    return {
      r: parseFloat(rgba[1]),
      g: parseFloat(rgba[2]),
      b: parseFloat(rgba[3]),
      a: parseFloat(rgba[4]),
    }
  }
  throw new Error(`Cannot parse color: ${value}`)
}

/** Porter-Duff "over": composite top over base. Both inputs may be semi-transparent. */
export function over(top: Rgba, base: Rgba): Rgba {
  const a = top.a + base.a * (1 - top.a)
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 }
  return {
    r: (top.r * top.a + base.r * base.a * (1 - top.a)) / a,
    g: (top.g * top.a + base.g * base.a * (1 - top.a)) / a,
    b: (top.b * top.a + base.b * base.a * (1 - top.a)) / a,
    a,
  }
}

function linearize(c8: number): number {
  const v = c8 / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

function luminance({ r, g, b }: Rgba): number {
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
}

/**
 * WCAG contrast ratio between fg and bg.
 * fg is first composited over bg (handles semi-transparent foregrounds).
 */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const composite = over(fg, bg)
  const L1 = luminance(composite)
  const L2 = luminance(bg)
  const lighter = Math.max(L1, L2)
  const darker = Math.min(L1, L2)
  return (lighter + 0.05) / (darker + 0.05)
}

export type Scheme = 'light' | 'dark'

function parseDeclarations(block: string): Record<string, string> {
  const result: Record<string, string> = {}
  const pattern = /--([a-z][a-z0-9-]*):\s*([^;]+?)\s*;/g
  let m: RegExpExecArray | null
  while ((m = pattern.exec(block)) !== null) {
    // Normalize any whitespace (including Prettier-inserted newlines in long values)
    // e.g. rgba(\n  255,\n  255,\n  255,\n  0.5\n) → rgba(255, 255, 255, 0.5)
    const raw = m[2].replace(/\s+/g, ' ').trim()
    result[m[1]] = raw.replace(/([a-zA-Z]+)\(\s+/g, '$1(').replace(/\s+\)/g, ')')
  }
  return result
}

/**
 * Parse `:root { --name: value; }` declarations from a CSS string.
 * Returns a map of name (without `--`) to trimmed value string.
 */
export function readTokens(css: string, scheme: Scheme = 'light'): Record<string, string> {
  const rootBlock = css.match(/:root\s*\{([\s\S]*?)\}/s)
  const light = rootBlock ? parseDeclarations(rootBlock[1]) : {}
  if (scheme === 'light') return light
  // brace-depth scopes :root search to inside the media block, not what follows it
  const mediaIdx = css.indexOf('@media (prefers-color-scheme: dark)')
  if (mediaIdx === -1) return light
  const openIdx = css.indexOf('{', mediaIdx)
  if (openIdx === -1) return light
  let depth = 0
  let closeIdx = -1
  for (let i = openIdx; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) {
        closeIdx = i
        break
      }
    }
  }
  if (closeIdx === -1) return light
  const darkBlock = css.slice(openIdx + 1, closeIdx).match(/:root\s*\{([\s\S]*?)\}/s)
  if (!darkBlock) return light
  return { ...light, ...parseDeclarations(darkBlock[1]) }
}
