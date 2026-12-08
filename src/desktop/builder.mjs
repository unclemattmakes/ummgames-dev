// @ts-check
/**
 * The electron-builder config for the desktop shell (`runtime/desktop/`): a Windows game folder
 * for a Steam depot, with no installer. On the Steam Deck, Steam runs that build through Proton.
 *
 *   // electron-builder.js, beside package.json (an .mjs is not looked for; a .cjs is)
 *   import { desktopBuilder } from '@ummgames/dev/desktop'
 *   export default desktopBuilder({ appId: 'com.example.my-game', productName: 'My Game', executableName: 'MyGame' })
 */

/** The shell's files, in the folder the game keeps them in. */
export const SHELL_FILES = Object.freeze(['main.cjs', 'shell.cjs', 'preload.cjs', 'saves.cjs'])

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
 * }} DesktopBuilderOptions
 */

/**
 * An electron-builder config: `asar: false` (the shell serves `dist/` with `net.fetch`, which does
 * not read inside an asar archive), the shell's files and `dist/` only (the game is bundled, so
 * none of its node_modules ship), one Chromium language, and the Windows `dir` target.
 * @param {DesktopBuilderOptions} options
 */
export function desktopBuilder(options) {
  for (const k of /** @type {const} */ (['appId', 'productName', 'executableName']))
    if (!options[k]) throw new Error(`desktopBuilder: ${k} is required`)
  const dir = (options.shellDir ?? 'electron').replace(/\/+$/, '')
  return {
    appId: options.appId,
    productName: options.productName,
    ...(options.copyright ? { copyright: options.copyright } : {}),
    asar: false,
    directories: { output: options.output ?? 'dist-electron' },
    files: [
      ...(options.shellFiles ?? SHELL_FILES).map((f) => `${dir}/${f}`),
      'dist/**/*',
      'package.json',
      ...(options.files ?? []),
      '!node_modules/**/*',
    ],
    electronLanguages: [...(options.languages ?? ['en-US'])],
    win: {
      target: ['dir'],
      executableName: options.executableName,
      icon: options.icon ?? `${dir}/icon.png`,
    },
  }
}
