import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Mock the action module so we can control it in tests
vi.mock('@/features/account/actions/login', () => ({
  loginAction: vi.fn(),
}))

import { loginAction } from '@/features/account/actions/login'
import { LoginForm } from './LoginForm'
import type { FormFailure } from '@/features/account/types'
import { RESET_DONE_MESSAGE } from '@/features/account/reset-copy'

function renderForm(props?: { next?: string; notice?: 'login-required' | 'password-reset' }) {
  return render(<LoginForm {...props} />)
}

beforeEach(() => {
  vi.mocked(loginAction).mockReset()
})

describe('显示与隐藏密码', () => {
  it('粘贴 abc12345 后点「显示密码」，input type 变 text，按钮文字变「隐藏密码」', async () => {
    const user = userEvent.setup()
    renderForm()
    const passwordInput = screen.getByLabelText('密码')
    // Paste into the password field
    await user.click(passwordInput)
    await user.paste('abc12345')
    // Toggle visibility
    await user.click(screen.getByRole('button', { name: '显示密码' }))
    expect(passwordInput).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: '隐藏密码' })).toBeInTheDocument()
  })

  it('再次点击「隐藏密码」，input type 恢复为 password', async () => {
    const user = userEvent.setup()
    renderForm()
    const passwordInput = screen.getByLabelText('密码')
    await user.click(screen.getByRole('button', { name: '显示密码' }))
    await user.click(screen.getByRole('button', { name: '隐藏密码' }))
    expect(passwordInput).toHaveAttribute('type', 'password')
  })
})

describe('输入为空时不发请求', () => {
  it('邮箱为空点「登录」→ 邮箱框下方出现错误提示、aria-invalid、焦点在邮箱框、动作未被调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('button', { name: '登录' }))

    const emailInput = screen.getByLabelText('邮箱')
    expect(emailInput).toHaveAttribute('aria-invalid', 'true')
    const descId = emailInput.getAttribute('aria-describedby')
    expect(descId).toBeTruthy()
    expect(document.getElementById(descId!)?.textContent).toBe('请输入正确的邮箱地址')
    expect(emailInput).toHaveFocus()
    expect(vi.mocked(loginAction)).not.toHaveBeenCalled()
  })

  it('邮箱正确、密码为空 → 密码框出现「请输入密码」', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '登录' }))

    const passwordInput = screen.getByLabelText('密码')
    expect(passwordInput).toHaveAttribute('aria-invalid', 'true')
    const descId = passwordInput.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe('请输入密码')
    expect(vi.mocked(loginAction)).not.toHaveBeenCalled()
  })
})

describe('字段与 label', () => {
  it('邮箱框有 label，autocomplete 为 "email"', () => {
    renderForm()
    const emailInput = screen.getByLabelText('邮箱')
    expect(emailInput).toHaveAttribute('autocomplete', 'email')
  })

  it('密码框有 label，autocomplete 为 "current-password"', () => {
    renderForm()
    const passwordInput = screen.getByLabelText('密码')
    expect(passwordInput).toHaveAttribute('autocomplete', 'current-password')
  })
})

describe('错误提示条', () => {
  it('动作返回失败时显示 role="alert" 的提示条', async () => {
    const user = userEvent.setup()
    const failure: FormFailure = { ok: false, message: '邮箱或密码错误' }
    // The mock will be called once and return the failure
    vi.mocked(loginAction).mockResolvedValueOnce(failure)

    renderForm()
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('密码'), 'wrongpw')

    await user.click(screen.getByRole('button', { name: '登录' }))

    // Wait for the action result to propagate
    await screen.findByRole('alert')
    expect(screen.getByRole('alert')).toHaveTextContent('邮箱或密码错误')
  })

  it('动作返回失败后两个输入框内容保留', async () => {
    const user = userEvent.setup()
    const failure: FormFailure = { ok: false, message: '邮箱或密码错误' }
    vi.mocked(loginAction).mockResolvedValueOnce(failure)

    renderForm()
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('密码'), 'wrongpw')
    await user.click(screen.getByRole('button', { name: '登录' }))

    await screen.findByRole('alert')
    expect(screen.getByLabelText('邮箱')).toHaveValue('alice@example.com')
    expect(screen.getByLabelText('密码')).toHaveValue('wrongpw')
  })
})

describe('notice="login-required"', () => {
  it('显示「需要登录后才能访问该页面」', () => {
    renderForm({ notice: 'login-required' })
    expect(screen.getByText('需要登录后才能访问该页面')).toBeInTheDocument()
  })
})

describe('按钮', () => {
  it('页面里只有一个主要按钮「登录」', () => {
    renderForm()
    const buttons = screen.getAllByRole('button', { name: '登录' })
    expect(buttons).toHaveLength(1)
  })
})

describe('登录页与注册页互通 / 登录页有注册入口', () => {
  it('表单下方出现「还没有账号？」文字和指向 /register 的「去注册」链接', () => {
    renderForm()
    expect(screen.getByText(/还没有账号？/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: '去注册' })
    expect(link).toHaveAttribute('href', '/register')
  })
})

describe('登录页与注册页互通 / 注册入口保留来源页', () => {
  it('next="/account" 时，「去注册」链接是 /register?next=%2Faccount', () => {
    renderForm({ next: '/account' })
    const link = screen.getByRole('link', { name: '去注册' })
    expect(link).toHaveAttribute('href', '/register?next=%2Faccount')
  })
})

describe('登录页提供忘记密码入口 / 登录页有忘记密码入口', () => {
  it('表单之后有指向 /forgot-password 的「忘记密码？」链接', () => {
    renderForm()
    const link = screen.getByRole('link', { name: '忘记密码？' })
    expect(link).toHaveAttribute('href', '/forgot-password')
  })
})

describe('登录页提供忘记密码入口 / 入口保留来源页', () => {
  it('next="/account" 时，「忘记密码？」链接是 /forgot-password?next=%2Faccount', () => {
    renderForm({ next: '/account' })
    const link = screen.getByRole('link', { name: '忘记密码？' })
    expect(link).toHaveAttribute('href', '/forgot-password?next=%2Faccount')
  })
})

describe('登录页提供忘记密码入口 / 文档顺序', () => {
  it('「忘记密码？」链接在「登录」按钮之后、「去注册」链接之前', () => {
    renderForm()
    const submitBtn = screen.getByRole('button', { name: '登录' })
    const forgotLink = screen.getByRole('link', { name: '忘记密码？' })
    const registerLink = screen.getByRole('link', { name: '去注册' })
    // DOCUMENT_POSITION_FOLLOWING = 4: target is after the reference node
    expect(
      submitBtn.compareDocumentPosition(forgotLink) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      forgotLink.compareDocumentPosition(registerLink) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})

describe('[Review Focus 2] 双击防重', () => {
  it('慢响应下连点两次「登录」，动作只被调用 1 次', async () => {
    const user = userEvent.setup()
    // Never-resolving promise keeps isPending = true, so submittingRef stays true
    vi.mocked(loginAction).mockImplementation(() => new Promise<null>(() => {}))

    renderForm()
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('密码'), 'abc12345')

    const submitBtn = screen.getByRole('button', { name: '登录' })

    // First click starts the action
    await user.click(submitBtn)
    // Second click should be blocked by submittingRef guard
    await user.click(submitBtn)

    expect(vi.mocked(loginAction)).toHaveBeenCalledTimes(1)
  })
})

describe('重置成功后回到登录页 / notice="password-reset"', () => {
  it('显示 RESET_DONE_MESSAGE，不显示「需要登录后才能访问该页面」', () => {
    renderForm({ notice: 'password-reset' })
    expect(screen.getByText(RESET_DONE_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByText('需要登录后才能访问该页面')).toBeNull()
  })

  it('有 role="status" 的元素包含 RESET_DONE_MESSAGE', () => {
    renderForm({ notice: 'password-reset' })
    const statusEl = screen.getByRole('status')
    expect(statusEl).toHaveTextContent(RESET_DONE_MESSAGE)
  })

  it('notice="password-reset" 且 next="/account" 时仍只显示 RESET_DONE_MESSAGE', () => {
    renderForm({ notice: 'password-reset', next: '/account' })
    expect(screen.getByText(RESET_DONE_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByText('需要登录后才能访问该页面')).toBeNull()
  })

  it('notice 缺失时不显示 RESET_DONE_MESSAGE', () => {
    renderForm()
    expect(screen.queryByText(RESET_DONE_MESSAGE)).toBeNull()
  })

  it('notice="login-required" 时不显示 RESET_DONE_MESSAGE', () => {
    renderForm({ notice: 'login-required' })
    expect(screen.queryByText(RESET_DONE_MESSAGE)).toBeNull()
    expect(screen.getByText('需要登录后才能访问该页面')).toBeInTheDocument()
  })
})
