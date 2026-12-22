// @ts-check
/**
 * What `umm-dev pixel-font` hands to `font.py` beside this file: the command line, from the
 * game's settings. The builder is Python because fonttools is; it has no copy in any game.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const FONT_SCRIPT = fileURLToPath(new URL('./font.py', import.meta.url))

/** The `pixelFont` section's defaults. */
export const PIXEL_FONT_DEFAULTS = {
  family: 'Pixel',
  out: 'src/ui/fonts',
  small: '',
  bold: '',
  tall: '',
}

/** The Python to run: `PYTHON_EXE`, or the name a machine puts on the PATH. */
export function pythonExe(env = process.env, platform = process.platform) {
  return env.PYTHON_EXE || (platform === 'win32' ? 'python' : 'python3')
}

/**
 * A family's file name: `Toy Box` gives `toy-box`. Throws when nothing is left of it.
 * @param {string} family
 */
export function slugOf(family) {
  const slug = family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug) throw new Error(`a family needs a letter or a digit: ${JSON.stringify(family)}`)
  return slug
}

/**
 * The arguments for `font.py`, every path absolute.
 * @param {{
 *   root: string,
 *   family: string,
 *   out: string,
 *   small?: string,
 *   bold?: string,
 *   tall?: string,
 *   sheet?: string | undefined,
 *   text?: readonly string[] | undefined,
 * }} p
 * @returns {string[]}
 */
export function fontArgs({ root, family, out, small, bold, tall, sheet, text }) {
  const at = (/** @type {string} */ p) => path.resolve(root, p)
  // `--x=value`, so a value that starts with a dash is still a value.
  const args = [`--family=${family}`, `--slug=${slugOf(family)}`, `--out=${at(out)}`]
  if (small) args.push(`--small=${at(small)}`)
  if (bold) args.push(`--bold=${at(bold)}`)
  if (tall) args.push(`--tall=${at(tall)}`)
  if (sheet) args.push(`--sheet=${at(sheet)}`)
  for (const t of text ?? []) args.push(`--text=${t}`)
  return args
}
