/**
 * Proves: open-writing / 作者守则页、开放后不说博客是某一个人的
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Lang } from '@/lib/i18n/lang'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import { en, VERSION, zh } from './guidelines'
import { Guidelines } from './GuidelinesView'

/** The numbered lines under one heading of the approved text. */
function approved(heading: '中文' | 'English'): string[] {
  const text = readFileSync(join(import.meta.dirname, 'guidelines.approved.md'), 'utf-8')
  const section = text.split(`\n## ${heading}\n`)[1]!.split('\n## ')[0]!
  return section
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.replace(/^\d+\. /, ''))
}

function SwitchTo({ lang }: { lang: Lang }) {
  const { setLang } = useI18n()
  return <button onClick={() => setLang(lang)}>to {lang}</button>
}

const draw = (lang: Lang) =>
  render(
    <LanguageProvider initialLang={lang}>
      <SwitchTo lang={lang === 'zh' ? 'en' : 'zh'} />
      <Guidelines />
    </LanguageProvider>,
  )

const items = () => screen.getAllByRole('listitem').map((item) => item.textContent)

beforeEach(() => {
  document.cookie = 'blog_lang=; Path=/; Max-Age=0'
})

describe('作者守则页', () => {
  it('打开：两种语言各 10 条，逐字等于定稿，版本日期 2027-01-01', () => {
    expect(zh).toHaveLength(10)
    expect(en).toHaveLength(10)
    expect(zh).toEqual(approved('中文'))
    expect(en).toEqual(approved('English'))
    expect(VERSION).toBe('2027-01-01')
  })

  it.each([
    ['zh', '作者守则', '版本日期：2027-01-01', '隐私政策'],
    ['en', 'Author guidelines', 'Version date: 2027-01-01', 'Privacy Policy'],
  ] as const)('打开（%s）：标题、版本、十条与隐私政策链接', (lang, title, version, privacy) => {
    draw(lang)

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByText(version)).toBeInTheDocument()
    expect(items()).toEqual(approved(lang === 'zh' ? '中文' : 'English'))
    expect(screen.getByRole('link', { name: privacy })).toHaveAttribute(
      'href',
      'https://curryxu.com/legal/privacy',
    )
    expect(document.title).toBe(`${title} · curryxu`)
  })

  it('打开：切换语言时整页与浏览器标题一起换', () => {
    draw('zh')
    fireEvent.click(screen.getByRole('button', { name: 'to en' }))

    expect(items()).toEqual(approved('English'))
    expect(document.title).toBe('Author guidelines · curryxu')
  })
})

/** Every file of the site that can put words on a page. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'api-client' ? [] : sources(path)
    return /\.(tsx?|json)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
  })
}

const ONE_PERSONS_BLOG = /curry\s*的(个人)?博客|curry(['’]|&apos;)s\s+(personal\s+)?blog/i

describe('开放后不说博客是某一个人的', () => {
  it('开启时：页面、说明、分享字段与结构化数据的文字里都没有这类话', () => {
    for (const sample of ['这是 curry 的个人博客', 'curry 的博客', 'curry’s personal blog']) {
      expect(sample).toMatch(ONE_PERSONS_BLOG)
    }
    expect("curry's blog").toMatch(ONE_PERSONS_BLOG)

    const src = join(import.meta.dirname, '../..')
    const saying = sources(src)
      // lists the sentences of the API for the writing pages; no public page draws them
      .filter((path) => !path.endsWith('serverReasons.json'))
      .filter((path) => ONE_PERSONS_BLOG.test(readFileSync(path, 'utf-8')))
      .map((path) => relative(src, path))

    expect(saying).toEqual([])
  })
})
