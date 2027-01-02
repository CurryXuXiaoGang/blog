/**
 * 正文标签和正文框之间的「插入图片」：选图、拖入、粘贴，逐张的状态与描述（design D9、D17、D28）。
 * 图片语法插进正文后就是普通正文，自动保存、备份和冲突处理照旧。
 */
import Image from 'next/image'
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { AdminApi } from '@/lib/admin-api'
import type { MediaUsage } from '@/lib/api-client'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import {
  getAlt,
  insertImage,
  removeImage,
  replaceBody,
  setAlt,
  shifted,
  type Added,
} from './imageMarkdown'
import { keepCaretLine } from './keepCaretLine'
import KeepInPlace from './KeepInPlace'
import type { WriteKey } from './messages'
import { ACCEPT, processImage } from './processImage'
import { Notice } from './SaveStatus'
import {
  createUploadQueue,
  stopsQueue,
  type Place,
  type UploadItem,
  type UploadQueue,
} from './uploadQueue'
import { usageHints } from './usage'
import { useWide } from './useWide'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = {
  api: Pick<AdminApi, 'uploadImage' | 'images'>
  authUrl: string
  /** 正文框 */
  inputRef: RefObject<HTMLTextAreaElement | null>
  body: string
  /** The post's, which the descriptions are marked with. */
  language?: Lang
  /** 此刻的正文；比画面上的新时，先等画面跟上 */
  currentBody(): string
  readOnly: boolean
  /** 在等待审核：撤回之前都插不了，不写能怎么插 */
  waiting?: boolean
  /** 发布、下线、放弃修改的确认框开着：先不改正文 */
  held: boolean
  /** 离开页面前问它：还有没有没传完的图片 */
  pendingRef: RefObject<() => boolean>
  /** 描述框里输入法组字时不保存，和别的输入框一样 */
  onComposing(on: boolean): void
}

const STATUS: Record<Exclude<UploadItem['status'], 'failed'>, WriteKey> = {
  processing: 'processing',
  waiting: 'waitingUpload',
  uploading: 'uploading',
  done: 'uploaded',
}

/** 决定什么时候能往正文框里写：不在组字、不是只读、画面上的正文已经是最新的 */
function useInsertion(props: Props) {
  const latest = useRef(props)
  const composing = useRef(false)
  /** 排着队等的插入；处理是一张接一张的，所以至多一个 */
  const waiting = useRef<{ url: string; place?: Place; done(added: Added | null): void } | null>(
    null,
  )
  /** 打开这一页以后正文框有没有得到过焦点；没有的话光标在哪里不算数 */
  const focused = useRef(false)

  const flush = useRef(() => {
    const input = latest.current.inputRef.current
    const next = waiting.current
    const { readOnly, held } = latest.current
    if (!next || !input || composing.current || readOnly || held) return
    // 输入框总是把换行读成 \n；只比较时归一，正文本身不改
    if (input.value !== latest.current.currentBody().replace(/\r\n?/g, '\n')) return
    waiting.current = null
    const { url, place } = next
    const at = place
      ? shifted(place.text, input.value, place.at)
      : focused.current
        ? input.selectionEnd
        : input.value.length
    const inserted = keepCaretLine(input, () => insertImage(input, url, at))
    // 同一次拖进来的下一张接在它后面
    if (inserted && place) {
      place.at = inserted.end
      place.text = inserted.text
    }
    next.done(inserted?.added ?? null)
  })

  useEffect(() => {
    latest.current = props
    // 提交过程中改输入框，React 会先把旧值放回去，光标就丢了：等提交完再插
    if (waiting.current) setTimeout(flush.current)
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
    const focus = () => {
      focused.current = true
    }
    if (document.activeElement === input) focus()
    input.addEventListener('focus', focus)
    input.addEventListener('compositionstart', start)
    input.addEventListener('compositionend', end)
    // 不是每个浏览器在失去焦点时都报组字结束
    input.addEventListener('blur', end)
    return () => {
      input.removeEventListener('focus', focus)
      input.removeEventListener('compositionstart', start)
      input.removeEventListener('compositionend', end)
      input.removeEventListener('blur', end)
    }
  }, [inputRef])

  return useCallback(
    (url: string, place?: Place) =>
      new Promise<Added | null>((done) => {
        waiting.current = { url, place, done }
        flush.current()
      }),
    [],
  )
}

export default function ImagePanel(props: Props) {
  const { api, authUrl, inputRef, body, language, readOnly, held, pendingRef, onComposing } = props
  const insert = useInsertion(props)
  const t = useWriteText()
  const [items, setItems] = useState<UploadItem[]>([])
  const [usage, setUsage] = useState<MediaUsage | null>(null)
  const [tooMany, setTooMany] = useState(false)
  /** 有文件落在正文框外 */
  const [missed, setMissed] = useState(false)
  const queue = useRef<UploadQueue | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const wide = useWide()
  const { currentBody } = props
  const latest = useRef(currentBody)
  useEffect(() => {
    latest.current = currentBody
  })

  // 一个编辑页一条队列：离开这篇文章后，还在路上的结果不再写进任何正文
  useEffect(() => {
    const made = createUploadQueue({
      process: processImage,
      insert,
      present: (url) => latest.current().includes(url),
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

  useEffect(() => queue.current?.sync(), [body])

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

  const add = useCallback((files: File[], place?: Place) => {
    if (files.length === 0) return
    setMissed(false)
    setTooMany(queue.current?.add(files, place) === false)
  }, [])

  const locked = useRef(readOnly)
  useEffect(() => {
    locked.current = readOnly
  }, [readOnly])

  // 落在正文框外的文件：浏览器默认会打开它、离开这一页
  useEffect(() => {
    const outside = (event: DragEvent) =>
      event.target !== inputRef.current && event.dataTransfer?.types.includes('Files')
    function over(event: DragEvent) {
      if (outside(event)) event.preventDefault()
    }
    function drop(event: DragEvent) {
      if (!outside(event)) return
      event.preventDefault()
      // 只读时拖进正文框也插不进去，不叫作者拖过去
      if (!locked.current) setMissed(true)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [inputRef])

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    function paste(event: ClipboardEvent) {
      const files = [...(event.clipboardData?.files ?? [])]
      if (files.length === 0 || locked.current) return
      // 有真正的文字就只贴文字；从文件夹复制图片带的那行文件名不算
      const lines = event.clipboardData!.getData('text/plain').split(/[\r\n]+/)
      if (!lines.every((line) => !line || files.some(({ name }) => name === line))) return
      event.preventDefault()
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
      if (locked.current) return
      // 浏览器说得出松手处在正文的第几个字时插在那里，说不出时插在光标处
      const point = document.caretPositionFromPoint?.(event.clientX, event.clientY)
      const here =
        point?.offsetNode === input ? { at: point.offset, text: input!.value } : undefined
      add(files, here)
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
    const next = removeImage(input.value, item.url!, items, (url, added) =>
      queue.current?.record(url, added),
    )
    // 地址还在却认不出那段语法：什么也删不掉，这一条留着
    if (next === input.value && next.includes(item.url!)) return
    focusButton()
    // 只改正文：这一条随语法收起，图片数据留着，语法回来时还能重试
    replaceBody(input, next)
  }

  /** 这一条连同它的按钮要消失了，焦点先移到「插入图片」 */
  function dismiss(item: UploadItem) {
    focusButton()
    queue.current?.remove(item.id)
  }

  /** 语法被去掉的收起来，数据还留着 */
  const shown = items.filter((item) => !item.url || body.includes(item.url))
  const stopped = shown.some((item) => stopsQueue(item.failure))
  // Said once beside the images, with what can be done about it.
  const login = shown.find(
    ({ failure }) => failure && isIdentityFailure(failure) && failure.kind !== 'auth_unavailable',
  )?.failure

  return (
    <KeepInPlace anchor={inputRef} className={styles.images}>
      <div className={styles.imagesLine}>
        <button
          ref={button}
          type="button"
          className={styles.button}
          disabled={readOnly}
          aria-describedby={props.waiting ? undefined : hintId}
          onClick={() => picker.current?.click()}
        >
          {t('addImages')}
        </button>
        {!props.waiting && (
          <p id={hintId} className={styles.hint}>
            {t(wide ? 'upToTenWide' : 'upToTen')}
          </p>
        )}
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
      {tooMany && <Notice>{t('upToTen')}</Notice>}
      {missed && <Notice>{t('dropIntoBody')}</Notice>}
      {usage &&
        usageHints(usage, t).map((hint, index) => (
          // 不用句子当 key：换语言时还是同一行
          <p key={index} className={`${styles.hint} ${styles.changed}`}>
            {hint}
          </p>
        ))}
      {/* 一直在，读屏才听得到里面的变化 */}
      <div aria-live="polite">
        {/* 同样的原因只说明一次 */}
        {login && (
          <AuthNotice
            failure={login}
            authUrl={authUrl}
            onRetry={() => queue.current?.retryAll()}
            newTab
          />
        )}
        {stopped && (
          <button
            type="button"
            className={styles.button}
            disabled={readOnly}
            onClick={() => {
              focusButton()
              queue.current?.retryAll()
            }}
          >
            {t('retryAllUploads')}
          </button>
        )}
        {shown.length > 0 && (
          <ul className={styles.list} aria-label={t('addedImages')}>
            {shown.map((item) => (
              <Upload
                key={item.id}
                item={item}
                language={language}
                alt={item.url ? getAlt(body, item.url) : null}
                readOnly={readOnly || held}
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
    </KeepInPlace>
  )
}

type UploadProps = {
  item: UploadItem
  language?: Lang
  /** 正文里现在的描述；语法不在时为 null */
  alt: string | null
  readOnly: boolean
  onAlt(alt: string): void
  onComposing(on: boolean): void
  onRetry(): void
  onRemove(): void
  onDismiss(): void
}

function Upload({ item, language, alt, readOnly, ...on }: UploadProps) {
  const altId = useId()
  const t = useWriteText()
  const { status, url, problem } = item
  const inserted = url !== undefined
  const why = problem && t(problem.key, problem.values)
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
          <p className={styles.text}>{t('imageN', { n: item.n })}</p>
          <p className={`${styles.hint} ${status === 'failed' ? styles.error : ''}`}>
            {status !== 'failed' && t(STATUS[status])}
            {status === 'failed' && (inserted ? t('notUploaded', { reason: why! }) : why)}
          </p>
        </div>
      </div>
      {alt !== null && (
        <div className={styles.field}>
          <label className={styles.label} htmlFor={altId}>
            {t('altLabel')}
          </label>
          <input
            id={altId}
            className={`${styles.input} ${styles.alt}`}
            type="text"
            lang={htmlLang(language ?? 'zh')}
            value={alt}
            readOnly={readOnly}
            placeholder={t('altPlaceholder')}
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
              <button
                type="button"
                className={styles.button}
                disabled={readOnly}
                onClick={on.onRetry}
              >
                {t('retry')}
              </button>
              <button
                type="button"
                className={styles.button}
                disabled={readOnly}
                onClick={on.onRemove}
              >
                {t('removeFromBody')}
              </button>
            </>
          ) : (
            <button type="button" className={styles.button} onClick={on.onDismiss}>
              {t('gotIt')}
            </button>
          )}
        </div>
      )}
    </li>
  )
}
