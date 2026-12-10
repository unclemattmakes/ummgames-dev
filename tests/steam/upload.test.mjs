// @ts-check
/**
 * `umm-dev steam upload`: the build scripts it writes, the environment it reads, and a dry run
 * end to end. steamcmd itself is never reached: a real upload needs the developer's build account.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import {
  appBuildVdf,
  buildDescription,
  depotVdf,
  STEAM_DEFAULTS,
  steamcmdArgs,
  steamEnv,
  vdfString,
} from '../../src/steam/upload.mjs'

const BIN = fileURLToPath(new URL('../../bin/umm-dev.mjs', import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-steam-up-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

const build = {
  appId: '480',
  depot: '481',
  desc: '1.2.0 (a1b2c3d)',
  setLive: '',
  preview: false,
  contentRoot: 'C:\\game\\steam\\content',
  buildOutput: 'C:\\game\\steam\\output',
  exclude: STEAM_DEFAULTS.exclude,
  sep: '\\',
}

describe('the build scripts', () => {
  it('writes the app build with absolute forward-slash paths and one Windows depot', () => {
    expect(appBuildVdf(build)).toBe(
      [
        '"AppBuild"',
        '{',
        '\t"AppID"\t\t"480"',
        '\t"Desc"\t\t"1.2.0 (a1b2c3d)"',
        '\t"SetLive"\t""',
        '\t"Preview"\t"0"',
        '\t"ContentRoot"\t"C:/game/steam/content"',
        '\t"BuildOutput"\t"C:/game/steam/output"',
        '\t"Depots"',
        '\t{',
        '\t\t"481"\t"depot_windows.vdf"',
        '\t}',
        '}',
        '',
      ].join('\n'),
    )
    expect(appBuildVdf({ ...build, preview: true, setLive: 'beta' })).toMatch(
      /"SetLive"\t"beta"\n\t"Preview"\t"1"/,
    )
  })

  it('writes the depot: the windows folder at the depot root, less the exclusions', () => {
    expect(depotVdf(build)).toBe(
      [
        '"DepotBuild"',
        '{',
        '\t"DepotID"\t"481"',
        '\t"FileMapping"',
        '\t{',
        '\t\t"LocalPath"\t"windows\\\\*"',
        '\t\t"DepotPath"\t"."',
        '\t\t"Recursive"\t"1"',
        '\t}',
        '\t"FileExclusion"\t"*.log"',
        '\t"FileExclusion"\t"*.tmp"',
        '\t"FileExclusion"\t"*.pdb"',
        '}',
        '',
      ].join('\n'),
    )
    expect(depotVdf({ ...build, sep: '/', exclude: [] })).toMatch(/"LocalPath"\t"windows\/\*"\n/)
  })

  it('escapes what would break a VDF string', () => {
    expect(vdfString('a "b" c\\d\ne')).toBe('"a \\"b\\" c\\\\d e"')
  })
})

describe('the environment', () => {
  it('needs both ids, as numbers, and keeps the rest', () => {
    expect(() => steamEnv({})).toThrow(/STEAM_APPID and STEAM_DEPOT_WINDOWS/)
    expect(() => steamEnv({ STEAM_APPID: '<your app id>', STEAM_DEPOT_WINDOWS: '1' })).toThrow(
      /not a number/,
    )
    expect(
      steamEnv({
        STEAM_APPID: '480',
        STEAM_DEPOT_WINDOWS: '481',
        STEAM_USERNAME: 'builder',
        STEAM_PREVIEW: 'true',
        STEAM_SET_LIVE: 'beta',
      }),
    ).toEqual({
      appId: '480',
      depot: '481',
      username: 'builder',
      password: '',
      steamcmd: '',
      setLive: 'beta',
      preview: true,
      desc: '',
    })
  })

  it('logs in with the password only when there is one', () => {
    expect(steamcmdArgs({ username: 'b', password: '', appScript: 'a.vdf' })).toEqual([
      '+login',
      'b',
      '+run_app_build',
      'a.vdf',
      '+quit',
    ])
    expect(steamcmdArgs({ username: 'b', password: 'p', appScript: 'a.vdf' })).toEqual([
      '+login',
      'b',
      'p',
      '+run_app_build',
      'a.vdf',
      '+quit',
    ])
  })

  it('describes a build by its version and commit', () => {
    const root = path.join(tmp, 'described')
    fs.mkdirSync(root, { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), '{ "version": "1.2.0" }')
    expect(buildDescription(root)).toMatch(/^1\.2\.0 \(/)
  })
})

describe('umm-dev steam upload', () => {
  const game = path.join(tmp, 'game')
  fs.mkdirSync(path.join(game, 'dist-electron', 'win-unpacked', 'resources'), { recursive: true })
  fs.writeFileSync(path.join(game, 'package.json'), '{ "name": "my-game", "version": "0.3.0" }')
  fs.writeFileSync(path.join(game, 'dist-electron', 'win-unpacked', 'MyGame.exe'), 'exe')
  fs.writeFileSync(path.join(game, 'dist-electron', 'win-unpacked', 'resources', 'a.txt'), 'a')

  /** @param {Record<string, string>} env @param {...string} args */
  const umm = (env, ...args) =>
    spawnSync(process.execPath, [BIN, 'steam', ...args], {
      cwd: game,
      encoding: 'utf8',
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('STEAM_'))),
        ...env,
      },
    })
  const ids = { STEAM_APPID: '480', STEAM_DEPOT_WINDOWS: '481' }

  it('needs upload, the ids, and the account unless it is a dry run', () => {
    expect(umm(ids).status).toBe(64)
    const noIds = umm({}, 'upload', '--dry-run')
    expect([noIds.status, noIds.stderr]).toEqual([64, expect.stringContaining('STEAM_APPID')])
    const noUser = umm(ids, 'upload')
    expect([noUser.status, noUser.stderr]).toEqual([64, expect.stringContaining('STEAM_USERNAME')])
  })

  it('stages the bundle and writes both scripts on a dry run', () => {
    const r = umm({ ...ids, BUILD_DESCRIPTION: 'test build' }, 'upload', '--dry-run')
    expect([r.status, r.stderr]).toEqual([0, ''])
    expect(r.stdout).toMatch(/dry run: steamcmd not run/)
    const dir = path.join(game, 'steam')
    expect(fs.readFileSync(path.join(dir, 'content', 'windows', 'MyGame.exe'), 'utf8')).toBe('exe')
    expect(fs.existsSync(path.join(dir, 'content', 'windows', 'resources', 'a.txt'))).toBe(true)
    const app = fs.readFileSync(path.join(dir, 'scripts', 'app_build.vdf'), 'utf8')
    expect(app).toContain('"AppID"\t\t"480"')
    expect(app).toContain('"Desc"\t\t"test build"')
    expect(app).toContain(`"ContentRoot"\t"${path.join(dir, 'content').replace(/\\/g, '/')}"`)
    expect(fs.readFileSync(path.join(dir, 'scripts', 'depot_windows.vdf'), 'utf8')).toContain(
      '"DepotID"\t"481"',
    )
    expect(fs.existsSync(path.join(dir, 'output'))).toBe(true)
  })

  it('takes the folders from the config, and fails on a missing bundle', () => {
    fs.writeFileSync(
      path.join(game, 'umm-dev.config.mjs'),
      "export default { steam: { bundle: 'nothing-here', dir: 'out/steam' } }\n",
    )
    try {
      const r = umm(ids, 'upload', '--dry-run')
      expect([r.status, r.stderr]).toEqual([1, expect.stringContaining('nothing-here')])
      const over = umm(ids, 'upload', '--dry-run', '--bundle', 'dist-electron/win-unpacked')
      expect(over.status).toBe(0)
      expect(fs.existsSync(path.join(game, 'out', 'steam', 'scripts', 'app_build.vdf'))).toBe(true)
    } finally {
      fs.rmSync(path.join(game, 'umm-dev.config.mjs'))
    }
  })

  it('fails, naming the log folder, when steamcmd fails', () => {
    // Node stands in for steamcmd: it cannot run "+login", and exits 1.
    const r = umm({ ...ids, STEAM_USERNAME: 'b', STEAM_CMD: process.execPath }, 'upload')
    expect([r.status, r.stderr]).toEqual([1, expect.stringContaining('output')])
  })
})
