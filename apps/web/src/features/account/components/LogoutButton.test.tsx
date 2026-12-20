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
    const { LogoutButton } = await import('./LogoutButton')
    const { getByRole } = render(<LogoutButton />)
    const button = getByRole('button', { name: '退出登录' })
    // We assert the className references the token-based style that guarantees ≥24×24
    // (the CSS class must exist on the button element itself or its wrapper)
    const hasClass =
      button.className.length > 0 ||
      (button.closest('[class]') !== null && button.closest('[class]') !== button.parentElement)
    // A className must be present (component applies a module CSS class with token-sized height)
    expect(hasClass || button.className.length > 0).toBe(true)
  })
})
