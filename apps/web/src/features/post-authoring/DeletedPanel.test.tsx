import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import DeletedPanel from './DeletedPanel'
import { renderIn } from './testLang'

describe('正在编辑的草稿已被删除', () => {
  it('正在编辑的草稿已被删除 / 写明已经删除，给两个选项', () => {
    const onSaveAsNew = vi.fn()
    const onAbandon = vi.fn()
    render(<DeletedPanel title="示例" onSaveAsNew={onSaveAsNew} onAbandon={onAbandon} />)

    expect(screen.getByRole('alert')).toHaveTextContent('这篇草稿已经删除')
    fireEvent.click(screen.getByRole('button', { name: '另存为新草稿' }))
    expect(onSaveAsNew).toHaveBeenCalledTimes(1)
    expect(onAbandon).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '丢弃本机内容' }))
    expect(onAbandon).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toHaveTextContent('“示例”丢弃后找不回来。')
    fireEvent.click(screen.getByRole('button', { name: '丢弃' }))
    expect(onAbandon).toHaveBeenCalledTimes(1)
  })
})

describe('写作页面的英文界面', () => {
  it('写作页面的英文界面 / 草稿已删除的面板', () => {
    renderIn('en', <DeletedPanel title="示例" onSaveAsNew={vi.fn()} onAbandon={vi.fn()} />)

    expect(screen.getByRole('alert')).toHaveTextContent('This draft has been deleted.')
    expect(screen.getByRole('button', { name: 'Save as a new draft' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard my copy' })).toBeInTheDocument()
  })
})

describe('作者写的内容不翻译：已删除草稿的确认框', () => {
  it('作者写的内容不翻译 / 丢弃确认框里的标题按文章语言标 en', () => {
    render(<DeletedPanel title="Sample" language="en" onSaveAsNew={vi.fn()} onAbandon={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '丢弃本机内容' }))

    expect(screen.getByText('Sample')).toHaveAttribute('lang', 'en')
  })
})
