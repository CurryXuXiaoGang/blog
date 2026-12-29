/** What a real canvas makes of a photo and a screenshot before they are uploaded (post-authoring). */
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './auth'
import { photo, screenshot, type Sample } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies } from './seed'

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  clearMedia()
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearWorkingCopies()
  clearMedia()
})

/** Picks the file, waits for the upload, and reads back what the API stored. */
async function upload(page: Page, sample: Sample) {
  await page.locator('input[type="file"]').setInputFiles(sample)
  await expect(page.getByRole('list', { name: '插入的图片' })).toContainText('已传好')
  const text = await page.getByRole('textbox', { name: '正文（Markdown）' }).inputValue()
  const url = /!\[\]\((\/media\/[^)]+)\)/.exec(text)![1]!
  const stored = await page.evaluate(
    async (id) => {
      const response = await fetch(`/api/v1/admin/media/${id}/content`)
      const image = await createImageBitmap(await response.blob(), { imageOrientation: 'none' })
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const colour = (x: number, y: number) => {
        const [red, , blue] = context.getImageData(x, y, 1, 1).data
        return red! > 200 && blue! < 60 ? 'red' : blue! > 200 && red! < 60 ? 'blue' : 'other'
      }
      const [right, bottom] = [(image.width * 3) / 4, (image.height * 3) / 4]
      const [left, top] = [image.width / 4, image.height / 4]
      return {
        type: response.headers.get('content-type'),
        width: image.width,
        height: image.height,
        corners: [
          colour(left, top),
          colour(right, top),
          colour(left, bottom),
          colour(right, bottom),
        ],
      }
    },
    url.slice('/media/'.length, '/media/'.length + 32),
  )
  return { url, ...stored }
}

test('横拿传感器的照片：传上去的是摆正的 JPEG，宽不超过 1600', async ({ page }) => {
  await page.goto('/write/edit')

  const stored = await upload(page, await photo(page))

  // 3024×4032 once upright, then 1600 wide. The red quarter has turned to the top right.
  expect(stored).toEqual({
    url: expect.stringMatching(/-1600x2133\.jpg$/),
    type: 'image/jpeg',
    width: 1600,
    height: 2133,
    corners: ['blue', 'red', 'blue', 'blue'],
  })
})

test('手机截图：仍是 PNG，尺寸不变', async ({ page }) => {
  await page.goto('/write/edit')

  const stored = await upload(page, await screenshot(page))

  expect(stored).toEqual({
    url: expect.stringMatching(/-1179x2556\.png$/),
    type: 'image/png',
    width: 1179,
    height: 2556,
    corners: ['red', 'blue', 'blue', 'blue'],
  })
})
