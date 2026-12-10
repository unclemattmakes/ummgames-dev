// @ts-check
/**
 * `@ummgames/dev/desktop`: the linked half of the desktop shell. The shell itself
 * (`runtime/desktop/`) is copied into the game, because it ships in the package. Here: the
 * electron-builder config, and the check that drives the packaged exe. See docs/desktop.md.
 */
export {
  desktopBuilder,
  SHELL_FILES,
  STEAM_FILE,
  STEAM_SDK_DIR,
  steamFiles,
} from './builder.mjs'
export {
  assertOwnUserData,
  createChecks,
  isFullscreen,
  launchDesktop,
  pressKey,
  runShellChecks,
} from './check.mjs'
