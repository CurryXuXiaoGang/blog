import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCEPT, processImage, sniff, targetSize } from './processImage'

const MB = 1024 * 1024

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))

function join(...parts: (Uint8Array | number[])[]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(parts.flatMap((part) => [...part]))
}

const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const le32 = (n: number) => be32(n).reverse()

// 只造判断类型要看的部分，像素由假画布代替
const chunk = (kind: string, data: number[] = []) =>
  join(be32(data.length), ascii(kind), data, be32(0))
const png = (...extra: Uint8Array[]) =>
  join(
    [0x89],
    ascii('PNG\r\n'),
    [0x1a, 0x0a],
    chunk('IHDR', Array(13).fill(0)),
    ...extra,
    chunk('IDAT', [0]),
    chunk('IEND'),
  )
const riffChunk = (kind: string, data: number[]) =>
  join(ascii(kind), le32(data.length), data, data.length % 2 ? [0] : [])
const webp = (...chunks: Uint8Array[]) => {
  const body = join(ascii('WEBP'), ...chunks)
  return join(ascii('RIFF'), le32(body.length), body)
}
const jpeg = join([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0xff, 0xd9])
const gif = join(ascii('GIF89a'), [0x20, 0x03, 0x58, 0x02, 0, 0, 0, 0x3b]) // 800×600
const stillWebp = webp(riffChunk('VP8 ', [0]))
const animatedWebp = webp(riffChunk('VP8X', [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
const svg = ascii('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>')
const apng = png(chunk('acTL', Array(8).fill(0)))

const file = (bytes: Uint8Array<ArrayBuffer>, name = 'a') => new File([bytes], name)

/** jsdom 没有解码器和画布：这里记下页面让它们做了什么 */
const browser = {
  natural: { width: 4032, height: 3024 },
  decodes: true,
  canvasWorks: true,
  outputs: {} as Record<string, number | null>,
  ops: [] as string[],
  decoded: 0,
  revoked: [] as string[],
  canvases: [] as HTMLCanvasElement[],
}

class FakeImage {
  src = ''
  naturalWidth = 0
  naturalHeight = 0
  async decode() {
    browser.decoded += 1
    if (!browser.decodes) throw new Error('EncodingError')
    this.naturalWidth = browser.natural.width
    this.naturalHeight = browser.natural.height
  }
}

beforeEach(() => {
  Object.assign(browser, {
    natural: { width: 4032, height: 3024 },
    decodes: true,
    canvasWorks: true,
    outputs: {},
    ops: [],
    decoded: 0,
    revoked: [],
    canvases: [],
  })
  vi.stubGlobal('Image', FakeImage)
  URL.createObjectURL = vi.fn(() => 'blob:1')
  URL.revokeObjectURL = vi.fn((url: string) => void browser.revoked.push(url))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    browser.canvases.push(this)
    let marked = false
    const context = {
      fillStyle: '',
      fillRect: (x: number, y: number, w: number, h: number) => {
        marked = browser.canvasWorks
        browser.ops.push(`fill ${context.fillStyle} ${x},${y} ${w}x${h}`)
      },
      clearRect: (x: number, y: number, w: number, h: number) => {
        marked = false
        browser.ops.push(`clear ${x},${y} ${w}x${h}`)
      },
      getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, marked ? 255 : 0]) }),
      drawImage: (_: unknown, x: number, y: number, w: number, h: number) => {
        browser.ops.push(`draw ${x},${y} ${w}x${h}`)
      },
    }
    return context as unknown as CanvasRenderingContext2D
  } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done: BlobCallback,
    type = 'image/png',
    quality?: number,
  ) {
    browser.ops.push(`encode ${type} ${quality ?? '-'} ${this.width}x${this.height}`)
    const size = type in browser.outputs ? browser.outputs[type]! : 10
    done(size === null ? null : new Blob([new Uint8Array(size)], { type }))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('浏览器先处理再上传', () => {
  it.each([
    [
      [4032, 3024],
      [1600, 1200],
    ],
    [
      [1179, 2556],
      [1179, 2556],
    ],
    [
      [1600, 5000],
      [1600, 5000],
    ],
    [
      [1, 1],
      [1, 1],
    ],
  ])('尺寸 %j → %j', ([w, h], [width, height]) => {
    expect(targetSize(w!, h!)).toEqual({ width, height })
  })

  it.each([
    [1600, 6000],
    [3000, 20000],
    [1601, 4999],
  ])('尺寸 %i×%i 缩到总像素与宽度以内，比例不变', (w, h) => {
    const size = targetSize(w, h)
    expect(size.width).toBeLessThanOrEqual(1600)
    expect(size.width * size.height).toBeLessThanOrEqual(8_000_000)
    expect(size.width * size.height).toBeGreaterThan(7_900_000)
    expect(size.width / size.height).toBeCloseTo(w / h, 2)
  })

  it.each([
    ['jpeg', jpeg],
    ['png', png()],
    ['webp', stillWebp],
    ['gif', gif],
    ['animated', apng],
    ['animated', animatedWebp],
    ['animated', webp(riffChunk('ANIM', [0, 0, 0, 0, 0, 0]))],
    ['svg', svg],
    ['svg', ascii('  <svg/>')],
    ['other', ascii('just text')],
    ['other', new Uint8Array()],
  ])('按内容认出 %s', (kind, bytes) => {
    expect(sniff(bytes)).toBe(kind)
  })

  it('选图框只列四种类型', () => {
    expect(ACCEPT).toBe('image/jpeg,image/png,image/webp,image/gif')
  })

  it.each([
    ['SVG', svg, '只支持 JPEG、PNG、WebP、GIF'],
    ['认不出的内容', ascii('just text'), '只支持 JPEG、PNG、WebP、GIF'],
    ['动画 PNG', apng, '会动的图片只支持 GIF'],
    ['动画 WebP', animatedWebp, '会动的图片只支持 GIF'],
  ])('%s 被拒且不解码', async (_, bytes, message) => {
    expect(await processImage(file(bytes, 'x.jpg'))).toEqual({ ok: false, message })
    expect(browser.decoded).toBe(0)
  })

  it('原文件超过 40 MB 被拒且不读内容', async () => {
    const big = file(jpeg)
    Object.defineProperty(big, 'size', { value: 40 * MB + 1 })
    const read = vi.spyOn(big, 'arrayBuffer')
    expect(await processImage(big)).toEqual({
      ok: false,
      message: '原文件超过 40 MB，请缩小后再传',
    })
    expect(read).not.toHaveBeenCalled()
  })

  it('正好 40 MB 照常处理', async () => {
    const big = file(jpeg)
    Object.defineProperty(big, 'size', { value: 40 * MB })
    expect(await processImage(big)).toMatchObject({ ok: true })
  })

  it('解码失败提示换成 JPG 或 PNG，并释放临时地址', async () => {
    browser.decodes = false
    expect(await processImage(file(jpeg))).toEqual({
      ok: false,
      message: '这个浏览器读不了这种图片，请换成 JPG 或 PNG',
    })
    expect(browser.revoked).toEqual(['blob:1'])
  })

  it.each([
    ['JPEG', jpeg],
    ['静态 WebP', stillWebp],
  ])('%s 缩小后铺白画上，存为 JPEG 0.85', async (_, bytes) => {
    const result = await processImage(file(bytes))
    expect(result).toMatchObject({ ok: true, width: 1600, height: 1200, ext: 'jpg' })
    expect(result.ok && result.blob.type).toBe('image/jpeg')
    expect(browser.ops).toEqual([
      'fill #000 1599,1199 1x1', // 读回探针
      'clear 1599,1199 1x1',
      'fill #fff 0,0 1600x1200',
      'draw 0,0 1600x1200',
      'encode image/jpeg 0.85 1600x1200',
    ])
    expect(browser.revoked).toEqual(['blob:1'])
    expect(browser.canvases.map((c) => [c.width, c.height])).toEqual([[0, 0]])
  })

  it('PNG 仍存为 PNG，不铺底色', async () => {
    browser.natural = { width: 1179, height: 2556 }
    const result = await processImage(file(png()))
    expect(result).toMatchObject({ ok: true, width: 1179, height: 2556, ext: 'png' })
    expect(browser.ops.slice(2)).toEqual(['draw 0,0 1179x2556', 'encode image/png - 1179x2556'])
  })

  it('PNG 输出超过 5 MB 改存 JPEG 0.9，先铺白', async () => {
    browser.outputs = { 'image/png': 5 * MB + 1 }
    const result = await processImage(file(png()))
    expect(result).toMatchObject({ ok: true, ext: 'jpg' })
    expect(result.ok && result.blob.type).toBe('image/jpeg')
    expect(browser.ops.slice(4)).toEqual([
      'fill #fff 0,0 1600x1200',
      'draw 0,0 1600x1200',
      'encode image/jpeg 0.9 1600x1200',
    ])
  })

  it('PNG 输出正好 5 MB 不改格式', async () => {
    browser.outputs = { 'image/png': 5 * MB }
    expect(await processImage(file(png()))).toMatchObject({ ok: true, ext: 'png' })
  })

  it.each([
    ['照片', jpeg, { 'image/jpeg': 5 * MB + 1 }],
    ['PNG 改 JPEG 后', png(), { 'image/png': 5 * MB + 1, 'image/jpeg': 5 * MB + 1 }],
  ])('%s 处理后还是超过 5 MB 被拒', async (_, bytes, outputs) => {
    browser.outputs = outputs
    expect(await processImage(file(bytes))).toEqual({
      ok: false,
      message: '处理后还是超过 5 MB，请换一张',
    })
  })

  const tooBig = { ok: false, message: '这张图太大，处理不了，请缩小后再传' }

  it('画布读回探针失败时返回错误，不编码', async () => {
    browser.canvasWorks = false
    expect(await processImage(file(jpeg))).toEqual(tooBig)
    expect(browser.ops.some((op) => op.startsWith('encode'))).toBe(false)
    expect(browser.canvases.map((c) => [c.width, c.height])).toEqual([[0, 0]])
  })

  it('拿不到画布时返回错误', async () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    expect(await processImage(file(jpeg))).toEqual(tooBig)
  })

  it('toBlob 返回 null 视为失败', async () => {
    browser.outputs = { 'image/jpeg': null }
    expect(await processImage(file(jpeg))).toEqual(tooBig)
  })

  it('GIF 原字节返回，尺寸取自文件头，不解码', async () => {
    const result = await processImage(file(gif))
    expect(result).toMatchObject({ ok: true, width: 800, height: 600, ext: 'gif' })
    expect(result.ok && result.blob.type).toBe('image/gif')
    expect(result.ok && new Uint8Array(await result.blob.arrayBuffer())).toEqual(gif)
    expect(browser.decoded).toBe(0)
  })

  it('GIF 超过 5 MB 被拒', async () => {
    const big = file(join(gif, new Uint8Array(0)))
    Object.defineProperty(big, 'size', { value: 5 * MB + 1 })
    expect(await processImage(big)).toEqual({
      ok: false,
      message: 'GIF 超过 5 MB，请换一张小一点的',
    })
  })

  it('文件头不完整的 GIF 按读不了处理', async () => {
    expect(await processImage(file(ascii('GIF89a')))).toMatchObject({
      ok: false,
      message: '这个浏览器读不了这种图片，请换成 JPG 或 PNG',
    })
  })
})
