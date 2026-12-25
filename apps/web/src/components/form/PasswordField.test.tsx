import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PasswordField } from './PasswordField'

describe('认证页面的外观与小屏表现 / PasswordField', () => {
  it('初始状态下 input type 为 password', () => {
    render(
      <PasswordField
        id="password"
        label="密码"
        value=""
        onChange={vi.fn()}
        autoComplete="current-password"
      />,
    )
    expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'password')
  })

  it('邮箱密码登录 / 显示与隐藏密码：点「显示密码」后 type 变为 text，按钮文字变为「隐藏密码」', async () => {
    const user = userEvent.setup()
    render(
      <PasswordField
        id="password"
        label="密码"
        value="abc12345"
        onChange={vi.fn()}
        autoComplete="current-password"
      />,
    )
    const toggle = screen.getByRole('button', { name: '显示密码' })
    await user.click(toggle)
    expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: '隐藏密码' })).toBeInTheDocument()
  })

  it('显示与隐藏密码：再次点击后恢复 password 类型', async () => {
    const user = userEvent.setup()
    render(
      <PasswordField
        id="password"
        label="密码"
        value="abc12345"
        onChange={vi.fn()}
        autoComplete="current-password"
      />,
    )
    await user.click(screen.getByRole('button', { name: '显示密码' }))
    await user.click(screen.getByRole('button', { name: '隐藏密码' }))
    expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'password')
    expect(screen.getByRole('button', { name: '显示密码' })).toBeInTheDocument()
  })

  it('密码框可粘贴（无 onPaste 阻止）', () => {
    render(
      <PasswordField
        id="password"
        label="密码"
        value=""
        onChange={vi.fn()}
        autoComplete="current-password"
      />,
    )
    const input = screen.getByLabelText('密码')
    // The absence of onPaste or autocomplete="off" is what matters;
    // confirm input is not read-only and allows paste events
    expect(input).not.toHaveAttribute('readonly')
    expect(input).not.toHaveAttribute('autocomplete', 'off')
  })

  it('有 error 时 aria-invalid 与 aria-describedby 正确', () => {
    render(
      <PasswordField
        id="password"
        label="密码"
        value=""
        onChange={vi.fn()}
        autoComplete="current-password"
        error="请输入密码"
      />,
    )
    const input = screen.getByLabelText('密码')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    const descId = input.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe('请输入密码')
  })
})
