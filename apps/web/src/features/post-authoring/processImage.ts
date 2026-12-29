/** 上传前在浏览器里处理图片（design D7、D20、D28）：摆正、缩小、重新编码。 */

const MB = 1024 * 1024
const MAX_SOURCE_BYTES = 40 * MB
const MAX_BYTES = 5 * MB
const MAX_WIDTH = 1600
const MAX_PIXELS = 8_000_000

const UNSUPPORTED = '只支持 JPEG、PNG、WebP、GIF'
const ANIMATED = '会动的图片只支持 GIF'
const SOURCE_TOO_LARGE = '原文件超过 40 MB，请缩小后再传'
const GIF_TOO_LARGE = 'GIF 超过 5 MB，请换一张小一点的'
const RESULT_TOO_LARGE = '处理后还是超过 5 MB，请换一张'
const CANNOT_DRAW = '这张图太大，处理不了，请缩小后再传'
export const CANNOT_READ = '这个浏览器读不了这种图片，请换成 JPG 或 PNG'

/** 选图框不列 HEIC：这样 Safari 会把选中的 HEIC 转成 JPEG 再交给页面 */
export const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'

export type ProcessedImage =
  | { ok: true; blob: Blob; width: number; height: number; ext: 'jpg' | 'png' | 'gif' }
  | { ok: false; message: string }

export function targetSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_WIDTH / width, Math.sqrt(MAX_PIXELS / (width * height)))
  // 向下取整保证不超过上限；加一点点是为了抵消浮点误差，免得 1600 变成 1599
  const fit = (side: number) => Math.max(1, Math.floor(side * scale + 1e-6))
  return { width: fit(width), height: fit(height) }
}

type Kind = 'jpeg' | 'png' | 'webp' | 'gif' | 'animated' | 'svg' | 'other'

const text = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end))

/** 按文件内容判断类型，不看文件名 */
export function sniff(bytes: Uint8Array): Kind {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (text(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') {
    // 动画 PNG 的 acTL 块一定在第一个 IDAT 之前
    return hasChunk(bytes, 8, false, 'acTL', 'IDAT') ? 'animated' : 'png'
  }
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') {
    const flagged = text(bytes, 12, 16) === 'VP8X' && ((bytes[20] ?? 0) & 0x02) !== 0
    return flagged || hasChunk(bytes, 12, true, 'ANIM') ? 'animated' : 'webp'
  }
  const head = text(bytes, 0, 6)
  if (head === 'GIF87a' || head === 'GIF89a') return 'gif'
  const start = new TextDecoder().decode(bytes.subarray(0, 4096))
  return /^\s*</.test(start) && start.includes('<svg') ? 'svg' : 'other'
}

/** 沿着 PNG 或 WebP（RIFF）的块往后找 */
function hasChunk(bytes: Uint8Array, from: number, riff: boolean, wanted: string, stop?: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = from
  while (at + 8 <= bytes.length) {
    const kind = riff ? text(bytes, at, at + 4) : text(bytes, at + 4, at + 8)
    if (kind === wanted) return true
    if (kind === stop) return false
    const length = view.getUint32(riff ? at + 4 : at, riff)
    at += 8 + length + (riff ? length % 2 : 4)
  }
  return false
}

const refused = (message: string): ProcessedImage => ({ ok: false, message })

export async function processImage(file: File): Promise<ProcessedImage> {
  if (file.size > MAX_SOURCE_BYTES) return refused(SOURCE_TOO_LARGE)
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    return refused(CANNOT_READ)
  }
  const kind = sniff(bytes)
  if (kind === 'svg' || kind === 'other') return refused(UNSUPPORTED)
  if (kind === 'animated') return refused(ANIMATED)
  if (kind === 'gif') return keepGif(file, bytes)

  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    try {
      await image.decode()
    } catch {
      return refused(CANNOT_READ)
    }
    return await redraw(image, kind === 'png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** GIF 不经画布，否则只剩一帧；宽高和服务器一样取自文件头 */
function keepGif(file: File, bytes: Uint8Array): ProcessedImage {
  if (file.size > MAX_BYTES) return refused(GIF_TOO_LARGE)
  const [w0 = 0, w1 = 0, h0 = 0, h1 = 0] = bytes.subarray(6, 10)
  const width = w0 | (w1 << 8)
  const height = h0 | (h1 << 8)
  if (!width || !height) return refused(CANNOT_READ)
  return { ok: true, blob: file.slice(0, file.size, 'image/gif'), width, height, ext: 'gif' }
}

async function redraw(image: HTMLImageElement, isPng: boolean): Promise<ProcessedImage> {
  const { width, height } = targetSize(image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  try {
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context || !canDraw(context, width, height)) return refused(CANNOT_DRAW)

    const encode = (type: 'image/png' | 'image/jpeg', quality?: number) => {
      // JPEG 没有透明度：先铺白，否则透明处变黑
      if (type === 'image/jpeg') {
        context.fillStyle = '#fff'
        context.fillRect(0, 0, width, height)
      }
      context.drawImage(image, 0, 0, width, height)
      return new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))
    }

    let ext: 'jpg' | 'png' = isPng ? 'png' : 'jpg'
    let blob = isPng ? await encode('image/png') : await encode('image/jpeg', 0.85)
    if (isPng && blob && blob.size > MAX_BYTES) {
      ext = 'jpg'
      blob = await encode('image/jpeg', 0.9)
    }
    if (!blob) return refused(CANNOT_DRAW)
    if (blob.size > MAX_BYTES) return refused(RESULT_TOO_LARGE)
    return { ok: true, blob, width, height, ext }
  } catch {
    return refused(CANNOT_DRAW)
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/** iOS 上画布过大时画图静默失败：在右下角写一个像素读回来，再清掉 */
function canDraw(context: CanvasRenderingContext2D, width: number, height: number) {
  context.fillStyle = '#000'
  context.fillRect(width - 1, height - 1, 1, 1)
  const written = context.getImageData(width - 1, height - 1, 1, 1).data[3] !== 0
  context.clearRect(width - 1, height - 1, 1, 1)
  return written
}
