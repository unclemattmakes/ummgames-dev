/**
 * `steam` in `umm-dev.config.mjs`: where `umm-dev steam upload` finds the packaged build and
 * works. The app id, depot id and build account are never here: they come from the environment
 * (docs/steam.md).
 */
export interface SteamConfig {
  /** The packaged Windows build, from the game root. Default `'dist-electron/win-unpacked'`. */
  bundle?: string
  /**
   * The work folder, from the game root: `content/`, `scripts/` and `output/` go here, and
   * steamcmd may sit in `steamcmd/`. Gitignore it. Default `'steam'`.
   */
  dir?: string
  /** Files left out of the depot, as SteamPipe patterns. Default `['*.log', '*.tmp', '*.pdb']`. */
  exclude?: readonly string[]
}
