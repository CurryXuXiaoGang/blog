import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SendCodeResult } from '@/features/account/actions/send-code'
import type { FormFailure } from '@/features/account/types'
import { AGREEMENT_REQUIRED_MESSAGE } from '@/features/account/validation'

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

// ── Mock setup ─────────────────────────────────────────────────────────────

vi.mock('@/features/account/actions/send-code', () => ({
  sendCodeAction: vi.fn(),
}))

vi.mock('@/features/account/actions/register', () => ({
  registerAction: vi.fn(),
}))

import { sendCodeAction } from '@/features/account/actions/send-code'
import { registerAction } from '@/features/account/actions/register'
import { RegisterForm } from './RegisterForm'

// ── Helpers ────────────────────────────────────────────────────────────────

function renderForm(props?: { next?: string }) {
  return render(<RegisterForm {...props} />)
}

function fillValidForm(emailValue = 'alice@example.com') {
  fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: emailValue } })
  fireEvent.change(screen.getByLabelText('验证码'), { target: { value: '123456' } })
  fireEvent.change(screen.getByLabelText('昵称'), { target: { value: '小艾' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'Abc12345!' } })
  fireEvent.click(screen.getByRole('checkbox'))
}

beforeEach(() => {
  vi.mocked(sendCodeAction).mockReset()
  vi.mocked(registerAction).mockReset()

  scrollIntoViewCalls = []
  savedScrollIntoView = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = vi.fn(function (
    this: Element,
    arg?: boolean | ScrollIntoViewOptions,
  ) {
    scrollIntoViewCalls.push({
      element: this,
      arg,
      hintInDom: !!document.getElementById('agreement-hint'),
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
})

// ── Tests ──────────────────────────────────────────────────────────────────

describe('Tab 顺序与 autocomplete', () => {
  it('Tab 顺序为邮箱、验证码、「获取验证码」、昵称、密码、协议勾选、「注册并登录」', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.tab()
    expect(screen.getByLabelText('邮箱')).toHaveFocus()

    await user.tab()
    expect(screen.getByLabelText('验证码')).toHaveFocus()

    await user.tab()
    expect(screen.getByRole('button', { name: '获取验证码' })).toHaveFocus()

    await user.tab()
    expect(screen.getByLabelText('昵称')).toHaveFocus()

    await user.tab()
    expect(screen.getByLabelText('密码')).toHaveFocus()

    // Skip the show/hide toggle inside PasswordField
    await user.tab()

    // Tab to checkbox (might need to skip legal links)
    let found = false
    for (let i = 0; i < 4 && !found; i++) {
      if (document.activeElement === screen.getByRole('checkbox')) {
        found = true
      } else {
        await user.tab()
      }
    }
    expect(screen.getByRole('checkbox')).toHaveFocus()

    // Tab through legal links to submit
    let submitFound = false
    for (let i = 0; i < 4 && !submitFound; i++) {
      await user.tab()
      if (document.activeElement === screen.getByRole('button', { name: '注册并登录' })) {
        submitFound = true
      }
    }
    expect(screen.getByRole('button', { name: '注册并登录' })).toHaveFocus()
  })

  it('邮箱框 autocomplete 为 "email"', () => {
    renderForm()
    expect(screen.getByLabelText('邮箱')).toHaveAttribute('autocomplete', 'email')
  })

  it('验证码框 autocomplete 为 "one-time-code"', () => {
    renderForm()
    expect(screen.getByLabelText('验证码')).toHaveAttribute('autocomplete', 'one-time-code')
  })

  it('密码框 autocomplete 为 "new-password"', () => {
    renderForm()
    expect(screen.getByLabelText('密码')).toHaveAttribute('autocomplete', 'new-password')
  })
})

describe('注册须同意协议 / 未勾选时请求验证码', () => {
  it('提示出现在按钮行下方、仅一条 alert、aria 属性正确、焦点在复选框、sendCodeAction 未调用、按钮不 disabled', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    expect(screen.getAllByText(AGREEMENT_REQUIRED_MESSAGE)).toHaveLength(1)

    const hintEl = document.getElementById('agreement-hint')
    expect(hintEl).not.toBeNull()
    const codeRow = screen.getByRole('button', { name: '获取验证码' }).parentElement!
    expect(codeRow.nextElementSibling).toBe(hintEl)
    expect(within(hintEl!).getByRole('alert')).toBeInTheDocument()

    const checkbox = screen.getByRole('checkbox')
    expect(checkbox).toHaveAttribute('aria-invalid', 'true')
    expect(checkbox).toHaveAttribute('aria-describedby', 'agreement-hint')
    expect(checkbox).toHaveFocus()
    expect(vi.mocked(sendCodeAction)).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute('aria-disabled')
  })

  it('邮箱留空、未勾选时请求验证码，提示是协议文案而不是邮箱提示', async () => {
    const user = userEvent.setup()
    renderForm()

    // Leave email empty, leave checkbox unchecked
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    expect(screen.getByText(AGREEMENT_REQUIRED_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByText('请输入正确的邮箱地址')).toBeNull()
    expect(vi.mocked(sendCodeAction)).not.toHaveBeenCalled()
  })

  it('服务端返回 field:agreed 时提示同样出现在按钮行下方', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: AGREEMENT_REQUIRED_MESSAGE,
      field: 'agreed',
    })
    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('alert')

    const hintEl = document.getElementById('agreement-hint')
    expect(hintEl).not.toBeNull()
    const codeRow = screen.getByRole('button', { name: '获取验证码' }).parentElement!
    expect(codeRow.nextElementSibling).toBe(hintEl)
    expect(within(hintEl!).getByRole('alert')).toBeInTheDocument()
  })
})

describe('注册须同意协议 / 未勾选时提交注册', () => {
  it('提示在勾选行内 label 之后、仅一条 alert、aria 正确、焦点在勾选框、动作未调用、按钮不 disabled', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码'), '123456')
    await user.type(screen.getByLabelText('密码'), 'Abc12345!')
    await user.click(screen.getByRole('button', { name: '注册并登录' }))

    const checkbox = screen.getByRole('checkbox')
    const label = checkbox.closest('label')!
    const hintEl = document.getElementById('agreement-hint')
    expect(hintEl).not.toBeNull()
    expect(hintEl!.parentElement).toBe(label.parentElement)
    const siblings = Array.from(label.parentElement!.children)
    expect(siblings.indexOf(label)).toBeLessThan(siblings.indexOf(hintEl!))
    expect(within(hintEl!).getByRole('alert')).toBeInTheDocument()
    expect(screen.getAllByText(AGREEMENT_REQUIRED_MESSAGE)).toHaveLength(1)
    expect(checkbox).toHaveAttribute('aria-invalid', 'true')
    expect(checkbox).toHaveAttribute('aria-describedby', 'agreement-hint')
    expect(vi.mocked(registerAction)).not.toHaveBeenCalled()
    expect(checkbox).toHaveFocus()
    expect(screen.getByRole('button', { name: '注册并登录' })).not.toBeDisabled()
  })
})

describe('注册须同意协议 / 先后点击两个按钮时提示只在最后一处', () => {
  it('先点「获取验证码」再点「注册并登录」，提示移到勾选行内且总数为 1', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    const codeRow = screen.getByRole('button', { name: '获取验证码' }).parentElement!
    expect(codeRow.nextElementSibling).toBe(document.getElementById('agreement-hint'))

    await user.click(screen.getByRole('button', { name: '注册并登录' }))

    const checkbox = screen.getByRole('checkbox')
    const label = checkbox.closest('label')!
    const hintEl = document.getElementById('agreement-hint')
    expect(hintEl).not.toBeNull()
    expect(hintEl!.parentElement).toBe(label.parentElement)
    const siblings = Array.from(label.parentElement!.children)
    expect(siblings.indexOf(label)).toBeLessThan(siblings.indexOf(hintEl!))
    expect(screen.getAllByText(AGREEMENT_REQUIRED_MESSAGE)).toHaveLength(1)
  })
})

describe('注册须同意协议 / 勾选后错误态与提示消失', () => {
  it('点「获取验证码」后勾选复选框，提示与错误态消失，sendCodeAction 未调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox'))

    expect(screen.queryByRole('alert')).toBeNull()
    const checkbox = screen.getByRole('checkbox')
    expect(checkbox).not.toHaveAttribute('aria-invalid')
    expect(checkbox).not.toHaveAttribute('aria-describedby')
    expect(vi.mocked(sendCodeAction)).not.toHaveBeenCalled()
  })

  it('勾选后立刻再点「获取验证码」，sendCodeAction 被调用一次且页面无 alert', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(vi.mocked(sendCodeAction)).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('勾选再取消勾选，无 aria-invalid、无提示', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('checkbox'))

    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('提示显示期间在邮箱框输入文字，提示仍在', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('button', { name: '获取验证码' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')

    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})

describe('注册输入校验 / 密码过短', () => {
  it('提示挂在密码框下方，焦点在密码框，aria-invalid="true"', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码'), '123456')
    await user.type(screen.getByLabelText('昵称'), '小艾')
    await user.type(screen.getByLabelText('密码'), 'abc1234')
    await user.click(screen.getByRole('button', { name: '注册并登录' }))

    const passwordInput = screen.getByLabelText('密码')
    expect(passwordInput).toHaveAttribute('aria-invalid', 'true')
    expect(passwordInput).toHaveFocus()
    const descId = passwordInput.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe('密码至少需要 8 位')
    expect(vi.mocked(registerAction)).not.toHaveBeenCalled()
  })
})

describe('发送注册验证码 / 发送成功后进入冷却', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('出现成功提示，按钮「60 秒后重发」且 aria-disabled，倒数到 0 恢复', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    vi.mocked(sendCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })

    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    // Flush async state from sendCodeAction
    await act(async () => {
      await Promise.resolve()
    })

    expect(screen.getByText('验证码已发送，请查收邮件（可能在垃圾邮件里）')).toBeInTheDocument()
    const cooling = screen.getByRole('button', { name: '60 秒后重发' })
    expect(cooling).toHaveAttribute('aria-disabled', 'true')
    expect(cooling).not.toBeDisabled()

    // Advance to end of countdown
    act(() => {
      vi.advanceTimersByTime(60000)
    })
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute('aria-disabled')
  })

  it('倒计时期间读屏通知区（live region）的内容只变化 2 次（开始与结束）', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    vi.mocked(sendCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })

    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    const liveRegion = screen.getByRole('status')

    // At start: live region announces countdown beginning
    const textAtStart = liveRegion.textContent

    // Advance 30 seconds: live region should NOT have changed
    act(() => {
      vi.advanceTimersByTime(30000)
    })
    expect(liveRegion.textContent).toBe(textAtStart)

    // Advance to end: live region changes once more
    act(() => {
      vi.advanceTimersByTime(30000)
    })
    expect(liveRegion.textContent).not.toBe(textAtStart)
  })
})

describe('发送注册验证码 / 邮箱已注册', () => {
  it('邮箱框下方出现「该邮箱已注册」与指向 /login 的链接「去登录」，按钮没有进入冷却', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: '该邮箱已注册',
      field: 'email',
      suggestLogin: true,
    })

    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByText('该邮箱已注册')

    const loginLink = screen.getByRole('link', { name: '去登录' })
    expect(loginLink).toBeInTheDocument()
    expect(loginLink.getAttribute('href')).toBe('/login')

    // No cooldown
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute('aria-disabled')
  })
})

describe('发送注册验证码 / 请求过于频繁', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('按钮「40 秒后重发」', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    } satisfies SendCodeResult)

    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    const cooling = screen.getByRole('button', { name: '40 秒后重发' })
    expect(cooling).toHaveAttribute('aria-disabled', 'true')
    expect(cooling).not.toBeDisabled()
  })
})

describe('发送注册验证码 / 冷却期间点击不会重复发送', () => {
  it('再点倒计时按钮不发第二次请求，成功提示仍在', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })

    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await user.click(await screen.findByRole('button', { name: /\d+ 秒后重发/ }))

    expect(vi.mocked(sendCodeAction)).toHaveBeenCalledTimes(1)
    expect(screen.getByText('验证码已发送，请查收邮件（可能在垃圾邮件里）')).toBeInTheDocument()
  })
})

describe('发送注册验证码 / 每小时发送次数用尽', () => {
  it('显示该文案，按钮文字仍是「获取验证码」且没有 disabled，页面上没有倒计时数字', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: '该邮箱发送验证码次数过多，请稍后再试',
      retryAfterSeconds: 1800,
    } satisfies SendCodeResult)

    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('alert')
    expect(screen.getByRole('alert')).toHaveTextContent('该邮箱发送验证码次数过多，请稍后再试')
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByText(/\d+ 秒后重发/)).toBeNull()
  })
})

describe('发送注册验证码 / 邮件发送失败时可立即重试', () => {
  it('表单上方出现该文案，四个输入框内容保留，按钮可再点', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: '邮件发送失败，请稍后重试',
    } satisfies SendCodeResult)

    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码'), '123456')
    await user.type(screen.getByLabelText('昵称'), '小艾')
    await user.type(screen.getByLabelText('密码'), 'Abc12345!')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('alert')
    expect(screen.getByRole('alert')).toHaveTextContent('邮件发送失败，请稍后重试')

    // Inputs retain content
    expect(screen.getByLabelText('邮箱')).toHaveValue('alice@example.com')
    expect(screen.getByLabelText('验证码')).toHaveValue('123456')
    expect(screen.getByLabelText('昵称')).toHaveValue('小艾')
    expect(screen.getByLabelText('密码')).toHaveValue('Abc12345!')

    // Button still enabled
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: '获取验证码' })).not.toHaveAttribute('aria-disabled')
  })
})

describe('协议链接', () => {
  it('《用户协议》用 target="_blank" 指向 /legal/terms', () => {
    renderForm()
    const link = screen.getByRole('link', { name: '《用户协议》' })
    expect(link).toHaveAttribute('href', '/legal/terms')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('《隐私政策》用 target="_blank" 指向 /legal/privacy', () => {
    renderForm()
    const link = screen.getByRole('link', { name: '《隐私政策》' })
    expect(link).toHaveAttribute('href', '/legal/privacy')
    expect(link).toHaveAttribute('target', '_blank')
  })
})

describe('按钮', () => {
  it('页面里只有一个主要按钮「注册并登录」', () => {
    renderForm()
    expect(screen.getAllByRole('button', { name: '注册并登录' })).toHaveLength(1)
  })
})

describe('[Review Focus 2] 双击防重', () => {
  it('慢响应下连点「注册并登录」两次，registerAction 只被调用 1 次，且按钮在等待中不 disabled', async () => {
    const user = userEvent.setup()
    vi.mocked(registerAction).mockImplementation(() => new Promise<FormFailure>(() => {}))

    renderForm()
    fillValidForm()

    const submitBtn = screen.getByRole('button', { name: '注册并登录' })
    await user.click(submitBtn)

    // Submit button must NOT be disabled while the server action is pending
    expect(submitBtn).not.toBeDisabled()

    await user.click(submitBtn)
    expect(vi.mocked(registerAction)).toHaveBeenCalledTimes(1)
  })
})

describe('发送注册验证码 / 发送中不可重入但按钮不 disabled', () => {
  it('发送请求进行中时按钮不 disabled，连点两次只调用一次 sendCodeAction', async () => {
    let resolveCode!: (v: SendCodeResult) => void
    vi.mocked(sendCodeAction).mockReturnValue(
      new Promise<SendCodeResult>((resolve) => {
        resolveCode = resolve
      }),
    )

    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')

    const btn = screen.getByRole('button', { name: '获取验证码' })
    await user.click(btn)

    // Button must NOT be disabled while send is in-flight
    expect(btn).not.toBeDisabled()
    expect(btn).not.toHaveAttribute('aria-disabled')

    // Second click on the same element must not call sendCodeAction again
    await user.click(btn)
    expect(vi.mocked(sendCodeAction)).toHaveBeenCalledTimes(1)

    // Resolve so no dangling promises
    resolveCode({ ok: false, message: 'done' })
  })
})

describe('登录页与注册页互通 / 邮箱已注册时的去登录链接保留来源页', () => {
  it('带 next="/account"，出现「该邮箱已注册」时「去登录」链接是 /login?next=%2Faccount', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: '该邮箱已注册',
      field: 'email',
      suggestLogin: true,
    })

    renderForm({ next: '/account' })
    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('link', { name: '去登录' })
    expect(screen.getByRole('link', { name: '去登录' })).toHaveAttribute(
      'href',
      '/login?next=%2Faccount',
    )
  })

  it('不带 next 时，「去登录」链接是 /login', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: '该邮箱已注册',
      field: 'email',
      suggestLogin: true,
    })

    renderForm()
    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('link', { name: '去登录' })
    expect(screen.getByRole('link', { name: '去登录' })).toHaveAttribute('href', '/login')
  })
})

describe('[Review Focus 5] next 参数传递', () => {
  it('带 next="/account" 时，「去登录」链接是 /login?next=%2Faccount', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({
      ok: false,
      message: '该邮箱已注册',
      field: 'email',
      suggestLogin: true,
    })

    renderForm({ next: '/account' })
    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await screen.findByRole('link', { name: '去登录' })
    const loginLink = screen.getByRole('link', { name: '去登录' })
    expect(loginLink.getAttribute('href')).toBe('/login?next=%2Faccount')
  })

  it('注册成功后 redirect("/account")', async () => {
    vi.mocked(registerAction).mockResolvedValue({ ok: false, message: 'redirected' } as FormFailure)
    // Server redirect throws, so we simulate by checking the action was called with next
    vi.mocked(registerAction).mockImplementation(async (input) => {
      expect(input.next).toBe('/account')
      return { ok: false, message: 'simulated' } as FormFailure
    })

    renderForm({ next: '/account' })
    fillValidForm()

    await act(async () => {
      fireEvent.submit(screen.getByRole('button', { name: '注册并登录' }).closest('form')!)
      await Promise.resolve()
    })

    expect(vi.mocked(registerAction)).toHaveBeenCalledWith(
      expect.objectContaining({ next: '/account', nickname: '小艾' }),
    )
  })
})

describe('邮箱验证码注册并自动登录 / 昵称输入框位于验证码与密码之间', () => {
  it('表单内 input 的 id 列表前四项依次为 email、code、nickname、password；昵称框属性正确；无提示文字', () => {
    renderForm()
    const form = screen.getByRole('button', { name: '注册并登录' }).closest('form')!
    const inputs = Array.from(form.querySelectorAll('input')).map((el) => el.id)
    expect(inputs.slice(0, 4)).toEqual(['email', 'code', 'nickname', 'password'])

    const nicknameInput = screen.getByLabelText('昵称')
    expect(nicknameInput).toHaveAttribute('autocomplete', 'nickname')
    expect(nicknameInput).toHaveAttribute('id', 'nickname')

    // aria-describedby should be absent (no error, no hint)
    expect(nicknameInput.getAttribute('aria-describedby')).toBeNull()
  })
})

describe('注册输入校验 / 昵称为空', () => {
  it('昵称框 aria-invalid、获得焦点、描述文字「请输入昵称」，registerAction 未调用', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码'), '123456')
    await user.type(screen.getByLabelText('密码'), 'Abc12345!')
    await user.click(screen.getByRole('button', { name: '注册并登录' }))

    const nicknameInput = screen.getByLabelText('昵称')
    expect(nicknameInput).toHaveAttribute('aria-invalid', 'true')
    expect(nicknameInput).toHaveFocus()
    const descId = nicknameInput.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe('请输入昵称')
    expect(vi.mocked(registerAction)).not.toHaveBeenCalled()
  })
})

describe('注册输入校验 / 昵称超过 20 个字符', () => {
  it('21 个汉字 → 「昵称最多 20 个字符」', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码'), '123456')
    await user.type(screen.getByLabelText('昵称'), '汉'.repeat(21))
    await user.type(screen.getByLabelText('密码'), 'Abc12345!')
    await user.click(screen.getByRole('button', { name: '注册并登录' }))

    const nicknameInput = screen.getByLabelText('昵称')
    const descId = nicknameInput.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe('昵称最多 20 个字符')
    expect(vi.mocked(registerAction)).not.toHaveBeenCalled()
  })
})

describe('注册输入校验 / 昵称先于密码检查', () => {
  it('昵称空、密码 abc → 只有昵称框 aria-invalid，密码框没有', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.type(screen.getByLabelText('验证码'), '123456')
    await user.type(screen.getByLabelText('密码'), 'abc')
    await user.click(screen.getByRole('button', { name: '注册并登录' }))

    expect(screen.getByLabelText('昵称')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('密码')).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('发送注册验证码 / 昵称为空不影响获取验证码', () => {
  it('勾选协议、填邮箱、昵称留空，点「获取验证码」→ sendCodeAction 被调用一次，昵称框无 aria-invalid', async () => {
    const user = userEvent.setup()
    vi.mocked(sendCodeAction).mockResolvedValue({ ok: true, resendAfterSeconds: 60 })
    renderForm()

    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(vi.mocked(sendCodeAction)).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('昵称')).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('邮箱验证码注册并自动登录 / 验证码错误时不创建账号', () => {
  it('registerAction 返回 { ok: false, message } → alert 文字正确，四个输入框值不变，昵称框无 aria-invalid', async () => {
    vi.mocked(registerAction).mockResolvedValue({
      ok: false,
      message: '验证码错误或已过期',
    } as FormFailure)

    renderForm()
    fillValidForm()

    await act(async () => {
      fireEvent.submit(screen.getByRole('button', { name: '注册并登录' }).closest('form')!)
      await Promise.resolve()
    })

    expect(screen.getByRole('alert')).toHaveTextContent('验证码错误或已过期')
    expect(screen.getByLabelText('邮箱')).toHaveValue('alice@example.com')
    expect(screen.getByLabelText('验证码')).toHaveValue('123456')
    expect(screen.getByLabelText('昵称')).toHaveValue('小艾')
    expect(screen.getByLabelText('密码')).toHaveValue('Abc12345!')
    expect(screen.getByLabelText('昵称')).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('认证服务异常时的表现 / 注册时认证服务返回服务端错误', () => {
  it('registerAction 返回服务端错误 → alert 文字正确，四个输入框值不变，昵称框无 aria-invalid', async () => {
    vi.mocked(registerAction).mockResolvedValue({
      ok: false,
      message: '服务暂时不可用，请稍后再试',
    } as FormFailure)

    renderForm()
    fillValidForm()

    await act(async () => {
      fireEvent.submit(screen.getByRole('button', { name: '注册并登录' }).closest('form')!)
      await Promise.resolve()
    })

    expect(screen.getByRole('alert')).toHaveTextContent('服务暂时不可用，请稍后再试')
    expect(screen.getByLabelText('邮箱')).toHaveValue('alice@example.com')
    expect(screen.getByLabelText('验证码')).toHaveValue('123456')
    expect(screen.getByLabelText('昵称')).toHaveValue('小艾')
    expect(screen.getByLabelText('密码')).toHaveValue('Abc12345!')
    expect(screen.getByLabelText('昵称')).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('协议提示在小屏上可见 / 减少动效偏好下滚动不带动画', () => {
  it('reduce=true 时点获取验证码，scrollIntoView 以 { behavior: "auto", block: "nearest" } 被调一次，元素含复选框，调用时提示已在 DOM', async () => {
    prefersReducedMotion = true
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    expect(scrollIntoViewCalls).toHaveLength(1)
    expect(scrollIntoViewCalls[0].arg).toEqual({ behavior: 'auto', block: 'nearest' })
    expect(scrollIntoViewCalls[0].element.contains(screen.getByRole('checkbox'))).toBe(true)
    expect(scrollIntoViewCalls[0].hintInDom).toBe(true)
  })

  it('reduce=false 时点获取验证码，scrollIntoView 以 { behavior: "smooth", block: "nearest" } 被调一次', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    expect(scrollIntoViewCalls).toHaveLength(1)
    expect(scrollIntoViewCalls[0].arg).toEqual({ behavior: 'smooth', block: 'nearest' })
  })

  it('复选框 focus 以 { preventScroll: true } 调用', async () => {
    const user = userEvent.setup()
    renderForm()
    const checkbox = screen.getByRole('checkbox')
    const focusSpy = vi.spyOn(checkbox, 'focus')

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('同一按钮连点两次，scrollIntoView 共被调两次', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    expect(scrollIntoViewCalls).toHaveLength(2)
  })
})

describe('认证服务拒绝昵称时就地提示', () => {
  it('registerAction 返回 field:nickname → 昵称框 aria-invalid、获焦、描述文字为页面文案，无 alert，输入框值不变', async () => {
    vi.mocked(registerAction).mockResolvedValue({
      ok: false,
      field: 'nickname',
      message: '昵称需要 1 到 20 个字符，不能包含换行',
    } as FormFailure)

    renderForm()
    fillValidForm()

    await act(async () => {
      fireEvent.submit(screen.getByRole('button', { name: '注册并登录' }).closest('form')!)
      await Promise.resolve()
    })

    const nicknameInput = screen.getByLabelText('昵称')
    expect(nicknameInput).toHaveAttribute('aria-invalid', 'true')
    expect(nicknameInput).toHaveFocus()
    const descId = nicknameInput.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toBe(
      '昵称需要 1 到 20 个字符，不能包含换行',
    )
    expect(screen.queryByRole('alert')).toBeNull()

    expect(screen.getByLabelText('邮箱')).toHaveValue('alice@example.com')
    expect(screen.getByLabelText('验证码')).toHaveValue('123456')
    expect(screen.getByLabelText('昵称')).toHaveValue('小艾')
    expect(screen.getByLabelText('密码')).toHaveValue('Abc12345!')
  })

  it('昵称错误后改正昵称再提交，registerAction 被调用第 2 次且入参昵称为「小艾二号」', async () => {
    vi.mocked(registerAction)
      .mockResolvedValueOnce({
        ok: false,
        field: 'nickname',
        message: '昵称需要 1 到 20 个字符，不能包含换行',
      } as FormFailure)
      .mockReturnValueOnce(new Promise<FormFailure>(() => {}))

    renderForm()
    fillValidForm()

    await act(async () => {
      fireEvent.submit(screen.getByRole('button', { name: '注册并登录' }).closest('form')!)
      await Promise.resolve()
    })

    // Fix nickname
    fireEvent.change(screen.getByLabelText('昵称'), { target: { value: '小艾二号' } })

    await act(async () => {
      fireEvent.submit(screen.getByRole('button', { name: '注册并登录' }).closest('form')!)
      await Promise.resolve()
    })

    expect(vi.mocked(registerAction)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(registerAction)).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ nickname: '小艾二号' }),
    )
  })

  it('registerAction 返回不带 field 的失败 → alert 出现，昵称框无 aria-invalid', async () => {
    vi.mocked(registerAction).mockResolvedValue({
      ok: false,
      message: '验证码错误或已过期',
    } as FormFailure)

    renderForm()
    fillValidForm()

    await act(async () => {
      fireEvent.submit(screen.getByRole('button', { name: '注册并登录' }).closest('form')!)
      await Promise.resolve()
    })

    expect(screen.getByRole('alert')).toHaveTextContent('验证码错误或已过期')
    expect(screen.getByLabelText('昵称')).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('协议提示可被读屏读到 / 提示被读屏朗读并关联到复选框', () => {
  it('点「获取验证码」后页面内恰好一个 alert 且文字为协议提示、复选框 aria-describedby 指向同一句话、aria-invalid 为 true', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('邮箱'), 'alice@example.com')
    await user.click(screen.getByRole('button', { name: '获取验证码' }))

    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toHaveTextContent(AGREEMENT_REQUIRED_MESSAGE)

    const checkbox = screen.getByRole('checkbox')
    expect(checkbox).toHaveAttribute('aria-invalid', 'true')
    const descId = checkbox.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toContain(AGREEMENT_REQUIRED_MESSAGE)
  })

  it('点「注册并登录」后页面内恰好一个 alert 且文字为协议提示、复选框 aria-describedby 指向同一句话、aria-invalid 为 true', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('button', { name: '注册并登录' }))

    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toHaveTextContent(AGREEMENT_REQUIRED_MESSAGE)

    const checkbox = screen.getByRole('checkbox')
    expect(checkbox).toHaveAttribute('aria-invalid', 'true')
    const descId = checkbox.getAttribute('aria-describedby')
    expect(document.getElementById(descId!)?.textContent).toContain(AGREEMENT_REQUIRED_MESSAGE)
  })
})
