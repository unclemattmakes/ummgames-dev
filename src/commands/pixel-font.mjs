// @ts-check
/**
 * `umm-dev pixel-font [--family <name>] [--out <dir>] [--small|--bold|--tall <file>] [--sheet <png>]`
 *
 * Builds a game's two pixel faces from the kit's drawings. See docs/pixel-ui.md.
 */
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { loadConfig } from '../config.mjs'
import { FONT_SCRIPT, fontArgs, PIXEL_FONT_DEFAULTS, pythonExe } from '../pixel/font.mjs'

export const describe = "build a game's two pixel faces (three woff2 files) from text drawings"

const HELP = `usage: umm-dev pixel-font [--family <name>] [--out <dir>] [--small <file>]
                          [--bold <file>] [--tall <file>] [--sheet <png> [--text <words>]]

  Builds <name> Small (weights 400 and 800) and <name> Tall from the kit's drawings, as
  <name>-small-400.woff2, <name>-small-800.woff2 and <name>-tall.woff2. The same drawings give
  the same files.

  --family <name>  what the faces are called (default pixelFont.family, Pixel)
  --out <dir>      where the files go (default pixelFont.out, src/ui/fonts)
  --small <file>   drawings laid over the small face: the same character replaces the kit's,
                   a new one is added
  --bold <file>    the same, over the small face's bold, which is otherwise each pixel doubled
  --tall <file>    the same, over the tall face
  --sheet <png>    also draw every face on one picture, to look at
  --text <words>   a line for the sheet, in place of the usual ones (may be given again)

  settings come from the game's umm-dev.config.mjs, and an option here wins:
    pixelFont: { family, out, small, bold, tall }

  Paths are from the game's root. Needs Python 3.8 or later with fonttools and brotli, and
  Pillow for --sheet:
    python -m pip install fonttools brotli pillow
  PYTHON_EXE   the Python to run (default python on Windows, python3 elsewhere)

exit: 0 built; 1 a drawing is wrong, or Python or a package is missing; 2 usage`

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ family?: string, out?: string, small?: string, bold?: string, tall?: string, sheet?: string, text?: string[], help?: boolean }} */
  let flags
  try {
    flags = parseArgs({
      args: argv,
      options: {
        family: { type: 'string' },
        out: { type: 'string' },
        small: { type: 'string' },
        bold: { type: 'string' },
        tall: { type: 'string' },
        sheet: { type: 'string' },
        text: { type: 'string', multiple: true },
        help: { type: 'boolean', short: 'h' },
      },
    }).values
  } catch (e) {
    console.error(`umm-dev pixel-font: ${/** @type {Error} */ (e).message}\n\n${HELP}`)
    return 2
  }
  if (flags.help) {
    console.log(HELP)
    return 0
  }
  const cfg = await loadConfig('pixelFont', PIXEL_FONT_DEFAULTS, ctx.cwd)
  /** @type {string[]} */
  let args
  try {
    args = fontArgs({ ...cfg, ...flags })
  } catch (e) {
    console.error(`umm-dev pixel-font: ${/** @type {Error} */ (e).message}`)
    return 2
  }
  const exe = pythonExe()
  const res = spawnSync(exe, [FONT_SCRIPT, ...args], {
    cwd: cfg.root,
    encoding: 'utf8',
    env: { ...process.env, PYTHONUTF8: '1' },
  })
  if (res.stdout) process.stdout.write(res.stdout)
  if (res.error) {
    console.error(
      `umm-dev pixel-font: could not run ${exe} (${res.error.message}). Install Python 3, or set PYTHON_EXE to its path.`,
    )
    return 1
  }
  if (res.status !== 0) {
    console.error(`umm-dev pixel-font: ${res.stderr.trim()}`)
    return 1
  }
  return 0
}
