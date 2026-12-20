// @ts-check
/**
 * `umm-dev blender <script.py> [args...]`
 *
 * Runs one Python script in headless Blender and fails unless the script says what it made.
 * See docs/blender.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { BLENDER_DEFAULT, findScript, runBlender, SCRIPT_DIR } from '../blender/run.mjs'
import { findGameRoot } from '../config.mjs'

export const describe = 'run a Python script in headless Blender; fail unless it reports a build'

const HELP = `usage: umm-dev blender <script.py> [--] [args...]

  Runs the script in headless Blender with the factory settings (-b --factory-startup), from
  the game's root, and passes the args to the script after Blender's own "--".

  <script.py>   a path from the game's root, or a name under ${SCRIPT_DIR}/
  --            put this before args that hold --help or -h, so the script gets them

  A script reports what it made on lines of its own:
    BUILT <path>     a file it wrote
    RENDER <path>    a preview still it rendered
    TABLE <text>     a row of a table to show (a triangle count, say)
  The command prints the TABLE rows, then the BUILT and RENDER lines.

  It fails, and prints all of Blender's output, when Blender exits non-zero, when the output
  holds a Python traceback (Blender exits 0 after a script error), or when the script printed
  no BUILT or RENDER line. So a script that died half way is never taken for one that worked.

  BLENDER_EXE   the Blender to run (default: ${BLENDER_DEFAULT})

  A script that renders belongs in the GPU lease:
    umm-dev gpu run --name <task> -- umm-dev blender <script.py>

exit: 0 the script reported a build; 1 it did not, or Blender failed or is missing; 2 usage, or
      no such script`

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  const [script, ...after] = argv
  if (script === '--help' || script === '-h') {
    console.log(HELP)
    return 0
  }
  if (!script || script === '--') {
    console.error(`umm-dev blender: name a script\n\n${HELP}`)
    return 2
  }
  const args = after[0] === '--' ? after.slice(1) : after
  const root = findGameRoot(ctx.cwd)
  const file = findScript(root, script)
  if (!file) {
    console.error(
      `umm-dev blender: no such script: ${script} (looked in ${root} and its ${SCRIPT_DIR}/)`,
    )
    return 2
  }
  const exe = process.env.BLENDER_EXE || BLENDER_DEFAULT
  if (path.isAbsolute(exe) && !fs.existsSync(exe)) {
    console.error(`umm-dev blender: no Blender at ${exe}. Set BLENDER_EXE to its path.`)
    return 1
  }
  const res = runBlender({ root, file, args, exe })
  if (!res.ok) {
    if (res.stdout) console.error(res.stdout)
    if (res.stderr) console.error(res.stderr)
    if (res.error) console.error(String(res.error))
    const why =
      res.status !== 0
        ? `exit ${res.status}`
        : res.made.length === 0
          ? 'no BUILT or RENDER line'
          : 'a Python traceback'
    console.error(`umm-dev blender: Blender did not finish ${file} (${why}).`)
    return 1
  }
  for (const row of res.table) console.log(row)
  for (const line of res.made) console.log(line)
  return 0
}
