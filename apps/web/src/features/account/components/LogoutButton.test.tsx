import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import React from 'react'

vi.mock('@/features/account/actions/logout', () => ({
  logoutAction: vi.fn(),
}))

describe('LogoutButton', () => {
  it('「退出登录」というテキストのボタンをフォーム内に持つ', async () => {
    const { LogoutButton } = await import('./LogoutButton')
    const { getByRole, getByText } = render(<LogoutButton />)
    const button = getByRole('button', { name: '退出登录' })
    expect(button).toBeInTheDocument()
    // button must be inside a form
    expect(button.closest('form')).not.toBeNull()
    // text matches exactly
    expect(getByText('退出登录')).toBeInTheDocument()
  })

  it('ボタンのクリック可能領域は 24×24 CSS px 以上（トークン経由のクラスで参照）', async () => {
    // 1. Read CSS source and assert the token-based sizing declarations are present.
    //    This test fails if height / min-width are removed or changed to a non-token value.
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    // process.cwd() = apps/web when vitest runs via `pnpm --dir apps/web exec vitest`
    const cssPath = join(process.cwd(), 'src/features/account/components/logout-button.module.css')
    const css = readFileSync(cssPath, 'utf-8')
    expect(css).toMatch(/height\s*:\s*var\(--control-height\)/)
    expect(css).toMatch(/min-width\s*:\s*var\(--control-height\)/)

    // 2. Rendered button must carry the CSS module class (proves the class is applied).
    const { LogoutButton } = await import('./LogoutButton')
    const { getByRole } = render(<LogoutButton />)
    const button = getByRole('button', { name: '退出登录' })
    // CSS modules in Vitest preserve the original class name in the className string.
    expect(button.className).toMatch(/button/)
  })
})
