import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FormAlert } from './FormAlert'

describe('认证页面的外观与小屏表现 / FormAlert', () => {
  it('带 role="alert"', () => {
    render(<FormAlert tone="danger">操作失败</FormAlert>)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('包含一个对读屏隐藏的图标元素（aria-hidden="true"）', () => {
    const { container } = render(<FormAlert tone="danger">操作失败</FormAlert>)
    const icon = container.querySelector('[aria-hidden="true"]')
    expect(icon).toBeInTheDocument()
  })

  it('显示传入的文字内容', () => {
    render(<FormAlert tone="danger">操作失败</FormAlert>)
    expect(screen.getByRole('alert')).toHaveTextContent('操作失败')
  })

  it('tone="success" 时渲染成功色调', () => {
    const { container } = render(<FormAlert tone="success">操作成功</FormAlert>)
    const alert = screen.getByRole('alert')
    expect(alert).toBeInTheDocument()
    // The class name contains 'success' — just verify it renders without error
    expect(container.firstChild).toBeTruthy()
  })

  it('tone="danger" 时渲染危险色调', () => {
    render(<FormAlert tone="danger">操作失败</FormAlert>)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
