import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { parseColor, over, contrastRatio, readTokens, type Rgba } from './contrast'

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

// ── Token existence ───────────────────────────────────────────────────────────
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
      'success-text',
      'warn-text',
      'danger-text',
      // 排版
      'font-display',
      'font-body',
      'font-mono',
      'text-xs',
      'text-sm',
      'text-base',
      'text-lg',
      'text-xl',
      'text-2xl',
      'text-3xl',
      'text-4xl',
      'text-reading',
      'leading-body',
      'leading-reading',
      'leading-tight',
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
  })

  it('覆盖项：数值与基线 §2.3 一致', () => {
    expect(tokens['muted']).toBe('rgba(255, 255, 255, 0.55)')
    expect(tokens['border-input']).toBe('rgba(255, 255, 255, 0.4)')
    expect(tokens['fg-reading']).toBe('rgba(255, 255, 255, 0.88)')
    expect(tokens['success-text']).toBe('#22c55e')
    expect(tokens['danger-text']).toBe('#f87171')
    expect(tokens['warn-text']).toBe('#eab308')
    expect(tokens['focus-ring']).toBe('2px solid #ffffff')
    expect(tokens['focus-ring-offset']).toBe('2px')
    expect(tokens['text-reading']).toBe('1.0625rem')
    expect(tokens['leading-reading']).toBe('1.8')
    // font-body must not contain universalSans (design.md §3)
    expect(tokens['font-body']).not.toContain('universalSans')
    expect(tokens['font-body']).toContain('sans-serif')
  })

  it('字号：text-* 令牌都是 rem', () => {
    const textTokens = Object.entries(tokens).filter(([k]) => k.startsWith('text-'))
    expect(textTokens.length).toBeGreaterThan(0)
    for (const [name, value] of textTokens) {
      expect(value, `--${name}: ${value} is not rem`).toMatch(/rem$/)
    }
  })

  it('文件头：含来源与 Apache-2.0 归属', () => {
    expect(css).toContain('CurryXuXiaoGang/open-design')
    expect(css).toContain('design-systems/x-ai/tokens.css')
    expect(css).toContain('Apache-2.0')
  })

  it('meta：注释限定为禁用状态', () => {
    const metaLine = css.split('\n').find((line) => /--meta\s*:/.test(line))
    expect(metaLine).toBeDefined()
    expect(metaLine).toMatch(/禁用/)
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

// ── Contrast ratios ───────────────────────────────────────────────────────────
describe('对比度', () => {
  it('对比度：各组合在四种底色上达标', () => {
    const bg = parseColor(tokens['bg'])

    // four resolved (solid) backgrounds
    const backgrounds: Array<{ label: string; rgba: Rgba }> = [
      { label: 'bg', rgba: bg },
      { label: 'surface over bg', rgba: over(parseColor(tokens['surface']), bg) },
      { label: 'surface-warm over bg', rgba: over(parseColor(tokens['surface-warm']), bg) },
      { label: 'white 8% over bg', rgba: over({ r: 255, g: 255, b: 255, a: 0.08 }, bg) },
    ]

    // foreground tokens that must reach ≥ 4.5
    const fgTokens = [
      'fg',
      'fg-reading',
      'fg-2',
      'muted',
      'success-text',
      'warn-text',
      'danger-text',
    ]

    // accent-on on accent does not depend on background — check once outside the loop
    const accentOn = parseColor(tokens['accent-on'])
    const accent = parseColor(tokens['accent'])
    const accentRatio = contrastRatio(accentOn, accent)
    expect(
      accentRatio,
      `--accent-on on --accent: ${accentRatio.toFixed(2)} < 4.5`,
    ).toBeGreaterThanOrEqual(4.5)

    for (const bgInfo of backgrounds) {
      for (const tokenName of fgTokens) {
        const fg = parseColor(tokens[tokenName])
        const ratio = contrastRatio(fg, bgInfo.rgba)
        expect(
          ratio,
          `--${tokenName} on ${bgInfo.label}: ${ratio.toFixed(2)} < 4.5`,
        ).toBeGreaterThanOrEqual(4.5)
      }

      // white focus ring on border-input (over this background) depends on bgInfo — stays in loop
      const white: Rgba = { r: 255, g: 255, b: 255, a: 1 }
      const borderInput = parseColor(tokens['border-input'])
      const borderInputResolved = over(borderInput, bgInfo.rgba)
      const focusRatio = contrastRatio(white, borderInputResolved)
      expect(
        focusRatio,
        `white focus ring on --border-input over ${bgInfo.label}: ${focusRatio.toFixed(2)} < 3`,
      ).toBeGreaterThanOrEqual(3)
    }
  })
})
