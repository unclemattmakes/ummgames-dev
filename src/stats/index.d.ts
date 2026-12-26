/**
 * `@ummgames/dev/stats`: the shared half of a game's play stats report. Days and ranges, pulling
 * a stats bucket's days with rclone or the Cloudflare API, reading them back, and grouping kept
 * batches into sessions.
 * The game's own sums stay in the game. See docs/stats.md.
 */

/** What `parseReportArgs` reads from a report's command line. */
export interface ReportArgs {
  /** `YYYY-MM-DD` or `from..to`; null for today. */
  range: string | null
  /** `--days N`: the last N days, today included. */
  days: number | null
  /** Each `--site S`. */
  sites: string[]
  /** `--all`: every site. */
  all: boolean
  /** False with `--no-pull`: read what is already pulled. */
  pull: boolean
  /** `--json`. */
  json: boolean
  /** Any other `--flag`, for the game to read. */
  rest: string[]
}

/**
 * `[day | from..to] [--days N] [--site S]... [--all] [--no-pull] [--json]`. A bare word is the
 * range; an unknown `--flag` goes to `rest` without its value.
 */
export declare function parseReportArgs(argv: readonly string[]): ReportArgs

/**
 * The UTC days a report covers, oldest first. `days`: the last N, today included. `range`: one
 * day or `from..to`, both included. Neither: today. Throws on a malformed day or count.
 */
export declare function daysOf(options?: {
  range?: string | null
  days?: number | null
  /** Default: now. */
  today?: Date
}): string[]

/**
 * Copy each of `days` that the bucket has from the rclone `remote` (`<remote name>:<bucket>`)
 * into `<cache>/<day>/`, and return the days it had. Lists the bucket's top folders first, since
 * rclone fails on a missing prefix. `run` replaces the rclone call, for tests.
 */
export declare function pullDays(options: {
  remote: string
  cache: string
  days: readonly string[]
  run?: (cmd: string, args: string[]) => string
}): string[]

/** Every `<cache>/<day>/<sid>/*.json` of `days`, parsed, in name order. Days not pulled are skipped. */
export declare function readDays(cache: string, days: readonly string[]): unknown[]

/** How a playtest session's id ends (runtime/stats/batch.ts). */
export declare const PLAYTEST_MARK: string
/** The site a playtest's session is read back under. */
export declare const PLAYTEST_SITE: string
/** Whether a session id was made for a playtest: 32 hex characters that end in the mark. */
export declare function isPlaytestSid(sid: unknown): sid is string

/** The fields `sessionsOf` reads from a kept batch (runtime/stats/batch.ts `StoredBatch`). */
export interface KeptBatch {
  sid: string
  seq: number
  build: string
  site: string
  browser: string
  events: { t: number; dev: string }[]
}

/** One page load: its batches' events in time order. */
export interface Session<B extends KeptBatch> {
  sid: string
  site: string
  build: string
  browser: string
  /** The device on its last event. */
  device: string
  /** Its first batch, for the game's own batch fields. */
  first: B
  events: B['events']
}

/**
 * Kept objects to sessions. `parse` checks each (runtime/stats/batch.ts `parseStored` with the
 * game's spec) and a null counts as `rejected`. `sites` keeps only those sites; null keeps all.
 */
export declare function sessionsOf<B extends KeptBatch>(
  raw: readonly unknown[],
  options: {
    parse: (raw: unknown) => B | null
    sites: ReadonlySet<string> | readonly string[] | null
  },
): { sessions: Session<B>[]; rejected: number }

/** The median, or null for none. */
export declare function median(xs: readonly number[]): number | null

/** How many times each key comes up. */
export declare function tally(keys: Iterable<string>): Record<string, number>

/**
 * A plain-text table: the first column padded right, the rest left, two spaces between. A null
 * cell prints `-`.
 */
export declare function table(
  head: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
): string

/**
 * Page loads that sent a `boot` (runtime/stats/client.ts, `startStats` with `arrival`), in one
 * group: how many there were, how many started hidden, had no renderer, ever drew three seconds
 * of frames, and their frame rates; how many started and the median seconds to it; and of those
 * that never did, how long they looked.
 */
export interface ArrivalRow {
  group: string
  loads: number
  hidden: number
  noGl: number
  drew: number
  /** Of those that drew: under 20, 20 to 39, 40 and over frames a second. */
  slow: number
  mid: number
  fast: number
  started: number
  startedSecs: number | null
  /** Never started: how many, and the median seconds from boot to the page hiding (of those that said). */
  looked: number
  lookedSecs: number | null
}

/**
 * The arrivals rows of a report: `all loads`, `desktop`, `phone or tablet`, then `build <id>` for
 * each build, most loads first. Only sessions with a `boot` event count; none gives `[]`.
 * `startedAt` is the game's rule for a session that played: the `t` of its first move or run
 * start, or null for a visitor who never started.
 */
export declare function arrivalRows<B extends KeptBatch>(
  sessions: readonly Session<B>[],
  options: { startedAt: (session: Session<B>) => number | null },
): ArrivalRow[]

/** The rows as a heading line and a table; `''` for no rows. */
export declare function formatArrivals(rows: readonly ArrivalRow[]): string

/**
 * Whether rclone is on this machine and has the remote configured. `remote` is a remote's name
 * or `<remote name>:<bucket>`; only the name is looked up, in `rclone listremotes`. False when
 * rclone is missing. `run` replaces the rclone call, for tests.
 */
export declare function hasRemote(
  remote: string,
  run?: (cmd: string, args: string[]) => string,
): boolean

/**
 * wrangler's login token, for `pullDaysApi`. Runs the wrangler in `<cwd>/node_modules`, so pass
 * the game's root. Throws when the game has no wrangler or wrangler is not logged in.
 */
export declare function wranglerToken(cwd: string): string

/**
 * `pullDays` without rclone: reads an R2 bucket through the Cloudflare API and writes nothing to
 * it. Each of `days` is a key prefix (`2026-11-19`, or `tapes/2026-11-19`); every object under
 * `<day>/` is written to `<cache>/<its key>`, unless that file is already there. Returns the days
 * the bucket had. Throws when a listing or a fetch fails. `fetch` replaces the network, for tests.
 */
export declare function pullDaysApi(options: {
  /** The Cloudflare account id. Read it from the environment, never from a tracked file. */
  account: string
  /** An API token that can read the bucket, such as `wranglerToken(root)`. */
  token: string
  bucket: string
  cache: string
  days: readonly string[]
  fetch?: typeof fetch
}): Promise<string[]>
