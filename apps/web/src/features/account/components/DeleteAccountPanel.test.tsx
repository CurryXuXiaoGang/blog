import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'

vi.mock('@/features/account/actions/delete-account', () => ({
  deleteAccountAction: vi.fn(),
}))

import { deleteAccountAction } from '@/features/account/actions/delete-account'
import { DeleteAccountPanel } from './DeleteAccountPanel'

beforeEach(() => {
  vi.mocked(deleteAccountAction).mockReset()
})

describe('注销账号面板', () => {
  it('点击入口后出现确认说明', async () => {
    const user = userEvent.setup()
    render(<DeleteAccountPanel />)

    const entryButton = screen.getByRole('button', { name: '注销账号' })
    expect(entryButton).toHaveAttribute('aria-expanded', 'false')

    // While the panel is closed there is no node to control, so no dangling aria-controls
    expect(entryButton).not.toHaveAttribute('aria-controls')

    await user.click(entryButton)

    // aria-expanded becomes true and aria-controls points at the panel that now exists
    expect(entryButton).toHaveAttribute('aria-expanded', 'true')
    const panel = screen.getByRole('region', { name: '确认注销账号' })
    expect(panel.id).not.toBe('')
    expect(entryButton).toHaveAttribute('aria-controls', panel.id)

    // h2 appears and receives focus
    const heading = screen.getByRole('heading', { level: 2, name: '确认注销账号' })
    expect(heading).toBeInTheDocument()
    expect(heading).toHaveFocus()

    // Body paragraph text — hard-coded verbatim so copy drift is caught
    expect(
      screen.getByText(
        '这会同时注销你在「我的秘书」的账号。注销后账号立即停用，聊天记录、任务和日历数据将被清除，此操作不可逆。充值订单和点数流水会匿名保留。',
      ),
    ).toBeInTheDocument()

    // Cancel and confirm buttons present
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '确认注销' })).toBeInTheDocument()

    // action not called
    expect(vi.mocked(deleteAccountAction)).not.toHaveBeenCalled()
  })

  it('取消后不注销', async () => {
    const user = userEvent.setup()
    render(<DeleteAccountPanel />)

    const entryButton = screen.getByRole('button', { name: '注销账号' })
    await user.click(entryButton)

    expect(screen.getByRole('heading', { level: 2, name: '确认注销账号' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '取消' }))

    // Panel is gone
    expect(
      screen.queryByRole('heading', { level: 2, name: '确认注销账号' }),
    ).not.toBeInTheDocument()

    // Focus returns to entry button
    expect(entryButton).toHaveFocus()

    // Closed again: expanded is false and aria-controls is gone with the panel
    expect(entryButton).toHaveAttribute('aria-expanded', 'false')
    expect(entryButton).not.toHaveAttribute('aria-controls')

    // action not called
    expect(vi.mocked(deleteAccountAction)).not.toHaveBeenCalled()
  })

  it('确认后提交一次', async () => {
    const user = userEvent.setup()
    vi.mocked(deleteAccountAction).mockResolvedValueOnce(null)

    render(<DeleteAccountPanel />)

    await user.click(screen.getByRole('button', { name: '注销账号' }))
    await user.click(screen.getByRole('button', { name: '确认注销' }))

    expect(vi.mocked(deleteAccountAction)).toHaveBeenCalledTimes(1)
  })

  it('连续点击只发一次注销请求', async () => {
    const user = userEvent.setup()

    // Use a controllable promise so we can clean up at the end of the test.
    // A never-resolving promise would leave React's entangled async action state
    // dirty (currentEntangledLane ≠ 0), contaminating subsequent tests.
    let resolveAction!: (val: null) => void
    vi.mocked(deleteAccountAction).mockImplementation(
      () =>
        new Promise<null>((resolve) => {
          resolveAction = resolve
        }),
    )

    render(<DeleteAccountPanel />)

    await user.click(screen.getByRole('button', { name: '注销账号' }))

    // First click on confirm
    await user.click(screen.getByRole('button', { name: '确认注销' }))

    // After first click isPending = true → button text changes to 注销中…
    const pendingButton = await screen.findByRole('button', { name: '注销中…' })
    expect(pendingButton).toBeInTheDocument()

    // Second click on the still-visible pending button
    await user.click(pendingButton)

    // action called only once
    expect(vi.mocked(deleteAccountAction)).toHaveBeenCalledTimes(1)

    // Resolve the action inside act() so React's entangled async action state
    // (currentEntangledListeners, currentEntangledLane, currentEntangledActionThenable)
    // is fully reset before the next test runs.
    await act(async () => {
      resolveAction(null)
    })
  })

  it('注销失败时可重试 / 失败后取消再打开不显示旧的失败提示', async () => {
    const user = userEvent.setup()
    vi.mocked(deleteAccountAction).mockImplementation(async () => ({
      ok: false as const,
      message: '注销失败，请稍后重试',
    }))

    render(<DeleteAccountPanel />)

    // First attempt: open, confirm, fail
    await user.click(screen.getByRole('button', { name: '注销账号' }))
    await user.click(screen.getByRole('button', { name: '确认注销' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('注销失败，请稍后重试')

    // Cancel
    await user.click(screen.getByRole('button', { name: '取消' }))

    // Reopen — no stale error should be visible
    await user.click(screen.getByRole('button', { name: '注销账号' }))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: '确认注销账号' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '确认注销' })).toBeInTheDocument()

    // A second failed confirm after reopening should show the alert again
    await user.click(screen.getByRole('button', { name: '确认注销' }))
    const alert2 = await screen.findByRole('alert')
    expect(alert2).toHaveTextContent('注销失败，请稍后重试')
  })

  it('失败后面板仍在，可再次点击', async () => {
    const user = userEvent.setup()
    vi.mocked(deleteAccountAction).mockImplementation(async () => ({
      ok: false as const,
      message: '注销失败，请稍后重试',
    }))

    render(<DeleteAccountPanel />)
    await user.click(screen.getByRole('button', { name: '注销账号' }))
    await user.click(screen.getByRole('button', { name: '确认注销' }))

    // Wait for the action result to propagate (same pattern as LoginForm test)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('注销失败，请稍后重试')

    // Heading, cancel, and confirm buttons are still present
    expect(screen.getByRole('heading', { level: 2, name: '确认注销账号' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument()
    const confirmButton = screen.getByRole('button', { name: '确认注销' })
    expect(confirmButton).toBeInTheDocument()

    // A second click must call the action again (submittingRef reset when isPending became false)
    await user.click(confirmButton)
    expect(vi.mocked(deleteAccountAction)).toHaveBeenCalledTimes(2)
  })
})
