/**
 * A smooth drawing brought down to pixels in the page, for one that is made to order, so no tool could
 * draw it ahead: a bubble whose tail points at someone, a badge with a player's colours. Draw the rest
 * as letters (pixel-grid.ts) or with `umm-dev pixel-icons`.
 *
 * Each pixel takes the colour most of it had, at five bits a channel, and never a mix, so an edge
 * stays hard. It imports nothing.
 */

/** Samples each way in a pixel. */
const S = 4
/** The drawings kept, so the same one is only worked out once. */
const KEEP = 60
const done = new Map<string, HTMLCanvasElement>()
const keyOf = (svg: string, w: number, h: number): string => `${w} ${h} ${svg}`

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/**
 * The pixels of `from`, an RGBA picture `w * S` by `h * S`, as one `w` by `h`: the commonest colour of
 * each block, or nothing where most of the block was see-through.
 */
export function commonest(
  from: Uint8ClampedArray,
  w: number,
  h: number,
): Uint8ClampedArray<ArrayBuffer> {
  const to = new Uint8ClampedArray(w * h * 4)
  const count = new Map<number, number>()
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      count.clear()
      let best = -1
      let most = 0
      for (let j = 0; j < S; j++)
        for (let i = 0; i < S; i++) {
          const p = ((y * S + j) * w * S + x * S + i) * 4
          const five = (at: number): number => (from[p + at] ?? 0) >> 3
          const c = (from[p + 3] ?? 0) < 128 ? -1 : (five(0) << 10) | (five(1) << 5) | five(2)
          const n = (count.get(c) ?? 0) + 1
          count.set(c, n)
          if (n > most) {
            most = n
            best = c
          }
        }
      if (best >= 0)
        to.set([(best >> 10) << 3, ((best >> 5) & 31) << 3, (best & 31) << 3, 255], (y * w + x) * 4)
    }
  return to
}

/** An SVG, as markup, on a canvas of `w` by `h` pixels. Treat it as read only: the next call shares it. */
export async function pixelate(svg: string, w: number, h: number): Promise<HTMLCanvasElement> {
  const key = keyOf(svg, w, h)
  const had = done.get(key)
  if (had) return had
  const img = new Image(w * S, h * S)
  img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
  await img.decode()
  const g = canvas(w * S, h * S).getContext('2d', { willReadFrequently: true })
  const out = canvas(w, h)
  const o = out.getContext('2d')
  if (!g || !o) return out
  g.drawImage(img, 0, 0, w * S, h * S)
  o.putImageData(
    new ImageData(commonest(g.getImageData(0, 0, w * S, h * S).data, w, h), w, h),
    0,
    0,
  )
  if (done.size >= KEEP) done.clear()
  done.set(key, out)
  return out
}

/**
 * Puts the pixels of an SVG in place of `at`, on a canvas with the class `cls`, which must set its size
 * (`w` and `h` UI pixels) and `image-rendering: pixelated`. The canvas is empty until they are ready.
 */
export function putPixels(at: Element, svg: string, w: number, h: number, cls: string): void {
  const el = canvas(w, h)
  el.className = cls
  el.setAttribute('aria-hidden', 'true')
  at.replaceWith(el)
  const paint = (from: HTMLCanvasElement): void => el.getContext('2d')?.drawImage(from, 0, 0)
  const had = done.get(keyOf(svg, w, h))
  if (had) paint(had)
  else pixelate(svg, w, h).then(paint, () => {})
}
