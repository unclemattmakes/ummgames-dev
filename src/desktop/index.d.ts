/**
 * `@ummgames/dev/desktop`: the linked half of the desktop shell. The shell itself
 * (`runtime/desktop/`) is copied into the game, because it ships in the package. Here: the
 * electron-builder config, and the check that drives the packaged exe. Needs Playwright in the
 * game for the check. See docs/desktop.md.
 */
import type { ElectronApplication, Page } from 'playwright'

/** `['main.cjs', 'shell.cjs', 'preload.cjs', 'saves.cjs']`: what the package takes from the shell's folder. */
export declare const SHELL_FILES: readonly string[]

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
}

/** An electron-builder config for the shell: a Windows `dir` build, no asar, `dist/` and the shell only. */
export declare function desktopBuilder(options: DesktopBuilderOptions): {
  appId: string
  productName: string
  copyright?: string
  asar: false
  directories: { output: string }
  files: string[]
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
 * Launch the packaged exe on `userData`, with the shell's env set from `envPrefix`. Throws, with
 * the app closed, when the exe does not take that folder.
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
 * The shell's checks on a packaged exe: the bridge, F11 and Alt+Enter, the page hearing them,
 * IndexedDB and localStorage across a relaunch, saves as files with a backup, a save name that
 * cannot leave its folder, and the chosen window at the next launch. Throws when the exe is
 * missing. Returns the checks, for the game's own steps after.
 */
export declare function runShellChecks(options: DesktopCheckOptions): Promise<Checks>
