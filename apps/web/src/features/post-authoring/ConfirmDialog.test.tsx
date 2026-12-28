import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ConfirmDialog from './ConfirmDialog'

const onConfirm = vi.fn()
const onCancel = vi.fn()

function show(over: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  vi.resetAllMocks()
  const props = {
    open: true,
    title: '发布这篇文章？',
    lines: ['发布后立即生效：', '第一条', '第二条'],
    confirm: '发布',
    cancel: '先不发布',
    busy: false,
    onConfirm,
    onCancel,
  }
  const view = render(<ConfirmDialog {...props} {...over} />)
  return {
    update: (next: Partial<typeof props>) =>
      view.rerender(<ConfirmDialog {...props} {...over} {...next} />),
  }
}

const button = (name: string) => screen.getByRole('button', { name })

describe('发布与更新的确认', () => {
  it('发布与更新的确认 / 打开：以标题命名，第一句是说明，其余逐条列出', () => {
    show()

    expect(screen.getByRole('dialog', { name: '发布这篇文章？' })).toHaveAttribute('open')
    expect(screen.getByText('发布后立即生效：').tagName).toBe('P')
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '第一条',
      '第二条',
    ])
    // The way out comes first, so that it has the focus when the dialog opens.
    expect(screen.getAllByRole('button').map((each) => each.textContent)).toEqual([
      '先不发布',
      '发布',
    ])
  })

  it('发布与更新的确认 / 两个按钮与 Esc', () => {
    show()
    fireEvent.click(button('发布'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    fireEvent.click(button('先不发布'))
    expect(onCancel).toHaveBeenCalledTimes(1)

    const escape = new Event('cancel', { cancelable: true })
    fireEvent(screen.getByRole('dialog'), escape)

    expect(escape.defaultPrevented).toBe(true)
    expect(onCancel).toHaveBeenCalledTimes(2)
  })

  it('发布与更新的确认 / 请求中按钮不可用，Esc 也不关', () => {
    show({ busy: true })

    expect(button('发布')).toBeDisabled()
    expect(button('先不发布')).toBeDisabled()
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('发布与更新的确认 / 请求中按 Esc 连按键本身也拦下，结束后不再拦', () => {
    // A browser closes the dialog on a second Esc without asking; only the key can be refused.
    const press = () => fireEvent.keyDown(document.body, { key: 'Escape' })
    const { update } = show({ busy: true })
    expect([press(), press()]).toEqual([false, false])
    expect(fireEvent.keyDown(document.body, { key: 'Tab' })).toBe(true)

    update({ busy: false })

    expect(press()).toBe(true)
  })

  it('发布与更新的确认 / 关上后不再打开着', () => {
    const { update } = show()
    update({ open: false })

    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
