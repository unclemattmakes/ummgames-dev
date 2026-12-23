/**
 * Round things in square pixels: a touch stick, its hint, a button a thumb fires with. A thumb needs a
 * size in centimetres, not in UI pixels, so each is drawn for the pixel in force, as many squares
 * across as fill it: the button is as big on every screen, and every square of it is still whole.
 *
 *   setPixels((px) => hangRounds(px, {
 *     fire: { size: 84, disc: { ink: '#101020', light: '#f8a0a0', face: '#d02840', shade: '#a01838' } },
 *     stick: { size: 128, ring: { line: '#f8f8f8', ink: '#101020' } },
 *     hint: { size: 112, ring: { line: '#f8f8f8', ink: '#101020', dashes: 12 } },
 *   }))
 *
 *   .fire { background: var(--art-fire) center / var(--art-fire-w) no-repeat }
 */
import { type Grid, gridUrl } from './pixel-grid'

export interface Disc {
  ink: string
  /** Along the top, over most of it, and along the foot. */
  light: string
  face: string
  shade: string
}
export interface Ring {
  line: string
  /** Round the line, inside and out. */
  ink: string
  /** Default 0: a whole ring. */
  dashes?: number
}
/** `size` is across, in CSS pixels. */
export type Round = { size: number; disc: Disc } | { size: number; ring: Ring }

/** How far a square's middle is from the middle of a round `n` across, and how far below it. */
function from(x: number, y: number, n: number): { d: number; dx: number; dy: number } {
  const dx = x + 0.5 - n / 2
  const dy = y + 0.5 - n / 2
  return { d: Math.hypot(dx, dy), dx, dy }
}

function rows(n: number, letter: (x: number, y: number) => string): Grid {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => letter(x, y)).join(''),
  )
}

/** A button `n` across, lit from above: `k` ink, `l` light, `f` face, `d` shade. */
export function discRows(n: number): Grid {
  const r = n / 2
  return rows(n, (x, y) => {
    const { d, dy } = from(x, y, n)
    if (d > r) return '.'
    if (d > r - 1.5) return 'k'
    if (d > r - 3.5) return dy < -r * 0.35 ? 'l' : dy > r * 0.1 ? 'd' : 'f'
    return dy > r * 0.62 ? 'd' : 'f'
  })
}

/** A ring `n` across, two squares thick (`l`), with ink round it (`k`), in `dashes` dashes. */
export function ringRows(n: number, dashes = 0): Grid {
  const r = n / 2
  const lit = (x: number, y: number): boolean => {
    const { d, dx, dy } = from(x, y, n)
    if (d > r - 1 || d <= r - 3) return false
    if (!dashes) return true
    return ((Math.atan2(dy, dx) / (2 * Math.PI) + 1) * dashes) % 1 < 0.6
  }
  return rows(n, (x, y) => {
    if (lit(x, y)) return 'l'
    return lit(x - 1, y) || lit(x + 1, y) || lit(x, y - 1) || lit(x, y + 1) ? 'k' : '.'
  })
}

/**
 * Draws each for a pixel of `px`, as `--art-<name>` and its size, `--art-<name>-w`, on `root`. Call it
 * when the pixel changes: `setPixels` tells you.
 */
export function hangRounds(
  px: number,
  rounds: Readonly<Record<string, Round>>,
  root: HTMLElement = document.documentElement,
): void {
  for (const [name, o] of Object.entries(rounds)) {
    const n = Math.max(1, Math.floor(o.size / px))
    const url =
      'disc' in o
        ? gridUrl(discRows(n), { k: o.disc.ink, l: o.disc.light, f: o.disc.face, d: o.disc.shade })
        : gridUrl(ringRows(n, o.ring.dashes), { k: o.ring.ink, l: o.ring.line })
    root.style.setProperty(`--art-${name}`, url)
    root.style.setProperty(`--art-${name}-w`, `${n * px}px`)
  }
}
