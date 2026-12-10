// @ts-check
/**
 * The electron-builder config for the desktop shell, the checks list, and `umm-dev desktop`'s
 * answers before it launches anything.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { desktopBuilder, SHELL_FILES, STEAM_FILE, steamFiles } from '../../src/desktop/builder.mjs'
import { assertOwnUserData, createChecks } from '../../src/desktop/check.mjs'
import { listRuntime } from '../../src/runtime/source.mjs'

const BIN = fileURLToPath(new URL('../../bin/umm-dev.mjs', import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-desktop-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('desktopBuilder', () => {
  it('packages the shell and dist/ only, as a Windows folder, no asar', () => {
    expect(
      desktopBuilder({
        appId: 'com.example.my-game',
        productName: 'My Game',
        executableName: 'MyGame',
        copyright: '© 2026 Someone',
      }),
    ).toEqual({
      appId: 'com.example.my-game',
      productName: 'My Game',
      copyright: '© 2026 Someone',
      asar: false,
      directories: { output: 'dist-electron' },
      files: [
        'electron/main.cjs',
        'electron/shell.cjs',
        'electron/preload.cjs',
        'electron/saves.cjs',
        'dist/**/*',
        'package.json',
        '!node_modules/**/*',
      ],
      electronLanguages: ['en-US'],
      win: { target: ['dir'], executableName: 'MyGame', icon: 'electron/icon.png' },
    })
  })

  it('takes the shell from another folder, with more files, and asks for what it needs', () => {
    const c = desktopBuilder({
      appId: 'a',
      productName: 'b',
      executableName: 'c',
      shellDir: 'desktop/',
      files: ['extra/**/*'],
      icon: 'art/icon.png',
    })
    expect(c.files.slice(0, 1)).toEqual(['desktop/main.cjs'])
    expect(c.files.at(-2)).toBe('extra/**/*')
    expect(c.files.at(-1)).toBe('!node_modules/**/*')
    expect(c.win.icon).toBe('art/icon.png')
    expect(() => desktopBuilder(/** @type {any} */ ({ appId: 'a', productName: 'b' }))).toThrow(
      /executableName is required/,
    )
  })

  it('names every shell file the kit ships, and the game writes main.cjs', () => {
    const shipped = listRuntime()
      .filter((f) => f.startsWith('runtime/desktop/'))
      .map((f) => f.slice('runtime/desktop/'.length))
    expect([...shipped, 'main.cjs'].sort()).toEqual([...SHELL_FILES, STEAM_FILE].sort())
  })
})

describe('desktopBuilder steam', () => {
  /** A game whose install holds the packages steam needs, flat, and maybe the SDK. @param {string} name @param {{ sdk?: boolean, native?: boolean }} o */
  const game = (name, o = {}) => {
    const root = path.join(tmp, name)
    /** @param {string} pkg */
    const add = (pkg) => {
      const dir = path.join(root, 'node_modules', ...pkg.split('/'))
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: pkg, version: '1.0.0', main: 'index.js' }),
      )
      fs.writeFileSync(path.join(dir, 'index.js'), 'module.exports = {}\n')
    }
    fs.mkdirSync(root, { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }))
    add('steamworks-ffi-node')
    add('koffi')
    if (o.native !== false) add('@koromix/koffi-win32-x64')
    if (o.sdk) {
      const dll = path.join(root, 'steamworks_sdk', 'redistributable_bin', 'win64')
      fs.mkdirSync(dll, { recursive: true })
      fs.writeFileSync(path.join(dll, 'steam_api64.dll'), '')
    }
    return root
  }
  const options = { appId: 'a', productName: 'b', executableName: 'c' }

  it('packs steam.cjs, the packages from the game, and the SDK when it is there', () => {
    const root = game('with-sdk', { sdk: true })
    const c = desktopBuilder({ ...options, steam: true, root })
    const nm = (/** @type {string} */ p) => fs.realpathSync(path.join(root, 'node_modules', p))
    expect(c.files).toEqual([
      'electron/main.cjs',
      'electron/shell.cjs',
      'electron/preload.cjs',
      'electron/saves.cjs',
      'electron/steam.cjs',
      'dist/**/*',
      'package.json',
      '!node_modules/**/*',
      'steamworks_sdk/redistributable_bin/win64/**/*',
      {
        from: nm('steamworks-ffi-node'),
        to: 'node_modules/steamworks-ffi-node',
        filter: expect.arrayContaining(['**/*', '!prebuilds/linux-*/**']),
      },
      { from: nm('koffi'), to: 'node_modules/koffi', filter: expect.arrayContaining(['**/*']) },
      {
        from: nm('@koromix/koffi-win32-x64'),
        to: 'node_modules/@koromix/koffi-win32-x64',
        filter: ['**/*'],
      },
    ])
  })

  it('warns and packs no dll without the SDK, and says what is not installed', () => {
    /** @type {string[]} */
    const warned = []
    const files = steamFiles(game('no-sdk'), (l) => warned.push(l))
    expect(files.some((f) => typeof f === 'string')).toBe(false)
    expect(warned[0]).toMatch(/no steamworks_sdk\/redistributable_bin\/win64\/steam_api64\.dll/)
    expect(() => steamFiles(game('no-native', { native: false }), () => {})).toThrow(
      /koffi-win32-x64/,
    )
    const bare = path.join(tmp, 'bare')
    fs.mkdirSync(bare, { recursive: true })
    fs.writeFileSync(path.join(bare, 'package.json'), '{}')
    expect(() => steamFiles(bare)).toThrow(/steamworks-ffi-node/)
  })

  it('leaves steam out unless asked', () => {
    expect(desktopBuilder(options).files).not.toContain('electron/steam.cjs')
  })
})

describe('the checks list', () => {
  it('prints each check, keeps the failures, and exits 1 on any', () => {
    /** @type {string[]} */
    const lines = []
    const c = createChecks((l) => lines.push(l))
    expect(c.check(true, 'one')).toBe(true)
    expect(c.check(false, 'two')).toBe(false)
    expect(c.done()).toBe(1)
    expect(lines).toEqual(['ok   one', 'FAIL two', '1 failed'])
    expect(createChecks(() => {}).done()).toBe(0)
  })
})

describe('the check runs on its own folder', () => {
  /** @param {string} userData */
  const fakeApp = (userData) => {
    const app = {
      closed: 0,
      evaluate: async (/** @type {Function} */ fn) =>
        fn({ app: { getPath: (/** @type {string} */ k) => (k === 'userData' ? userData : '') } }),
      close: async () => {
        app.closed++
      },
    }
    return app
  }

  it('closes the app and stops when the exe took another folder', async () => {
    const app = fakeApp(path.join(tmp, 'Roaming', 'my-game'))
    await expect(
      assertOwnUserData(/** @type {any} */ (app), path.join(tmp, 'check', 'user-data'), 'MYG'),
    ).rejects.toThrow(/envPrefix is not MYG/)
    expect(app.closed).toBe(1)
  })

  it('goes on when the exe took the folder the check gave it', async () => {
    const app = fakeApp(path.join(tmp, 'check', 'user-data'))
    await assertOwnUserData(/** @type {any} */ (app), path.join(tmp, 'check', 'user-data'), 'MYG')
    expect(app.closed).toBe(0)
  })
})

describe('umm-dev desktop', () => {
  /** @param {string} cwd @param {...string} args */
  const umm = (cwd, ...args) =>
    spawnSync(process.execPath, [BIN, 'desktop', ...args], { cwd, encoding: 'utf8' })

  it('needs check, and the exe from the config', () => {
    fs.writeFileSync(path.join(tmp, 'package.json'), '{ "name": "my-game" }\n')
    expect(umm(tmp).status).toBe(64)
    const none = umm(tmp, 'check')
    expect([none.status, none.stderr]).toEqual([64, expect.stringContaining('desktop.exe')])
    fs.writeFileSync(
      path.join(tmp, 'umm-dev.config.mjs'),
      "export default { desktop: { exe: 'dist-electron/win-unpacked/MyGame.exe' } }\n",
    )
    const missing = umm(tmp, 'check')
    expect([missing.status, missing.stderr]).toEqual([1, expect.stringContaining('is missing')])
  })
})
