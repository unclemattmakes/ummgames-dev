// @ts-check
/**
 * `umm-dev pixel-icons`: line icons put on a pixel grid. A game keeps one set of drawings, SVG
 * elements on a 24 unit grid, and this works out which pixels each one fills at a small size, so
 * the set reads as a 16-bit game's without being drawn twice. docs/pixel-ui.md
 */

/** The `pixelIcons` section's defaults. */
export const PIXEL_ICONS_DEFAULTS = {
  from: 'src/ui/icons.ts',
  export: 'DRAWINGS',
  out: 'src/ui/icons-pixel.ts',
  sizes: [12, 16],
  hand: '',
}

/** The letters of an icon: the text's colour, the accent, the ground's colour. */
export const ICON_LETTERS = 'xag'

/** @typedef {Record<string, string[]>} Icons an icon's rows by its name */

/**
 * Icons drawn by hand, for a drawing the small grid loses: a line of the name, its rows, a blank
 * line. The size is the number of rows.
 * @param {string} text
 * @param {readonly number[]} sizes
 * @returns {Record<number, Icons>}
 */
export function handIcons(text, sizes) {
  /** @type {Record<number, Icons>} */
  const by = Object.fromEntries(sizes.map((n) => [n, {}]))
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const [name, ...rows] = block.split('\n').filter((l) => l.trim())
    if (!name) continue
    const set = by[rows.length]
    if (!set) throw new Error(`${name} has ${rows.length} rows: draw it with ${sizes.join(' or ')}`)
    const bad = rows.findIndex((r) => r.length !== rows.length || !/^[.xag]+$/.test(r))
    if (bad >= 0)
      throw new Error(
        `${name}, row ${bad + 1}: ${JSON.stringify(rows[bad])} is not ${rows.length} of . x a g`,
      )
    set[name.trim()] = rows
  }
  return by
}

/**
 * The letter for one pixel, from how many of its samples each layer covers: the layer that shows
 * most, or nothing when under about half is covered. A finer grid asks for a little less, or a
 * thin line comes out broken.
 * @param {readonly number[]} hits samples of the text's colour, the accent, the ground
 * @param {number} samples in the whole pixel
 * @param {number} size of the grid
 */
export function letterOf(hits, samples, size) {
  const all = hits.reduce((a, b) => a + b, 0)
  if (all < samples * (size < 14 ? 0.47 : 0.44)) return '.'
  return ICON_LETTERS[hits.indexOf(Math.max(...hits))]
}

/** Samples along a side of a pixel. */
const SAMPLES = 12

/**
 * Every drawing on one grid. It runs in a page, since only a browser draws SVG as the game will.
 * @param {import('playwright').Page} page
 * @param {Readonly<Record<string, string>>} drawings
 * @param {number} size
 * @returns {Promise<Icons>}
 */
export async function rasterIcons(page, drawings, size) {
  const hits = await page.evaluate(
    async ({ drawings, size, S }) => {
      const css = `*{stroke-width:${size < 14 ? 2 : 1.9}}.x{fill:none;stroke:#f00;stroke-linecap:round;stroke-linejoin:round}
.a{stroke:#0f0}.f{fill:#f00}.a.f{fill:#0f0}.bg{fill:#00f}.bgs{stroke:#00f;fill:#00f}.bgl{stroke:#00f}`
      const N = size * S
      /** @type {Record<string, number[][]>} */
      const out = {}
      for (const [id, body] of Object.entries(drawings)) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}" viewBox="0 0 24 24"><style>${css}</style><g class="x">${body}</g></svg>`
        const img = new Image()
        img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
        try {
          await img.decode()
        } catch {
          throw new Error(`the drawing ${id} is not SVG a browser can read`)
        }
        // Read back often, so the page draws it itself: a GPU's edges differ from one machine to the next.
        const g = /** @type {any} */ (
          new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true })
        )
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, N, N).data
        out[id] = Array.from({ length: size * size }, (_, k) => {
          const [x, y, n] = [(k % size) * S, Math.floor(k / size) * S, [0, 0, 0]]
          for (let j = y; j < y + S; j++)
            for (let i = x; i < x + S; i++) {
              const p = (j * N + i) * 4
              if (d[p + 3] < 128) continue
              const c = [d[p], d[p + 1], d[p + 2]]
              n[c.indexOf(Math.max(...c))]++
            }
          return n
        })
      }
      return out
    },
    { drawings, size, S: SAMPLES },
  )
  return Object.fromEntries(
    Object.entries(hits).map(([id, cells]) => [
      id,
      Array.from({ length: size }, (_, y) =>
        cells
          .slice(y * size, (y + 1) * size)
          .map((n) => letterOf(n, SAMPLES * SAMPLES, size))
          .join(''),
      ),
    ]),
  )
}

const key = (/** @type {string} */ id) => (/^[a-z_$][\w$]*$/i.test(id) ? id : `'${id}'`)

/**
 * The TypeScript file the game imports: `ICONS_12` and so on, each icon one string with its rows
 * joined by `|`.
 * @param {Record<number, Icons>} sets
 * @param {string} from
 */
export function iconModule(sets, from) {
  const blocks = Object.entries(sets).map(([n, icons]) => {
    const rows = Object.entries(icons).map(([id, r]) => `  ${key(id)}:\n    '${r.join('|')}',\n`)
    return `export const ICONS_${n}: Readonly<Record<string, string>> = {${rows.length ? `\n${rows.join('')}` : ''}}\n`
  })
  return `// Written by \`umm-dev pixel-icons\` from the drawings in ${from}: never edit it by hand.
// A letter is a pixel: x the text's colour, a the accent, g the ground's. Draw one with \`iconSvg\`.

${blocks.join('\n')}`
}

/**
 * A page with every icon at every size, to look at.
 * @param {Record<number, Icons>} sets
 */
export function iconSheet(sets) {
  const fills = { x: '#f8f8f8', a: '#f8d028', g: '#181828' }
  const svg = (/** @type {string[]} */ rows) => {
    const n = rows.length
    const px = rows.flatMap((row, y) =>
      [...row].map((c, x) =>
        c === '.' ? '' : `<path fill="${fills[/** @type {'x'} */ (c)]}" d="M${x} ${y}h1v1h-1z"/>`,
      ),
    )
    return `<svg shape-rendering="crispEdges" width="${n * 3}" height="${n * 3}" viewBox="0 0 ${n} ${n}">${px.join('')}</svg>`
  }
  const ids = [...new Set(Object.values(sets).flatMap(Object.keys))]
  const cells = ids.map(
    (id) =>
      `<div>${Object.values(sets)
        .map((s) => (s[id] ? svg(s[id]) : ''))
        .join(' ')}<br>${id}</div>`,
  )
  return `<!doctype html><meta charset="utf-8"><style>body{margin:8px;background:#404858;color:#c8d0e0;font:10px sans-serif;display:flex;flex-wrap:wrap;gap:8px}div{min-width:92px;text-align:center}</style>${cells.join('')}`
}
