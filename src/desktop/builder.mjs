// @ts-check
/**
 * The electron-builder config for the desktop shell (`runtime/desktop/`): a Windows game folder
 * for a Steam depot, with no installer. On the Steam Deck, Steam runs that build through Proton.
 *
 *   // electron-builder.js, beside package.json (an .mjs is not looked for; a .cjs is)
 *   import { desktopBuilder } from '@ummgames/dev/desktop'
 *   export default desktopBuilder({ appId: 'com.example.my-game', productName: 'My Game', executableName: 'MyGame' })
 */

import fs from 'node:fs'
import path from 'node:path'

/** The shell's files, in the folder the game keeps them in. */
export const SHELL_FILES = Object.freeze(['main.cjs', 'shell.cjs', 'preload.cjs', 'saves.cjs'])

/** The shell's file for the `steam` option. */
export const STEAM_FILE = 'steam.cjs'

/** Where the game keeps Valve's Steamworks redistributables, from its root. */
export const STEAM_SDK_DIR = 'steamworks_sdk/redistributable_bin'

/**
 * @typedef {{
 *   appId: string,
 *   productName: string,
 *   executableName: string,
 *   copyright?: string,
 *   icon?: string,
 *   shellDir?: string,
 *   shellFiles?: readonly string[],
 *   files?: readonly string[],
 *   output?: string,
 *   languages?: readonly string[],
 *   steam?: boolean,
 *   root?: string,
 * }} DesktopBuilderOptions
 *
 * @typedef {{ from: string, to: string, filter: string[] }} FileSet
 */

/**
 * The folder of an installed package, followed through pnpm's links: the first
 * `node_modules/<name>` at or above `fromDir`, as Node looks. Global folders and `NODE_PATH` are
 * not searched, since electron-builder copies what the game's own install holds. Null when it
 * is not installed there.
 * @param {string} fromDir
 * @param {string} name
 */
function packageDir(fromDir, name) {
  for (let dir = path.resolve(fromDir); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', ...name.split('/'))
    if (
      path.basename(dir) !== 'node_modules' &&
      fs.existsSync(path.join(candidate, 'package.json'))
    )
      return fs.realpathSync(candidate)
    if (path.dirname(dir) === dir) return null
  }
}

/**
 * What `steam: true` adds to the package: `steamworks-ffi-node`, `koffi` and koffi's Windows x64
 * build, each from where the game's install put it and into a flat `node_modules/` beside the
 * shell, and the game's Windows x64 Steamworks dll when it has one. Throws when a package is not
 * installed. Warns, and packs no dll, when the game has none.
 * @param {string} root the game's root
 * @param {(line: string) => void} [warn]
 * @returns {(string | FileSet)[]}
 */
export function steamFiles(root, warn = console.warn) {
  const sfn = packageDir(root, 'steamworks-ffi-node')
  if (!sfn)
    throw new Error(
      'desktopBuilder: steam needs steamworks-ffi-node in the game: pnpm add -D -E steamworks-ffi-node@0.12.0',
    )
  const koffi = packageDir(sfn, 'koffi')
  if (!koffi) throw new Error(`desktopBuilder: steam: no koffi beside ${sfn}`)
  const native = packageDir(koffi, '@koromix/koffi-win32-x64')
  if (!native)
    throw new Error(
      "desktopBuilder: steam: koffi's Windows x64 build (@koromix/koffi-win32-x64) is not installed. Package on Windows x64, where pnpm installs it",
    )
  /** @type {(string | FileSet)[]} */
  const files = [
    {
      from: sfn,
      to: 'node_modules/steamworks-ffi-node',
      filter: [
        '**/*',
        '!**/*.map',
        '!**/*.d.ts',
        '!docs/**',
        '!prebuilds/darwin-*/**',
        '!prebuilds/linux-*/**',
      ],
    },
    { from: koffi, to: 'node_modules/koffi', filter: ['**/*', '!doc/**', '!**/*.d.ts'] },
    { from: native, to: 'node_modules/@koromix/koffi-win32-x64', filter: ['**/*'] },
  ]
  if (fs.existsSync(path.join(root, STEAM_SDK_DIR, 'win64', 'steam_api64.dll')))
    files.unshift(`${STEAM_SDK_DIR}/win64/**/*`)
  else
    warn(
      `desktopBuilder: no ${STEAM_SDK_DIR}/win64/steam_api64.dll in the game: the package will run with Steam off. Download the Steamworks SDK (docs/desktop.md)`,
    )
  return files
}

/**
 * An electron-builder config: `asar: false` (the shell serves `dist/` with `net.fetch`, which does
 * not read inside an asar archive), the shell's files and `dist/` only (the game is bundled, so
 * none of its node_modules ship), one Chromium language, and the Windows `dir` target. With
 * `steam: true`, also `steam.cjs`, the packages it loads and the game's Steamworks dll
 * (`steamFiles`).
 * @param {DesktopBuilderOptions} options
 */
export function desktopBuilder(options) {
  for (const k of /** @type {const} */ (['appId', 'productName', 'executableName']))
    if (!options[k]) throw new Error(`desktopBuilder: ${k} is required`)
  const dir = (options.shellDir ?? 'electron').replace(/\/+$/, '')
  const shell = [...(options.shellFiles ?? SHELL_FILES)]
  if (options.steam && !shell.includes(STEAM_FILE)) shell.push(STEAM_FILE)
  return {
    appId: options.appId,
    productName: options.productName,
    ...(options.copyright ? { copyright: options.copyright } : {}),
    asar: false,
    directories: { output: options.output ?? 'dist-electron' },
    files: [
      ...shell.map((f) => `${dir}/${f}`),
      'dist/**/*',
      'package.json',
      ...(options.files ?? []),
      '!node_modules/**/*',
      ...(options.steam ? steamFiles(options.root ?? process.cwd()) : []),
    ],
    electronLanguages: [...(options.languages ?? ['en-US'])],
    win: {
      target: ['dir'],
      executableName: options.executableName,
      icon: options.icon ?? `${dir}/icon.png`,
    },
  }
}
