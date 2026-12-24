// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

const SRC_DIR = join(import.meta.dirname, '..')
const FORM_CSS = join(SRC_DIR, 'components/form/form.module.css')
const ACCOUNT_FORM_CSS = join(SRC_DIR, 'features/account/components/account-form.module.css')

describe('认证页面的外观与小屏表现 / 表单样式守卫', () => {
  it('form.module.css — 聚焦态无 box-shadow（设计基线 §4 零阴影，焦点环由 outline 承担）', () => {
    const css = readFileSync(FORM_CSS, 'utf-8')
    // Allow box-shadow: none, disallow any other box-shadow declaration
    const decls = (css.match(/box-shadow\s*:[^;]+;/g) ?? []).filter(
      (d) => !/box-shadow\s*:\s*none/.test(d),
    )
    expect(
      decls,
      'form.module.css must not contain non-none box-shadow (design.md §4 zero shadows)',
    ).toHaveLength(0)
  })

  it('form.module.css — 字段错误使用 var(--text-sm)，不使用 var(--text-xs)（设计基线 §3）', () => {
    const css = readFileSync(FORM_CSS, 'utf-8')
    // W1: --text-xs must not appear (11px is only for badges/indicators, not readable text)
    expect(
      css,
      'form.module.css must not use --text-xs (use --text-sm for readable error text, design.md §3)',
    ).not.toContain('--text-xs')
    // W1: field error must use var(--text-sm)
    expect(css, 'form.module.css field error must use font-size: var(--text-sm)').toContain(
      'font-size: var(--text-sm)',
    )
  })

  it('account-form.module.css — 无 --text-xs 用法（设计基线 §3）', () => {
    const css = readFileSync(ACCOUNT_FORM_CSS, 'utf-8')
    expect(css, 'account-form.module.css must not use --text-xs (design.md §3)').not.toContain(
      '--text-xs',
    )
  })

  it('account-form.module.css — 聚焦态无 box-shadow（设计基线 §4 零阴影，焦点环由 outline 承担）', () => {
    const css = readFileSync(ACCOUNT_FORM_CSS, 'utf-8')
    // Allow box-shadow: none, disallow any other box-shadow declaration
    const decls = (css.match(/box-shadow\s*:[^;]+;/g) ?? []).filter(
      (d) => !/box-shadow\s*:\s*none/.test(d),
    )
    expect(
      decls,
      'account-form.module.css must not contain non-none box-shadow (design.md §4 zero shadows)',
    ).toHaveLength(0)
  })

  it('account-form.module.css — 勾选框错误态使用 var(--danger) 边框', () => {
    const css = readFileSync(ACCOUNT_FORM_CSS, 'utf-8')
    expect(css, '[data-invalid] rule must use var(--danger) for border-color').toMatch(
      /\[data-invalid=['"]true['"]\][^}]*border-color:\s*var\(--danger\)/,
    )
    expect(css, 'fieldError class must be removed (spec §task-3)').not.toContain('fieldError')
  })
})
