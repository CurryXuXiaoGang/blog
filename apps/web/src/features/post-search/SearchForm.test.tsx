import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import SearchForm from './SearchForm'

afterEach(() => vi.unstubAllGlobals())

function ToChinese() {
  const { setLang } = useI18n()
  return <button onClick={() => setLang('zh')}>to zh</button>
}

describe('搜索入口与表单', () => {
  it('搜索入口与表单 / 关闭脚本：原生 GET 表单提交到 /search，带词 q', () => {
    render(<SearchForm />)

    const form = screen.getByRole('search')
    expect(form.tagName).toBe('FORM')
    expect(form).toHaveAttribute('action', '/search')
    expect(form).toHaveAttribute('method', 'get')
    expect(screen.getByRole('button', { name: '搜索' })).toHaveAttribute('type', 'submit')
  })

  it('搜索入口与表单 / 从首页搜索并后退：输入框有标签，手机回车键显示为搜索，不自动聚焦', () => {
    render(<SearchForm />)

    const input = screen.getByRole('searchbox', { name: '搜索文章' })
    expect(screen.getByLabelText('搜索文章')).toBe(input)
    expect(input).toHaveAttribute('name', 'q')
    expect(input).toHaveAttribute('type', 'search')
    expect(input).toHaveAttribute('enterkeyhint', 'search')
    expect(input).toHaveAttribute('maxlength', '50')
    expect(input).toHaveAttribute('placeholder', '搜索文章')
    expect(input).not.toHaveFocus()
    expect(input).not.toHaveAttribute('aria-invalid')
    expect(input).not.toHaveAttribute('aria-describedby')
  })

  it('搜索入口与表单 / 从首页搜索并后退：框里保留所搜的词', () => {
    render(<SearchForm defaultValue="缓存" />)

    expect(screen.getByRole('searchbox')).toHaveValue('缓存')
  })

  it('搜索入口与表单 / 打字途中不搜索：输入时没有请求也没有提交', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    render(<SearchForm />)
    const submitted = vi.fn((event: Event) => event.preventDefault())
    screen.getByRole('search').addEventListener('submit', submitted)

    await userEvent.type(screen.getByRole('searchbox'), 'huancun')
    expect(request).not.toHaveBeenCalled()
    expect(submitted).not.toHaveBeenCalled()

    await userEvent.type(screen.getByRole('searchbox'), '{Enter}')
    expect(submitted).toHaveBeenCalledOnce()
  })

  it('搜索界面的语言与可访问性 / 英文界面：标签、提示与按钮，换语言时跟着变', () => {
    render(
      <LanguageProvider initialLang="en">
        <ToChinese />
        <SearchForm />
      </LanguageProvider>,
    )

    const input = screen.getByRole('searchbox', { name: 'Search posts' })
    expect(input).toHaveAttribute('placeholder', 'Search posts')
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'to zh' }))

    expect(screen.getByRole('searchbox', { name: '搜索文章' })).toBe(input)
    expect(input).toHaveAttribute('placeholder', '搜索文章')
    expect(screen.getByRole('button', { name: '搜索' })).toBeInTheDocument()
  })
})
