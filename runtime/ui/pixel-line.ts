/**
 * Lines on a pixel grid: a map's road, a track's outline, a route, and the marks that move over them.
 * A map is 0 to 100 each way, as an SVG with `viewBox="0 0 100 100"`, on a grid of squares each way
 * (`CELLS`). Draw it at a whole number of UI pixels to a square and every edge is sharp:
 *
 *   road.setAttribute('d', cellPath(cellsOf(points, { wide: 3, closed: true })))
 *   car.setAttribute('d', markPath(5))
 *   car.setAttribute('transform', markAt(x, y, 5))
 *
 *   .map { width: calc(var(--px) * 50); height: calc(var(--px) * 50) }
 *   .map path { shape-rendering: crispEdges }
 *
 * What was a line's stroke is a fill here. It imports nothing and is pure.
 */

/** Squares each way, unless a call says otherwise. */
export const CELLS = 50

export interface Point {
  x: number
  y: number
}
export interface LineOptions {
  /** The brush, in squares across. Default 1. */
  wide?: number
  /** Joins the last point to the first. */
  closed?: boolean
  /** Squares on, then as many off. Default 0: whole. */
  dash?: number
  cells?: number
}

/** The squares a line through `points` covers, each as `y * cells + x`. */
export function cellsOf(points: readonly Point[], o: LineOptions = {}): Set<number> {
  const { wide = 1, closed = false, dash = 0, cells = CELLS } = o
  const on = new Set<number>()
  const lo = Math.floor((wide - 1) / 2)
  const put = (cx: number, cy: number): void => {
    for (let j = 0; j < wide; j++)
      for (let i = 0; i < wide; i++) {
        const x = cx - lo + i
        const y = cy - lo + j
        if (x >= 0 && y >= 0 && x < cells && y < cells) on.add(y * cells + x)
      }
  }
  const at = (v: number): number => Math.floor((v * cells) / 100)
  let step = 0
  const n = points.length
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    if (!a || !b) continue
    // Bresenham's line, square by square, so there is never a gap.
    let x = at(a.x)
    let y = at(a.y)
    const [x1, y1] = [at(b.x), at(b.y)]
    const dx = Math.abs(x1 - x)
    const dy = -Math.abs(y1 - y)
    const sx = x < x1 ? 1 : -1
    const sy = y < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      if (!dash || Math.floor(step / dash) % 2 === 0) put(x, y)
      if (x === x1 && y === y1) break
      step++
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x += sx
      }
      if (e2 <= dx) {
        err += dx
        y += sy
      }
    }
  }
  return on
}

/** The `d` of a path that fills those squares, a rectangle for each run along a row. */
export function cellPath(on: ReadonlySet<number>, cells = CELLS): string {
  const u = 100 / cells
  let d = ''
  for (let y = 0; y < cells; y++)
    for (let x = 0; x < cells; x++) {
      if (!on.has(y * cells + x)) continue
      const from = x
      while (x + 1 < cells && on.has(y * cells + x + 1)) x++
      d += `M${from * u} ${y * u}h${(x + 1 - from) * u}v${u}h${(from - x - 1) * u}z`
    }
  return d
}

/** A mark's `d` about its own middle: a square `n` squares across with its corners cut. */
export function markPath(n: number, cells = CELLS): string {
  const u = 100 / cells
  const r = (n * u) / 2
  const c = r - u
  return `M${-c} ${-r}H${c}V${-c}H${r}V${c}H${c}V${r}H${-c}V${c}H${-r}V${-c}H${-c}z`
}

/** The `transform` that stands a mark `n` across at a spot, moved to the grid so its edges are on it. */
export function markAt(x: number, y: number, n: number, cells = CELLS): string {
  const u = 100 / cells
  const half = n % 2 ? u / 2 : 0
  const snap = (v: number): number => Math.round((v - half) / u) * u + half
  return `translate(${snap(x)} ${snap(y)})`
}
