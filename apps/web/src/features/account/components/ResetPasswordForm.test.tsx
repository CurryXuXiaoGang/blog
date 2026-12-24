import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SendResetCodeResult } from '@/features/account/actions/send-reset-code'
import type { FormFailure } from '@/features/account/types'

// ── Mock setup ─────────────────────────────────────────────────────────────

vi.mock('@/features/account/actions/send-reset-code', () => ({
  sendResetCodeAction: vi.fn(),
}))

vi.mock('@/features/account/actions/reset-password', () => ({
  resetPasswordAction: vi.fn(),
}))

import { sendResetCodeAction } from '@/features/account/actions/send-reset-code'
import { resetPasswordAction } from '@/features/account/actions/reset-password'
import { RESET_CODE_SENT_MESSAGE } from '@/features/account/reset-copy'

// ── Scroll / matchMedia stub state ────────────────────────────────────────

interface ScrollCall {
  element: Element
  arg: boolean | ScrollIntoViewOptions | undefined
  hintInDom: boolean
}

let scrollIntoViewCalls: ScrollCall[] = []
let prefersReducedMotion = false
let savedScrollIntoView: Element['scrollIntoView']
let savedMatchMedia: Window['matchMedia']

beforeEach(() => {
  vi.mocked(sendResetCodeAction).mockReset()
  vi.mocked(resetPasswordAction).mockReset()

  scrollIntoViewCalls = []
  savedScrollIntoView = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = vi.fn(function (
    this: Element,
    arg?: boolean | ScrollIntoViewOptions,
  ) {
    scrollIntoViewCalls.push({
      element: this,
      arg,
      hintInDom: !!this.querySelector('[role="alert"]'),
    })
  }) as unknown as Element['scrollIntoView']

  prefersReducedMotion = false
  savedMatchMedia = window.matchMedia
  window.matchMedia = vi.fn(
    (query: string) =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)' ? prefersReducedMotion : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => true),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }) as unknown as MediaQueryList,
  ) as unknown as Window['matchMedia']
})

afterEach(() => {
  Element.prototype.scrollIntoView = savedScrollIntoView
  window.matchMedia = savedMatchMedia
  vi.useRealTimers()
})

import { ResetPasswordForm } from './ResetPasswordForm'

// ── Helpers ────────────────────────────────────────────────────────────────

function renderForm(props?: { next?: string }) {
  return render(<ResetPasswordForm {...props} />)
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('忘记密码页的内容与访问 / 访客看到的重置表单', () => {
  it('自上而下有标签为「邮箱」「验证码」「新密码」的三个输入框', () => {
    renderForm()
    // email and code are textbox; newPassword is password type (not textbox)
    const emailInput = screen.getByLabelText('邮箱', { exact: true })
    const codeInput = screen.getByLabelText('验证码', { exact: true })
    expect(emailInput).toBeInTheDocument()
    expect(codeInput).toBeInTheDocument()
    // newPassword field has type=password initially
    const newPasswordInput = screen.getByLabelText('新密码', { exact: true })
    expect(newPasswordInput).toBeInTheDocument()
    // Order: email before code, code before newPassword
    expect(
      emailInput.compareDocumentPosition(codeInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      codeInput.compareDocumentPosition(newPasswordInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('「邮箱」输入框 autocomplete 为 "email"', () => {
    renderForm()
    expect(screen.getByLabelText('邮箱', { exact: true })).toHaveAttribute('autocomplete', 'email')
  })

  it('「验证码」输入框 autocomplete 为 "one-time-code"', () => {
    renderForm()
    expect(screen.getByLabelText('验证码', { exact: true })).toHaveAttribute(
      'autocomplete',
      'one-time-code',
    )
  })

  it('「新密码」输入框 autocomplete 为 "new-password"', () => {
    renderForm()
    expect(screen.getByLabelText('新密码', { exact: true })).toHaveAttribute(
      'autocomplete',
      'new-password',
    )
  })

  it('有按钮「获取验证码」（type="button"）', () => {
    renderForm()
    const btn = screen.getByRole('button', { name: '获取验证码' })
    expect(btn).toBeInTheDocument()
    expect(btn).toHaveAttribute('type', 'button')
  })

  it('有按钮「重置密码」（type="submit"）', () => {
    renderForm()
    const btn = screen.getByRole('button', { name: '重置密码' })
    expect(btn).toBeInTheDocument()
    expect(btn).toHaveAttribute('type', 'submit')
  })

  it('页面上没有复选框', () => {
    renderForm()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('点击「显示密码」后「新密码」输入框 type 变为 text，按钮名称变为「隐藏密码」', async () => {
    const user = userEvent.setup()
    renderForm()
    const newPasswordInput = screen.getByLabelText('新密码', { exact: true })
    expect(newPasswordInput).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: '显示密码' }))
    expect(newPasswordInput).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: '隐藏密码' })).toBeInTheDocument()
  })
})

describe('忘记密码页的内容与访问 / 返回登录保留来源页', () => {
  it('无 next 时「返回登录」链接指向 /login', () => {
    renderForm()
    const link = screen.getByRole('link', { name: '返回登录' })
    expect(link).toHaveAttribute('href', '/login')
  })

  it('next="/account" 时「返回登录」链接指向 /login?next=%2Faccount', () => {
    renderForm({ next: '/account' })
    const link = screen.getByRole('link', { name: '返回登录' })
    expect(link).toHaveAttribute('href', '/login?next=%2Faccount')
  })
})

describe('发送重置密码验证码 / 发送成功后进入冷却', () => {
  it('成功后 RESET_CODE_SENT_MESSAGE 出现在 .codeRow 的下一个兄弟元素里，按钮倒计时后恢复', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    vi.mocked(sendResetCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })

    renderForm()
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.getByText(RESET_CODE_SENT_MESSAGE)).toBeInTheDocument()

    // aria-disabled, not disabled: a disabled button drops focus to BODY in Chromium (design D5)
    const btn = screen.getByRole('button', { name: '60 秒后重发' })
    expect(btn).toHaveAttribute('aria-disabled', 'true')
    expect(btn).not.toHaveAttribute('disabled')

    // The success message is the next sibling of .codeRow
    const codeRow = btn.parentElement!
    expect(codeRow.nextElementSibling?.textContent).toContain(RESET_CODE_SENT_MESSAGE)

    // Advance 1 second
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.getByRole('button', { name: '59 秒后重发' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )

    // Advance to end of countdown
    act(() => {
      vi.advanceTimersByTime(59000)
    })
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })

  it('冷却期间点击「N 秒后重发」不会再调用发送动作，提示与倒计时保持不变', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    vi.mocked(sendResetCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })

    renderForm()
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(vi.mocked(sendResetCodeAction)).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: '60 秒后重发' }))
    await act(async () => {
      await Promise.resolve()
    })

    expect(vi.mocked(sendResetCodeAction)).toHaveBeenCalledTimes(1)
    expect(screen.getByText(RESET_CODE_SENT_MESSAGE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '60 秒后重发' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })
})

describe('发送重置密码验证码 / 邮箱格式错误', () => {
  it('输入 alice@ 点击后邮箱输入框下方出现提示、焦点在邮箱输入框、动作未调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    expect(screen.getByLabelText('邮箱', { exact: true })).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('邮箱', { exact: true })).toHaveFocus()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(vi.mocked(sendResetCodeAction)).not.toHaveBeenCalled()
  })
})

describe('发送重置密码验证码 / 请求过于频繁', () => {
  it('失败返回 retryAfterSeconds:40 时提示在按钮行下方、按钮文字「40 秒后重发」', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    } satisfies SendResetCodeResult)

    renderForm()
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    const btn = screen.getByRole('button', { name: '40 秒后重发' })
    expect(btn).toHaveAttribute('aria-disabled', 'true')
    expect(btn).not.toHaveAttribute('disabled')

    // Alert is next sibling of .codeRow (button's parent)
    const codeRow = btn.parentElement!
    const sibling = codeRow.nextElementSibling
    expect(sibling?.querySelector('[role="alert"]') ?? sibling).not.toBeNull()
  })
})

describe('发送重置密码验证码 / 每小时发送次数用尽', () => {
  it('retryAfterSeconds:1800 时按钮文字仍为「获取验证码」且无倒计时', async () => {
    const user = userEvent.setup()

    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '该邮箱发送验证码次数过多，请稍后再试',
      retryAfterSeconds: 1800,
    } satisfies SendResetCodeResult)

    renderForm()
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('alert')
    expect(screen.getByRole('alert')).toHaveTextContent('该邮箱发送验证码次数过多，请稍后再试')
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.queryByText(/\d+ 秒后重发/)).toBeNull()
  })
})

describe('发送重置密码验证码 / 邮件发送失败时可立即重试', () => {
  it('503 失败时按钮不进入冷却、三个输入框内容保留', async () => {
    const user = userEvent.setup()

    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '邮件发送失败，请稍后重试',
    } satisfies SendResetCodeResult)

    renderForm()
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Abc12345!')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('alert')
    expect(screen.getByRole('alert')).toHaveTextContent('邮件发送失败，请稍后重试')

    expect(screen.getByLabelText('邮箱', { exact: true })).toHaveValue('alice@example.com')
    expect(screen.getByLabelText('验证码', { exact: true })).toHaveValue('123456')
    expect(screen.getByLabelText('新密码', { exact: true })).toHaveValue('Abc12345!')

    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })
})

describe('重置流程不泄露邮箱是否已注册 / 已注册邮箱发送验证码也不出现已注册提示', () => {
  it('页面上同时只有一个 alert，且没有「该邮箱已注册」「去登录」「未注册」', async () => {
    const user = userEvent.setup()

    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    } satisfies SendResetCodeResult)

    renderForm()
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('alert')

    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByText(/该邮箱已注册/)).toBeNull()
    expect(screen.queryByText(/去登录/)).toBeNull()
    expect(screen.queryByText(/未注册/)).toBeNull()
  })
})

describe('发送重置密码验证码 / 发送中不可重入', () => {
  it('连续点击两次只调用一次 sendResetCodeAction', async () => {
    let resolveCode!: (v: SendResetCodeResult) => void
    vi.mocked(sendResetCodeAction).mockReturnValue(
      new Promise<SendResetCodeResult>((resolve) => {
        resolveCode = resolve
      }),
    )

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')

    const btn = screen.getByRole('button', { name: '获取验证码' })
    await user.click(btn)
    await user.click(btn)

    expect(vi.mocked(sendResetCodeAction)).toHaveBeenCalledTimes(1)

    resolveCode({ ok: false, message: 'done' })
  })
})

describe('发送重置密码验证码 / 倒计时结束后状态播报被清空，再次发送会重新播报', () => {
  it('倒计时结束后 role="status" 容器为空，再次发送后容器再次含「验证码已发送」', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    vi.mocked(sendResetCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })

    renderForm()
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    const liveRegion = screen.getByRole('status')
    expect(liveRegion.textContent).toBe('验证码已发送')

    // Advance past full countdown
    act(() => {
      vi.advanceTimersByTime(60000)
    })

    // Live region must be cleared after countdown ends
    expect(liveRegion.textContent).toBe('')

    // Second send: live region must re-announce
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(liveRegion.textContent).toBe('验证码已发送')
  })
})

// ── Submit / 重置密码输入校验 ───────────────────────────────────────────────

describe('重置密码输入校验 / 邮箱格式错误时提交', () => {
  it('填写 alice@ 点击「重置密码」→ 邮箱输入框下方出现提示、焦点在邮箱框、动作未调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    const emailInput = screen.getByLabelText('邮箱', { exact: true })
    expect(emailInput).toHaveAttribute('aria-invalid', 'true')
    expect(emailInput).toHaveFocus()
    expect(vi.mocked(resetPasswordAction)).not.toHaveBeenCalled()
    // Error under email input
    const descId = emailInput.getAttribute('aria-describedby')
    expect(descId).toBeTruthy()
    expect(document.getElementById(descId!)?.textContent).toBe('请输入正确的邮箱地址')
  })
})

describe('重置密码输入校验 / 验证码不是 6 位数字', () => {
  it('验证码 12345 → 验证码输入框下方出现提示、焦点在验证码框、动作未调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '12345')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    const codeInput = screen.getByLabelText('验证码', { exact: true })
    expect(codeInput).toHaveAttribute('aria-invalid', 'true')
    expect(codeInput).toHaveFocus()
    expect(vi.mocked(resetPasswordAction)).not.toHaveBeenCalled()
  })
})

describe('重置密码输入校验 / 新密码过短', () => {
  it('新密码 abc1234 → 新密码输入框下方出现「密码至少需要 8 位」、焦点在新密码框、动作未调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'abc1234')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    const pwInput = screen.getByLabelText('新密码', { exact: true })
    expect(pwInput).toHaveAttribute('aria-invalid', 'true')
    expect(pwInput).toHaveFocus()
    expect(vi.mocked(resetPasswordAction)).not.toHaveBeenCalled()
    const descId = pwInput.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe('密码至少需要 8 位')
  })
})

describe('重置密码输入校验 / 新密码缺少数字', () => {
  it('新密码 abcdefgh → 「密码需要同时包含字母和数字」', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'abcdefgh')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    const pwInput = screen.getByLabelText('新密码', { exact: true })
    expect(pwInput).toHaveAttribute('aria-invalid', 'true')
    expect(vi.mocked(resetPasswordAction)).not.toHaveBeenCalled()
  })
})

describe('重置密码输入校验 / 新密码超过 64 位', () => {
  it('65 位密码 → 「密码最多 64 位」', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Abc1' + 'x'.repeat(61))
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    const pwInput = screen.getByLabelText('新密码', { exact: true })
    expect(pwInput).toHaveAttribute('aria-invalid', 'true')
    expect(vi.mocked(resetPasswordAction)).not.toHaveBeenCalled()
    const descId = pwInput.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe('密码最多 64 位')
  })
})

describe('重置密码输入校验 / 多个问题只提示第一个', () => {
  it('邮箱 alice@、验证码 123、密码 abc → 只报邮箱错误', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'abc')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    // Only the email error should appear
    const emailInput = screen.getByLabelText('邮箱', { exact: true })
    expect(emailInput).toHaveAttribute('aria-invalid', 'true')
    // Code and password inputs should NOT have errors
    expect(screen.getByLabelText('验证码', { exact: true })).not.toHaveAttribute('aria-invalid')
    expect(screen.getByLabelText('新密码', { exact: true })).not.toHaveAttribute('aria-invalid')
  })
})

describe('重置密码输入校验 / 恰好 8 位的新密码可以提交', () => {
  it('8 位密码调用了动作', async () => {
    vi.mocked(resetPasswordAction).mockResolvedValue({ ok: false, message: 'mock' } as FormFailure)

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Abc12345')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    await waitFor(() => {
      expect(vi.mocked(resetPasswordAction)).toHaveBeenCalledTimes(1)
    })
    const call = vi.mocked(resetPasswordAction).mock.calls[0]![0]
    expect(call.newPassword).toBe('Abc12345')
  })
})

describe('重置密码输入校验 / 恰好 64 位的新密码可以提交', () => {
  it('64 位密码调用了动作', async () => {
    vi.mocked(resetPasswordAction).mockResolvedValue({ ok: false, message: 'mock' } as FormFailure)

    const user = userEvent.setup()
    renderForm()

    const pw = 'Abc1' + 'x'.repeat(60)
    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), pw)
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    await waitFor(() => {
      expect(vi.mocked(resetPasswordAction)).toHaveBeenCalledTimes(1)
    })
    const call = vi.mocked(resetPasswordAction).mock.calls[0]![0]
    expect(call.newPassword).toBe(pw)
  })
})

describe('验证码前后的空白被去掉 / 重置页（表单层）', () => {
  it('验证码框填 " 123456 " 提交时动作收到 code: "123456"', async () => {
    vi.mocked(resetPasswordAction).mockResolvedValue({ ok: false, message: 'mock' } as FormFailure)

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), ' 123456 ')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    await waitFor(() => {
      expect(vi.mocked(resetPasswordAction)).toHaveBeenCalledTimes(1)
    })
    const call = vi.mocked(resetPasswordAction).mock.calls[0]![0]
    expect(call.code).toBe('123456')
  })

  it('验证码框填 "123 456" 时提示在验证码输入框下方且动作未调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123 456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    const codeInput = screen.getByLabelText('验证码', { exact: true })
    expect(codeInput).toHaveAttribute('aria-invalid', 'true')
    expect(vi.mocked(resetPasswordAction)).not.toHaveBeenCalled()
  })
})

describe('用验证码重置密码 / 验证码错误时不改变登录态', () => {
  it('动作返回失败后 FormAlert 在「重置密码」按钮前、三个输入框内容保留、按钮仍可点击', async () => {
    const failure: FormFailure = { ok: false, message: '验证码错误或已过期' }
    vi.mocked(resetPasswordAction).mockResolvedValue(failure)

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '000000')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    await screen.findByRole('alert')

    // Alert is adjacent sibling before the submit button
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('验证码错误或已过期')

    const submitBtn = screen.getByRole('button', { name: '重置密码' })
    // Alert should come before the submit button in document order
    expect(alert.compareDocumentPosition(submitBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // Input values preserved
    expect(screen.getByLabelText('邮箱', { exact: true })).toHaveValue('alice@example.com')
    expect(screen.getByLabelText('验证码', { exact: true })).toHaveValue('000000')
    expect(screen.getByLabelText('新密码', { exact: true })).toHaveValue('Newpass123')

    // Button still clickable
    expect(submitBtn).not.toHaveAttribute('aria-disabled', 'true')
    expect(submitBtn).not.toHaveAttribute('disabled')
  })
})

describe('用验证码重置密码 / 连续点击只发一次重置请求', () => {
  it('慢响应下连点两次「重置密码」，动作只被调用 1 次', async () => {
    let resolveAction!: (v: FormFailure) => void
    vi.mocked(resetPasswordAction).mockReturnValue(
      new Promise<FormFailure>((res) => {
        resolveAction = res
      }),
    )

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')

    const btn = screen.getByRole('button', { name: '重置密码' })
    await user.click(btn)

    // While pending the button is aria-disabled, not disabled, so it keeps focus (design D5)
    expect(btn).toHaveAttribute('aria-disabled', 'true')
    expect(btn).not.toHaveAttribute('disabled')

    await user.click(btn)

    expect(vi.mocked(resetPasswordAction)).toHaveBeenCalledTimes(1)

    resolveAction({ ok: false, message: 'done' })
  })

  it('提交进行中把验证码改坏后在输入框按 Enter，动作仍只调用 1 次且不弹出校验提示', async () => {
    let resolveAction!: (v: FormFailure) => void
    vi.mocked(resetPasswordAction).mockReturnValue(
      new Promise<FormFailure>((res) => {
        resolveAction = res
      }),
    )

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    // aria-disabled does not stop implicit submission, so handleSubmit itself must ignore it
    const codeInput = screen.getByLabelText('验证码', { exact: true })
    await user.clear(codeInput)
    await user.type(codeInput, '12{Enter}')

    expect(vi.mocked(resetPasswordAction)).toHaveBeenCalledTimes(1)
    expect(codeInput).not.toHaveAttribute('aria-invalid', 'true')

    resolveAction({ ok: false, message: 'done' })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '重置密码' })).not.toHaveAttribute(
        'aria-disabled',
        'true',
      )
    })
  })
})

describe('用验证码重置密码 / Enter 键等同于点击「重置密码」', () => {
  it('在「新密码」输入框按 Enter 与点击「重置密码」等价且只调用一次', async () => {
    vi.mocked(resetPasswordAction).mockResolvedValue({ ok: false, message: 'mock' } as FormFailure)

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(vi.mocked(resetPasswordAction)).toHaveBeenCalledTimes(1)
    })
  })
})

describe('重置页的提示就近显示并在小屏可见 / 滚动行为', () => {
  it('发送失败后 scrollIntoView 被调用一次，调用时提示已在 DOM，参数 { behavior: "smooth", block: "nearest" }，元素含「获取验证码」按钮', async () => {
    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    } satisfies SendResetCodeResult)

    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(scrollIntoViewCalls).toHaveLength(1)
    expect(scrollIntoViewCalls[0].arg).toEqual({ behavior: 'smooth', block: 'nearest' })
    expect(scrollIntoViewCalls[0].hintInDom).toBe(true)
    expect(
      scrollIntoViewCalls[0].element.contains(screen.getByRole('button', { name: '40 秒后重发' })),
    ).toBe(true)
  })

  it('reduce=true 时 scrollIntoView 以 { behavior: "auto", block: "nearest" } 被调', async () => {
    prefersReducedMotion = true
    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    } satisfies SendResetCodeResult)

    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(scrollIntoViewCalls).toHaveLength(1)
    expect(scrollIntoViewCalls[0].arg).toEqual({ behavior: 'auto', block: 'nearest' })
  })

  it('重置失败后对包含「重置密码」按钮与提示的组调用 scrollIntoView', async () => {
    vi.mocked(resetPasswordAction).mockResolvedValue({
      ok: false,
      message: '验证码错误或已过期',
    } as FormFailure)

    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    await screen.findByRole('alert')

    expect(scrollIntoViewCalls).toHaveLength(1)
    expect(scrollIntoViewCalls[0].arg).toEqual({ behavior: 'smooth', block: 'nearest' })
    expect(
      scrollIntoViewCalls[0].element.contains(screen.getByRole('button', { name: '重置密码' })),
    ).toBe(true)
    expect(scrollIntoViewCalls[0].hintInDom).toBe(true)
  })

  it('焦点仍在「获取验证码」按钮上（发送失败后 scrollIntoView 不移焦点）', async () => {
    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    } satisfies SendResetCodeResult)

    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    // The button text changes to "40 秒後重發" after failure + cooldown starts; focus stays on same DOM node
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '40 秒后重发' }))
  })

  it('没有提示时不调用 scrollIntoView', () => {
    renderForm()
    expect(scrollIntoViewCalls).toHaveLength(0)
  })

  it('同一提示连续出现两次时 scrollIntoView 被调用两次', async () => {
    vi.mocked(sendResetCodeAction).mockResolvedValue({
      ok: false,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    } satisfies SendResetCodeResult)

    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderForm()

    await user.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(scrollIntoViewCalls).toHaveLength(1)

    // Advance past cooldown so button is clickable again
    act(() => {
      vi.advanceTimersByTime(40000)
    })

    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(scrollIntoViewCalls).toHaveLength(2)
  })
})

describe('重置页的提示就近显示并在小屏可见 / 重置失败的提示紧邻重置按钮', () => {
  it('动作失败后页面同时只有一个 alert（发码提示被清除）', async () => {
    // First trigger a code-sent success notice
    vi.mocked(sendResetCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })

    const user = userEvent.setup()
    vi.useFakeTimers()
    const fakeUser = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    renderForm()
    await fakeUser.type(screen.getByLabelText('邮箱', { exact: true }), 'alice@example.com')
    await fakeUser.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    // Code sent notice is shown
    expect(screen.queryByText(RESET_CODE_SENT_MESSAGE)).toBeInTheDocument()

    vi.useRealTimers()

    // Now mock a failure on submit
    const failure: FormFailure = { ok: false, message: '验证码错误或已过期' }
    vi.mocked(resetPasswordAction).mockResolvedValue(failure)

    await user.type(screen.getByLabelText('验证码', { exact: true }), '123456')
    await user.type(screen.getByLabelText('新密码', { exact: true }), 'Newpass123')
    await user.click(screen.getByRole('button', { name: '重置密码' }))

    await screen.findByRole('alert')

    // Only one alert
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    // Code sent notice is gone
    expect(screen.queryByText(RESET_CODE_SENT_MESSAGE)).not.toBeInTheDocument()
  })
})
