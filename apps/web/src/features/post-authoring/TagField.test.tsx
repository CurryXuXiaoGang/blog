/** Proves: post-authoring / 编辑标签、标签的限制、用过的标签只给作者、点选分类标签 */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { categoryOf } from '@/lib/categories'
import type { Lang } from '@/lib/i18n/lang'
import { contrastRatio, parseColor, readTokens } from '@/styles/contrast'
import TagField from './TagField'
import { tagKey } from './tagKey'
import { renderIn } from './testLang'

const edits = vi.fn()
const pending = vi.fn()
const pendingRef = { current: () => false }

type Setup = {
  tags?: string[]
  used?: string[] | null
  readOnly?: boolean
  error?: string
  lang?: Lang
  /** The controller's tags, where they are ahead of what was rendered. */
  current?: () => string[]
  /** A confirmation is open over the page. */
  asked?: boolean
}

function Harness({ tags = [], used = [], readOnly = false, error, current, asked }: Setup) {
  const [value, setValue] = useState(tags)
  return (
    <>
      <TagField
        value={value}
        used={used}
        readOnly={readOnly}
        {...(error && { error })}
        current={current ?? (() => value)}
        onPending={pending}
        pendingRef={pendingRef}
        onEdit={(next) => {
          edits(next)
          setValue(next)
        }}
      />
      <button type="button">别处</button>
      {asked && (
        <dialog open>
          <button type="button">确认框里</button>
        </dialog>
      )}
    </>
  )
}

const show = (setup: Setup = {}) => renderIn(setup.lang ?? 'zh', <Harness {...setup} />)

const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: '标签' })
const button = (name: string) => screen.getByRole('button', { name })
const queryButton = (name: string) => screen.queryByRole('button', { name })
const said = () => document.querySelector('[aria-live="polite"]')!.textContent
const tags = () =>
  screen
    .queryAllByRole('button', { name: /^删除标签 / })
    .map((b) => b.getAttribute('aria-label')!.slice('删除标签 '.length))
const offered = () =>
  within(screen.getByRole('group', { name: '用过的标签' }))
    .getAllByRole('button')
    .map((b) => b.textContent!.replace('+', ''))

const focus = (element: HTMLElement) => act(() => element.focus())
function type(text: string) {
  focus(input())
  fireEvent.change(input(), { target: { value: text } })
}
/** False when the key press was taken over. */
const enter = (init: object = {}) => fireEvent.keyDown(input(), { key: 'Enter', ...init })

beforeEach(() => vi.resetAllMocks())

describe('同一个标签', () => {
  it('编辑标签 / 全角半角、大小写与空白不同的是同一个，中英文不互认', () => {
    expect(tagKey('ｆａｓｔ　api')).toBe(tagKey('FastAPI'))
    expect(tagKey('机器 学习')).toBe(tagKey('机器学习'))
    expect(tagKey('machine learning')).not.toBe(tagKey('机器学习'))
  })
})

describe('分类的写法', () => {
  it.each([
    ['ai', 'AI'],
    ['ＡＩ', 'AI'],
    [' a i ', 'AI'],
    ['开发 工具', '开发工具'],
  ])('点选分类标签 / 大小写、全角与空白不同的是同一个分类：「%s」', (name, category) => {
    expect(categoryOf(name)).toBe(category)
  })

  it.each(['人工智能', 'AI工具', ''])('点选分类标签 / 不是分类的名称：「%s」', (name) => {
    expect(categoryOf(name)).toBeUndefined()
  })
})

describe('添加标签', () => {
  it('编辑标签 / 回车添加，整理首尾与连续空白，并读出', () => {
    show()

    type('  机器   学习 ')
    expect(enter()).toBe(false)

    expect(tags()).toEqual(['机器 学习'])
    expect(input()).toHaveValue('')
    expect(said()).toBe('已添加 机器 学习')
  })

  it.each([',', '，', '、'])('编辑标签 / 输入 %s 添加', (separator) => {
    show()

    type(`示例${separator}`)

    expect(tags()).toEqual(['示例'])
    expect(input()).toHaveValue('')
  })

  it('编辑标签 / 粘贴带分隔符的一串时逐个添加', () => {
    show()

    type('甲,乙，丙')

    expect(tags()).toEqual(['甲', '乙', '丙'])
    expect(edits.mock.calls).toEqual([[['甲', '乙', '丙']]])
    expect(input()).toHaveValue('')
    expect(said()).toBe('已添加 甲已添加 乙已添加 丙')
  })

  it('编辑标签 / 点「添加」', () => {
    show()

    type('示例')
    focus(button('添加'))
    expect(tags()).toEqual([])
    fireEvent.click(button('添加'))

    expect(tags()).toEqual(['示例'])
    expect(input()).toHaveValue('')
  })

  it('编辑标签 / 焦点离开标签区时添加', () => {
    show()

    type('示例')
    focus(button('别处'))

    expect(tags()).toEqual(['示例'])
  })

  it('编辑标签 / 焦点在标签区内移动后再离开，同样添加', () => {
    show()

    type('示例')
    focus(button('添加'))
    focus(button('别处'))

    expect(tags()).toEqual(['示例'])
  })

  it('编辑标签 / 只是窗口失去焦点、输入框仍持有焦点时不添加', () => {
    show()

    type('机器学')
    fireEvent.focusOut(input())

    expect(tags()).toEqual([])
    expect(input()).toHaveValue('机器学')
  })

  // A tap on a button does not move the focus on an iPhone.
  it('编辑标签 / 点了别处而焦点没有移走时也添加', () => {
    show()

    type('示例')
    fireEvent.click(button('别处'))

    expect(tags()).toEqual(['示例'])
  })

  it('编辑标签 / 只有空白时不添加', () => {
    show()

    type('   ')
    enter()

    expect(edits).not.toHaveBeenCalled()
    expect(input()).toHaveValue('')
  })
})

describe('拼音组字时回车', () => {
  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }],
  ])('编辑标签 / %s 的回车不添加，之后再按才添加', (_, init) => {
    show()

    type('biaoqian')
    enter(init)

    expect(tags()).toEqual([])
    expect(input()).toHaveValue('biaoqian')
    enter()
    expect(tags()).toEqual(['biaoqian'])
  })

  const compose = (letters: string) => {
    focus(input())
    fireEvent.compositionStart(input())
    fireEvent.change(input(), { target: { value: letters } })
  }
  /** The page goes to the background. */
  function hide() {
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    state.mockRestore()
  }
  const end = (value: string) => fireEvent.compositionEnd(input(), { target: { value } })
  /** The window loses the focus; the input stays the focused element of the page. */
  const blurWindow = () => fireEvent.focusOut(input())

  it.each([
    ['直接切后台', () => hide()],
    ['切后台后组字结束才到', () => (hide(), end('biaoqian'))],
    ['窗口先失焦再切后台', () => (blurWindow(), hide())],
    ['失焦、组字结束、再切后台', () => (blurWindow(), end('biaoqian'), hide())],
    ['切后台两次', () => (hide(), hide())],
    ['点了别处再切后台', () => (fireEvent.click(button('别处')), hide())],
  ])('拼音组字时回车 / 组字中%s：不添加半截拼音，文字留着', (_, leave) => {
    show()
    compose('biaoqian')

    leave()

    expect(tags()).toEqual([])
    expect(input()).toHaveValue('biaoqian')
    expect(pendingRef.current()).toBe(true)
  })

  it('编辑标签 / 组字结束后转入后台照旧添加', () => {
    show()
    compose('示例')
    end('示例')

    hide()

    expect(tags()).toEqual(['示例'])
    expect(input()).toHaveValue('')
  })

  it('编辑标签 / 切后台时没加的半截拼音，回来加上后，下一次切后台照旧添加', () => {
    show()
    compose('biaoqian')
    hide()
    enter()
    expect(tags()).toEqual(['biaoqian'])

    type('示例')
    hide()

    expect(tags()).toEqual(['biaoqian', '示例'])
  })

  it('编辑标签 / 组字中转入后台而没有收到组字结束，之后的逗号照样添加', () => {
    show()
    compose('biaoqian')
    hide()

    type('示例，')

    expect(tags()).toEqual(['示例'])
    expect(input()).toHaveValue('')
  })

  it('编辑标签 / 组字中的逗号不添加，组字结束后才处理', () => {
    show()
    focus(input())

    fireEvent.compositionStart(input())
    fireEvent.change(input(), { target: { value: '示例，' } })
    expect(tags()).toEqual([])
    expect(input()).toHaveValue('示例，')
    fireEvent.compositionEnd(input())

    expect(tags()).toEqual(['示例'])
    expect(input()).toHaveValue('')
  })

  it('编辑标签 / 组字结束时没有分隔符就不添加', () => {
    show()
    focus(input())

    fireEvent.compositionStart(input())
    fireEvent.change(input(), { target: { value: '示例' } })
    fireEvent.compositionEnd(input())

    expect(tags()).toEqual([])
  })
})

describe('不添加并写出原因', () => {
  it('编辑标签 / 与已有的相同：不重复添加，输入留着', () => {
    show({ tags: ['FastAPI'] })

    type('ｆａｓｔ api')
    enter()

    expect(tags()).toEqual(['FastAPI'])
    expect(said()).toBe('已经有这个标签')
    expect(input()).toHaveValue('ｆａｓｔ api')
    expect(edits).not.toHaveBeenCalled()
  })

  it('标签的限制 / 超过 30 个码点不添加，30 个表情可以', () => {
    show()

    type('𠮷'.repeat(31))
    enter()
    expect(tags()).toEqual([])
    expect(said()).toBe('每个标签最多 30 个字符')
    expect(input()).toHaveValue('𠮷'.repeat(31))

    type('😀'.repeat(30))
    enter()
    expect(tags()).toEqual(['😀'.repeat(30)])
  })

  it('标签的限制 / 页面上到上限', () => {
    show({ tags: ['1', '2', '3', '4', '5'] })

    type('6')
    enter()

    expect(tags()).toHaveLength(5)
    expect(said()).toBe('最多 5 个标签')
    expect(input()).toHaveValue('6')
  })

  it('标签的限制 / 一串里放不下的留在输入框', () => {
    show({ tags: ['1', '2', '3', '4'] })

    type('甲,乙,丙')

    expect(tags()).toEqual(['1', '2', '3', '4', '甲'])
    expect(input()).toHaveValue('乙、丙')
  })

  it('编辑标签 / 再输入时收起原因，同样的原因能再读出', () => {
    show({ tags: ['示例'] })
    type('示例')
    enter()

    type('示例2')
    expect(said()).toBe('')

    type('示例')
    enter()
    expect(said()).toBe('已经有这个标签')
  })

  it('编辑标签 / 同样被拒的文字再按一次回车：文字不变，再读出一次', () => {
    show({ tags: ['示例'] })
    type('示例')
    enter()
    const region = document.querySelector('[aria-live="polite"]')!
    // A screen reader reads what is added to the region; the same text left in place is silent.
    const seen = new MutationObserver(() => {})
    seen.observe(region, { childList: true, subtree: true, characterData: true })

    enter()

    const added = seen.takeRecords().flatMap(({ addedNodes }) => [...addedNodes])
    expect(added.map((node) => node.textContent)).toEqual(['已经有这个标签'])
    expect(said()).toBe('已经有这个标签')
    expect(document.querySelector('[aria-live="polite"]')).toBe(region)
  })

  it('编辑标签 / 服务器拒绝的原因与输入框关联', () => {
    show({ error: '最多 30 个字符' })

    expect(input()).toHaveAccessibleDescription('最多 30 个字符')
    expect(input()).toBeInvalid()
  })
})

describe('删除标签', () => {
  it('编辑标签 / 单独删除并读出', () => {
    show({ tags: ['甲', '乙'] })

    fireEvent.click(button('删除标签 甲'))

    expect(tags()).toEqual(['乙'])
    expect(said()).toBe('已删除 甲')
  })

  it('编辑标签 / 键盘删除后焦点到输入框，输入里没加的字不受影响', () => {
    show({ tags: ['甲'] })
    type('乙')

    focus(button('删除标签 甲'))
    fireEvent.click(button('删除标签 甲'))

    expect(input()).toHaveFocus()
    expect(input()).toHaveValue('乙')
    expect(tags()).toEqual([])
  })

  it('编辑标签 / 指针按下删除按钮不让输入框失焦', () => {
    show({ tags: ['甲'] })

    expect(fireEvent.pointerDown(button('删除标签 甲'))).toBe(false)
  })
})

describe('用过的标签', () => {
  const used = ['FastAPI', '机器学习', '示例']

  it('编辑标签 / 列出来，去掉本篇已有的，随输入过滤', () => {
    show({ used, tags: ['示例'] })
    expect(offered()).toEqual(['FastAPI', '机器学习'])

    type('fast')
    expect(offered()).toEqual(['FastAPI'])

    type('没有这个')
    expect(screen.queryByRole('group', { name: '用过的标签' })).toBeNull()
  })

  it('编辑标签 / 最多列 10 个', () => {
    show({ used: Array.from({ length: 12 }, (_, i) => `标签${i}`) })

    expect(offered()).toHaveLength(10)
  })

  it('编辑标签 / 点选用过的标签，再输入同一个时读出已经有', () => {
    show({ used })
    type('fa')

    expect(fireEvent.pointerDown(button('FastAPI'))).toBe(false)
    fireEvent.click(button('FastAPI'))

    expect(tags()).toEqual(['FastAPI'])
    expect(edits.mock.calls).toEqual([[['FastAPI']]])
    expect(input()).toHaveValue('')
    expect(queryButton('FastAPI')).toBeNull()
    type('fastapi')
    enter()
    expect(tags()).toEqual(['FastAPI'])
    expect(said()).toBe('已经有这个标签')
  })

  it('编辑标签 / 键盘点选后焦点到输入框', () => {
    show({ used })

    focus(button('FastAPI'))
    fireEvent.click(button('FastAPI'))

    expect(input()).toHaveFocus()
  })

  it('编辑标签 / 与用过的相同时用已有写法', () => {
    show({ used })

    type('fast api')
    enter()

    expect(tags()).toEqual(['FastAPI'])
    expect(said()).toBe('已添加 FastAPI')
  })

  it('编辑标签 / 输入与分类相同的文字', () => {
    show({ used: ['ai'] })
    expect(queryButton('ai')).toBeNull()

    type('ＡＩ')
    enter()

    expect(edits).toHaveBeenLastCalledWith(['AI'])
    expect(queryButton('ai')).toBeNull()
  })

  it('用过的标签只给作者 / 列表读不到', () => {
    show({ used: null })

    type('示例')
    enter()

    expect(tags()).toEqual(['示例'])
    expect(screen.getByText('用过的标签读不出来')).toBeInTheDocument()
  })
})

describe('英文界面与只读', () => {
  it('编辑标签 / 英文界面，已有标签不翻译', () => {
    show({ lang: 'en', tags: ['示例'], used: ['机器学习'] })
    const box = screen.getByRole('textbox', { name: 'Tags' })
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Used before' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove tag 示例' })).toHaveTextContent('示例')

    fireEvent.change(box, { target: { value: '示例,' } })
    expect(said()).toBe('Already added')
    fireEvent.change(box, { target: { value: '甲,' } })
    expect(said()).toBe('Added 甲')
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag 甲' }))
    expect(said()).toBe('Removed 甲')
    fireEvent.change(box, { target: { value: `${'a'.repeat(31)},` } })
    expect(said()).toBe('Each tag can have up to 30 characters')
    fireEvent.change(box, { target: { value: '乙,丙,丁,戊,己,' } })
    expect(said()).toContain('Up to 5 tags')
  })

  it('编辑标签 / 英文界面读不到用过的标签', () => {
    show({ lang: 'en', used: null })

    expect(screen.getByText('Couldn’t load used tags')).toBeInTheDocument()
  })

  it('编辑标签 / 只读时不能增删', () => {
    show({ readOnly: true, tags: ['甲'], used: ['乙'] })

    expect(input()).toHaveAttribute('readonly')
    expect(button('添加')).toBeDisabled()
    expect(button('删除标签 甲')).toBeDisabled()
    expect(button('乙')).toBeDisabled()
    enter()
    expect(edits).not.toHaveBeenCalled()
  })
})

describe('没添加的文字', () => {
  const away = () => button('别处')

  // A tag or a tip appearing at the press would move the button before the release.
  it('编辑标签 / 按住别处期间什么都不变，点下去时才添加', () => {
    show()
    type('示例')

    fireEvent.mouseDown(away())
    focus(away())
    expect(tags()).toEqual([])
    fireEvent.mouseUp(away())
    fireEvent.click(away())

    expect(tags()).toEqual(['示例'])
  })

  it('编辑标签 / 按下后没有形成点击，松开后添加', () => {
    vi.useFakeTimers()
    show()
    type('示例')

    fireEvent.mouseDown(away())
    focus(away())
    fireEvent.mouseUp(away())
    act(() => vi.runAllTimers())
    vi.useRealTimers()

    expect(tags()).toEqual(['示例'])
  })

  it('拼音组字时回车 / 组字中点了别处而焦点没走，不添加半截拼音', () => {
    show()
    focus(input())
    fireEvent.compositionStart(input())
    fireEvent.change(input(), { target: { value: 'biaoq' } })

    fireEvent.click(away())

    expect(tags()).toEqual([])
    expect(input()).toHaveValue('biaoq')
    // The end of composing may never be told: the next separator still counts.
    fireEvent.change(input(), { target: { value: 'biaoq,' } })
    expect(tags()).toEqual(['biaoq'])
  })

  it('编辑标签 / 留下的放不下的文字，不因删字而被重新添加', () => {
    show({ tags: ['1', '2', '3', '4'] })
    type('甲,乙,丙')
    fireEvent.click(button('删除标签 1'))

    fireEvent.change(input(), { target: { value: '乙、' } })

    expect(tags()).toEqual(['2', '3', '4', '甲'])
    expect(input()).toHaveValue('乙、')
    fireEvent.change(input(), { target: { value: '乙、丁,' } })
    expect(tags()).toEqual(['2', '3', '4', '甲', '乙'])
  })

  it('编辑标签 / 添加与删除以控制器里现有的标签为准', () => {
    show({ current: () => ['甲'] })

    type('乙')
    enter()

    expect(edits).toHaveBeenLastCalledWith(['甲', '乙'])
  })

  it.each([
    ['示例', true],
    ['已有', false],
    ['a'.repeat(31), false],
    ['   ', false],
  ])('编辑标签 / 报告「%s」能否添加', (text, addable) => {
    show({ tags: ['已有'] })

    type(text)

    expect(pending).toHaveBeenLastCalledWith(addable)
    expect(pendingRef.current()).toBe(text.trim() !== '')
  })
})

describe('确认框开着时', () => {
  const inDialog = () => button('确认框里')
  /** As on an iPhone: the input keeps the focus until the dialog takes it. */
  function ask(view: ReturnType<typeof show>) {
    view.rerender(<Harness asked />)
    focus(inDialog())
  }

  it('编辑标签 / 焦点移进确认框时不添加，文字留着', () => {
    const view = show()
    focus(input())
    fireEvent.compositionStart(input())
    fireEvent.change(input(), { target: { value: 'shili' } })

    ask(view)

    expect(tags()).toEqual([])
    expect(input()).toHaveValue('shili')
    expect(edits).not.toHaveBeenCalled()
  })

  it('编辑标签 / 确认框开着时转入后台也不添加', () => {
    const view = show()
    focus(input())
    fireEvent.compositionStart(input())
    fireEvent.change(input(), { target: { value: '示例' } })
    ask(view)
    // Some browsers tell the end of composing once the focus has gone.
    fireEvent.compositionEnd(input())

    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    state.mockRestore()

    expect(tags()).toEqual([])
    expect(input()).toHaveValue('示例')
  })
})

describe('看不见的字符', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'
  const unseen = ['\u200B', '\u200C', '\u200E', '\u200F', '\u2060', '\uFEFF']

  it.each(unseen)('标签的限制 / 整理时去掉 %j，匹配键不受影响', (char) => {
    show({ tags: ['示例'] })

    expect(tagKey(`Fast${char}API`)).toBe('fastapi')
    type(`${char}甲${char}乙${char}`)
    enter()
    expect(tags()).toEqual(['示例', '甲乙'])
    type(`示${char}例`)
    enter()
    expect(said()).toBe('已经有这个标签')
  })

  it('标签的限制 / 组合表情保持原样', () => {
    show()

    type(family)
    enter()
    type('\u2764\uFE0F')
    enter()

    expect(tags()).toEqual([family, '\u2764\uFE0F'])
  })

  it.each(['\u200B', '\u200D', '\uFE0F', '\u200D \uFE0F\u2060'])(
    '标签的限制 / 只有 %j 当作没填',
    (text) => {
      show()

      type(text)
      expect(pendingRef.current()).toBe(false)
      enter()

      expect(tagKey(text)).toBe('')
      expect(edits).not.toHaveBeenCalled()
      expect(input()).toHaveValue('')
      expect(said()).toBe('')
    },
  )

  it('标签的限制 / 长度按整理后的内容算', () => {
    show()

    type([...'a'.repeat(30)].join('\u200B'))
    enter()

    expect(tags()).toEqual(['a'.repeat(30)])
  })
})

describe('占位灰字与加号', () => {
  it.each([
    ['zh', '标签', '也可以自己输入别的标签'],
    ['en', 'Tags', 'Or type another tag'],
  ] as const)('编辑标签 / 输入框的占位灰字（%s）', (lang, name, placeholder) => {
    show({ lang })

    expect(screen.getByRole('textbox', { name })).toHaveAttribute('placeholder', placeholder)
  })

  it.each(['light', 'dark'] as const)('编辑标签 / 占位灰字在%s下对比度够', (scheme) => {
    const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf-8')
    const rule = /\.tagEntry > \.input::placeholder \{([^}]*)\}/.exec(read('write.module.css'))?.[1]
    expect(rule).toContain('color: var(--muted);')
    expect(rule).toContain('opacity: 1;')
    const tokens = readTokens(read('../../styles/tokens.css'), scheme)
    const ratio = contrastRatio(parseColor(tokens.muted!), parseColor(tokens.surface!))
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })

  it('用过的标签只给作者 / 每项前有只给眼睛看的加号', () => {
    show({ used: ['FastAPI'] })

    const pick = screen.getByRole('button', { name: 'FastAPI' })

    expect(pick).toHaveTextContent('+FastAPI')
    expect(within(pick).getByText('+')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('点选分类标签', () => {
  const group = (name = '分类') => screen.getByRole('group', { name })
  const categories = (name?: string) => within(group(name)).getAllByRole('button')
  const pressed = (name: string) => button(name).getAttribute('aria-pressed')
  const compose = (letters: string) => {
    focus(input())
    fireEvent.compositionStart(input())
    fireEvent.change(input(), { target: { value: letters } })
  }
  const end = (value: string) => fireEvent.compositionEnd(input(), { target: { value } })
  /** As on an iPhone the input keeps the focus; elsewhere the button may take it. */
  const taps = [
    ['焦点留在输入框', (name: string) => void fireEvent.click(button(name))],
    [
      '焦点移到按钮上',
      (name: string) => {
        focus(button(name))
        fireEvent.click(button(name))
      },
    ],
  ] as const

  // Written out: compared with CATEGORIES itself, a name missing from it would not show.
  const listed = ['AI', '软件', '硬件', '具身智能', '开发工具', '项目管理', '职场', '商业', '生活']
  const english = [
    'AI',
    'Software',
    'Hardware',
    'Embodied AI',
    'Developer tools',
    'Project management',
    'Careers',
    'Business',
    'Life',
  ]

  it('点选分类标签 / 固定列出九个，读不到用过的标签时也在', () => {
    show({ used: null })

    expect(categories().map((b) => b.textContent)).toEqual(listed)
    expect(categories().map((b) => b.getAttribute('aria-pressed'))).toEqual(Array(9).fill('false'))
  })

  it('点选分类标签 / 点一下选上，再点取消', () => {
    show()

    fireEvent.click(button('软件'))

    expect(edits).toHaveBeenLastCalledWith(['软件'])
    expect(pressed('软件')).toBe('true')
    expect(queryButton('删除标签 软件')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
    expect(said()).toBe('已添加 软件')

    fireEvent.click(button('软件'))

    expect(edits).toHaveBeenLastCalledWith([])
    expect(pressed('软件')).toBe('false')
    expect(said()).toBe('已删除 软件')
  })

  it('点选分类标签 / 已满 5 个时不加上', () => {
    show({ tags: ['1', '2', '3', '4', '5'] })

    fireEvent.click(button('商业'))

    expect(pressed('商业')).toBe('false')
    expect(said()).toBe('最多 5 个标签')
    expect(edits).not.toHaveBeenCalled()
  })

  it('点选分类标签 / 旧文章写法不同', () => {
    show({ tags: ['ai'] })

    expect(pressed('AI')).toBe('true')
    expect(queryButton('删除标签 ai')).toBeNull()
    expect(edits).not.toHaveBeenCalled()

    fireEvent.click(button('AI'))
    expect(edits.mock.calls).toEqual([[[]]])
    fireEvent.click(button('AI'))
    expect(edits).toHaveBeenLastCalledWith(['AI'])
  })

  it('点选分类标签 / 与自己输入的一起用', () => {
    show()
    type('树莓派')

    fireEvent.click(button('硬件'))
    expect(input()).toHaveValue('树莓派')
    fireEvent.click(button('添加'))

    expect(edits).toHaveBeenLastCalledWith(['硬件', '树莓派'])
    expect(tags()).toEqual(['树莓派'])
  })

  it('点选分类标签 / 指针按下不让输入框失焦', () => {
    show()

    expect(fireEvent.pointerDown(button('软件'))).toBe(false)
  })

  it('点选分类标签 / 键盘取消后焦点留在按钮上', () => {
    show({ tags: ['职场'] })
    type('乙')

    focus(button('职场'))
    fireEvent.click(button('职场'))

    expect(button('职场')).toHaveFocus()
    expect(input()).toHaveValue('乙')
    expect(edits.mock.calls).toEqual([[[]]])
  })

  it('点选分类标签 / 输入的是同一个词时点选上，输入框清空', () => {
    show()
    type('ai')

    fireEvent.click(button('AI'))

    expect(input()).toHaveValue('')
    expect(edits.mock.calls).toEqual([[['AI']]])
  })

  it('点选分类标签 / 输入的是同一个词时取消，离开后不再加回去', () => {
    show({ tags: ['AI'] })
    type('ai')

    fireEvent.click(button('AI'))
    expect(input()).toHaveValue('')
    focus(button('别处'))

    expect(edits.mock.calls).toEqual([[[]]])
  })

  it('点选分类标签 / 已满时同一个词留着', () => {
    show({ tags: ['1', '2', '3', '4', '5'] })
    type('商业')

    fireEvent.click(button('商业'))

    expect(input()).toHaveValue('商业')
  })

  it('点选分类标签 / 组字中点同一个词，之后输入照常添加', () => {
    show()
    compose('ai')

    fireEvent.click(button('AI'))
    expect(edits.mock.calls).toEqual([[['AI']]])
    expect(input()).toHaveValue('')
    type('示例，')

    expect(edits).toHaveBeenLastCalledWith(['AI', '示例'])
    expect(input()).toHaveValue('')
  })

  it('点选分类标签 / 组字中点同一个词而没收到组字结束，之后切后台照旧添加', () => {
    show()
    compose('ai')
    fireEvent.click(button('AI'))
    type('示例')

    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    state.mockRestore()

    expect(edits).toHaveBeenLastCalledWith(['AI', '示例'])
  })

  it.each(taps)('点选分类标签 / 没加完的字留着，也不被加上：%s', (_, tap) => {
    show()
    type('树莓')

    tap('硬件')
    expect(edits.mock.calls).toEqual([[['硬件']]])
    expect(input()).toHaveValue('树莓')
    tap('硬件')

    expect(edits.mock.calls).toEqual([[['硬件']], [[]]])
    expect(input()).toHaveValue('树莓')
  })

  it.each(taps)('点选分类标签 / 拼音组字中点分类，半截拼音留着：%s', (_, tap) => {
    show()
    compose('shumei')

    tap('硬件')
    expect(edits.mock.calls).toEqual([[['硬件']]])
    expect(input()).toHaveValue('shumei')
    end('树莓')

    expect(input()).toHaveValue('树莓')
    expect(edits.mock.calls).toEqual([[['硬件']]])
    enter()
    expect(edits).toHaveBeenLastCalledWith(['硬件', '树莓'])
  })

  it.each(taps)('点选分类标签 / 拼音组字中取消分类，半截拼音留着：%s', (_, tap) => {
    show({ tags: ['硬件'] })
    compose('shumei')

    tap('硬件')

    expect(edits.mock.calls).toEqual([[[]]])
    expect(input()).toHaveValue('shumei')
  })

  it.each(taps)('点选分类标签 / 组字中点过分类后转入后台，仍不添加：%s', (_, tap) => {
    show()
    compose('shumei')
    tap('硬件')

    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    state.mockRestore()

    expect(edits.mock.calls).toEqual([[['硬件']]])
    expect(input()).toHaveValue('shumei')
  })

  it('点选分类标签 / 只读时不能点，已选的看得出', () => {
    show({ readOnly: true, tags: ['软件'] })

    for (const category of categories()) expect(category).toBeDisabled()
    expect(pressed('软件')).toBe('true')
  })

  const css = () => readFileSync(join(import.meta.dirname, 'write.module.css'), 'utf-8')
  const rule = (selector: string) => {
    const start = css().indexOf(`\n${selector} {`)
    return { start, body: css().slice(start, css().indexOf('}', start)) }
  }

  it.each([
    ['zh', '分类', listed],
    ['en', 'Categories', english],
  ] as const)('点选分类标签 / 留出加粗的宽度，名称只读一遍（%s）', (lang, name, shown) => {
    show({ lang })

    categories(name).forEach((category, i) => {
      expect(category).toHaveAccessibleName(shown[i])
      expect(category).toHaveAttribute('data-name', shown[i])
    })
    const spacer = rule('.button.category::after')
    expect(spacer.start).toBeGreaterThan(-1)
    expect(spacer.body).toContain('content: attr(data-name);')
    expect(spacer.body).toContain('font-weight: 600;')
    expect(spacer.body).toContain('visibility: hidden;')
    expect(spacer.body).toContain('height: 0;')
  })

  it.each([
    ['zh', '标签', '（最多 5 个）', '标签（最多 5 个）'],
    ['en', 'Tags', '(up to 5)', 'Tags (up to 5)'],
  ] as const)(
    '点选分类标签 / 「最多 5 个」与名字同一行、同样的样式（%s）',
    (lang, name, note, line) => {
      show({ lang })

      const label = screen.getByText(name, { selector: 'label' })
      const most = screen.getByText(note)
      expect(most.parentElement).toBe(label.parentElement)
      expect(most.parentElement!.textContent).toBe(line)
      expect(most.className).toBe(label.className)
      expect(label.className).not.toBe('')
      expect(screen.getByRole('textbox', { name })).toBeInTheDocument()
    },
  )

  it('点选分类标签 / 英文界面', () => {
    show({ lang: 'en' })

    expect(categories('Categories').map((b) => b.textContent)).toEqual(english)
    for (const category of categories('Categories')) expect(category).not.toHaveAttribute('lang')
  })

  it('点选分类标签 / 英文界面点选', () => {
    show({ lang: 'en' })

    fireEvent.click(button('Software'))

    expect(edits).toHaveBeenLastCalledWith(['软件'])
    expect(said()).toBe('Added Software')
    expect(pressed('Software')).toBe('true')

    fireEvent.click(button('Software'))

    expect(edits).toHaveBeenLastCalledWith([])
    expect(said()).toBe('Removed Software')
    expect(pressed('Software')).toBe('false')
  })

  it.each([
    ['ai', 'AI', 'Added AI'],
    ['软件', '软件', 'Added Software'],
    ['树莓派', '树莓派', 'Added 树莓派'],
  ])('点选分类标签 / 英文界面自己输入「%s」', (text, tag, words) => {
    show({ lang: 'en' })
    const box = screen.getByRole('textbox', { name: 'Tags' })

    fireEvent.change(box, { target: { value: text } })
    fireEvent.keyDown(box, { key: 'Enter' })

    expect(edits.mock.calls).toEqual([[[tag]]])
    expect(said()).toBe(words)
  })

  it('点选分类标签 / 换界面语言后，提示里的分类名跟着换', () => {
    const view = show()
    fireEvent.click(button('软件'))

    view.switchTo('en')
    expect(said()).toBe('Added Software')

    view.switchTo('zh')
    expect(said()).toBe('已添加 软件')
  })

  it('点选分类标签 / 分类、带 × 的标签与下面的距离比各行之间大', () => {
    // On top of the gap of the field (--space-1).
    const apart = rule('.choices:has(> .category, > .tagItem)')
    expect(apart.body).toContain('margin-bottom: var(--space-2);')
  })

  it('点选分类标签 / 选中的样子不只靠颜色，悬停不盖掉', () => {
    const selected = rule(".button.category[aria-pressed='true']")

    expect(selected.body).toContain('background-color: var(--accent-soft);')
    expect(selected.body).toContain('border-color: var(--accent);')
    expect(selected.body).toContain('color: var(--accent-text);')
    expect(selected.body).toContain('font-weight: 600;')
    expect(selected.start).toBeGreaterThan(
      rule(".button:not(:disabled, [aria-disabled='true']):hover").start,
    )
  })
})
