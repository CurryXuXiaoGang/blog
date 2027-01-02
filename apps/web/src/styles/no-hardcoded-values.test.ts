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

/** Returns a list of underline-rule violations for a single CSS file.
 * file: path relative to src, e.g. 'components/SiteHeader.module.css'
 * Rules:
 * ①  Only components/SiteHeader.module.css may set text-decoration: none on link selectors
 *     (bare `a`, .siteName, .navLink, or any class containing 'link'), plus the approved
 *     exception: .titleLink, the title link of a list of posts
 *     (site-shell / 链接可辨识, add-post-reading D19; docs/baseline/design.md §5).
 * ②  Every such selector with text-decoration: none must have both a :hover
 *     and a :focus-visible counterpart (possibly in a grouped selector) with
 *     text-decoration: underline.
 * ③  app/globals.css must have an `a` rule that sets text-decoration: underline.
 */
function findLinkUnderlineViolations(file: string, content: string): string[] {
  const violations: string[] = []
  const isSiteHeader = file === 'components/SiteHeader.module.css'
  const isGlobals = file === 'app/globals.css'

  // A selector targeting link elements: bare `a` or link-like class names.
  const isLinkSelector = (sel: string): boolean =>
    /\ba\b/.test(sel) || /\.(site-?name|nav-?link|[a-z]*link[a-z]*)/i.test(sel)

  // Strip block comments first so comment text (which may contain commas or braces)
  // does not mix into selector strings during parsing.
  const cleanContent = content.replace(/\/\*[\s\S]*?\*\//g, '')

  // Parse flat CSS into rule blocks.
  type Block = { selector: string; body: string }
  const blocks: Block[] = []
  for (const raw of cleanContent.split(/(?<=\})/g)) {
    const braceIdx = raw.indexOf('{')
    if (braceIdx === -1) continue
    blocks.push({ selector: raw.slice(0, braceIdx).trim(), body: raw.slice(braceIdx) })
  }

  // Rule ③: globals.css must have an `a` rule with text-decoration: underline.
  if (isGlobals) {
    const hasAUnderline = blocks.some(
      (b) => /\ba\b/.test(b.selector) && /text-decoration\s*:\s*underline/.test(b.body),
    )
    if (!hasAUnderline) {
      violations.push(
        '`a` rule is missing text-decoration: underline (docs/baseline/design.md §5 rule ③)',
      )
    }
  }

  // Does any block whose selector list contains `${base}${pseudo}` have text-decoration: underline?
  const hasCounterpart = (base: string, pseudo: string): boolean =>
    blocks.some(
      (b) =>
        b.selector
          .split(',')
          .map((s) => s.trim())
          .includes(`${base}${pseudo}`) && /text-decoration\s*:\s*underline/.test(b.body),
    )

  // Rules ① and ②.
  for (const { selector, body } of blocks) {
    if (!/text-decoration\s*:\s*none/.test(body)) continue
    for (const sel of selector.split(',').map((s) => s.trim())) {
      if (!isLinkSelector(sel)) continue
      const isListTitle =
        [
          'features/post-listing/PostList.module.css',
          'features/post-reactions/reactions.module.css',
        ].includes(file) && sel === '.titleLink'
      if (!isSiteHeader && !isListTitle) {
        // Rule ①: nothing else may set text-decoration: none on link selectors.
        violations.push(
          `"${sel}" sets text-decoration: none (only allowed in components/SiteHeader.module.css, ` +
            'and for the list title .titleLink in post-listing and post-reactions)',
        )
      } else {
        // Rule ②: must have :hover and :focus-visible counterparts with underline.
        if (!hasCounterpart(sel, ':hover')) {
          violations.push(
            `"${sel}" sets text-decoration: none but has no :hover rule with text-decoration: underline`,
          )
        }
        if (!hasCounterpart(sel, ':focus-visible')) {
          violations.push(
            `"${sel}" sets text-decoration: none but has no :focus-visible rule with text-decoration: underline`,
          )
        }
      }
    }
  }

  return violations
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

/**
 * Every rule that may leave something without the underline it would otherwise have, as
 * `file selector`. Matching is by declaration, not by class name, so a link cannot slip past
 * rule ① by being called something else. A new entry needs the design baseline to allow it.
 */
const NO_UNDERLINE = [
  'components/SiteHeader.module.css .dropdownLink',
  'components/SiteHeader.module.css .navLink',
  'components/SiteHeader.module.css .sheetLink',
  'components/SiteHeader.module.css .siteName',
  // The home page's link to the writing page, with a border instead.
  'features/post-authoring/WriteEntry.module.css .write',
  // Links styled as buttons on the writing pages, with a border or background instead.
  'features/post-authoring/write.module.css .button',
  'features/post-authoring/write.module.css .primary',
  // The category navigation: underlined on hover and focus, as the header's links are.
  'features/post-listing/CategoryNav.module.css .category',
  // In a list item's row of details: underlined on hover and focus (add-list-details D7).
  'features/post-listing/PostList.module.css .byline',
  'features/post-listing/PostList.module.css .tag',
  'features/post-listing/PostList.module.css .titleLink',
  // A pen name under an article's title and in its author's card, as in the lists.
  'features/post-reading/post.module.css .author',
  // An article's table of contents is navigation: underlined on hover and focus.
  'features/post-reading/post.module.css .tocItem',
  // The sort tabs: a bar under the current one, underlined on hover and focus.
  'features/post-listing/SortTabs.module.css .tab',
  'features/post-reactions/reactions.module.css .titleLink',
]

/**
 * Selectors of the rules that take a line decoration away: `none`, and whatever else ends up
 * as none, such as a shorthand naming only a colour, `initial`, `unset`, a variable or `all`.
 */
function findUnderlineRemovals(css: string): string[] {
  const found: string[] = []
  const open: string[] = []
  const parts = css.replace(/\/\*[\s\S]*?\*\//g, '').split(/([{};])/)
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i].trim()
    if (parts[i + 1] === '{') {
      open.push(text)
      continue
    }
    const [, property = '', value = ''] = /^([-a-z]+)\s*:([\s\S]*)$/i.exec(text) ?? []
    const removes =
      (/^(-webkit-)?text-decoration(-line)?$/i.test(property) &&
        !/\b(underline|overline|line-through)\b/i.test(value)) ||
      (/^all$/i.test(property) && /\b(initial|unset)\b/i.test(value))
    if (removes) found.push(...(open.at(-1) ?? '').split(',').map((s) => s.trim()))
    if (parts[i + 1] === '}') open.pop()
  }
  return found
}

function findSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) return findSourceFiles(fullPath)
    return /\.(css|tsx?)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [fullPath] : []
  })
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
    // Self-check ①: `a { text-decoration: none }` in a non-SiteHeader file → violation (rule ①).
    expect(
      findLinkUnderlineViolations('components/Other.module.css', 'a { text-decoration: none; }'),
    ).not.toHaveLength(0)

    // Self-check ②: SiteHeader with :hover AND :focus-visible underline → no violation (rule ②).
    expect(
      findLinkUnderlineViolations(
        'components/SiteHeader.module.css',
        '.navLink { text-decoration: none; }\n' +
          '.navLink:hover, .navLink:focus-visible { text-decoration: underline; }',
      ),
    ).toHaveLength(0)

    // Self-check ③: SiteHeader with only :hover, no :focus-visible → violation (rule ②).
    expect(
      findLinkUnderlineViolations(
        'components/SiteHeader.module.css',
        '.navLink { text-decoration: none; }\n.navLink:hover { text-decoration: underline; }',
      ),
    ).not.toHaveLength(0)

    // Self-check: the list title exception covers that one selector in the files of the lists,
    // and still demands an underline on hover and focus.
    const titleRules =
      '.titleLink { text-decoration: none; }\n' +
      '.titleLink:hover, .titleLink:focus-visible { text-decoration: underline; }'
    const listCss = 'features/post-listing/PostList.module.css'
    expect(findLinkUnderlineViolations(listCss, titleRules)).toHaveLength(0)
    expect(findLinkUnderlineViolations('components/Other.module.css', titleRules)).not.toHaveLength(
      0,
    )
    expect(
      findLinkUnderlineViolations(listCss, '.titleLink { text-decoration: none; }'),
    ).toHaveLength(2)
    expect(
      findLinkUnderlineViolations(listCss, '.pageLink { text-decoration: none; }'),
    ).not.toHaveLength(0)

    // Self-check ④: globals.css with `a` rule that has no underline → violation (rule ③).
    expect(
      findLinkUnderlineViolations('app/globals.css', 'a { color: var(--accent-text); }'),
    ).not.toHaveLength(0)

    // Check actual CSS files.
    const cssFiles = findCssFiles(SRC_DIR)

    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf-8')
      const relPath = relative(SRC_DIR, file)
      const violations = findLinkUnderlineViolations(relPath, content)
      expect(
        violations,
        `${relPath} has link underline violations (docs/baseline/design.md §5):\n${violations.join('\n')}`,
      ).toHaveLength(0)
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

  it('去掉下划线的地方只有清单里的几处（site-shell / 链接可辨识）', () => {
    // Self-test: each way of losing the underline is seen, also inside an at-rule.
    for (const declaration of [
      'text-decoration: none',
      'TEXT-DECORATION: NONE !important',
      'text-decoration-line: none',
      '-webkit-text-decoration: none',
      'text-decoration: none solid',
      'text-decoration: var(--fg)',
      'text-decoration: unset',
      'all: unset',
    ]) {
      expect(findUnderlineRemovals(`.x { ${declaration}; }`), declaration).toEqual(['.x'])
    }
    expect(
      findUnderlineRemovals('@media print { .x, .y:hover { text-decoration: none } }'),
    ).toEqual(['.x', '.y:hover'])
    expect(
      findUnderlineRemovals('.x { text-decoration: underline; text-decoration-thickness: 2px; }'),
    ).toEqual([])

    const found: string[] = []
    for (const file of findSourceFiles(SRC_DIR)) {
      const content = readFileSync(file, 'utf-8')
      const relPath = relative(SRC_DIR, file)
      if (relPath.endsWith('.css')) {
        found.push(...findUnderlineRemovals(content).map((selector) => `${relPath} ${selector}`))
      } else {
        // Inline styles would not be seen by the rules above.
        expect(content, `${relPath} sets textDecoration inline`).not.toMatch(/textDecoration/)
      }
    }
    expect(found.sort()).toEqual([...NO_UNDERLINE].sort())
  })
})
