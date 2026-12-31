import { fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostFields } from '@/lib/admin-api'
import {
  applyScope,
  awaitBackupScope,
  backupsOf,
  discardBackup,
  keepBackup,
  listBackups,
  setBackupScope,
  writeBackup as store,
  type Backup,
  type BackupKeeper,
} from './backup'
import type { SaveState } from './saveController'

const ID = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const KEY = `cx-write:backup:${ID}:other`
const NOW = '2026-12-27T13:30:00.000Z'

const written = (bodyMarkdown: string): PostFields => ({
  title: '示例',
  summary: '',
  slug: '',
  bodyMarkdown,
  tags: [],
  language: 'zh',
})
const backup = (body: string, over: Partial<Backup> = {}): Backup => ({
  ...written(body),
  baseVersion: 1,
  changedAt: NOW,
  ...over,
})

/** A copy as another page keeps it. */
const writeBackup = (id: string, data: Backup, copy = 'other') => store({ id, copy, data })
/** The one copy there is, or the last changed. */
const readBackup = (id: string) => backupsOf(id)[0]?.data ?? null
const clearBackup = (id: string) => backupsOf(id).forEach(discardBackup)
const bodies = (id = ID) =>
  backupsOf(id)
    .map(({ data }) => data.bodyMarkdown)
    .sort()

function refuseWrites() {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
}

beforeEach(() => {
  localStorage.clear()
  setBackupScope(null)
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('未保存内容的本机备份', () => {
  it('未保存内容的本机备份 / 只存八个键，多给的不存', () => {
    const more = { ...backup('甲'), id: ID, publicUrl: 'https://example.com', status: 'draft' }

    expect(writeBackup(ID, more)).toBe(true)

    const stored = JSON.parse(localStorage.getItem(KEY)!) as object
    expect(Object.keys(stored).sort()).toEqual([
      'baseVersion',
      'bodyMarkdown',
      'changedAt',
      'language',
      'slug',
      'summary',
      'tags',
      'title',
    ])
    expect(readBackup(ID)).toEqual(backup('甲'))
  })

  it('未保存内容的本机备份 / 两个编号互不覆盖', () => {
    writeBackup(ID, backup('甲'))
    writeBackup(OTHER, backup('乙'))
    clearBackup(ID)

    expect(readBackup(ID)).toBeNull()
    expect(readBackup(OTHER)).toEqual(backup('乙'))
  })

  it.each([
    ['坏 JSON', '{'],
    ['不是对象', 'null'],
    ...Object.keys(backup('甲'))
      .filter((key) => key !== 'tags' && key !== 'language')
      .map((key) => [`缺 ${key} `, JSON.stringify({ ...backup('甲'), [key]: undefined })]),
    ['标签不是数组', JSON.stringify({ ...backup('甲'), tags: '甲' })],
    ['标签里不是字符串', JSON.stringify({ ...backup('甲'), tags: [1] })],
    ['类型不对', JSON.stringify({ ...backup('甲'), title: 1 })],
    ['版本号不对', JSON.stringify({ ...backup('甲'), baseVersion: '1' })],
    ['时间是数字', JSON.stringify({ ...backup('甲'), changedAt: 0 })],
    ['时间不对', JSON.stringify({ ...backup('甲'), changedAt: '昨天' })],
  ])('未保存内容的本机备份 / %s当没有', (_, stored) => {
    localStorage.setItem(KEY, stored)

    expect(readBackup(ID)).toBeNull()
    expect(listBackups()).toEqual([])
  })

  it('本机存储不可用 / 写不进去返回 false，读和删不抛错', () => {
    refuseWrites()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })

    expect(writeBackup(ID, backup('甲'))).toBe(false)
    expect(readBackup(ID)).toBeNull()
    expect(() => clearBackup(ID)).not.toThrow()
  })
})

describe('从列表找回本机内容', () => {
  it('从列表找回本机内容 / 列出全部备份，新的在前，别的键不算', () => {
    localStorage.setItem('theme', 'dark')
    // Without the page it is of: written before pages had keys of their own, never released.
    localStorage.setItem(`cx-write:backup:${ID}`, JSON.stringify(backup('旧键')))
    writeBackup(ID, backup('旧', { changedAt: '2026-12-26T00:00:00.000Z' }))
    writeBackup(OTHER, backup('新', { baseVersion: null }))

    expect(listBackups()).toEqual([
      { id: OTHER, copy: 'other', data: backup('新', { baseVersion: null }) },
      { id: ID, copy: 'other', data: backup('旧', { changedAt: '2026-12-26T00:00:00.000Z' }) },
    ])
  })
})

describe('未保存内容的本机备份：何时写与删', () => {
  let state: SaveState
  let keeper: BackupKeeper
  const onAvailable = vi.fn()

  function start(over: Partial<SaveState> = {}) {
    state = {
      phase: 'saved',
      dirty: false,
      post: null,
      baseVersion: 1,
      fields: written(''),
      unconfirmed: false,
      deleting: false,
      gone: false,
      ...over,
    }
    keeper = keepBackup({ id: ID, read: () => state, onAvailable })
  }

  function set(over: Partial<SaveState>) {
    state = { ...state, ...over }
    keeper.changed()
  }

  const type = (body: string) => set({ fields: written(body), dirty: true })

  function hide() {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  }

  beforeEach(() => onAvailable.mockReset())
  afterEach(() => keeper.close())

  it('未保存内容的本机备份 / 停止输入 1 秒时写', () => {
    start()
    type('甲')
    vi.advanceTimersByTime(999)
    expect(readBackup(ID)).toBeNull()
    vi.advanceTimersByTime(1)

    expect(readBackup(ID)).toEqual(backup('甲'))
  })

  it('未保存内容的本机备份 / 一直不停地输入也每秒写一次', () => {
    start()
    for (let i = 1; i <= 5; i += 1) {
      type('字'.repeat(i))
      vi.advanceTimersByTime(300)
    }

    expect(readBackup(ID)?.bodyMarkdown).toBe('字字字字')
  })

  it('标签页被回收后恢复 / 转入后台立即写', () => {
    start()
    type('甲')
    hide()

    expect(readBackup(ID)?.bodyMarkdown).toBe('甲')
  })

  it('标签页被回收后恢复 / pagehide 立即写', () => {
    start()
    type('甲')
    window.dispatchEvent(new Event('pagehide'))

    expect(readBackup(ID)?.bodyMarkdown).toBe('甲')
  })

  it('标签页被回收后恢复 / 时间是最后一次改动，不是写入的时候', () => {
    start()
    type('甲')
    vi.advanceTimersByTime(60_000)
    hide()

    expect(readBackup(ID)?.changedAt).toBe(NOW)
  })

  it('未保存内容的本机备份 / 没有未保存内容时转入后台不写', () => {
    start()
    hide()

    expect(localStorage.length).toBe(0)
  })

  it('保存成功后清除 / 内容都存上了就删，之后不再写', () => {
    start()
    type('甲')
    vi.advanceTimersByTime(1000)
    type('甲乙')
    set({ dirty: false, baseVersion: 2 })
    expect(readBackup(ID)).toBeNull()
    vi.advanceTimersByTime(60_000)
    hide()

    expect(readBackup(ID)).toBeNull()
  })

  it('保存成功后清除 / 保存途中又输入的留着，并记新的版本号', () => {
    start()
    type('甲')
    vi.advanceTimersByTime(1000)
    type('甲乙')
    set({ baseVersion: 2 })

    expect(readBackup(ID)).toEqual(
      backup('甲乙', { baseVersion: 2, changedAt: '2026-12-27T13:30:01.000Z' }),
    )
  })

  it('保存成功后清除 / 另一个标签页写的备份不删', () => {
    start()
    type('甲')
    vi.advanceTimersByTime(1000)
    writeBackup(ID, backup('另一页写的'))
    set({ dirty: false, baseVersion: 2 })

    expect(readBackup(ID)?.bodyMarkdown).toBe('另一页写的')
  })

  it('保存成功后清除 / 恢复来的备份在存上之前留着，时间不变，存上后删', () => {
    const old = backup('路上写的', { baseVersion: null, changedAt: '2026-12-20T00:00:00.000Z' })
    writeBackup(ID, old)
    start({ baseVersion: null })
    keeper.adopt({ id: ID, copy: 'other', data: old })
    type('路上写的')
    vi.advanceTimersByTime(1000)
    hide()
    expect(readBackup(ID)).toEqual(old)

    set({ dirty: false, baseVersion: 1 })
    expect(readBackup(ID)).toBeNull()
  })

  it('本机存储不可用 / 写不进去时告知，能写了再告知', () => {
    start()
    const refused = refuseWrites()
    type('甲')
    vi.advanceTimersByTime(1000)
    expect(onAvailable).toHaveBeenLastCalledWith(false)
    refused.mockRestore()
    type('甲乙')
    vi.advanceTimersByTime(1000)

    expect(onAvailable).toHaveBeenLastCalledWith(true)
    expect(readBackup(ID)?.bodyMarkdown).toBe('甲乙')
  })

  it('编号被占用 / 备份从旧键移到新键', () => {
    start({ baseVersion: null })
    type('甲')
    vi.advanceTimersByTime(1000)
    keeper.move(OTHER)
    expect(listBackups().map(({ id }) => id)).toEqual([OTHER])
    type('甲乙')
    vi.advanceTimersByTime(1000)

    expect(listBackups()).toEqual([
      {
        id: OTHER,
        copy: expect.any(String) as string,
        data: backup('甲乙', { baseVersion: null, changedAt: '2026-12-27T13:30:01.000Z' }),
      },
    ])
  })

  it('编号被占用 / 新键写不进去就留着旧键', () => {
    start({ baseVersion: null })
    type('甲')
    vi.advanceTimersByTime(1000)
    refuseWrites()
    keeper.move(OTHER)

    expect(readBackup(ID)?.bodyMarkdown).toBe('甲')
  })

  it('编号被占用 / 新键先写不进去、之后写成了，旧键就清掉', () => {
    start({ baseVersion: null })
    type('甲')
    vi.advanceTimersByTime(1000)
    const refused = refuseWrites()
    keeper.move(OTHER)
    refused.mockRestore()
    // Not typed since, but the new id has no backup yet.
    keeper.changed()
    vi.advanceTimersByTime(1000)

    expect(listBackups()).toEqual([
      {
        id: OTHER,
        copy: expect.any(String) as string,
        data: backup('甲', { baseVersion: null }),
      },
    ])
  })

  it('编号被占用 / 新键一直写不进去，内容存上后旧键也清掉', () => {
    start({ baseVersion: null })
    type('甲')
    vi.advanceTimersByTime(1000)
    refuseWrites()
    keeper.move(OTHER)
    set({ dirty: false, baseVersion: 1 })

    expect(listBackups()).toEqual([])
  })

  it.each<[string, () => void]>([
    ['转入后台', hide],
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    ['离开编辑页', () => keeper.close()],
  ])('未保存内容的本机备份 / %s时，没有新改动就不盖掉另一个标签页写的', (_, leave) => {
    start()
    type('甲')
    vi.advanceTimersByTime(1000)
    writeBackup(ID, backup('另一页写的'))
    leave()

    expect(bodies()).toEqual(['另一页写的', '甲'])
  })

  it('未保存内容的本机备份 / 没有新改动但备份已不在：转入后台时照常写', () => {
    start()
    type('甲')
    vi.advanceTimersByTime(1000)
    clearBackup(ID)
    hide()

    expect(readBackup(ID)).toEqual(backup('甲'))
  })

  it('标签页被回收后恢复 / 离开编辑页时把还没写的写下来，之后不再写', () => {
    start()
    type('甲')
    keeper.close()
    expect(readBackup(ID)?.bodyMarkdown).toBe('甲')
    clearBackup(ID)
    vi.advanceTimersByTime(60_000)
    hide()
    window.dispatchEvent(new Event('pagehide'))

    expect(readBackup(ID)).toBeNull()
  })
})

describe('未保存内容的本机备份：同一篇开在几个标签页', () => {
  const opened: BackupKeeper[] = []

  /** One tab with the post open, its inputs driven by hand. */
  function tab(id = ID) {
    let state: SaveState = {
      phase: 'saved',
      dirty: false,
      post: null,
      baseVersion: 1,
      fields: written(''),
      unconfirmed: false,
      deleting: false,
      gone: false,
    }
    const onAvailable = vi.fn()
    const keeper = keepBackup({ id, read: () => state, onAvailable })
    opened.push(keeper)
    const set = (over: Partial<SaveState>) => {
      state = { ...state, ...over }
      keeper.changed()
    }
    return {
      keeper,
      onAvailable,
      type(body: string) {
        set({ fields: written(body), dirty: true })
        vi.advanceTimersByTime(1000)
      },
      saved: () => set({ dirty: false, baseVersion: 2 }),
    }
  }

  const leave = () => window.dispatchEvent(new Event('pagehide'))
  const copyWith = (body: string) => listBackups().find(({ data }) => data.bodyMarkdown === body)!

  /** Removes a copy as another tab does: the browser tells every tab but that one. */
  function removeElsewhere(body: string) {
    const { id, copy } = copyWith(body)
    const key = `cx-write:backup:${id}:${copy}`
    localStorage.removeItem(key)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }))
  }

  afterEach(() => opened.splice(0).forEach((keeper) => keeper.close()))

  it('两个标签页编辑同一篇 / 各写各的，谁也不盖掉谁', () => {
    const [first, second, third] = [tab(), tab(), tab()]
    first.type('a')
    second.type('b')
    third.type('c')
    expect(bodies()).toEqual(['a', 'b', 'c'])
    first.type('a2')
    leave()

    expect(bodies()).toEqual(['a2', 'b', 'c'])
  })

  it('两个标签页编辑同一篇 / 一个标签页只有一份，随机串只在键里', () => {
    const page = tab()
    page.type('a')
    page.type('a2')
    leave()

    expect(Object.keys(localStorage)).toEqual([
      expect.stringMatching(
        new RegExp(`^cx-write:backup:${ID}:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`),
      ),
    ])
    expect(Object.keys(JSON.parse(Object.values(localStorage)[0] as string) as object)).toEqual([
      'title',
      'summary',
      'slug',
      'bodyMarkdown',
      'tags',
      'language',
      'baseVersion',
      'changedAt',
    ])
  })

  it.each([
    [0, ['b']],
    [1, ['a']],
  ])('保存成功后清除 / 只删本页那一份：第 %i 页保存', (index, left) => {
    const tabs = [tab(), tab()]
    tabs[0]!.type('a')
    tabs[1]!.type('b')
    tabs[index]!.saved()
    leave()

    expect(bodies()).toEqual(left)
  })

  it('恢复其中一份 / 换成本页自己的一份，别的不动；存上后只删它', () => {
    writeBackup(ID, backup('a'), 'first')
    writeBackup(ID, backup('b', { changedAt: '2026-12-20T00:00:00.000Z' }), 'second')
    const page = tab()
    page.keeper.adopt(copyWith('b'))
    page.type('b')
    expect(bodies()).toEqual(['a', 'b'])
    expect(copyWith('b').copy).not.toBe('second')
    expect(copyWith('b').data.changedAt).toBe('2026-12-20T00:00:00.000Z')
    page.type('b2')
    expect(bodies()).toEqual(['a', 'b2'])
    page.saved()

    expect(bodies()).toEqual(['a'])
  })

  it('恢复其中一份 / 本页写不进去时，被恢复的那份留着，存上后才删', () => {
    writeBackup(ID, backup('a'))
    const refused = refuseWrites()
    const page = tab()
    page.keeper.adopt(copyWith('a'))
    page.type('a2')
    expect(bodies()).toEqual(['a'])
    page.saved()
    refused.mockRestore()

    expect(bodies()).toEqual([])
  })

  it('恢复其中一份 / 那份的页面还开着又写了新的：新的不删', () => {
    const first = tab()
    first.type('a')
    const second = tab()
    second.keeper.adopt(copyWith('a'))
    first.type('a2')
    second.type('a')
    second.saved()

    expect(bodies()).toEqual(['a2'])
  })

  it('另一页丢弃了这一页的备份 / 内容还没存上：立即补写回来', () => {
    tab().type('a')
    tab().type('b')
    removeElsewhere('a')

    expect(bodies()).toEqual(['a', 'b'])
  })

  it('另一页丢弃了这一页的备份 / 整个本机存储被清空也补写', () => {
    tab().type('a')
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))

    expect(bodies()).toEqual(['a'])
  })

  it('另一页丢弃了这一页的备份 / 没收到通知：回到这一页时补写', () => {
    tab().type('a')
    localStorage.clear()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))

    expect(bodies()).toEqual(['a'])
  })

  it('另一页丢弃了这一页的备份 / 内容已存上，或页面已关：不补写', () => {
    const [saved, closed] = [tab(), tab()]
    saved.type('a')
    saved.saved()
    closed.type('b')
    closed.keeper.close()
    removeElsewhere('b')

    expect(bodies()).toEqual([])
  })

  it('编号被占用 / 只把本页那一份移到新编号', () => {
    tab().type('a')
    const second = tab()
    second.type('b')
    second.keeper.move(OTHER)

    expect(bodies()).toEqual(['a'])
    expect(bodies(OTHER)).toEqual(['b'])
  })

  it('本机存储不可用 / 写不进去：告知，别的标签页的那份不动', () => {
    tab().type('a')
    refuseWrites()
    const second = tab()
    second.type('b')

    expect(second.onAvailable).toHaveBeenLastCalledWith(false)
    expect(bodies()).toEqual(['a'])
  })

  it('丢弃前先核对 / 还是显示的那份才删，别的留着', () => {
    tab().type('a')
    writeBackup(ID, backup('b'))
    discardBackup(copyWith('b'))

    expect(bodies()).toEqual(['a'])
  })

  it.each([
    ['内容不同', backup('更新的')],
    ['时间不同', backup('显示的', { changedAt: '2026-12-27T14:00:00.000Z' })],
  ])('丢弃前先核对 / %s就不删', (_, newer) => {
    writeBackup(ID, backup('显示的'))
    const [shown] = listBackups()
    writeBackup(ID, newer)
    discardBackup(shown!)

    expect(readBackup(ID)).toEqual(newer)
  })
})

describe('未保存内容的本机备份：标签', () => {
  /** As a page from before tags stored it. */
  function old(data = backup('甲')) {
    const rest: Backup = { ...data }
    delete rest.tags
    localStorage.setItem(KEY, JSON.stringify(rest))
    return rest
  }
  const state = (tags: string[]) =>
    ({ dirty: true, baseVersion: 1, fields: { ...written('甲'), tags } }) as SaveState

  it('恢复标签 / 带标签的备份原样读回', () => {
    writeBackup(ID, backup('甲', { tags: ['示例'] }))

    expect(readBackup(ID)?.tags).toEqual(['示例'])
  })

  it('恢复标签 / 没有 tags 的旧备份照样读得出，也删得掉', () => {
    const data = old()
    expect(readBackup(ID)).toEqual(data)
    discardBackup({ id: ID, copy: 'other', data })

    expect(listBackups()).toEqual([])
  })

  it('恢复标签 / 旧备份按补上当前标签后的样子也删得掉', () => {
    old()
    discardBackup({ id: ID, copy: 'other', data: backup('甲', { tags: ['示例'] }) })

    expect(listBackups()).toEqual([])
  })

  it('恢复标签 / 恢复旧备份沿用当前标签，改动时间不变', () => {
    const data = old(backup('甲', { changedAt: '2026-12-20T00:00:00.000Z' }))
    let now = state(['示例'])
    const keeper = keepBackup({ id: ID, read: () => now, onAvailable: vi.fn() })
    keeper.adopt({ id: ID, copy: 'other', data })
    now = state(['示例'])
    keeper.changed()
    vi.advanceTimersByTime(1000)

    expect(listBackups().map((each) => each.data)).toEqual([
      backup('甲', { tags: ['示例'], changedAt: '2026-12-20T00:00:00.000Z' }),
    ])
    keeper.close()
  })

  it('恢复标签 / 只改标签也写备份', () => {
    let now = { ...state([]), dirty: false }
    const keeper = keepBackup({ id: ID, read: () => now, onAvailable: vi.fn() })
    now = state(['示例'])
    keeper.changed()
    vi.advanceTimersByTime(1000)

    expect(readBackup(ID)?.tags).toEqual(['示例'])
    keeper.close()
  })
})

describe('未保存内容的本机备份：标签还不知道时', () => {
  it('恢复标签 / 页面从没见过标签时，备份不写 tags', () => {
    let now = { dirty: false, baseVersion: 1, fields: written('') } as SaveState
    const keeper = keepBackup({ id: ID, read: () => now, onAvailable: vi.fn() })
    now = { ...now, dirty: true, fields: written('甲'), tagsUnknown: true }
    keeper.changed()
    vi.advanceTimersByTime(1000)

    expect(readBackup(ID)).not.toHaveProperty('tags')
    keeper.close()
  })
})

describe('未保存内容的本机备份：文章语言', () => {
  const state = (over: Partial<SaveState>) =>
    ({ dirty: true, baseVersion: 1, fields: written('甲'), ...over }) as SaveState
  /** What a page in this state keeps. */
  function keep(over: Partial<SaveState>) {
    const keeper = keepBackup({ id: ID, read: () => state(over), onAvailable: vi.fn() })
    keeper.changed()
    keeper.close()
    return readBackup(ID)
  }

  it('恢复文章语言 / 原样读回', () => {
    writeBackup(ID, backup('甲', { language: 'en' }))

    expect(readBackup(ID)?.language).toBe('en')
  })

  it('恢复文章语言 / 只改语言也写备份', () => {
    let now = state({ dirty: false })
    const keeper = keepBackup({ id: ID, read: () => now, onAvailable: vi.fn() })
    now = state({ fields: { ...written('甲'), language: 'en' } })
    keeper.changed()
    vi.advanceTimersByTime(1000)

    expect(readBackup(ID)?.language).toBe('en')
    keeper.close()
  })

  it('旧的本机备份 / 没有语言：照样读得出，恢复沿用当前语言，也删得掉', () => {
    const data = backup('甲')
    delete data.language
    localStorage.setItem(KEY, JSON.stringify(data))
    expect(readBackup(ID)).toEqual(data)
    expect(readBackup(ID)).not.toHaveProperty('language')
    discardBackup({ id: ID, copy: 'other', data: { ...data, language: 'en' } })

    expect(listBackups()).toEqual([])
  })

  it('未保存内容的本机备份 / 不认识的语言当没说，内容照样读得出', () => {
    localStorage.setItem(KEY, JSON.stringify({ ...backup('甲'), language: 'fr' }))

    expect(readBackup(ID)?.bodyMarkdown).toBe('甲')
    expect(readBackup(ID)).not.toHaveProperty('language')
  })

  it('回应里没有语言 / 页面没见过也没选过：备份不写语言', () => {
    expect(keep({ languageUnknown: true })).not.toHaveProperty('language')
  })

  it('回应里没有语言 / 没见过就选了：写下语言，恢复时要先比对', () => {
    expect(keep({ languageUnchecked: true })).toMatchObject({ language: 'zh', baseVersion: 0 })
  })
})

describe('本机备份按账号分开', () => {
  const me = (backupScope: string | null) =>
    ({ ok: true, data: { isOwner: backupScope === null, backupScope } }) as const
  const listed = () => listBackups().map(({ data }) => data.bodyMarkdown)
  const failed = { ok: false, failure: { kind: 'network' } } as const

  it('本机备份按账号分开 同一台浏览器换账号', () => {
    setBackupScope('a')
    writeBackup(ID, backup('甲的'))
    expect(localStorage.getItem(`cx-write:backup-a:${ID}:other`)).not.toBeNull()

    setBackupScope('b')
    expect(listed()).toEqual([])

    setBackupScope('a')
    expect(listed()).toEqual(['甲的'])
  })

  it('本机备份按账号分开 旧备份', () => {
    localStorage.setItem(KEY, JSON.stringify(backup('站长的')))

    applyScope(me(null))

    expect(listed()).toEqual(['站长的'])
    // The account is not remembered: nothing is ever written on the strength of an earlier answer.
    expect(Object.keys(localStorage)).toEqual([KEY])
  })

  it.each([{ kind: 'not_found' }, { kind: 'server', status: 404 }] as const)(
    '本机备份按账号分开 旧后端没有这个接口（$kind）：按站长',
    (failure) => {
      localStorage.setItem(KEY, JSON.stringify(backup('站长的')))
      setBackupScope('a')

      applyScope({ ok: false, failure })

      expect(listed()).toEqual(['站长的'])
    },
  )

  const UNCLAIMED = `cx-write:backup-unclaimed:${ID}:new`

  it.each(['pending', 'network'])(
    '本机备份按账号分开 账号没确认（%s）：写成未认领，不记到任何账号名下，也不列出',
    (how) => {
      setBackupScope('a')
      writeBackup(ID, backup('甲的'))
      awaitBackupScope()
      if (how === 'network') applyScope(failed)

      expect(writeBackup(ID, backup('不知是谁的'), 'new')).toBe(true)

      expect(Object.keys(localStorage).sort()).toEqual([`cx-write:backup-a:${ID}:other`, UNCLAIMED])
      expect(listed()).toEqual([])
      expect(backupsOf(ID)).toEqual([])
    },
  )

  it.each([['a'], ['b'], [null]])(
    '本机备份按账号分开 未认领的备份：之后确认身份的 %s 看得到并认得出，能丢弃',
    (scope) => {
      applyScope(failed)
      writeBackup(ID, backup('不知是谁的'), 'new')

      applyScope(me(scope))

      expect(listBackups()).toEqual([
        { id: ID, copy: 'new', unclaimed: true, data: backup('不知是谁的') },
      ])
      discardBackup(listBackups()[0])
      expect(localStorage.getItem(UNCLAIMED)).toBeNull()
    },
  )

  it('本机备份按账号分开 账号被拒绝：什么都不写', () => {
    applyScope({ ok: false, failure: { kind: 'not_author' } })

    expect(writeBackup(ID, backup('别人的'), 'new')).toBe(false)
    expect(localStorage.length).toBe(0)
  })

  /** A page whose load has not been told the account yet. */
  function unanswered() {
    awaitBackupScope()
    const onAvailable = vi.fn()
    const state = { dirty: true }
    const keeper = keepBackup({
      id: ID,
      read: () => ({ fields: written('正在写的'), ...state, baseVersion: 1 }) as SaveState,
      onAvailable,
    })
    keeper.changed()
    vi.advanceTimersByTime(1000)
    return { keeper, state, onAvailable }
  }
  const keys = () => Object.keys(localStorage)

  it('本机备份按账号分开 问到账号前写的先记成未认领，问到后转到该账号名下', () => {
    const { keeper, onAvailable } = unanswered()
    expect(keys()).toEqual([expect.stringMatching(/^cx-write:backup-unclaimed:/)])
    expect(onAvailable).toHaveBeenLastCalledWith(true)

    setBackupScope('a')
    keeper.changed()
    vi.advanceTimersByTime(1000)

    expect(keys()).toEqual([expect.stringMatching(/^cx-write:backup-a:/)])
    keeper.close()
  })

  it('本机备份按账号分开 账号定下后不再改', () => {
    const { keeper, state } = unanswered()
    setBackupScope('a')
    keeper.changed()
    vi.advanceTimersByTime(1000)
    // Another load of the page has another answer.
    setBackupScope('b')
    state.dirty = false
    keeper.close()
    keeper.changed()

    expect(keys()).toEqual([])
  })

  it('本机备份按账号分开 问到账号前就保存成功：未认领的那份删掉', () => {
    const { keeper, state } = unanswered()
    state.dirty = false

    keeper.changed()

    expect(keys()).toEqual([])
    keeper.close()
  })

  it('本机备份按账号分开 写过之后账号被拒绝：那一份留着，之后的不再写', () => {
    const { keeper, onAvailable } = unanswered()
    const before = keys()

    applyScope({ ok: false, failure: { kind: 'login_required' } })
    keeper.changed()
    vi.advanceTimersByTime(1000)
    fireEvent(window, new Event('pagehide'))

    expect(keys()).toEqual(before)
    expect(onAvailable).toHaveBeenLastCalledWith(false)
    keeper.close()
  })

  it('本机备份按账号分开 问到账号后写不进：未认领的那份留着', () => {
    const { keeper } = unanswered()
    setBackupScope('a')
    refuseWrites()

    keeper.changed()
    vi.advanceTimersByTime(1000)

    expect(keys()).toEqual([expect.stringMatching(/^cx-write:backup-unclaimed:/)])
    keeper.close()
  })
})
