// @ts-check
/**
 * `umm-dev desktop check [--gpu] [--out <dir>]`
 *
 * Drives a game's packaged desktop build (the shell in runtime/desktop/) and fails if the shell
 * breaks. See docs/desktop.md.
 */
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadConfig } from '../config.mjs'
import { runShellChecks } from '../desktop/check.mjs'

export const describe =
  'check a packaged desktop build: fullscreen keys, storage, saves, the window, Steam off'

const HELP = `usage: umm-dev desktop check [--gpu] [--out <dir>]

  check   launch the packaged exe (desktop.exe in umm-dev.config.mjs) on a user-data folder of
          its own and fail if the shell breaks: the bridge is on the page, its steam member is
          off (every launch sets <envPrefix>_STEAM_APPID=0) and its calls do not throw, F11 and
          Alt+Enter toggle fullscreen and the page hears them, IndexedDB and localStorage work and survive
          a relaunch, saves are files with a backup, a save name cannot leave its folder, and the
          chosen window is the one the next launch opens
    --gpu  render on the GPU (wrap the run in umm-dev gpu run); without it, WebGL runs on the
           CPU, which proves the package but not the frame rate
    --out  stills and the check's user-data folder (default desktop.out, captures/desktop-check)

  settings come from the game's umm-dev.config.mjs:
    desktop: { exe, envPrefix, bridge, query, ready, out }

  Package the game first (electron-builder). Needs playwright in the game.

exit: 0 every check passed; 1 a check failed, or the exe is missing; 64 usage`

const DEFAULTS = {
  envPrefix: 'GAME',
  bridge: 'gameDesktop',
  query: '',
  out: 'captures/desktop-check',
}

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ values: { gpu?: boolean, out?: string, help?: boolean }, positionals: string[] }} */
  let args
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        gpu: { type: 'boolean' },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (e) {
    console.error(`umm-dev desktop: ${/** @type {Error} */ (e).message}\n\n${HELP}`)
    return 64
  }
  if (args.values.help) {
    console.log(HELP)
    return 0
  }
  if (args.positionals.length !== 1 || args.positionals[0] !== 'check') {
    console.error(HELP)
    return 64
  }
  const cfg = /** @type {import('../desktop/index.js').DesktopConfig & { root: string }} */ (
    await loadConfig('desktop', DEFAULTS, ctx.cwd)
  )
  if (!cfg.exe) {
    console.error('umm-dev desktop check: set desktop.exe in umm-dev.config.mjs')
    return 64
  }
  try {
    const checks = await runShellChecks({
      exe: path.resolve(cfg.root, cfg.exe),
      out: path.resolve(cfg.root, args.values.out ?? cfg.out ?? 'captures/desktop-check'),
      gpu: args.values.gpu === true,
      ...(cfg.envPrefix ? { envPrefix: cfg.envPrefix } : {}),
      ...(cfg.bridge ? { bridge: cfg.bridge } : {}),
      ...(cfg.query ? { query: cfg.query } : {}),
      ...(cfg.ready ? { ready: cfg.ready } : {}),
    })
    return checks.done()
  } catch (e) {
    console.error(`umm-dev desktop check: ${/** @type {Error} */ (e).message}`)
    return 1
  }
}
