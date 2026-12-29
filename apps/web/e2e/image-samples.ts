/** Sample images drawn by the browser under test: no real photograph is in the repository. */
import type { Page } from '@playwright/test'

export type Sample = { name: string; mimeType: string; buffer: Buffer }

type Drawing = { width: number; height: number; type: 'image/jpeg' | 'image/png' }

/** A blue picture whose top left quarter is red, so that the direction it lies in can be told. */
async function draw(page: Page, { width, height, type }: Drawing): Promise<Buffer> {
  const url = await page.evaluate(
    ({ width, height, type }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')!
      context.fillStyle = '#00f'
      context.fillRect(0, 0, width, height)
      context.fillStyle = '#f00'
      context.fillRect(0, 0, width / 2, height / 2)
      return canvas.toDataURL(type, 0.9)
    },
    { width, height, type },
  )
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
}

/** An EXIF segment saying only how the camera was held. */
function orientation(value: number): Buffer {
  // "Exif", then a little-endian TIFF with one directory of one entry: tag 0x0112, a short.
  const tiff = Buffer.from([
    ...[0x49, 0x49, 0x2a, 0, 8, 0, 0, 0],
    ...[1, 0],
    ...[0x12, 0x01, 3, 0, 1, 0, 0, 0, value, 0, 0, 0],
    ...[0, 0, 0, 0],
  ])
  const data = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const length = data.length + 2
  return Buffer.concat([Buffer.from([0xff, 0xe1, length >> 8, length & 0xff]), data])
}

/** A phone held upright: the pixels lie sideways and the EXIF says to turn them clockwise. */
export async function photo(page: Page, width = 4032, height = 3024): Promise<Sample> {
  const jpeg = await draw(page, { width, height, type: 'image/jpeg' })
  const buffer = Buffer.concat([jpeg.subarray(0, 2), orientation(6), jpeg.subarray(2)])
  return { name: 'photo.jpg', mimeType: 'image/jpeg', buffer }
}

export async function screenshot(page: Page, width = 1179, height = 2556): Promise<Sample> {
  const buffer = await draw(page, { width, height, type: 'image/png' })
  return { name: 'screenshot.png', mimeType: 'image/png', buffer }
}
