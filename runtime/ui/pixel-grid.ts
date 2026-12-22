/**
 * Pictures drawn as letters: a row a line, a letter a pixel, a dot for nothing. The letters are
 * the game's own palette. A picture is as big as its rows and is always drawn at one UI pixel to a
 * letter (`pixel.ts`, `pixel-ui.css`), so none is ever scaled, blurred or uneven.
 *
 *   const PALETTE = { k: '#181828', y: '#f8d028' }
 *   const GEM = grid(`
 *     .kk.
 *     kyyk
 *     .kk.`)
 *   button.innerHTML = gridSvg(GEM, PALETTE)
 *
 * The pictures and the palette belong to the game. It imports nothing, and only `hangGrids` touches
 * the page. docs/pixel-ui.md in the kit says how a game wires it.
 */

/** A picture: its rows, all of one length. */
export type Grid = readonly string[]
/** A colour for each letter. A mark that is not a letter is nothing. */
export type Palette = Readonly<Record<string, string>>

/** The rows of a picture written as one indented block. */
export const grid = (s: string): Grid => s.trim().split(/\s+/)

export const gridWidth = (rows: Grid): number => rows[0]?.length ?? 0

/** What is wrong with a picture, in words, for a game's test to hold empty: uneven rows, strange marks. */
export function gridFaults(rows: Grid, palette: Palette): string[] {
  const wide = gridWidth(rows)
  const faults = wide ? [] : ['no rows']
  rows.forEach((row, y) => {
    if (row.length !== wide) faults.push(`row ${y} is ${row.length} wide, not ${wide}`)
  })
  for (const c of new Set(rows.join('')))
    if (c !== '.' && !(/[a-zA-Z]/.test(c) && Object.hasOwn(palette, c)))
      faults.push(`${JSON.stringify(c)} is not in the palette`)
  return faults
}

/** One path a colour, with a rectangle for each run of its pixels along a row. */
export function gridPaths(rows: Grid, palette: Palette): string {
  const by = new Map<string, string>()
  rows.forEach((row, y) => {
    for (const m of row.matchAll(/([a-zA-Z])\1*/g)) {
      const c = m[1] as string
      if (!Object.hasOwn(palette, c)) continue
      const n = m[0].length
      by.set(c, `${by.get(c) ?? ''}M${m.index} ${y}h${n}v1h-${n}z`)
    }
  })
  return [...by].map(([c, d]) => `<path fill="${palette[c]}" d="${d}"/>`).join('')
}

const box = (rows: Grid): string =>
  `viewBox="0 0 ${gridWidth(rows)} ${rows.length}" shape-rendering="crispEdges"`

/**
 * A picture as markup, for a template string. `--w` and `--h` are its size in pixels, which the
 * `px-art` class of `pixel-ui.css` turns into its size on the page. It is hidden from a screen
 * reader: the words beside it, or the button's label, say what it means.
 */
export function gridSvg(rows: Grid, palette: Palette, cls = 'px-art'): string {
  return `<svg class="${cls}" ${box(rows)} style="--w:${gridWidth(rows)};--h:${rows.length}" aria-hidden="true">${gridPaths(rows, palette)}</svg>`
}

/** A picture as a CSS `url(...)`, for a background. */
export function gridUrl(rows: Grid, palette: Palette): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${box(rows)} width="${gridWidth(rows)}" height="${rows.length}">${gridPaths(rows, palette)}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

/** Hands pictures to the style sheets: each one's `url(...)` as `--art-<name>` on `root`. */
export function hangGrids(
  root: HTMLElement,
  pictures: Readonly<Record<string, Grid>>,
  palette: Palette,
): void {
  for (const [name, rows] of Object.entries(pictures))
    root.style.setProperty(`--art-${name}`, gridUrl(rows, palette))
}
