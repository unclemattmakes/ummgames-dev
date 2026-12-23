/**
 * An icon that `umm-dev pixel-icons` put on a grid, as markup: one string, its rows joined by `|`.
 * It takes the text's colour, and its accent from `--ico-accent` on the page or from the caller, so
 * one drawing serves on a dark gauge, on paper and on a key.
 *
 *   button.innerHTML = `${iconSvg(ICONS_12.coin, { accent: '#f8d028' })} 1,250`
 *
 * It needs pixel-grid.ts beside it, and `px-icon` from `pixel-ui.css`. docs/pixel-ui.md in the kit
 * says how a game wires it.
 */
import { gridPaths, type Palette } from './pixel-grid'

/** The text's colour, the accent and the ground's, as the page sets them (`px-icon`). */
const INKS: Palette = {
  x: 'currentColor',
  a: 'var(--ico-a, currentColor)',
  g: 'var(--ico-ground, #181828)',
}

export interface IconOptions {
  /** A CSS colour for its marks. Left out, the page's `--ico-accent`, or else the text's colour. */
  accent?: string | undefined
  /** How many UI pixels a pixel of the drawing takes. 1 left out. */
  n?: number | undefined
  /** More classes. */
  cls?: string | undefined
}

/** An icon as inline SVG. It is hidden from a screen reader: the words beside it say what it means. */
export function iconSvg(drawn: string, o: IconOptions = {}): string {
  const rows = drawn.split('|')
  const size = rows.length
  const style = `--w:${size}${o.n && o.n !== 1 ? `;--n:${o.n}` : ''}${o.accent ? `;--ico-accent:${o.accent}` : ''}`
  return `<svg class="px-icon${o.cls ? ` ${o.cls}` : ''}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" style="${style}" aria-hidden="true">${gridPaths(rows, INKS)}</svg>`
}
