// @ts-check
/**
 * `umm-dev steam upload [--dry-run] [--bundle <dir>]`
 *
 * Uploads a game's packaged Windows build to Steam with SteamPipe. See docs/steam.md.
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadConfig } from '../config.mjs'
import {
  buildDescription,
  findSteamcmd,
  STEAM_DEFAULTS,
  stage,
  steamcmdArgs,
  steamEnv,
  steamPaths,
} from '../steam/upload.mjs'

export const describe = 'upload the packaged Windows build to Steam with SteamPipe (steamcmd)'

const HELP = `usage: umm-dev steam upload [--dry-run] [--bundle <dir>]

  upload     copy the packaged build into <dir>/content/windows, write the app and depot
             build scripts in <dir>/scripts, and run steamcmd +run_app_build. Logs land in
             <dir>/output. Every file under <dir> is made by the command: gitignore it.
    --dry-run  stage and write the scripts, and stop before steamcmd
    --bundle   the packaged build (default steam.bundle, dist-electron/win-unpacked)

  settings come from the game's umm-dev.config.mjs:
    steam: { bundle, dir, exclude }

  the ids and the build account come from the environment, never from a file:
    STEAM_APPID           the app id (required)
    STEAM_DEPOT_WINDOWS   the Windows depot id (required)
    STEAM_USERNAME        the build account (required, except for --dry-run)
    STEAM_PASSWORD        its password; without it steamcmd uses its own saved login
    STEAM_CMD             steamcmd's path (default <dir>/steamcmd/, then the PATH)
    STEAM_SET_LIVE        a branch to set live after the upload (default none)
    STEAM_PREVIEW=true    a SteamPipe preview: checks the build and uploads nothing
    BUILD_DESCRIPTION     the build's description (default "<version> (<short commit>)")

exit: 0 uploaded, or staged with --dry-run; 1 the bundle is missing or steamcmd failed;
      64 usage, or an id or the account is missing`

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ values: { 'dry-run'?: boolean, bundle?: string, help?: boolean }, positionals: string[] }} */
  let args
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        'dry-run': { type: 'boolean' },
        bundle: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (e) {
    console.error(`umm-dev steam: ${/** @type {Error} */ (e).message}\n\n${HELP}`)
    return 64
  }
  if (args.values.help) {
    console.log(HELP)
    return 0
  }
  if (args.positionals.length !== 1 || args.positionals[0] !== 'upload') {
    console.error(HELP)
    return 64
  }
  const cfg = await loadConfig(
    'steam',
    { ...STEAM_DEFAULTS, exclude: [...STEAM_DEFAULTS.exclude] },
    ctx.cwd,
  )
  /** @type {ReturnType<typeof steamEnv>} */
  let env
  try {
    env = steamEnv(process.env)
  } catch (e) {
    console.error(`umm-dev steam upload: ${/** @type {Error} */ (e).message}`)
    return 64
  }
  const dryRun = args.values['dry-run'] === true
  if (!dryRun && !env.username) {
    console.error('umm-dev steam upload: set STEAM_USERNAME, the build account, or use --dry-run')
    return 64
  }
  const dir = path.resolve(cfg.root, String(cfg.dir))
  const bundle = path.resolve(cfg.root, args.values.bundle ?? String(cfg.bundle))
  const rel = (/** @type {string} */ p) => path.relative(cfg.root, p) || '.'
  /** @type {string} */
  let appScript
  try {
    appScript = stage({
      bundle,
      dir,
      build: {
        appId: env.appId,
        depot: env.depot,
        desc: env.desc || buildDescription(cfg.root),
        setLive: env.setLive,
        preview: env.preview,
        exclude: /** @type {string[]} */ (cfg.exclude),
      },
    })
  } catch (e) {
    console.error(`umm-dev steam upload: ${/** @type {Error} */ (e).message}`)
    return 1
  }
  console.log(`staged   ${rel(bundle)} -> ${rel(steamPaths(dir).windows)}`)
  console.log(`wrote    ${rel(appScript)} and depot_windows.vdf`)
  if (dryRun) {
    console.log('dry run: steamcmd not run')
    return 0
  }
  /** @type {string} */
  let steamcmd
  try {
    steamcmd = findSteamcmd(dir, env.steamcmd)
  } catch (e) {
    console.error(`umm-dev steam upload: ${/** @type {Error} */ (e).message}`)
    return 1
  }
  if (!env.password)
    console.log(
      `no STEAM_PASSWORD: steamcmd uses its saved login (run "steamcmd +login ${env.username}" once by hand)`,
    )
  console.log(
    `running  ${steamcmd} +login ${env.username}${env.password ? ' ***' : ''} +run_app_build ${rel(appScript)} +quit`,
  )
  const r = spawnSync(
    steamcmd,
    steamcmdArgs({ username: env.username, password: env.password, appScript }),
    { cwd: dir, stdio: 'inherit' },
  )
  if (r.error || r.status !== 0) {
    console.error(
      `umm-dev steam upload: steamcmd ${r.error ? `did not start: ${r.error.message}` : `exited ${r.status}`}. Its log is in ${rel(steamPaths(dir).output)}`,
    )
    return 1
  }
  console.log(
    env.setLive
      ? `uploaded, and set live on ${env.setLive}`
      : 'uploaded: set it live on the Steamworks partner site',
  )
  return 0
}
