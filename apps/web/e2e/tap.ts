/**
 * Tap areas and overlap of controls, shared by the specs that measure them.
 */
import { expect, type Locator, type Page } from '@playwright/test'

// Why: the spec asks for 44×44; hit testing in 0.25px steps can fall short by up to half a pixel.
const MIN_HIT_SIZE = 43.5
const PROBE_OFFSETS = [-21.5, 0, 21.5]

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box, '找不到元素的盒子').not.toBeNull()
  return box!
}

/** Hit-tests the area around the link's centre, which includes what its box does not show. */
export async function expectTapTarget(page: Page, link: Locator): Promise<void> {
  // Why: the hit area reaches past the link's box, and elementFromPoint finds nothing off screen.
  await link.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }))
  const box = await boxOf(link)
  const { width, height, misses } = await link.evaluate(
    (el, { cx, cy, offsets }) => {
      const hits = (x: number, y: number) =>
        document.elementFromPoint(x, y)?.closest('a, button') === el
      const reach = (dx: number, dy: number) => {
        let distance = 0
        while (distance < 500 && hits(cx + dx * (distance + 0.25), cy + dy * (distance + 0.25))) {
          distance += 0.25
        }
        return distance
      }
      return {
        width: reach(-1, 0) + reach(1, 0),
        height: reach(0, -1) + reach(0, 1),
        misses: offsets.flatMap((x) =>
          offsets.filter((y) => !hits(cx + x, cy + y)).map((y) => `(${x}, ${y})`),
        ),
      }
    },
    { cx: box.x + box.width / 2, cy: box.y + box.height / 2, offsets: PROBE_OFFSETS },
  )
  const name = (await link.getAttribute('aria-label')) ?? (await link.innerText())
  const viewport = page.viewportSize()!
  console.log(`tap area ${name} @ ${viewport.width}×${viewport.height}: ${width}×${height}`)
  expect.soft(misses, `「${name}」以下偏移点没有命中`).toEqual([])
  expect.soft(width, `「${name}」点击范围宽度`).toBeGreaterThanOrEqual(MIN_HIT_SIZE)
  expect.soft(height, `「${name}」点击范围高度`).toBeGreaterThanOrEqual(MIN_HIT_SIZE)
}

/** The rectangle that receives taps: the link's box, widened by its ::after if it has one. */
async function tapRectOf(link: Locator) {
  return link.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const after = getComputedStyle(el, '::after')
    const hasAfter = after.content !== 'none'
    const width = Math.max(box.width, hasAfter ? parseFloat(after.width) : 0)
    const height = Math.max(box.height, hasAfter ? parseFloat(after.height) : 0)
    const left = box.left + box.width / 2 - width / 2
    const top = box.top + box.height / 2 - height / 2
    return { left, top, right: left + width, bottom: top + height }
  })
}

// Why: hit testing only covers each link's central 44×44, so it misses overlaps further out.
export async function expectNoOverlap(first: Locator, second: Locator): Promise<void> {
  const [a, b] = await Promise.all([tapRectOf(first), tapRectOf(second)])
  const overlaps = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  expect(overlaps, `两个点击范围重叠:${JSON.stringify([a, b])}`).toBe(false)
}
