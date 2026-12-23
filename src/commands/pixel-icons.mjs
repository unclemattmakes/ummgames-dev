// @ts-check
/**
 * `umm-dev pixel-icons [--from <module>] [--export <name>] [--out <file>] [--sizes 12,16]
 *   [--hand <file>] [--sheet <png>]`
 *
 * Puts a game's line icons on a pixel grid. See docs/pixel-ui.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadConfig } from '../config.mjs'
import { launchGpuChrome } from '../perf/index.mjs'
import {
  handIcons,
  iconModule,
  iconSheet,
  PIXEL_ICONS_DEFAULTS,
  rasterIcons,
} from '../pixel/icons.mjs'
import { moduleVite } from '../vite/game.mjs'

export const describe = "put a game's line icons on a pixel grid, as rows of letters"

const HELP = `usage: umm-dev pixel-icons [--from <module>] [--export <name>] [--out <file>]
                           [--sizes <n,n>] [--hand <file>] [--sheet <png>]

  Reads a game's icon drawings, SVG elements on a 24 unit grid by name, works out which pixels
  each fills at every size, and writes them as rows of letters for pixel-icon.ts to draw. Run it
  after adding or changing a drawing.

  --from <module>  the module that holds the drawings (default pixelIcons.from, src/ui/icons.ts)
  --export <name>  what it exports them as (default pixelIcons.export, DRAWINGS)
  --out <file>     the module to write (default pixelIcons.out, src/ui/icons-pixel.ts)
  --sizes <n,n>    the grids, in pixels a side, 8 to 32 (default pixelIcons.sizes, 12,16)
  --hand <file>    icons drawn by hand, in place of what a small grid makes of the drawing: a line
                   of the name, its rows of . x a g, a blank line
  --sheet <png>    also draw every icon on one picture, to look at

  In a drawing a shape is a line in the text's colour. Its class changes that: a the accent, f
  filled, bg filled with the ground's colour, bgs drawn and filled in it, bgl drawn in it.

  settings come from the game's umm-dev.config.mjs, and an option here wins:
    pixelIcons: { from, export, out, sizes, hand }

  Paths are from the game's root. Needs the game's own vite, and Playwright with Chrome, which draws
  in software: it needs no GPU lease.

exit: 0 written; 1 a drawing is wrong or something is missing; 2 usage`

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ from?: string, export?: string, out?: string, sizes?: string, hand?: string, sheet?: string, help?: boolean }} */
  let flags
  try {
    flags = parseArgs({
      args: argv,
      options: {
        from: { type: 'string' },
        export: { type: 'string' },
        out: { type: 'string' },
        sizes: { type: 'string' },
        hand: { type: 'string' },
        sheet: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values
  } catch (e) {
    console.error(`umm-dev pixel-icons: ${/** @type {Error} */ (e).message}\n\n${HELP}`)
    return 2
  }
  if (flags.help) {
    console.log(HELP)
    return 0
  }
  const cfg = await loadConfig('pixelIcons', PIXEL_ICONS_DEFAULTS, ctx.cwd)
  const sizes = flags.sizes ? flags.sizes.split(',').map(Number) : cfg.sizes
  if (!sizes.length || sizes.some((n) => !Number.isInteger(n) || n < 8 || n > 32)) {
    console.error(`umm-dev pixel-icons: sizes are whole numbers from 8 to 32, not ${sizes}`)
    return 2
  }
  const at = (/** @type {string} */ p) => path.resolve(cfg.root, p)
  const [from, name, out, hand] = [
    flags.from ?? cfg.from,
    flags.export ?? cfg.export,
    at(flags.out ?? cfg.out),
    flags.hand ?? cfg.hand,
  ]
  /** @type {{ close: () => Promise<void> }[]} */
  const open = []
  const fresh = !fs.existsSync(out)
  try {
    if (!fs.existsSync(at(from))) throw new Error(`no ${from}: set pixelIcons.from`)
    const drawn = handIcons(hand ? fs.readFileSync(at(hand), 'utf8') : '', sizes)
    // The module that holds the drawings usually imports what this writes, so there must be one.
    if (fresh) {
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, iconModule(Object.fromEntries(sizes.map((n) => [n, {}])), from))
    }
    // The game's own settings, for its aliases; their warnings are for its build, not for this.
    const vite = await moduleVite(cfg.root, { logLevel: 'error' })
    open.push(vite)
    const rel = path.relative(cfg.root, at(from)).split(path.sep).join('/')
    const drawings = (await vite.ssrLoadModule(`/${rel}`))[name]
    if (!drawings || typeof drawings !== 'object' || !Object.keys(drawings).length)
      throw new Error(`${from} exports no drawings as ${name}`)
    const browser = await launchGpuChrome({ cpu: true })
    open.push(browser)
    const page = await browser.newPage({ viewport: { width: 1300, height: 1000 } })
    /** @type {Record<number, import('../pixel/icons.mjs').Icons>} */
    const sets = {}
    for (const n of sizes) {
      const strange = Object.keys(drawn[n] ?? {}).find((id) => !Object.hasOwn(drawings, id))
      if (strange) throw new Error(`${hand} draws ${strange}, which ${from} does not have`)
      sets[n] = { ...(await rasterIcons(page, drawings, n)), ...drawn[n] }
    }
    fs.writeFileSync(out, iconModule(sets, from))
    console.log(
      `${path.basename(out)}: ${Object.keys(drawings).length} icons at ${sizes.join(', ')}`,
    )
    if (flags.sheet) {
      const file = at(flags.sheet)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      await page.setContent(iconSheet(sets))
      await page.screenshot({ path: file, fullPage: true })
      console.log(`${path.basename(file)}: the sheet`)
    }
    return 0
  } catch (e) {
    if (fresh) fs.rmSync(out, { force: true })
    console.error(`umm-dev pixel-icons: ${/** @type {Error} */ (e).message}`)
    return 1
  } finally {
    for (const o of open.reverse()) await o.close()
  }
}
