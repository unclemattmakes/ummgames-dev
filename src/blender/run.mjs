// @ts-check
/**
 * One headless Blender run, and the reading of what it printed. Behind `umm-dev blender`.
 * See docs/blender.md.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** Where Blender is looked for when BLENDER_EXE is not set. */
export const BLENDER_DEFAULT = 'C:/Program Files/Blender Foundation/Blender 5.1/blender.exe'

/** The folder a bare script name is looked for in, under the game's root. */
export const SCRIPT_DIR = 'tools/blender'

/**
 * The script's file: the path as given from the root, or else the same name under tools/blender.
 * @param {string} root the game's root
 * @param {string} script
 * @returns {string | null} an absolute path, or null when neither exists
 */
export function findScript(root, script) {
  for (const file of [path.resolve(root, script), path.resolve(root, SCRIPT_DIR, script)]) {
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file
  }
  return null
}

/**
 * What a run printed, and whether it worked. A script reports each file it made with a line that
 * starts `BUILT ` and each preview still with `RENDER `. A run with none of those did nothing we
 * can trust, and neither did one that printed a Python traceback, whatever Blender's exit code:
 * Blender exits 0 after a script error.
 * @param {{ status: number | null, stdout?: string | null, stderr?: string | null }} res
 * @returns {{ ok: boolean, made: string[], table: string[] }}
 */
export function readRun(res) {
  const stdout = res.stdout ?? ''
  const lines = stdout.split(/\r?\n/)
  const made = lines.filter((l) => /^(BUILT|RENDER) /.test(l)).map((l) => l.trim())
  const table = lines.filter((l) => l.startsWith('TABLE ')).map((l) => l.slice(6).trimEnd())
  const ok =
    res.status === 0 && made.length > 0 && !/Traceback/.test(`${stdout}${res.stderr ?? ''}`)
  return { ok, made, table }
}

/**
 * Run one script in headless Blender with the factory settings, from the game's root.
 * @param {{ root: string, file: string, args?: string[], exe?: string }} opts
 * @returns {{ ok: boolean, made: string[], table: string[], status: number | null, stdout: string, stderr: string, error?: Error }}
 */
export function runBlender({ root, file, args = [], exe = BLENDER_DEFAULT }) {
  const res = spawnSync(exe, ['-b', '--factory-startup', '--python', file, '--', ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
  return {
    ...readRun(res),
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    ...(res.error ? { error: res.error } : {}),
  }
}
