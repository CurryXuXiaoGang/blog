/**
 * 选中的图片依次处理、插入正文、上传（design D9、D17）。插入在上传请求之前，
 * 所以上传的结果从不写进正文；处理与上传各排一条队，插入不用等前一张传完。
 */
import type { AdminFailure, AdminResult } from '@/lib/admin-api'
import type { AdminMedia, MediaUsage } from '@/lib/api-client'
import { identityTitle, isIdentityFailure } from './AuthNotice'
import { CANNOT_READ, type ProcessedImage } from './processImage'

const AT_MOST = 10

export type UploadItem = {
  /** 图片编号，重试时不变 */
  id: string
  /** 第几张 */
  n: number
  name: string
  status: 'processing' | 'waiting' | 'uploading' | 'done' | 'failed'
  /** 失败的原因 */
  message?: string
  /** 正文里的地址；插进正文之后才有 */
  url?: string
  /** 处理结果，重试时再传它 */
  blob?: Blob
  /** 缩略图地址 */
  preview?: string
  failure?: AdminFailure
}

type Deps = {
  process(file: File): Promise<ProcessedImage>
  /** 插进正文；正文放不下时为 false。输入法组字时等它结束。 */
  insert(url: string): Promise<boolean>
  upload(id: string, blob: Blob): Promise<AdminResult<AdminMedia>>
  newId(): string
  preview(blob: Blob): string
  release(preview: string): void
  onChange(items: UploadItem[]): void
  onUsage(usage: MediaUsage): void
}

function reason(failure: AdminFailure): string {
  if (failure.kind === 'refused') return failure.message
  if (failure.kind === 'network') return '网络断了'
  if (failure.kind === 'timeout') return '网速太慢，超时了'
  return isIdentityFailure(failure) ? identityTitle(failure.kind) : '服务器出了问题'
}

export function createUploadQueue(deps: Deps) {
  let items: UploadItem[] = []
  let count = 0
  let disposed = false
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

  function upload(id: string) {
    uploading = uploading
      .then(async () => {
        const blob = find(id)?.blob
        if (disposed || !blob) return
        update(id, { status: 'uploading' })
        const result = await deps.upload(id, blob)
        if (disposed) return
        if (result.ok) {
          update(id, { status: 'done' })
          deps.onUsage(result.data.usage)
        } else {
          const { failure } = result
          update(id, { status: 'failed', failure, message: reason(failure) })
        }
      })
      .catch(() => update(id, { status: 'failed', message: '服务器出了问题' }))
  }

  async function prepare(id: string, file: File) {
    if (disposed) return
    update(id, { status: 'processing' })
    const image = await deps.process(file)
    if (disposed) return
    if (!image.ok) return update(id, { status: 'failed', message: image.message })
    const url = `/media/${id.replaceAll('-', '')}-${image.width}x${image.height}.${image.ext}`
    const inserted = await deps.insert(url)
    if (disposed) return
    if (!inserted) return update(id, { status: 'failed', message: '正文太长，插不进图片' })
    update(id, { status: 'waiting', url, blob: image.blob, preview: deps.preview(image.blob) })
    upload(id)
  }

  return {
    /** 超过 10 张时一张也不收 */
    add(files: File[]): boolean {
      if (files.length > AT_MOST) return false
      for (const file of files) {
        const id = deps.newId()
        items = [...items, { id, n: ++count, name: file.name, status: 'waiting' }]
        processing = processing
          .then(() => prepare(id, file))
          // 意外出错的这一张按读不了处理，不留在「处理中」
          .catch(() => update(id, { status: 'failed', message: CANNOT_READ }))
      }
      emit()
      return true
    },
    retry(id: string) {
      const item = find(id)
      if (item?.status !== 'failed' || !item.url) return
      update(id, { status: 'waiting', message: undefined, failure: undefined })
      upload(id)
    },
    remove(id: string) {
      const preview = find(id)?.preview
      if (preview) deps.release(preview)
      items = items.filter((item) => item.id !== id)
      emit()
    },
    /** 还有没传完或上传失败的图片；处理这一步就没通过的不算 */
    pending(): boolean {
      return items.some(({ status, url }) => status !== 'done' && (status !== 'failed' || !!url))
    },
    dispose() {
      disposed = true
      for (const { preview } of items) if (preview) deps.release(preview)
    },
  }
}

export type UploadQueue = ReturnType<typeof createUploadQueue>
