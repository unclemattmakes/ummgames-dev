/**
 * The `decisions` section of a game's `umm-dev.config.mjs`. docs/decisions.md has the same keys
 * as a table. Every key is optional.
 */

/** One decision log and the prefix of its IDs. */
export interface DecisionLog {
  /** The log, relative to the game root, forward slashes: `'docs/DECISIONS.md'`. Required. */
  file: string
  /** The IDs' prefix: `'D'` gives `D-2026-12-09-camera-hurry`. Default `'D'`. */
  prefix?: string
}

/** `umm-dev decisions`. */
export interface DecisionsConfig {
  /**
   * The logs to check, or `null` to use the first of `docs/DECISIONS.md`, `DECISIONS.md` and
   * `docs/plan/DECISIONS.md` that exists, with prefix `D`. Default `null`.
   */
  logs?: DecisionLog[] | null
  /** Globs (`*`, `?`, `**`, from the game root) never scanned for citations. Default `[]`. */
  exclude?: string[]
}
