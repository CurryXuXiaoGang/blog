import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { AccountEntry } from './AccountEntry'

describe('账号入口与账号页', () => {
  it('账号入口与账号页 / 渲染「账号」文字与 /account 链接', () => {
    render(<AccountEntry />)
    const link = screen.getByRole('link', { name: '账号' })
    expect(link).toHaveAttribute('href', '/account')
  })

  it('账号入口与账号页 / 传入的 className 被应用到链接上', () => {
    render(<AccountEntry className="nav-link-class" />)
    const link = screen.getByRole('link', { name: '账号' })
    expect(link).toHaveClass('nav-link-class')
  })

  it('账号入口与账号页 / 不预取 /account（读源码断言）', () => {
    const src = readFileSync(join(import.meta.dirname, 'AccountEntry.tsx'), 'utf-8')
    expect(src).toContain('prefetch={false}')
  })

  it('账号入口与账号页 / 不是客户端组件，不导入 next/headers（读源码断言）', () => {
    const src = readFileSync(join(import.meta.dirname, 'AccountEntry.tsx'), 'utf-8')
    expect(src).not.toContain('"use client"')
    expect(src).not.toContain("'use client'")
    expect(src).not.toContain('next/headers')
  })
})
