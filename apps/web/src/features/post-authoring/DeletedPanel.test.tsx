import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import DeletedPanel from './DeletedPanel'

describe('正在编辑的草稿已被删除', () => {
  it('正在编辑的草稿已被删除 / 写明已经删除，给两个选项', () => {
    const onSaveAsNew = vi.fn()
    const onAbandon = vi.fn()
    render(<DeletedPanel onSaveAsNew={onSaveAsNew} onAbandon={onAbandon} />)

    expect(screen.getByRole('alert')).toHaveTextContent('这篇草稿已经删除')
    fireEvent.click(screen.getByRole('button', { name: '另存为新草稿' }))
    expect(onSaveAsNew).toHaveBeenCalledTimes(1)
    expect(onAbandon).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '丢弃本机内容' }))
    expect(onAbandon).toHaveBeenCalledTimes(1)
  })
})
