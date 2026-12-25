import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { parseColor, over, contrastRatio, readTokens, type Rgba, type Scheme } from './contrast'

const CSS_PATH = join(import.meta.dirname, 'tokens.css')
const css = readFileSync(CSS_PATH, 'utf-8')
const tokens = readTokens(css)

// ── Contrast helper sanity assertions ────────────────────────────────────────
describe('contrast helper（公式自检）', () => {
  it('black on white = 21', () => {
    const black: Rgba = { r: 0, g: 0, b: 0, a: 1 }
    const white: Rgba = { r: 255, g: 255, b: 255, a: 1 }
    expect(contrastRatio(black, white)).toBeCloseTo(21, 0)
  })

  it('white on white = 1', () => {
    const white: Rgba = { r: 255, g: 255, b: 255, a: 1 }
    expect(contrastRatio(white, white)).toBeCloseTo(1, 2)
  })

  it('semi-transparent black (50%) on white → ~3.95 (mid value sanity)', () => {
    // rgba(0,0,0,0.5) over white = rgb(128,128,128); contrast of that vs white ≈ 3.95
    const semiBlack: Rgba = { r: 0, g: 0, b: 0, a: 0.5 }
    const white: Rgba = { r: 255, g: 255, b: 255, a: 1 }
    const ratio = contrastRatio(semiBlack, white)
    expect(ratio).toBeGreaterThan(3.5)
    expect(ratio).toBeLessThan(4.5)
  })

  it('over() composites alpha correctly', () => {
    const half: Rgba = { r: 0, g: 0, b: 0, a: 0.5 }
    const white: Rgba = { r: 255, g: 255, b: 255, a: 1 }
    const result = over(half, white)
    expect(result.a).toBeCloseTo(1)
    expect(result.r).toBeCloseTo(127.5, 0)
  })

  it('parseColor parses hex', () => {
    const c = parseColor('#1f2228')
    expect(c).toEqual({ r: 0x1f, g: 0x22, b: 0x28, a: 1 })
  })

  it('parseColor parses rgba', () => {
    const c = parseColor('rgba(255, 255, 255, 0.55)')
    expect(c.r).toBe(255)
    expect(c.g).toBe(255)
    expect(c.b).toBe(255)
    expect(c.a).toBeCloseTo(0.55)
  })
})

// ── readTokens scheme support ─────────────────────────────────────────────────
const SAMPLE = `:root { --a: 1; --b: 2; }
@media (prefers-color-scheme: dark) { :root { --b: 3; --c: rgba(\n 1,\n 2,\n 3,\n 0.5\n); } }`

describe('readTokens', () => {
  it('readTokens：浅色只读第一个 :root', () => {
    expect(readTokens(SAMPLE)).toEqual({ a: '1', b: '2' })
    expect(readTokens(SAMPLE, 'light')).toEqual({ a: '1', b: '2' })
  })
  it('readTokens：深色是浅色被深色块覆盖后的结果', () => {
    expect(readTokens(SAMPLE, 'dark')).toEqual({ a: '1', b: '3', c: 'rgba(1, 2, 3, 0.5)' })
  })
  it('readTokens：没有深色块时深色等于浅色', () => {
    expect(readTokens(':root { --a: 1; }', 'dark')).toEqual({ a: '1' })
  })
  it('readTokens：深色块里没有 :root 时不读它后面的 :root', () => {
    const css =
      ':root { --a: 1; }\n@media (prefers-color-scheme: dark) { body { color: red; } }\n:root { --z: 9; }'
    expect(readTokens(css, 'dark')).toEqual({ a: '1' })
  })
})

// ── Expected colour values (docs/baseline/design.md §2.3) ─────────────────────
const COLOUR_TOKENS = [
  'bg',
  'surface',
  'surface-warm',
  'fg',
  'fg-reading',
  'fg-2',
  'muted',
  'meta',
  'border',
  'border-input',
  'accent',
  'accent-on',
  'accent-hover',
  'accent-active',
  'accent-text',
  'accent-soft',
  'success',
  'warn',
  'danger',
  'success-text',
  'warn-text',
  'danger-text',
  'success-soft',
  'warn-soft',
  'danger-soft',
  'focus-ring',
] as const

type ColourToken = (typeof COLOUR_TOKENS)[number]

// hex values are lowercase — Prettier normalises CSS hex to lowercase on write
const EXPECTED: Record<Scheme, Record<ColourToken, string>> = {
  light: {
    bg: '#f7f8f8',
    surface: '#ffffff',
    'surface-warm': '#f3f4f5',
    fg: '#0f1011',
    'fg-reading': '#0f1011',
    'fg-2': '#5b6068',
    muted: '#6b7078',
    meta: '#b4b8bf',
    border: '#e6e6e6',
    'border-input': '#80868f',
    accent: '#4f6af0',
    'accent-on': '#ffffff',
    'accent-hover': '#4259d8',
    'accent-active': '#3b50c8',
    'accent-text': '#3f57d4',
    'accent-soft': 'rgba(79, 106, 240, 0.1)',
    success: '#10b981',
    warn: '#f59e0b',
    danger: '#ef4444',
    'success-text': '#047857',
    'warn-text': '#92400e',
    'danger-text': '#b91c1c',
    'success-soft': 'rgba(16, 185, 129, 0.1)',
    'warn-soft': 'rgba(245, 158, 11, 0.1)',
    'danger-soft': 'rgba(239, 68, 68, 0.1)',
    'focus-ring': '2px solid #4f6af0',
  },
  dark: {
    bg: '#0f1011',
    surface: '#191a1b',
    'surface-warm': '#232427',
    fg: '#f7f8f8',
    'fg-reading': '#e3e6ea',
    'fg-2': '#d0d6e0',
    muted: '#8a8f98',
    meta: '#62666d',
    border: '#23252a',
    'border-input': '#70757d',
    accent: '#8296f7',
    'accent-on': '#0f1011',
    'accent-hover': '#94a5fa',
    'accent-active': '#a4b3fb',
    'accent-text': '#8296f7',
    'accent-soft': 'rgba(130, 150, 247, 0.16)',
    success: '#34d399',
    warn: '#fbbf24',
    danger: '#f87171',
    'success-text': '#34d399',
    'warn-text': '#fbbf24',
    'danger-text': '#f87171',
    'success-soft': 'rgba(52, 211, 153, 0.16)',
    'warn-soft': 'rgba(251, 191, 36, 0.16)',
    'danger-soft': 'rgba(248, 113, 113, 0.16)',
    'focus-ring': '2px solid #8296f7',
  },
}

// ── Token existence and values ────────────────────────────────────────────────
describe('令牌', () => {
  it('令牌：基线 §2.2 的令牌全部存在', () => {
    const required = [
      // 色彩
      'bg',
      'surface',
      'surface-warm',
      'fg',
      'fg-reading',
      'fg-2',
      'muted',
      'meta',
      'border',
      'border-input',
      'accent',
      'accent-on',
      'accent-hover',
      'accent-active',
      'accent-text',
      'accent-soft',
      'success',
      'warn',
      'danger',
      'success-text',
      'warn-text',
      'danger-text',
      'success-soft',
      'warn-soft',
      'danger-soft',
      // 排版
      'font-body',
      'font-mono',
      'text-xs',
      'text-sm',
      'text-base',
      'text-lg',
      'text-xl',
      'text-2xl',
      'text-reading',
      'leading-body',
      'leading-reading',
      'leading-tight',
      'leading-snug',
      'control-height',
      // 间距与形状
      'space-1',
      'space-2',
      'space-3',
      'space-4',
      'space-5',
      'space-6',
      'space-8',
      'space-12',
      'radius-sm',
      'radius-md',
      'radius-lg',
      'radius-pill',
      // 交互
      'focus-ring',
      'focus-ring-offset',
      'motion-fast',
      'motion-base',
      'ease-standard',
      // 布局
      'container-max',
      'container-gutter-desktop',
      'container-gutter-tablet',
      'container-gutter-phone',
      'section-y-desktop',
      'section-y-tablet',
      'section-y-phone',
    ]
    for (const name of required) {
      expect(tokens, `missing --${name}`).toHaveProperty(name)
    }

    // Deleted tokens must not exist (docs/baseline/design.md §2.2)
    const deleted = [
      'font-display',
      'text-3xl',
      'text-4xl',
      'tracking-display',
      'elev-flat',
      'elev-ring',
      'elev-raised',
    ]
    for (const name of deleted) {
      expect(tokens, `--${name} should be deleted (设计基线 §2.2)`).not.toHaveProperty(name)
    }
  })

  it('配色取值：浅色', () => {
    const t = readTokens(css, 'light')
    for (const name of COLOUR_TOKENS) {
      expect(t[name], `--${name} light`).toBe(EXPECTED.light[name])
    }
  })

  it('配色取值：深色', () => {
    const t = readTokens(css, 'dark')
    for (const name of COLOUR_TOKENS) {
      expect(t[name], `--${name} dark`).toBe(EXPECTED.dark[name])
    }
  })

  it('配色取值：非颜色令牌的取值', () => {
    const t = readTokens(css)
    expect(t['radius-sm']).toBe('8px')
    expect(t['radius-md']).toBe('12px')
    expect(t['radius-lg']).toBe('20px')
    expect(t['radius-pill']).toBe('999px')
    expect(t['text-xs']).toBe('0.6875rem')
    expect(t['text-sm']).toBe('0.8125rem')
    expect(t['text-base']).toBe('0.9375rem')
    expect(t['text-lg']).toBe('1.0625rem')
    expect(t['text-xl']).toBe('1.25rem')
    expect(t['text-2xl']).toBe('2rem')
    expect(t['text-reading']).toBe('1.0625rem')
    expect(t['leading-body']).toBe('1.5')
    expect(t['leading-reading']).toBe('1.8')
    expect(t['leading-tight']).toBe('1.2')
    expect(t['leading-snug']).toBe('1.3')
    expect(t['control-height']).toBe('3.25rem')
    expect(t['focus-ring-offset']).toBe('2px')
    expect(t['font-body']).toContain('sans-serif')
    expect(t['font-body']).not.toContain('universalSans')
    expect(t['font-mono']).toContain('monospace')
    expect(t['font-mono']).not.toContain('GeistMono')
  })

  it('外观跟随系统偏好：深色块只改颜色令牌', () => {
    const colourSet = new Set<string>(COLOUR_TOKENS)
    const light = readTokens(css, 'light')
    const dark = readTokens(css, 'dark')
    for (const name of Object.keys(light)) {
      if (!colourSet.has(name)) {
        expect(dark[name], `--${name} should be unchanged in dark mode`).toBe(light[name])
      }
    }
  })

  it('文件头：含来源与归属', () => {
    expect(css).toContain('open-design')
    expect(css).toContain('Apache-2.0')
    expect(css).toContain('app_theme.dart')
    expect(css).not.toContain('design-systems/x-ai')
  })

  it('meta：注释限定为禁用状态', () => {
    const metaLine = css.split('\n').find((line) => /--meta\s*:/.test(line))
    expect(metaLine).toBeDefined()
    expect(metaLine).toMatch(/禁用/)
  })

  it('字号：text-* 令牌都是 rem', () => {
    const textTokens = Object.entries(tokens).filter(([k]) => k.startsWith('text-'))
    expect(textTokens.length).toBeGreaterThan(0)
    for (const [name, value] of textTokens) {
      expect(value, `--${name}: ${value} is not rem`).toMatch(/rem$/)
    }
  })
})

// ── Contrast ratios ───────────────────────────────────────────────────────────
describe('对比度', () => {
  for (const scheme of ['light', 'dark'] as Scheme[]) {
    it(`色板组合的对比度契约：${scheme}`, () => {
      const t = readTokens(css, scheme)

      const bg = parseColor(t['bg'])
      const surface = parseColor(t['surface'])
      const surfaceWarm = parseColor(t['surface-warm'])

      const backgrounds: Array<{ label: string; rgba: Rgba }> = [
        { label: 'bg', rgba: bg },
        { label: 'surface', rgba: surface },
        { label: 'surface-warm', rgba: surfaceWarm },
      ]

      // ── 文字 ≥ 4.5 on three solid backgrounds ────────────────────────
      const fgTokenNames = [
        'fg',
        'fg-reading',
        'fg-2',
        'muted',
        'accent-text',
        'success-text',
        'warn-text',
        'danger-text',
      ]

      for (const bgInfo of backgrounds) {
        for (const tokenName of fgTokenNames) {
          const fg = parseColor(t[tokenName])
          const ratio = contrastRatio(fg, bgInfo.rgba)
          expect(
            ratio,
            `--${tokenName} on ${bgInfo.label} (${scheme}): ${ratio.toFixed(2)} < 4.5`,
          ).toBeGreaterThanOrEqual(4.5)
        }
      }

      // ── *-text on *-soft over bg and surface ≥ 4.5 ──────────────────
      // (*-soft 只铺在 bg 与 surface 上，不铺在 surface-warm)
      const softBases = [
        { label: 'bg', rgba: bg },
        { label: 'surface', rgba: surface },
      ]

      for (const prefix of ['success', 'warn', 'danger'] as const) {
        const textColor = parseColor(t[`${prefix}-text`])
        const softColor = parseColor(t[`${prefix}-soft`])
        for (const { label, rgba: bgBase } of softBases) {
          const softBg = over(softColor, bgBase)
          const ratio = contrastRatio(textColor, softBg)
          expect(
            ratio,
            `--${prefix}-text on --${prefix}-soft over ${label} (${scheme}): ${ratio.toFixed(2)} < 4.5`,
          ).toBeGreaterThanOrEqual(4.5)
        }
      }

      // accent-text on accent-soft over bg and surface ≥ 4.5
      const accentText = parseColor(t['accent-text'])
      const accentSoft = parseColor(t['accent-soft'])
      for (const { label, rgba: bgBase } of softBases) {
        const softBg = over(accentSoft, bgBase)
        const ratio = contrastRatio(accentText, softBg)
        expect(
          ratio,
          `--accent-text on --accent-soft over ${label} (${scheme}): ${ratio.toFixed(2)} < 4.5`,
        ).toBeGreaterThanOrEqual(4.5)
      }

      // fg and fg-2 on accent-soft over surface ≥ 4.5
      const accentSoftOverSurface = over(accentSoft, surface)
      for (const tokenName of ['fg', 'fg-2'] as const) {
        const fgColor = parseColor(t[tokenName])
        const ratio = contrastRatio(fgColor, accentSoftOverSurface)
        expect(
          ratio,
          `--${tokenName} on --accent-soft over surface (${scheme}): ${ratio.toFixed(2)} < 4.5`,
        ).toBeGreaterThanOrEqual(4.5)
      }

      // ── accent-on on accent / accent-hover / accent-active ≥ 4.5 ────
      const accentOn = parseColor(t['accent-on'])
      for (const buttonBg of ['accent', 'accent-hover', 'accent-active'] as const) {
        const bgColor = parseColor(t[buttonBg])
        const ratio = contrastRatio(accentOn, bgColor)
        expect(
          ratio,
          `--accent-on on --${buttonBg} (${scheme}): ${ratio.toFixed(2)} < 4.5`,
        ).toBeGreaterThanOrEqual(4.5)
      }

      // ── 非文字 ≥ 3 on three backgrounds ─────────────────────────────
      // border-input, accent (button boundary & focus), danger (error border),
      // and the colour extracted from focus-ring
      // (border and meta are excluded: decorative separator and disabled state
      //  are not subject to contrast requirements)
      const focusRingMatch = t['focus-ring'].match(/#[0-9A-Fa-f]{6}/)
      const focusRingColor = parseColor(focusRingMatch![0])

      const nonTextItems: Array<{ label: string; rgba: Rgba }> = [
        { label: 'border-input', rgba: parseColor(t['border-input']) },
        { label: 'accent', rgba: parseColor(t['accent']) },
        { label: 'danger', rgba: parseColor(t['danger']) },
        { label: 'focus-ring color', rgba: focusRingColor },
      ]

      for (const bgInfo of backgrounds) {
        for (const { label, rgba: fgRgba } of nonTextItems) {
          const ratio = contrastRatio(fgRgba, bgInfo.rgba)
          expect(
            ratio,
            `--${label} on ${bgInfo.label} (${scheme}): ${ratio.toFixed(2)} < 3`,
          ).toBeGreaterThanOrEqual(3)
        }
      }
    })
  }
})
