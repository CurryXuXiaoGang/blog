import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TextField } from './TextField'

describe('认证页面的外观与小屏表现 / TextField', () => {
  it('label 与输入框通过 htmlFor 关联', () => {
    render(<TextField id="email" label="邮箱" value="" onChange={vi.fn()} />)
    const input = screen.getByLabelText('邮箱')
    expect(input).toBeInTheDocument()
  })

  it('有 error 时 aria-invalid="true"', () => {
    render(
      <TextField
        id="email"
        label="邮箱"
        value=""
        onChange={vi.fn()}
        error="请输入正确的邮箱地址"
      />,
    )
    const input = screen.getByLabelText('邮箱')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })

  it('有 error 时 aria-describedby 指向错误文字的 id', () => {
    render(
      <TextField
        id="email"
        label="邮箱"
        value=""
        onChange={vi.fn()}
        error="请输入正确的邮箱地址"
      />,
    )
    const input = screen.getByLabelText('邮箱')
    const descId = input.getAttribute('aria-describedby')
    expect(descId).toBeTruthy()
    const errorEl = document.getElementById(descId!)
    expect(errorEl?.textContent).toBe('请输入正确的邮箱地址')
  })

  it('无 error 时不带 aria-invalid 与 aria-describedby', () => {
    render(<TextField id="email" label="邮箱" value="" onChange={vi.fn()} />)
    const input = screen.getByLabelText('邮箱')
    expect(input).not.toHaveAttribute('aria-invalid')
    expect(input).not.toHaveAttribute('aria-describedby')
  })

  it('onChange 在输入时被调用', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<TextField id="email" label="邮箱" value="" onChange={onChange} />)
    const input = screen.getByLabelText('邮箱')
    await user.type(input, 'a')
    expect(onChange).toHaveBeenCalled()
  })

  it('type 默认为 text', () => {
    render(<TextField id="x" label="X" value="" onChange={vi.fn()} />)
    expect(screen.getByLabelText('X')).toHaveAttribute('type', 'text')
  })

  it('type="email" 被透传', () => {
    render(<TextField id="x" label="X" type="email" value="" onChange={vi.fn()} />)
    expect(screen.getByLabelText('X')).toHaveAttribute('type', 'email')
  })
})
