import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, it, expect } from 'vitest'
import { readTokens } from './contrast'

const SRC_DIR = join(import.meta.dirname, '..')

function findCssFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...findCssFiles(fullPath))
    } else if (entry.name.endsWith('.css') && entry.name !== 'tokens.css') {
      results.push(fullPath)
    }
  }
  return results
}

// Matches `text-decoration: none` on selectors that contain 'a' or a class likely
// used as a link (e.g. .siteName, .navLink, .link*). The guard is intentionally
// broad: any CSS rule containing `text-decoration: none` where the selector
// contains a bare 'a' word-boundary OR a class with 'link'/'name' in it.
//
// Pattern: selector block that starts with an `a` word or a .xxx class containing
// 'link' or 'name', followed (anywhere in the same block) by `text-decoration: none`.
// We detect at the whole-file level: if the file has BOTH a suspicious selector AND
// `text-decoration: none`, we flag it. This is a conservative heuristic: false
// positives are acceptable; false negatives (the case that caused FINDING 1) are not.
const TEXT_DECORATION_NONE_RE = /text-decoration\s*:\s*none/

function hasLinkSelectorWithNoDecoration(content: string): boolean {
  // Split into rule blocks (simple heuristic — good enough for our flat CSS)
  const blocks = content.split(/(?<=\})/g)
  for (const block of blocks) {
    // Selector is the part before the first {
    const braceIdx = block.indexOf('{')
    if (braceIdx === -1) continue
    const selector = block.slice(0, braceIdx).trim()
    const body = block.slice(braceIdx)
    if (
      (/\ba\b/.test(selector) || /\.(site-?name|nav-?link|link)/i.test(selector)) &&
      TEXT_DECORATION_NONE_RE.test(body)
    ) {
      return true
    }
  }
  return false
}

// Terminate the capture at comma, whitespace, or close-paren so that fallback
// forms like var(--x, 1px) and nested forms like var(--p, var(--y)) are both
// detected; anchoring on \) would miss any name that carries a fallback.
function collectVarReferences(css: string): string[] {
  const results: string[] = []
  const pattern = /var\(--([a-z][a-z0-9-]*)[\s,)]/g
  let m: RegExpExecArray | null
  while ((m = pattern.exec(css)) !== null) {
    results.push(m[1])
  }
  return results
}

describe('样式约束', () => {
  it('样式文件不写死颜色与像素字号', () => {
    // Self-test: verify the regexes can actually detect bad patterns
    const badColorSample = 'a { color: #ff0000; }'
    const badRgbSample = 'a { color: rgb(255, 0, 0); }'
    const badRgbaSample = 'a { color: rgba(255, 0, 0, 1); }'
    const badHslSample = 'a { color: hsl(0, 100%, 50%); }'
    const badFontSizePxSample = 'a { font-size: 14px; }'

    expect(/#[0-9a-fA-F]{3,6}/.test(badColorSample)).toBe(true)
    expect(/\brgb\(/.test(badRgbSample)).toBe(true)
    expect(/\brgba\(/.test(badRgbaSample)).toBe(true)
    expect(/\bhsl\(/.test(badHslSample)).toBe(true)
    expect(/font-size\s*:\s*[\d.]+px/.test(badFontSizePxSample)).toBe(true)

    // Now check actual CSS files
    const cssFiles = findCssFiles(SRC_DIR)

    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf-8')
      const relPath = relative(SRC_DIR, file)

      expect(content, `${relPath} contains hardcoded #hex color`).not.toMatch(/#[0-9a-fA-F]{3,6}/)
      expect(content, `${relPath} contains hardcoded rgb()`).not.toMatch(/\brgb\(/)
      expect(content, `${relPath} contains hardcoded rgba()`).not.toMatch(/\brgba\(/)
      expect(content, `${relPath} contains hardcoded hsl()`).not.toMatch(/\bhsl\(/)
      expect(content, `${relPath} contains px font-size`).not.toMatch(/font-size\s*:\s*[\d.]+px/)
    }
  })

  it('链接选择器不设 text-decoration: none（设计基线 §5）', () => {
    // Self-test: the helper must detect the bad pattern that caused FINDING 1.
    const badSiteName = '.siteName { color: var(--fg); text-decoration: none; }'
    const badAnchor = 'a { text-decoration: none; }'
    const goodNavLink = '.navLink { color: var(--fg-2); text-decoration: underline; }'

    expect(hasLinkSelectorWithNoDecoration(badSiteName)).toBe(true)
    expect(hasLinkSelectorWithNoDecoration(badAnchor)).toBe(true)
    expect(hasLinkSelectorWithNoDecoration(goodNavLink)).toBe(false)

    // Check actual CSS files
    const cssFiles = findCssFiles(SRC_DIR)

    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf-8')
      const relPath = relative(SRC_DIR, file)

      expect(
        hasLinkSelectorWithNoDecoration(content),
        `${relPath} sets text-decoration: none on a link selector (design.md §5)`,
      ).toBe(false)
    }
  })

  it('样式引用的令牌都已定义', () => {
    // Self-test: plain form.
    expect(
      collectVarReferences('a { color: var(--fg); margin: var(--space-2) var(--space-4); }'),
    ).toEqual(['fg', 'space-2', 'space-4'])
    // Self-test: fallback and nested var() — both outer names must be captured.
    expect(collectVarReferences('a { margin: var(--x, 1px); color: var(--p, var(--y)); }')).toEqual(
      ['x', 'p', 'y'],
    )

    const tokensCss = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf-8')
    const definedTokens = new Set(Object.keys(readTokens(tokensCss, 'dark')))

    const cssFiles = findCssFiles(SRC_DIR)
    const failures: string[] = []

    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf-8')
      const relPath = relative(SRC_DIR, file)

      // Custom properties declared locally in this file (--name:) are allowed.
      const localDecls = new Set<string>()
      const declPattern = /--([a-z][a-z0-9-]*)\s*:/g
      let dm: RegExpExecArray | null
      while ((dm = declPattern.exec(content)) !== null) {
        localDecls.add(dm[1])
      }

      for (const name of collectVarReferences(content)) {
        if (!definedTokens.has(name) && !localDecls.has(name)) {
          failures.push(`${relPath}: --${name} is not defined`)
        }
      }
    }

    expect(failures, failures.join('\n')).toEqual([])
  })
})
