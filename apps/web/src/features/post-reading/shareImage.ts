/** A body image that can stand for its article on a share card (design D13). */
export type BodyShareImage = { path: string; width: number; height: number; alt: string }

/** An uploaded JPEG or PNG; its address says how large it is (design D2). */
const SHARABLE = /^\/media\/[0-9a-f]{32}-(\d+)x(\d+)\.(jpg|png)$/

/** The first image large enough and not taller than wide, in the order given. */
export function pickShareImage(images: { src: string; alt: string }[]): BodyShareImage | null {
  for (const { src, alt } of images) {
    const size = SHARABLE.exec(src)
    if (!size) continue
    const [width, height] = [Number(size[1]), Number(size[2])]
    if (width >= 600 && height >= 315 && height <= width) return { path: src, width, height, alt }
  }
  return null
}
