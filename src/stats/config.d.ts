/**
 * `tapes` in `umm-dev.config.mjs`: where `umm-dev tapes` finds a game's session tapes and its own
 * copy of the piece's shape. The Cloudflare account id is never here: `pull` reads it from the
 * environment (docs/tapes.md).
 */
export interface TapesConfig {
  /** The R2 bucket the game's stats Worker writes to. `pull` needs it. Default `''`. */
  bucket?: string
  /**
   * An rclone remote that can read the bucket: its name, or `<name>:<bucket>`. `pull` uses it when
   * rclone has it, and the Cloudflare API otherwise. Default `''`: the API.
   */
  remote?: string
  /** The game's stats Worker, from the game root: what `sink` runs. Default `'worker/stats/index.ts'`. */
  worker?: string
  /**
   * The game's copy of `runtime/stats/tape-chunk.ts`, from the game root. Every subcommand but
   * `sink` and `pull` loads it. Default `'src/stats/tape-chunk.ts'`.
   */
  chunk?: string
  /**
   * Where pieces are kept on this machine, from the game root, as `<cache>/tapes/<day>/<sid>/`.
   * Gitignore it. The environment's `TAPES_CACHE` replaces it. Default `'dist-tapes'`.
   */
  cache?: string
  /** Where `get` writes a run's tape, from the game root. Default `'captures/tapes'`. */
  out?: string
  /** The steps the game's sim runs a second, to print steps as time. Default `60`. */
  hz?: number
  /**
   * The days this machine keeps its copies of a run, today included: the days the privacy page and
   * the bucket's rule name. `pull`, `list` and `get` delete older ones first. `0` keeps them all.
   * Default `30`.
   */
  keepDays?: number
}
