/**
 * 选中的图片依次处理、插入正文、上传（design D9、D17）。插入在上传请求之前，
 * 所以上传的结果从不写进正文；处理与上传各排一条队，插入不用等前一张传完。
 */
import type { AdminFailure, AdminResult } from '@/lib/admin-api'
import type { AdminMedia, MediaUsage } from '@/lib/api-client'
import { identityProblem, isIdentityFailure } from './AuthNotice'
import type { Problem } from './messages'
import type { Added } from './imageMarkdown'
import type { ProcessedImage } from './processImage'
import { refusalProblem, tooFastProblem } from './reasons'

const AT_MOST = 10

export type UploadItem = {
  /** 图片编号，重试时不变 */
  id: string
  /** 第几张 */
  n: number
  name: string
  status: 'processing' | 'waiting' | 'uploading' | 'done' | 'failed'
  /** 失败的原因 */
  problem?: Problem
  /** 正文里的地址；插进正文之后才有 */
  url?: string
  /** 从正文删掉它时要一起收掉的空行 */
  added?: Added
  /** 处理结果，重试时再传它 */
  blob?: Blob
  /** 缩略图地址 */
  preview?: string
  failure?: AdminFailure
  /** 轮到它传时语法不在正文里：回来了再传 */
  deferred?: boolean
}

/** 拖进来时松手的位置，和当时的正文 */
export type Place = { at: number; text: string }

/** 这样的失败，后面排队的试了也一样 */
export const stopsQueue = (failure: AdminFailure | undefined) =>
  failure?.kind === 'login_required' ||
  failure?.kind === 'not_started' ||
  failure?.kind === 'writing_stopped' ||
  failure?.kind === 'writing_paused' ||
  failure?.kind === 'too_fast' ||
  (failure?.kind === 'refused' && failure.stops === true)

type Deps = {
  process(file: File): Promise<ProcessedImage>
  /** 插进正文；正文放不下时为 null。输入法组字时等它结束。 */
  insert(url: string, place?: Place): Promise<Added | null>
  /** 正文里此刻还有没有这个地址 */
  present(url: string): boolean
  upload(id: string, blob: Blob): Promise<AdminResult<AdminMedia>>
  newId(): string
  preview(blob: Blob): string
  release(preview: string): void
  onChange(items: UploadItem[]): void
  onUsage(usage: MediaUsage): void
}

function reason(failure: AdminFailure): Problem {
  if (failure.kind === 'refused') return refusalProblem(failure.code, failure.params)
  if (failure.kind === 'too_fast') return tooFastProblem(failure.seconds)
  if (failure.kind === 'network') return { key: 'noConnection' }
  if (failure.kind === 'timeout') return { key: 'slowTimeout' }
  return isIdentityFailure(failure) ? identityProblem(failure) : { key: 'serverBroke' }
}

export function createUploadQueue(deps: Deps) {
  let items: UploadItem[] = []
  let count = 0
  let disposed = false
  /** 让后面的都不必再试的那次失败 */
  let blocked: AdminFailure | undefined
  let processing: Promise<unknown> = Promise.resolve()
  let uploading: Promise<unknown> = Promise.resolve()

  const find = (id: string) => items.find((item) => item.id === id)

  function emit() {
    if (!disposed) deps.onChange(items)
  }

  function update(id: string, change: Partial<UploadItem>) {
    items = items.map((item) => (item.id === id ? { ...item, ...change } : item))
    emit()
  }

  const fail = (id: string, failure: AdminFailure) =>
    update(id, { status: 'failed', failure, problem: reason(failure) })

  /** 语法被去掉的那些：收起来，不算没传完 */
  const hidden = ({ url }: UploadItem) => url !== undefined && !deps.present(url)

  function upload(id: string) {
    uploading = uploading
      .then(async () => {
        const item = find(id)
        const blob = item?.blob
        if (disposed || !blob) return
        if (hidden(item)) return update(id, { status: 'waiting', deferred: true })
        if (blocked) return fail(id, blocked)
        update(id, { status: 'uploading' })
        const result = await deps.upload(id, blob)
        if (disposed) return
        if (result.ok) {
          update(id, { status: 'done' })
          deps.onUsage(result.data.usage)
        } else {
          if (stopsQueue(result.failure)) blocked = result.failure
          fail(id, result.failure)
        }
      })
      .catch(() => update(id, { status: 'failed', problem: { key: 'serverBroke' } }))
  }

  function again(id: string) {
    update(id, { status: 'waiting', problem: undefined, failure: undefined })
    upload(id)
  }

  async function prepare(id: string, file: File, place?: Place) {
    if (disposed) return
    update(id, { status: 'processing' })
    const image = await deps.process(file)
    if (disposed) return
    if (!image.ok) return update(id, { status: 'failed', problem: { key: image.reason } })
    const url = `/media/${id.replaceAll('-', '')}-${image.width}x${image.height}.${image.ext}`
    const added = await deps.insert(url, place)
    if (disposed) return
    if (!added) return update(id, { status: 'failed', problem: { key: 'bodyTooLongForImage' } })
    const preview = deps.preview(image.blob)
    update(id, { status: 'waiting', url, added, blob: image.blob, preview })
    upload(id)
  }

  return {
    /** 超过 10 张时一张也不收 */
    add(files: File[], place?: Place): boolean {
      if (files.length > AT_MOST) return false
      // 作者又选了图：再试一次
      blocked = undefined
      for (const file of files) {
        const id = deps.newId()
        items = [...items, { id, n: ++count, name: file.name, status: 'waiting' }]
        processing = processing
          .then(() => prepare(id, file, place))
          // 意外出错的这一张按读不了处理，不留在「处理中」
          .catch(() => update(id, { status: 'failed', problem: { key: 'cannotRead' } }))
      }
      emit()
      return true
    },
    retry(id: string) {
      const item = find(id)
      if (item?.status !== 'failed' || !item.url) return
      blocked = undefined
      again(id)
    },
    retryAll() {
      blocked = undefined
      for (const { id, status, url } of items) if (status === 'failed' && url) again(id)
    },
    /** 正文改过以后叫一次：语法回来了的、还没传过的接着传 */
    sync() {
      for (const item of items) {
        if (!item.deferred || hidden(item)) continue
        update(item.id, { deferred: false })
        upload(item.id)
      }
    },
    /** 删掉别的图以后，换上这张图新的收空行记录 */
    record(url: string, added: Added) {
      const item = items.find((each) => each.url === url)
      if (item) update(item.id, { added })
    },
    remove(id: string) {
      const preview = find(id)?.preview
      if (preview) deps.release(preview)
      items = items.filter((item) => item.id !== id)
      emit()
    },
    /** 还有没传完或上传失败的图片；处理这一步就没通过的不算 */
    pending(): boolean {
      return items.some(
        (item) =>
          !hidden(item) && item.status !== 'done' && (item.status !== 'failed' || !!item.url),
      )
    },
    dispose() {
      disposed = true
      for (const { preview } of items) if (preview) deps.release(preview)
    },
  }
}

export type UploadQueue = ReturnType<typeof createUploadQueue>
