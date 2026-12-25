import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

const SRC_DIR = join(import.meta.dirname, '..')
const globalsCss = readFileSync(join(SRC_DIR, 'app/globals.css'), 'utf-8')
const headerCss = readFileSync(join(SRC_DIR, 'components/SiteHeader.module.css'), 'utf-8')

describe('页面正文与页眉对齐', () => {
  it('页面正文与页眉对齐 / 桌面宽度下正文不贴边 — main 有最大宽度、居中与响应式内边距', () => {
    expect(globalsCss).toContain('max-width: var(--container-max)')
    expect(globalsCss).toContain('margin-inline: auto')
    expect(globalsCss).toMatch(/padding[^;]*var\(--page-gutter\)/)
  })

  it('页面正文与页眉对齐 / 页眉内层容器有最大宽度、居中与响应式内边距', () => {
    expect(headerCss).toContain('max-width: var(--container-max)')
    expect(headerCss).toContain('margin-inline: auto')
    expect(headerCss).toMatch(/padding[^;]*var\(--page-gutter\)/)
  })

  it('页面正文与页眉对齐 / --page-gutter 在 :root 默认取手机边距，640px 取平板，1024px 取桌面', () => {
    expect(globalsCss).toMatch(/--page-gutter\s*:\s*var\(--container-gutter-phone\)/)
    expect(globalsCss).toMatch(/@media\s*\(min-width:\s*640px\)/)
    expect(globalsCss).toMatch(/--page-gutter\s*:\s*var\(--container-gutter-tablet\)/)
    expect(globalsCss).toMatch(/@media\s*\(min-width:\s*1024px\)/)
    expect(globalsCss).toMatch(/--page-gutter\s*:\s*var\(--container-gutter-desktop\)/)
  })

  it('页面正文与页眉对齐 / 两个文件没有写死的像素边距', () => {
    // Disallow hardcoded px values in margin/padding declarations
    // (media query expressions like `min-width: 640px` are not margin/padding rules)
    const pxMarginPattern = /(?:margin|padding)(?:-\w+)?\s*:[^;]*\d+px/
    expect(globalsCss, 'globals.css 含写死的像素边距').not.toMatch(pxMarginPattern)
    expect(headerCss, 'SiteHeader.module.css 含写死的像素边距').not.toMatch(pxMarginPattern)
  })

  it('页面正文与页眉对齐 / 页眉外层保留背景色与下边线（site-shell 配色取值）', () => {
    expect(headerCss).toContain('background-color: var(--surface)')
    // Exact value asserted so the full token form is enforced (site-shell spec).
    expect(headerCss).toContain('border-bottom: 1px solid var(--border)')
  })
})
