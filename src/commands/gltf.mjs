// @ts-check
/**
 * `umm-dev gltf optimize <file...> [--level medium|high] [--keep-origins] [--no-keep-empties]
 * [--no-keep-extras] [--dry-run]`
 *
 * Shrinks each GLB in place with `optimizeGlb` from `@ummgames/dev/gltf` and prints a size line
 * per file. Needs the glTF packages in the game (optional peers). See docs/gltf.md.
 */
import { parseArgs } from 'node:util'
import { OPTIMIZE_LEVELS, optimizeGlb } from '../gltf/index.mjs'

export const describe = 'shrink GLB files in place: dedup, weld, prune, meshopt'

const HELP = `usage: umm-dev gltf optimize <file...> [--level medium|high] [--keep-origins]
                              [--no-keep-empties] [--no-keep-extras] [--dry-run]

  optimize           rewrite each GLB in place: dedup, weld, prune, then meshopt
                     compression with quantization. Never joins or flattens meshes,
                     so node names and extras survive. Reads KHR_ and EXT_meshopt input.
                     Positions that are whole numbers already are kept as they are.
  --level <level>    meshopt level: medium or high (default medium)
  --keep-origins     leave every node's position, turn and scale alone, and put the
                     mesh on an unnamed child of its node. By default the mesh stays on
                     its node, whose origin moves to the middle of the mesh
  --no-keep-empties  let prune remove empty nodes, such as the anchors a game places
                     things by, unless they carry extras (default: keep them)
  --no-keep-extras   let prune remove unused meshes, and nodes outside the scene, even
                     when they carry extras (default: keep them). With
                     --no-keep-empties, empty nodes with extras go too
  --dry-run          print the sizes, write nothing

A file is rewritten only when the result is smaller. When it is not, as on most second
runs, the file is left alone and the line says "(not written: no smaller)".

Needs @gltf-transform/core, /extensions and /functions 4.5.1 and meshoptimizer 1.3.0
in the game: pnpm add -D @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1 meshoptimizer@1.3.0

Prints one line per file: <file>: <before> -> <after> bytes (<after as % of before>)
and a second one when nodes' origins moved.

exit: 0 every file optimized; 1 a file failed (the rest still run); 2 usage`

/** @param {unknown} e */
const message = (e) => (e instanceof Error ? e.message : String(e))

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} _ctx
 */
export async function run(argv, _ctx) {
  /** @type {{ values: Record<string, string | boolean | undefined>, positionals: string[] }} */
  let args
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        level: { type: 'string' },
        'keep-origins': { type: 'boolean' },
        'no-keep-empties': { type: 'boolean' },
        'no-keep-extras': { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (e) {
    console.error(`umm-dev gltf: ${message(e)}\n\n${HELP}`)
    return 2
  }
  const { values, positionals } = args
  if (values.help) {
    console.log(HELP)
    return 0
  }
  const [sub, ...files] = positionals
  if (sub !== 'optimize') {
    console.error(
      `umm-dev gltf: ${sub ? `no subcommand "${sub}"` : 'name a subcommand'}\n\n${HELP}`,
    )
    return 2
  }
  if (files.length === 0) {
    console.error(`umm-dev gltf: name at least one .glb file\n\n${HELP}`)
    return 2
  }
  const level = /** @type {string | undefined} */ (values.level) ?? 'medium'
  if (!OPTIMIZE_LEVELS.includes(level)) {
    console.error(`umm-dev gltf: --level must be medium or high, not "${level}"`)
    return 2
  }
  const keepOrigins = values['keep-origins'] === true
  const keepEmpties = !values['no-keep-empties']
  const keepExtras = !values['no-keep-extras']
  const dryRun = values['dry-run'] === true

  let failed = false
  for (const file of files) {
    try {
      const { before, after, written, originsMoved } = await optimizeGlb(file, {
        level: /** @type {'medium' | 'high'} */ (level),
        keepOrigins,
        keepEmpties,
        keepExtras,
        dryRun,
      })
      const pct = before > 0 ? Math.round((100 * after) / before) : 0
      const note = dryRun ? ' (dry run, not written)' : written ? '' : ' (not written: no smaller)'
      console.log(`${file}: ${before} -> ${after} bytes (${pct}%)${note}`)
      if (originsMoved && (written || dryRun))
        console.log(
          `  origins moved to the middle of the mesh: ${originsMoved} (--keep-origins leaves them)`,
        )
    } catch (e) {
      console.error(`umm-dev gltf: ${file}: ${message(e)}`)
      failed = true
    }
  }
  return failed ? 1 : 0
}
