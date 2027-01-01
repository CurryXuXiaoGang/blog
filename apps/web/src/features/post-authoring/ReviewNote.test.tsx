import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ReviewNote from './ReviewNote'
import { renderIn } from './testLang'

const AT = '2026-12-27T13:30:00Z'
const pending = { state: 'pending', submittedAt: AT, reason: null } as const
const returned = (reason: string) => ({ state: 'returned', submittedAt: AT, reason }) as const

describe('按文章状态提供操作：审核的说明', () => {
  it.each([null, undefined])('没有审核记录（%s）：什么都不写', (review) => {
    const { container } = render(<ReviewNote review={review} />)

    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    ['zh', '正在等待审核，要修改请先撤回'],
    ['en', 'Waiting for review. To make changes, withdraw it first'],
  ] as const)('等待审核时 / 写明要先撤回（%s）', (lang, text) => {
    renderIn(lang, <ReviewNote review={pending} />)

    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it.each([
    ['zh', '需要修改'],
    ['en', 'Changes needed'],
  ] as const)('被退回后 / 写明「需要修改」与原因（%s）', (lang, title) => {
    renderIn(lang, <ReviewNote review={returned('请注明出处')} />)

    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument()
    // Nobody said which language the reason is in, so it is not marked with one.
    expect(screen.getByText('请注明出处')).not.toHaveAttribute('lang')
  })

  it('再次提交前先看到退回原因 / 显示了原因才告诉页面，一次退回只说一次', () => {
    const onShown = vi.fn()
    const view = render(<ReviewNote review={pending} onShown={onShown} />)
    expect(onShown).not.toHaveBeenCalled()

    view.rerender(<ReviewNote review={returned('一')} onShown={onShown} />)
    view.rerender(<ReviewNote review={returned('一')} onShown={onShown} />)
    const again = { ...returned('二'), submittedAt: '2026-12-27T14:30:00Z' }
    view.rerender(<ReviewNote review={again} onShown={onShown} />)

    expect(onShown.mock.calls).toEqual([[AT], ['2026-12-27T14:30:00Z']])
  })

  it.each([
    ['zh', '刚才没有提交。看过原因后，再点一次「提交审核」。'],
    [
      'en',
      'Nothing was submitted just now. Once you’ve read the reason, choose “Submit for review” again.',
    ],
  ] as const)('再次提交前先看到退回原因 / 停下时写明没有提交，读屏一起读（%s）', (lang, text) => {
    const view = renderIn(lang, <ReviewNote review={returned('请注明出处')} stopped />)
    const note = screen.getByRole('group')
    expect(note).toHaveAccessibleDescription(`${text} 请注明出处`)

    view.rerender(<ReviewNote review={returned('请注明出处')} />)
    expect(note).toHaveAccessibleDescription('请注明出处')
    expect(screen.queryByText(text)).toBeNull()

    view.rerender(<ReviewNote review={pending} stopped />)
    expect(screen.queryByText(text)).toBeNull()
  })

  it('退回并写原因 / 原因是纯文字：换行保留，HTML 与 Markdown 照原样显示', () => {
    const reason = '第一行\n<img src=x onerror=alert(1)> **重点** [链接](https://example.com)'
    const { container } = render(<ReviewNote review={returned(reason)} />)

    expect(container.querySelector('p')!.textContent).toBe(reason)
    expect(container.querySelector('img, a, strong')).toBeNull()
  })
})
