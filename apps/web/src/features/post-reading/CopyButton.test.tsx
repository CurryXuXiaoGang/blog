import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CopyButton from './CopyButton'

const CODE = 'echo one\necho two'

function renderWithClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return render(<CopyButton code={CODE} />)
}

describe('代码高亮与复制', () => {
  it('代码高亮与复制 / 复制代码：写入原文并在 aria-live 区域显示「已复制」', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const { container } = renderWithClipboard(writeText)
    const live = container.querySelector('[aria-live="polite"]')!
    expect(live.textContent).toBe('')

    fireEvent.click(screen.getByRole('button', { name: '复制' }))

    await vi.waitFor(() => expect(live.textContent).toBe('已复制'))
    expect(writeText).toHaveBeenCalledWith(CODE)
  })

  it('代码高亮与复制 / 剪贴板不可用：显示「复制失败」', async () => {
    const { container } = renderWithClipboard(() => Promise.reject(new Error('denied')))

    fireEvent.click(screen.getByRole('button', { name: '复制' }))

    const live = container.querySelector('[aria-live="polite"]')!
    await vi.waitFor(() => expect(live.textContent).toBe('复制失败'))
  })
})
