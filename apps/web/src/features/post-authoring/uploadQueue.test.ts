import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProcessedImage } from './processImage'
import { createUploadQueue, type UploadItem } from './uploadQueue'

const HEX = (n: number) => `0000000000004000800000000000000${n}`
const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const URL_OF = (n: number) => `/media/${HEX(n)}-800x600.jpg`

let log: string[]
let items: UploadItem[]
let uploads: ((result: unknown) => void)[]
let processed: (file: File) => Promise<ProcessedImage>
let inserted: boolean
let gone: Set<string>
let ids: number

const good = (): ProcessedImage => ({
  ok: true,
  blob: new Blob(['x']),
  width: 800,
  height: 600,
  ext: 'jpg',
})
const done = { ok: true, data: { usage: { totalBytes: 1 } } }
const settle = () => new Promise((resolve) => setTimeout(resolve))
const file = (name: string) => new File(['x'], name)
const statuses = () => items.map((item) => item.status)

const usage = vi.fn()

function queue() {
  return createUploadQueue({
    process: (given) => {
      log.push(`process ${given.name}`)
      return processed(given)
    },
    insert: async (url) => {
      log.push(`insert ${url}`)
      return inserted ? { lines: 0, prev: undefined, next: undefined, gap: 0 } : null
    },
    upload: (id) => {
      log.push(`upload ${id}`)
      return new Promise((resolve) => uploads.push(resolve as never))
    },
    newId: () => ID(++ids),
    onChange: (next) => (items = next),
    present: (url) => !gone.has(url),
    preview: () => `blob:${ids}`,
    release: (url) => log.push(`release ${url}`),
    onUsage: usage,
  })
}

async function answer(result: unknown = done) {
  uploads.shift()!(result)
  await settle()
}

beforeEach(() => {
  log = []
  items = []
  uploads = []
  ids = 0
  inserted = true
  gone = new Set()
  processed = async () => good()
  usage.mockReset()
})

describe('在写作页插入图片 / 上传队列', () => {
  it('逐张处理、插入，插入在上传请求之前；上传一张接一张', async () => {
    const uploading = queue()
    expect(uploading.add([file('a'), file('b')])).toBe(true)
    await settle()

    expect(log).toEqual([
      'process a',
      `insert ${URL_OF(1)}`,
      `upload ${ID(1)}`,
      'process b',
      `insert ${URL_OF(2)}`,
    ])
    expect(statuses()).toEqual(['uploading', 'waiting'])
    expect(items.map((item) => item.n)).toEqual([1, 2])

    await answer()
    expect(log.at(-1)).toBe(`upload ${ID(2)}`)
    expect(statuses()).toEqual(['done', 'uploading'])
    expect(usage).toHaveBeenCalledWith({ totalBytes: 1 })
    await answer()
    expect(statuses()).toEqual(['done', 'done'])
    expect(uploading.pending()).toBe(false)
  })

  it('一次超过 10 张：一张也不处理', async () => {
    const uploading = queue()
    expect(uploading.add(Array.from({ length: 11 }, (_, i) => file(`${i}`)))).toBe(false)
    await settle()
    expect(log).toEqual([])
    expect(items).toEqual([])
  })

  it('10 张可以', () => {
    processed = () => new Promise(() => {})
    expect(queue().add(Array.from({ length: 10 }, (_, i) => file(`${i}`)))).toBe(true)
  })

  it('dispose() 之后回来的处理结果不插入', async () => {
    let finish!: (result: ProcessedImage) => void
    processed = () => new Promise((resolve) => (finish = resolve))
    const uploading = queue()
    uploading.add([file('a'), file('b')])
    await settle()

    uploading.dispose()
    finish(good())
    await settle()

    expect(log).toEqual(['process a'])
  })

  it('处理这一步没通过：只留原因，不插入不上传，不算没传完', async () => {
    processed = async () => ({ ok: false, reason: 'unsupportedType' })
    const uploading = queue()
    uploading.add([file('a.svg')])
    expect(uploading.pending()).toBe(true)
    await settle()

    expect(items).toMatchObject([{ status: 'failed', problem: { key: 'unsupportedType' } }])
    expect(items[0]!.url).toBeUndefined()
    expect(log).toEqual(['process a.svg'])
    expect(uploading.pending()).toBe(false)
  })

  it('正文放不下：不插入不上传', async () => {
    inserted = false
    const uploading = queue()
    uploading.add([file('a')])
    await settle()

    expect(items).toMatchObject([{ status: 'failed', problem: { key: 'bodyTooLongForImage' } }])
    expect(items[0]!.url).toBeUndefined()
    expect(uploads).toHaveLength(0)
    expect(uploading.pending()).toBe(false)
  })

  it.each([
    [{ kind: 'network' }, { key: 'noConnection' }],
    [{ kind: 'timeout' }, { key: 'slowTimeout' }],
    [{ kind: 'server', status: 500 }, { key: 'serverBroke' }],
    [
      { kind: 'refused', code: 'daily_limit', params: { limit: 50 } },
      { key: 'dailyLimit', values: { n: 50 } },
    ],
    [{ kind: 'login_required' }, { key: 'signInRequired' }],
    [
      { kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: true },
      { key: 'writingStopped', values: { time: '2027-01-05 14:03:22' } },
    ],
    [{ kind: 'writing_paused' }, { key: 'writingPaused' }],
    [{ kind: 'not_started' }, { key: 'notStarted' }],
    [{ kind: 'refused', code: 'upload_busy' }, { key: 'uploadBusy' }],
    [{ kind: 'refused', code: 'upload_timeout' }, { key: 'slowTimeout' }],
    [
      { kind: 'too_fast', seconds: 0 },
      { key: 'tooFast', values: { n: 1 } },
    ],
  ])('上传失败 %o 的原因', async (failure, problem) => {
    const uploading = queue()
    uploading.add([file('a')])
    await settle()
    await answer({ ok: false, failure })

    expect(items).toMatchObject([{ status: 'failed', problem, url: URL_OF(1) }])
    expect(uploading.pending()).toBe(true)
  })

  it('重试只上传，不再处理和插入（语法被手动删掉也不重插），编号不变', async () => {
    const uploading = queue()
    uploading.add([file('a')])
    await settle()
    await answer({ ok: false, failure: { kind: 'network' } })
    log = []

    uploading.retry(items[0]!.id)
    await settle()
    await answer()

    expect(log).toEqual([`upload ${ID(1)}`])
    expect(statuses()).toEqual(['done'])
  })

  it('移走失败的一项后不再算没传完', async () => {
    const uploading = queue()
    uploading.add([file('a')])
    await settle()
    await answer({ ok: false, failure: { kind: 'network' } })

    expect(items[0]!.preview).toBe('blob:1')
    uploading.remove(items[0]!.id)

    expect(log.at(-1)).toBe('release blob:1')
    expect(items).toEqual([])
    expect(uploading.pending()).toBe(false)
  })

  it('处理时意外出错：这一张按读不了处理，不算没传完，后面的照常', async () => {
    processed = async (given) => {
      if (given.name === 'a') throw new Error('boom')
      return good()
    }
    const uploading = queue()
    uploading.add([file('a'), file('b')])
    await settle()

    expect(items[0]).toMatchObject({
      status: 'failed',
      problem: { key: 'cannotRead' },
    })
    expect(items[0]!.url).toBeUndefined()
    expect(statuses()[1]).toBe('uploading')
    await answer()
    expect(uploading.pending()).toBe(false)
  })

  it('轮到时语法已经不在：不传、不算没传完；语法回来了再传', async () => {
    const uploading = queue()
    uploading.add([file('a'), file('b')])
    await settle()
    gone.add(URL_OF(2))
    await answer()

    expect(log.filter((line) => line.startsWith('upload'))).toEqual([`upload ${ID(1)}`])
    expect(uploading.pending()).toBe(false)

    gone.clear()
    uploading.sync()
    uploading.sync()
    await settle()
    expect(log.filter((line) => line === `upload ${ID(2)}`)).toHaveLength(1)
    expect(uploading.pending()).toBe(true)
    await answer()
    expect(statuses()).toEqual(['done', 'done'])
  })

  it('失败的一项语法不在时不算没传完，回来了又算', async () => {
    const uploading = queue()
    uploading.add([file('a')])
    await settle()
    await answer({ ok: false, failure: { kind: 'network' } })

    gone.add(URL_OF(1))
    uploading.sync()
    expect(uploading.pending()).toBe(false)
    gone.clear()
    uploading.sync()
    await settle()
    expect(uploading.pending()).toBe(true)
    expect(statuses()).toEqual(['failed'])
    expect(uploads).toHaveLength(0)
  })

  it.each([
    [{ kind: 'login_required' }, { key: 'signInRequired' }],
    [
      { kind: 'refused', code: 'daily_limit', params: { limit: 50 }, stops: true },
      { key: 'dailyLimit', values: { n: 50 } },
    ],
    [
      { kind: 'too_fast', seconds: 40 },
      { key: 'tooFast', values: { n: 40 } },
    ],
  ])('%o 之后排队的不再尝试，全部重试能接着传', async (failure, problem) => {
    const uploading = queue()
    uploading.add([file('a'), file('b'), file('c')])
    await settle()
    await answer({ ok: false, failure })

    expect(statuses()).toEqual(['failed', 'failed', 'failed'])
    expect(items.map((item) => item.problem)).toEqual([problem, problem, problem])
    expect(log.filter((line) => line.startsWith('upload'))).toHaveLength(1)

    log = []
    uploading.retryAll()
    await settle()
    await answer()
    await answer()
    await answer()
    expect(log).toEqual([1, 2, 3].map((n) => `upload ${ID(n)}`))
    expect(statuses()).toEqual(['done', 'done', 'done'])
  })

  it('别的原因失败后，排队的照常尝试', async () => {
    const uploading = queue()
    uploading.add([file('a'), file('b')])
    await settle()
    await answer({ ok: false, failure: { kind: 'network' } })
    expect(statuses()).toEqual(['failed', 'uploading'])
  })

  it('别人传图不挡住站长 / 同一个人同时传两张：upload_busy 不停掉后面的，点重试后传好', async () => {
    const uploading = queue()
    uploading.add([file('a'), file('b')])
    await settle()
    await answer({ ok: false, failure: { kind: 'refused', code: 'upload_busy' } })
    expect(statuses()).toEqual(['failed', 'uploading'])
    await answer()

    uploading.retry(ID(1))
    await settle()
    await answer()

    expect(statuses()).toEqual(['done', 'done'])
  })
})
