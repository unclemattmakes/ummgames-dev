// @ts-check
/**
 * SteamPipe uploads: stage a game's packaged Windows build as one depot, write the app and depot
 * build scripts (VDF), and hand them to `steamcmd +run_app_build`. The ids and the build
 * account come from the environment, never from a file in the repo.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** The `steam` section's defaults. */
export const STEAM_DEFAULTS = Object.freeze({
  bundle: 'dist-electron/win-unpacked',
  dir: 'steam',
  exclude: Object.freeze(['*.log', '*.tmp', '*.pdb']),
})

/**
 * @typedef {{
 *   appId: string,
 *   depot: string,
 *   desc: string,
 *   setLive: string,
 *   preview: boolean,
 *   contentRoot: string,
 *   buildOutput: string,
 *   exclude: readonly string[],
 *   sep?: string,
 * }} BuildScript
 */

/**
 * A VDF string: quoted, with `\` and `"` escaped and line breaks made spaces.
 * @param {string} s
 */
export function vdfString(s) {
  return `"${String(s)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')}"`
}

/** A path for a VDF: forward slashes, which steamcmd takes on Windows too. @param {string} p */
const vdfPath = (p) => p.replace(/\\/g, '/')

/**
 * The app build script: one Windows depot, the content root and the log folder as absolute
 * paths, so steamcmd never resolves them against the script's own folder.
 * @param {BuildScript} b
 */
export function appBuildVdf(b) {
  return [
    '"AppBuild"',
    '{',
    `\t"AppID"\t\t${vdfString(b.appId)}`,
    `\t"Desc"\t\t${vdfString(b.desc)}`,
    `\t"SetLive"\t${vdfString(b.setLive)}`,
    `\t"Preview"\t${vdfString(b.preview ? '1' : '0')}`,
    `\t"ContentRoot"\t${vdfString(vdfPath(b.contentRoot))}`,
    `\t"BuildOutput"\t${vdfString(vdfPath(b.buildOutput))}`,
    '\t"Depots"',
    '\t{',
    `\t\t${vdfString(b.depot)}\t"depot_windows.vdf"`,
    '\t}',
    '}',
    '',
  ].join('\n')
}

/**
 * The depot build script: everything under `windows` in the content root, at the depot's root,
 * less the excluded patterns. The local path uses this platform's separator (`sep`).
 * @param {BuildScript} b
 */
export function depotVdf(b) {
  return [
    '"DepotBuild"',
    '{',
    `\t"DepotID"\t${vdfString(b.depot)}`,
    '\t"FileMapping"',
    '\t{',
    `\t\t"LocalPath"\t${vdfString(['windows', '*'].join(b.sep ?? path.sep))}`,
    `\t\t"DepotPath"\t"."`,
    `\t\t"Recursive"\t"1"`,
    '\t}',
    ...b.exclude.map((x) => `\t"FileExclusion"\t${vdfString(x)}`),
    '}',
    '',
  ].join('\n')
}

/**
 * The upload's settings from the environment. Throws, naming what is wrong, when an id is missing
 * or not a number.
 * @param {Record<string, string | undefined>} env
 */
export function steamEnv(env) {
  const missing = ['STEAM_APPID', 'STEAM_DEPOT_WINDOWS'].filter((k) => !env[k])
  if (missing.length)
    throw new Error(
      `set ${missing.join(' and ')}: the ids from the Steamworks partner site (docs/steam.md)`,
    )
  for (const k of ['STEAM_APPID', 'STEAM_DEPOT_WINDOWS'])
    if (!/^\d+$/.test(/** @type {string} */ (env[k])))
      throw new Error(`${k} is ${JSON.stringify(env[k])}, not a number`)
  return {
    appId: /** @type {string} */ (env.STEAM_APPID),
    depot: /** @type {string} */ (env.STEAM_DEPOT_WINDOWS),
    username: env.STEAM_USERNAME ?? '',
    password: env.STEAM_PASSWORD ?? '',
    steamcmd: env.STEAM_CMD ?? '',
    setLive: env.STEAM_SET_LIVE ?? '',
    preview: env.STEAM_PREVIEW === 'true' || env.STEAM_PREVIEW === '1',
    desc: env.BUILD_DESCRIPTION ?? '',
  }
}

/**
 * The build's description: package.json's version and the short commit, with `+dirty` when the
 * tree has changes: `1.2.0 (a1b2c3d)`.
 * @param {string} root
 */
export function buildDescription(root) {
  let version = '0.0.0'
  try {
    version =
      JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version ?? version
  } catch {}
  const git = (/** @type {string[]} */ ...args) =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  const head = git('rev-parse', '--short', 'HEAD')
  const sha = head.status === 0 ? head.stdout.trim() : 'no commit'
  const dirty = git('status', '--porcelain').stdout?.trim() ? '+dirty' : ''
  return `${version} (${sha}${dirty})`
}

/**
 * Where everything goes under the work folder.
 * @param {string} dir absolute
 */
export function steamPaths(dir) {
  return {
    content: path.join(dir, 'content'),
    windows: path.join(dir, 'content', 'windows'),
    scripts: path.join(dir, 'scripts'),
    output: path.join(dir, 'output'),
  }
}

/**
 * Stage the bundle and write both scripts. Returns the app script's path.
 * @param {{ bundle: string, dir: string, build: Omit<BuildScript, 'contentRoot' | 'buildOutput'> }} o
 */
export function stage(o) {
  if (!fs.existsSync(o.bundle) || !fs.statSync(o.bundle).isDirectory())
    throw new Error(`${o.bundle} is not there: package the game first`)
  const p = steamPaths(o.dir)
  fs.rmSync(p.content, { recursive: true, force: true })
  fs.rmSync(p.scripts, { recursive: true, force: true })
  fs.mkdirSync(p.windows, { recursive: true })
  fs.mkdirSync(p.scripts, { recursive: true })
  fs.mkdirSync(p.output, { recursive: true })
  fs.cpSync(o.bundle, p.windows, { recursive: true })
  const b = { ...o.build, contentRoot: p.content, buildOutput: p.output }
  const app = path.join(p.scripts, 'app_build.vdf')
  fs.writeFileSync(app, appBuildVdf(b))
  fs.writeFileSync(path.join(p.scripts, 'depot_windows.vdf'), depotVdf(b))
  return app
}

/**
 * steamcmd: `STEAM_CMD`, else `<dir>/steamcmd/steamcmd(.exe|.sh)`, else `steamcmd` on the PATH.
 * @param {string} dir the work folder
 * @param {string} fromEnv
 */
export function findSteamcmd(dir, fromEnv) {
  if (fromEnv) {
    if (!fs.existsSync(fromEnv)) throw new Error(`STEAM_CMD is ${fromEnv}, which is not there`)
    return fromEnv
  }
  const local = path.join(
    dir,
    'steamcmd',
    process.platform === 'win32' ? 'steamcmd.exe' : 'steamcmd.sh',
  )
  return fs.existsSync(local) ? local : 'steamcmd'
}

/**
 * steamcmd's arguments: log in (with the password when there is one, else on steamcmd's own saved
 * login), run the app build, quit.
 * @param {{ username: string, password: string, appScript: string }} o
 */
export function steamcmdArgs(o) {
  return [
    '+login',
    o.username,
    ...(o.password ? [o.password] : []),
    '+run_app_build',
    o.appScript,
    '+quit',
  ]
}
