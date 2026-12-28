import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostFields } from '@/lib/admin-api'
import {
  clearBackup,
  keepBackup,
  listBackups,
  readBackup,
  writeBackup,
  type Backup,
  type BackupKeeper,
} from './backup'
import type { SaveState } from './saveController'

const ID = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const KEY = `cx-write:backup:${ID}`
const NOW = '2026-12-27T13:30:00.000Z'

const written = (bodyMarkdown: string): PostFields => ({
  title: '示例',
  summary: '',
  slug: '',
  bodyMarkdown,
})
const backup = (body: string, over: Partial<Backup> = {}): Backup => ({
  ...written(body),
  baseVersion: 1,
  changedAt: NOW,
  ...over,
})

function refuseWrites() {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('未保存内容的本机备份', () => {
  it('未保存内容的本机备份 / 只存六个键，多给的不存', () => {
    const more = { ...backup('甲'), id: ID, publicUrl: 'https://example.com', status: 'draft' }

    expect(writeBackup(ID, more)).toBe(true)

    const stored = JSON.parse(localStorage.getItem(KEY)!) as object
    expect(Object.keys(stored).sort()).toEqual([
      'baseVersion',
      'bodyMarkdown',
      'changedAt',
      'slug',
      'summary',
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
    ...Object.keys(backup('甲')).map((key) => [
      `缺 ${key} `,
      JSON.stringify({ ...backup('甲'), [key]: undefined }),
    ]),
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
    writeBackup(ID, backup('旧', { changedAt: '2026-12-26T00:00:00.000Z' }))
    writeBackup(OTHER, backup('新', { baseVersion: null }))

    expect(listBackups()).toEqual([
      { id: OTHER, data: backup('新', { baseVersion: null }) },
      { id: ID, data: backup('旧', { changedAt: '2026-12-26T00:00:00.000Z' }) },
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
    keeper.adopt(old)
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

    expect(listBackups()).toEqual([{ id: OTHER, data: backup('甲', { baseVersion: null }) }])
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

    expect(readBackup(ID)?.bodyMarkdown).toBe('另一页写的')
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
