/**
 * `@ummgames/dev/desktop`: the linked half of the desktop shell. The shell itself
 * (`runtime/desktop/`) is copied into the game, because it ships in the package. Here: the
 * electron-builder config, the check that drives the packaged exe, and the way to a paired Steam
 * Machine. Needs Playwright in the game for the check. See docs/desktop.md.
 */
import type { ElectronApplication, Page } from 'playwright'

/** `['main.cjs', 'shell.cjs', 'preload.cjs', 'saves.cjs']`: what the package takes from the shell's folder. */
export declare const SHELL_FILES: readonly string[]

/** `'steam.cjs'`: the shell's file for the `steam` option, added to the package by `steam: true`. */
export declare const STEAM_FILE: string

/** `'steamworks_sdk/redistributable_bin'`: where the game keeps Valve's Steamworks redistributables. */
export declare const STEAM_SDK_DIR: string

/** An electron-builder file set: a folder outside the game's own files, copied to `to` in the app. */
export interface FileSet {
  from: string
  to: string
  filter: string[]
}

/**
 * What `steam: true` packs: `steamworks-ffi-node`, `koffi` and `@koromix/koffi-win32-x64`, each
 * found through the game's install (pnpm's links followed) and copied into a flat `node_modules/`
 * beside the shell, and `steamworks_sdk/redistributable_bin/win64/**` when the game has
 * `steam_api64.dll` there. Throws when a package is not installed; calls `warn` (default
 * `console.warn`), and packs no dll, when the game has none.
 */
export declare function steamFiles(
  root: string,
  warn?: (line: string) => void,
): (string | FileSet)[]

export interface DesktopBuilderOptions {
  /** The app id, reverse-DNS: `'com.example.my-game'`. */
  appId: string
  /** The name Windows shows. */
  productName: string
  /** The exe's name, without `.exe`. */
  executableName: string
  /** The copyright line. Default: none. */
  copyright?: string
  /** A 256 px or larger PNG. Default `<shellDir>/icon.png`. */
  icon?: string
  /** Where the game keeps the shell. Default `'electron'`. */
  shellDir?: string
  /** The shell's files in that folder. Default `SHELL_FILES`. */
  shellFiles?: readonly string[]
  /** More globs to package, before `!node_modules/**\/*`. */
  files?: readonly string[]
  /** Where the package goes. Default `'dist-electron'`. */
  output?: string
  /** Chromium languages kept. Default `['en-US']`: each other one is about 1 MB. */
  languages?: readonly string[]
  /**
   * Pack Steam: `steam.cjs` in the shell's files, and what `steamFiles` finds. Needs
   * `steamworks-ffi-node` in the game's devDependencies, and packaging on Windows x64. Default
   * false.
   */
  steam?: boolean
  /** The game's root, where `steam` looks for packages and the SDK. Default `process.cwd()`. */
  root?: string
}

/** An electron-builder config for the shell: a Windows `dir` build, no asar, `dist/` and the shell only. */
export declare function desktopBuilder(options: DesktopBuilderOptions): {
  appId: string
  productName: string
  copyright?: string
  asar: false
  directories: { output: string }
  files: (string | FileSet)[]
  electronLanguages: string[]
  win: { target: string[]; executableName: string; icon: string }
}

/** A list of checks, each printed as it goes. */
export interface Checks {
  /** What failed, in order. */
  failures: string[]
  /** Print `ok  <what>` or `FAIL <what>`; returns `ok`. */
  check(ok: boolean, what: string): boolean
  /** Print the total; 1 when anything failed, else 0. */
  done(): 0 | 1
}

/** Checks printed to `log` (default `console.log`). */
export declare function createChecks(log?: (line: string) => void): Checks

/**
 * Close the app and throw unless it runs on `userData`: a wrong `envPrefix` would leave the shell
 * on the player's real folder. `launchDesktop` calls it straight after the launch.
 */
export declare function assertOwnUserData(
  app: Pick<ElectronApplication, 'evaluate' | 'close'>,
  userData: string,
  envPrefix: string,
): Promise<void>

/**
 * Launch the packaged exe on `userData`, with the shell's env set from `envPrefix`, and Steam off
 * (`<P>_STEAM_APPID=0`; `env` may set another). Throws, with the app closed, when the exe does
 * not take that folder.
 */
export declare function launchDesktop(options: {
  exe: string
  envPrefix: string
  userData: string
  /** `<P>_QUERY`: the page's URL flags. */
  query?: string
  /** `<P>_WINDOWED`. Default true. */
  windowed?: boolean
  /** False sets `<P>_SOFTWARE=1`: WebGL on the CPU. Default false. */
  gpu?: boolean
  /** More environment. */
  env?: Record<string, string>
}): Promise<{ app: ElectronApplication; page: Page; errors: string[] }>

/** Press a key through Electron's input, so the shell's F11 and Alt+Enter see it. */
export declare function pressKey(
  app: ElectronApplication,
  keyCode: string,
  modifiers?: ('alt' | 'shift' | 'control' | 'meta')[],
): Promise<void>

/** True when the game's window is fullscreen. */
export declare function isFullscreen(app: ElectronApplication): Promise<boolean>

/** `desktop` in `umm-dev.config.mjs`, and the options of `runShellChecks`. */
export interface DesktopConfig {
  /** The packaged exe, from the game root. */
  exe?: string
  /** The shell's `envPrefix`. Default `'GAME'`. */
  envPrefix?: string
  /** The shell's `bridge`. Default `'gameDesktop'`. */
  bridge?: string
  /** The page's URL flags for every launch: `'mute=1'`. Default `''`. */
  query?: string
  /** A page function, true once the game has started. Default: the page's load. */
  ready?: () => unknown
  /** Stills and the check's own user-data folder. Default `'captures/desktop-check'`. */
  out?: string
  /**
   * `umm-dev steam-machine`: the title's name on the machine, and its folder there. Letters,
   * digits, `_` and `-`. Default: the exe's name without `.exe`.
   */
  devkitTitle?: string
}

export interface DesktopCheckOptions extends DesktopConfig {
  exe: string
  /** Render on the GPU. Default false: on the CPU, which proves the package but not the frame rate. */
  gpu?: boolean
  /** Add to these checks rather than a new list. */
  checks?: Checks
  /** Where lines go. Default `console.log`. */
  log?: (line: string) => void
}

/**
 * The shell's checks on a packaged exe: the bridge, its `steam` member off and harmless, F11 and
 * Alt+Enter, the page hearing them, IndexedDB and localStorage across a relaunch, saves as files
 * with a backup, a save name that cannot leave its folder, and the chosen window at the next
 * launch. Throws when the exe is
 * missing. Returns the checks, for the game's own steps after.
 */
export declare function runShellChecks(options: DesktopCheckOptions): Promise<Checks>

/** A Steam Machine or Deck paired with this PC in Valve's SteamOS Devkit Client. */
export interface SteamMachine {
  /** Where it is: the `at` given, or the one remembered for this PC. */
  address: string
  /** Run one command there and return what it printed, trimmed. Throws when it fails. */
  run(command: string): string
  /**
   * Copy files from there into a folder here, keeping their times. `from` starts at the
   * machine's home folder, and may hold `*`. Throws when nothing came.
   */
  fetch(from: string, into: string): void
  /**
   * Make the folder `to` there match the folder `from` here, with the client's rsync: files that
   * are only there are deleted. `more` adds rsync flags. Returns rsync's result, failed or not.
   */
  sync(
    from: string,
    to: string,
    more?: string[],
  ): { status: number | null; stdout: string; stderr: string; error?: Error }
}

/**
 * The paired machine, over the client's own key. Give `at` once, or when its address changes: it
 * is remembered for every game on this PC, in `~/.umm-dev/steam-machine.txt`, once the machine has
 * answered. Throws when this PC has no key, or no address is known. The other options are for
 * tests. Windows only.
 */
export declare function steamMachine(options?: {
  at?: string
  home?: string
  env?: NodeJS.ProcessEnv
  exec?: (
    file: string,
    args: string[],
  ) => { status: number | null; stdout: string; stderr: string; error?: Error }
}): SteamMachine
