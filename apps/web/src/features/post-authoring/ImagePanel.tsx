/**
 * 正文框下面的「插入图片」：选图、拖入、粘贴，逐张的状态与描述（design D9、D17、D28）。
 * 图片语法插进正文后就是普通正文，自动保存、备份和冲突处理照旧。
 */
import Image from 'next/image'
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { AdminApi } from '@/lib/admin-api'
import type { MediaUsage } from '@/lib/api-client'
import AuthNotice from './AuthNotice'
import { getAlt, insertImage, removeImage, replaceBody, setAlt } from './imageMarkdown'
import { ACCEPT, processImage } from './processImage'
import { Notice } from './SaveStatus'
import { createUploadQueue, type UploadItem, type UploadQueue } from './uploadQueue'
import { usageHints } from './usage'
import { useWide } from './useWide'
import styles from './write.module.css'

type Props = {
  api: Pick<AdminApi, 'uploadImage' | 'images'>
  authUrl: string
  /** 正文框 */
  inputRef: RefObject<HTMLTextAreaElement | null>
  body: string
  /** 此刻的正文；比画面上的新时，先等画面跟上 */
  currentBody(): string
  readOnly: boolean
  /** 离开页面前问它：还有没有没传完的图片 */
  pendingRef: RefObject<() => boolean>
  /** 描述框里输入法组字时不保存，和别的输入框一样 */
  onComposing(on: boolean): void
}

const STATUS = {
  processing: '处理中……',
  waiting: '等待上传',
  uploading: '上传中……',
  done: '已传好',
}

/** 决定什么时候能往正文框里写：不在组字、不是只读、画面上的正文已经是最新的 */
function useInsertion(props: Props) {
  const latest = useRef(props)
  const composing = useRef(false)
  /** 排着队等的插入；处理是一张接一张的，所以至多一个 */
  const waiting = useRef<{ url: string; done(inserted: boolean): void } | null>(null)

  const flush = useRef(() => {
    const input = latest.current.inputRef.current
    const next = waiting.current
    if (!next || !input || composing.current || latest.current.readOnly) return
    // 输入框总是把换行读成 \n；只比较时归一，正文本身不改
    if (input.value !== latest.current.currentBody().replace(/\r\n?/g, '\n')) return
    waiting.current = null
    next.done(insertImage(input, next.url))
  })

  useEffect(() => {
    latest.current = props
    flush.current()
  })

  const { inputRef } = props
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const start = () => {
      composing.current = true
    }
    const end = () => {
      composing.current = false
      // 等这次组字的文字先进正文
      setTimeout(flush.current)
    }
    input.addEventListener('compositionstart', start)
    input.addEventListener('compositionend', end)
    // 不是每个浏览器在失去焦点时都报组字结束
    input.addEventListener('blur', end)
    return () => {
      input.removeEventListener('compositionstart', start)
      input.removeEventListener('compositionend', end)
      input.removeEventListener('blur', end)
    }
  }, [inputRef])

  return useCallback(
    (url: string) =>
      new Promise<boolean>((done) => {
        waiting.current = { url, done }
        flush.current()
      }),
    [],
  )
}

export default function ImagePanel(props: Props) {
  const { api, authUrl, inputRef, body, readOnly, pendingRef, onComposing } = props
  const insert = useInsertion(props)
  const [items, setItems] = useState<UploadItem[]>([])
  const [usage, setUsage] = useState<MediaUsage | null>(null)
  const [tooMany, setTooMany] = useState(false)
  const queue = useRef<UploadQueue | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const wide = useWide()

  // 一个编辑页一条队列：离开这篇文章后，还在路上的结果不再写进任何正文
  useEffect(() => {
    const made = createUploadQueue({
      process: processImage,
      insert,
      upload: (id, blob) => api.uploadImage(id, blob),
      newId: () => crypto.randomUUID(),
      // 本机处理结果的小图
      preview: (blob) => URL.createObjectURL(blob),
      release: (url) => URL.revokeObjectURL(url),
      onChange: setItems,
      onUsage: setUsage,
    })
    queue.current = made
    pendingRef.current = made.pending
    return () => {
      made.dispose()
      pendingRef.current = () => false
    }
  }, [api, insert, pendingRef])

  useEffect(() => {
    let current = true
    void api.images(1, 1).then((result) => {
      // 上传的回答更新，不用旧的盖掉它
      if (current && result.ok) setUsage((known) => known ?? result.data.usage)
    })
    return () => {
      current = false
    }
  }, [api])

  const add = useCallback((files: File[]) => {
    if (files.length > 0) setTooMany(queue.current?.add(files) === false)
  }, [])

  const locked = useRef(readOnly)
  useEffect(() => {
    locked.current = readOnly
  }, [readOnly])

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    function paste(event: ClipboardEvent) {
      const files = [...(event.clipboardData?.files ?? [])]
      if (files.length === 0 || locked.current) return
      // 同时带着文字时，文字照常粘贴
      if (!event.clipboardData!.getData('text/plain')) event.preventDefault()
      add(files)
    }
    function over(event: DragEvent) {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    function drop(event: DragEvent) {
      const files = [...(event.dataTransfer?.files ?? [])]
      if (files.length === 0) return
      // 不然浏览器会离开这一页去打开文件
      event.preventDefault()
      if (!locked.current) add(files)
    }
    input.addEventListener('paste', paste)
    input.addEventListener('dragover', over)
    input.addEventListener('drop', drop)
    return () => {
      input.removeEventListener('paste', paste)
      input.removeEventListener('dragover', over)
      input.removeEventListener('drop', drop)
    }
  }, [inputRef, add])

  function write(next: (now: string) => string) {
    const input = inputRef.current
    if (input) replaceBody(input, next(input.value))
  }

  function focusButton() {
    button.current?.focus({ preventScroll: true })
  }

  function removeFromBody(item: UploadItem) {
    const input = inputRef.current
    if (!input) return
    const next = removeImage(input.value, item.url!)
    // 地址还在却认不出那段语法：什么也删不掉，这一条留着
    if (next === input.value && next.includes(item.url!)) return
    focusButton()
    replaceBody(input, next)
    queue.current?.remove(item.id)
  }

  /** 这一条连同它的按钮要消失了，焦点先移到「插入图片」 */
  function dismiss(item: UploadItem) {
    focusButton()
    queue.current?.remove(item.id)
  }

  return (
    <div className={styles.images}>
      <div className={styles.imagesLine}>
        <button
          ref={button}
          type="button"
          className={styles.button}
          disabled={readOnly}
          aria-describedby={hintId}
          onClick={() => picker.current?.click()}
        >
          插入图片
        </button>
        <p id={hintId} className={styles.hint}>
          一次最多 10 张{wide && '，也可以拖进正文或直接粘贴'}
        </p>
      </div>
      <input
        ref={picker}
        type="file"
        // 看不见，字号仍和别的输入框一致（write-quality 按页面里所有输入框量）
        className={styles.input}
        accept={ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          const input = event.currentTarget
          add([...(input.files ?? [])])
          // 同一个文件还能再选一次
          input.value = ''
        }}
      />
      {tooMany && <Notice>一次最多 10 张</Notice>}
      {usage &&
        usageHints(usage).map((hint) => (
          <p key={hint} className={`${styles.hint} ${styles.changed}`}>
            {hint}
          </p>
        ))}
      {/* 一直在，读屏才听得到里面的变化 */}
      <div aria-live="polite">
        {items.length > 0 && (
          <ul className={styles.list} aria-label="插入的图片">
            {items.map((item) => (
              <Upload
                key={item.id}
                item={item}
                alt={item.url ? getAlt(body, item.url) : null}
                authUrl={authUrl}
                readOnly={readOnly}
                onAlt={(alt) => write((now) => setAlt(now, item.url!, alt))}
                onComposing={onComposing}
                onRetry={() => {
                  focusButton()
                  queue.current?.retry(item.id)
                }}
                onRemove={() => removeFromBody(item)}
                onDismiss={() => dismiss(item)}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

type UploadProps = {
  item: UploadItem
  /** 正文里现在的描述；语法不在时为 null */
  alt: string | null
  authUrl: string
  readOnly: boolean
  onAlt(alt: string): void
  onComposing(on: boolean): void
  onRetry(): void
  onRemove(): void
  onDismiss(): void
}

function Upload({ item, alt, authUrl, readOnly, ...on }: UploadProps) {
  const altId = useId()
  const { status, url, message, failure } = item
  const inserted = url !== undefined
  return (
    <li className={styles.upload}>
      <div className={styles.uploadHead}>
        {/* 旁边的文字已经说明是哪一张 */}
        {item.preview && (
          <Image
            className={styles.thumb}
            src={item.preview}
            alt=""
            width={48}
            height={48}
            unoptimized
          />
        )}
        <div aria-atomic="true">
          <p className={styles.text}>第 {item.n} 张</p>
          <p className={`${styles.hint} ${status === 'failed' ? styles.error : ''}`}>
            {status !== 'failed' && STATUS[status]}
            {status === 'failed' &&
              (inserted ? `没传上去：${message}。正文和图片都还在。` : message)}
          </p>
        </div>
      </div>
      {status === 'failed' &&
        (failure?.kind === 'login_required' || failure?.kind === 'mfa_required') && (
          <AuthNotice failure={failure} authUrl={authUrl} onRetry={on.onRetry} newTab />
        )}
      {alt !== null && (
        <div className={styles.field}>
          <label className={styles.label} htmlFor={altId}>
            描述（看不见图片的人读到它）
          </label>
          <input
            id={altId}
            className={styles.input}
            type="text"
            value={alt}
            readOnly={readOnly}
            placeholder="不填也能发布，发布前会提醒"
            onChange={(event) => on.onAlt(event.currentTarget.value)}
            onCompositionStart={() => on.onComposing(true)}
            onCompositionEnd={() => on.onComposing(false)}
            onBlur={() => on.onComposing(false)}
          />
        </div>
      )}
      {status === 'failed' && (
        <div className={styles.choices}>
          {inserted ? (
            <>
              <button type="button" className={styles.button} onClick={on.onRetry}>
                重试
              </button>
              <button
                type="button"
                className={styles.button}
                disabled={readOnly}
                onClick={on.onRemove}
              >
                从正文删掉
              </button>
            </>
          ) : (
            <button type="button" className={styles.button} onClick={on.onDismiss}>
              知道了
            </button>
          )}
        </div>
      )}
    </li>
  )
}
