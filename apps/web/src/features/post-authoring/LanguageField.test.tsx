/** Proves: post-authoring / 选择文章语言 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import LanguageField from './LanguageField'
import { renderIn } from './testLang'

const group = (name = '文章语言') => screen.getByRole('group', { name })
const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name })

describe('选择文章语言', () => {
  it('选择文章语言 / 名为「文章语言」的一组单选，两项各标自己的语言', () => {
    render(<LanguageField value="zh" onChange={vi.fn()} />)

    const radios = within(group()).getAllByRole('radio')
    expect(radios).toEqual([radio('中文'), radio('English')])
    expect(screen.getByText('中文')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByText('English')).toHaveAttribute('lang', 'en')
    expect(radios[0]!.getAttribute('name')).toBe(radios[1]!.getAttribute('name'))
    expect(radio('中文')).toBeChecked()
    expect(radio('English')).not.toBeChecked()
  })

  it('选择文章语言 / 语言未知时两项都不选中', () => {
    render(<LanguageField value={undefined} onChange={vi.fn()} />)

    expect(radio('中文')).not.toBeChecked()
    expect(radio('English')).not.toBeChecked()
  })

  it.each([
    ['zh', '文章语言', '正文用什么语言就选什么，读屏软件按它朗读；不会翻译文章'],
    [
      'en',
      'Post language',
      'Pick the language you write in; screen readers use it. The post is not translated.',
    ],
  ] as const)('选择文章语言 / %s 界面的名称与说明', (lang, name, hint) => {
    renderIn(lang, <LanguageField value="en" onChange={vi.fn()} />)

    expect(group(name)).toHaveAccessibleDescription(hint)
    // The choices are named in their own language, whatever the interface is in.
    expect(radio('中文')).not.toBeChecked()
    expect(radio('English')).toBeChecked()
  })

  it('选择文章语言 / 点哪项就报哪项', () => {
    const onChange = vi.fn()
    render(<LanguageField value={undefined} onChange={onChange} />)

    fireEvent.click(radio('中文'))
    fireEvent.click(radio('English'))

    expect(onChange.mock.calls).toEqual([['zh'], ['en']])
  })

  it('选择文章语言 / 错误与说明一起关联到这组', () => {
    render(<LanguageField value="zh" onChange={vi.fn()} error="含有不允许的字符" />)

    expect(group()).toHaveAccessibleDescription(
      '含有不允许的字符 正文用什么语言就选什么，读屏软件按它朗读；不会翻译文章',
    )
  })

  it('选择文章语言 / 不能改时两项都停用', () => {
    render(<LanguageField value="zh" onChange={vi.fn()} disabled />)

    expect(radio('中文')).toBeDisabled()
    expect(radio('English')).toBeDisabled()
  })
})
