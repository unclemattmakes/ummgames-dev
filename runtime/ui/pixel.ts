/**
 * The UI's own pixel: one size for every letter, picture, frame and band on the page, and a whole
 * number of the screen's own pixels, so nothing in the UI is ever blurred or uneven. CSS cannot read
 * the screen's pixel ratio, so `setPixels` sets the size on the page and keeps it right when the
 * window or the browser's zoom changes. `pixel-ui.css` reads what it sets:
 *
 * - `--px`: the pixel in CSS pixels. 2 on a laptop, 3 at 1080p, about 1.5 on a phone.
 * - `--pz`: how much a panel laid out for a pixel of 2 is scaled up on a bigger screen.
 * - `--pi`: the pixel inside such a panel, before that scale. `--pi` times `--pz` is `--px`.
 *
 * It imports nothing. docs/pixel-ui.md in the kit says how a game wires it.
 */

/** The pixel a zoomed panel is laid out for, in CSS pixels. */
export const PANEL_PIXEL = 2

/**
 * The pixel's size for a window of `w` by `h` CSS pixels on a screen of `dpr` pixels to one. The
 * window is read as a 640 by 360 picture, or one 384 wide when it is held upright.
 */
export function pixelSize(w: number, h: number, dpr = 1): number {
  const fits = w > h ? Math.min(w / 640, h / 360) : w / 384
  // A window with no size yet (a hidden frame) gets the smallest pixel, not NaN.
  const want = Math.max(1.5, Math.min(6, fits || 0))
  // To the nearest whole screen pixel, the smaller of two as near (a 3x phone: 1.33, not 1.67),
  // and never under 1.3, where seven rows of letter stop being read.
  let n = Math.max(1, Math.ceil(want * dpr - 0.5))
  while (n / dpr < 1.3) n++
  return n / dpr
}

/** A panel's scale for a pixel of `px`, never under 1, and the pixel inside it before that scale. */
export function panelZoom(px: number): { zoom: number; inner: number } {
  const zoom = Math.max(1, px / PANEL_PIXEL)
  return { zoom, inner: px / zoom }
}

/**
 * Sets the three variables on the page now and on every resize. Call it before the HUD is built,
 * which may measure itself by them. `each` is for what a game hangs on the size (a mark on the page
 * for a narrow window, pictures redrawn for a new pixel): it gets the pixel, and the window in UI
 * pixels, after the variables are set, each time. Returns a function that stops it.
 */
export function setPixels(each?: (px: number, wide: number, high: number) => void): () => void {
  const put = (): void => {
    const px = pixelSize(innerWidth, innerHeight, devicePixelRatio || 1)
    const { zoom, inner } = panelZoom(px)
    const s = document.documentElement.style
    s.setProperty('--px', `${px}px`)
    s.setProperty('--pz', String(zoom))
    s.setProperty('--pi', `${inner}px`)
    each?.(px, innerWidth / px, innerHeight / px)
  }
  put()
  addEventListener('resize', put)
  return () => removeEventListener('resize', put)
}
