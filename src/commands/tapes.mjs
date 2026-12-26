// @ts-check
/**
 * `umm-dev tapes sink [--port 5630]`
 * `umm-dev tapes pull [--days 7]`
 * `umm-dev tapes [list] [--days 7] [--site <name>] [--left] [--min <seconds>]`
 * `umm-dev tapes get <id>...`
 *
 * Session tapes: runs a game's page sent in pieces while they were played. Settings are the
 * game's `tapes` section of umm-dev.config.mjs; see docs/tapes.md.
 */
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadConfig } from '../config.mjs'
import { daysOf, hasRemote, pullDays, pullDaysApi, wranglerToken } from '../stats/index.mjs'
import {
  findRun,
  formatRows,
  LIST_HEAD,
  listRuns,
  loadChunk,
  pruneTapes,
  runsOnDisk,
  startSink,
  TAPES_DEFAULTS,
  tapesPaths,
  writeTape,
} from '../stats/tapes.mjs'

export const describe = 'session tapes: a local sink, pull kept pieces, list runs, join one'

const HELP = `usage: umm-dev tapes sink [--port 5630]
       umm-dev tapes pull [--days 7]
       umm-dev tapes [list] [--days 7] [--site <name>] [--left] [--min <seconds>]
       umm-dev tapes get <id>...

  sink           a local stand-in for the game's stats Worker. Loads tapes.worker under node with
                 the game's own vite, answers every request with its fetch handler, and keeps
                 each object whose key starts with tapes/ in the cache. Prints a line per piece
                 kept, and the reason for one refused. Runs until stopped.
    --port <n>        the port to listen on (default 5630)
  pull           copy the bucket's tapes/<day>/ objects into the cache: with rclone when
                 tapes.remote is set and rclone has it, else through the Cloudflare API with
                 the game's wrangler login and CLOUDFLARE_ACCOUNT_ID. Needs tapes.bucket.
    --days <n>        the last n UTC days, today included (default 7)
  list           the runs in the cache, oldest first: id, first piece's time, site, build, time
                 played, how it ended, pieces, and the last mark. The default subcommand.
    --days <n>        the last n UTC days, today included (default 7)
    --site <name>     only runs the Worker kept under this site, or playtest-page: runs whose
                      id a playtest page made, whatever site they were played on
    --left            only runs that did not end: the last piece's why is not "end"
    --min <seconds>   only runs played at least this long (default 0)
  get <id>...    join each run's pieces and write <tapes.out>/<id>.json. Prints each path.

  An id is the first eight characters of the session id, a dash and the run's number, as list
  prints it. When two sessions share those eight, give the whole session id instead.

  pull, list and get first delete the copies on this machine of runs older than tapes.keepDays
  (30), as the bucket's own rule deletes the originals: the pieces, and in tapes.out every file
  named after such a run. They say so when there were any.

  settings come from the game's umm-dev.config.mjs:
    tapes: { bucket, remote, worker, chunk, cache, out, hz, keepDays }
  TAPES_CACHE in the environment replaces tapes.cache.

  list and get load tapes.chunk, the game's copy of tape-chunk.ts, as TypeScript: Node 22.18 or
  later. Docs: docs/tapes.md.

exit: 0 done; 1 it failed (no such run, pieces that do not join, the bucket could not be read);
      2 usage, or a setting the subcommand needs is missing`

/**
 * @param {string | undefined} text
 * @param {number} fallback
 * @param {string} name
 */
function whole(text, fallback, name) {
  if (text === undefined) return fallback
  const n = Number(text)
  if (text.trim() === '' || !Number.isFinite(n) || n < 0)
    throw new Error(`--${name} takes a number`)
  return n
}

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ values: { port?: string, days?: string, site?: string, left?: boolean, min?: string, help?: boolean }, positionals: string[] }} */
  let args
  /** @type {number} */
  let port
  /** @type {number} */
  let dayCount
  /** @type {number} */
  let min
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        port: { type: 'string' },
        days: { type: 'string' },
        site: { type: 'string' },
        left: { type: 'boolean' },
        min: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
    port = whole(args.values.port, 5630, 'port')
    dayCount = whole(args.values.days, 7, 'days')
    min = whole(args.values.min, 0, 'min')
    if (!Number.isInteger(dayCount) || dayCount < 1)
      throw new Error('--days takes a whole number of days')
    if (!Number.isInteger(port) || port > 65535) throw new Error('--port takes a port number')
  } catch (e) {
    console.error(`umm-dev tapes: ${/** @type {Error} */ (e).message}\n\n${HELP}`)
    return 2
  }
  if (args.values.help) {
    console.log(HELP)
    return 0
  }
  const [sub = 'list', ...ids] = args.positionals
  if (!['sink', 'pull', 'list', 'get'].includes(sub) || (sub !== 'get' && ids.length)) {
    console.error(HELP)
    return 2
  }
  const cfg = await loadConfig('tapes', TAPES_DEFAULTS, ctx.cwd)
  const paths = tapesPaths(cfg)
  const rel = (/** @type {string} */ p) => path.relative(cfg.root, p) || '.'
  const hz = Number(cfg.hz)
  if (!(hz > 0)) {
    console.error('umm-dev tapes: tapes.hz must be a number above 0')
    return 2
  }
  const keepDays = Number(cfg.keepDays)
  if (!Number.isInteger(keepDays) || keepDays < 0) {
    console.error('umm-dev tapes: tapes.keepDays must be a whole number of days, or 0 for all')
    return 2
  }
  // Days past the keeping are not pulled back.
  const days = daysOf({ days: keepDays ? Math.min(dayCount, keepDays) : dayCount })
  const fail = (/** @type {unknown} */ e) => {
    console.error(`umm-dev tapes ${sub}: ${e instanceof Error ? e.message : e}`)
    return 1
  }

  if (sub === 'sink') {
    try {
      const sink = await startSink({
        root: cfg.root,
        worker: paths.worker,
        cache: paths.cache,
        port,
        hz,
      })
      console.log(`The tape sink is on ${sink.url}, keeping pieces in ${rel(paths.cache)}.`)
      console.log("Point the game's dev server at that address, play, then run umm-dev tapes list.")
    } catch (e) {
      return fail(e)
    }
    // The server keeps the process alive until it is stopped.
    return new Promise(() => {})
  }

  try {
    const gone = pruneTapes({ cache: paths.cache, out: paths.out, keepDays })
    // Not on stdout: a game's tool reads the paths and the list there.
    if (gone.days.length || gone.runs.length)
      console.error(
        `Deleted this machine's tapes older than ${keepDays} days: ${gone.days.length} days of pieces in ${rel(paths.cache)}, ${gone.runs.length} runs in ${rel(paths.out)}.`,
      )
  } catch (e) {
    return fail(e)
  }

  if (sub === 'pull') {
    const bucket = String(cfg.bucket)
    if (!bucket) {
      console.error('umm-dev tapes pull: set tapes.bucket in umm-dev.config.mjs')
      return 2
    }
    const remote = String(cfg.remote)
    try {
      if (remote && hasRemote(remote)) {
        const from = remote.includes(':') ? remote : `${remote}:${bucket}`
        const had = pullDays({
          remote: `${from}/tapes`,
          cache: path.join(paths.cache, 'tapes'),
          days,
        })
        console.log(`Pulled ${had.length} of ${days.length} days with rclone.`)
        return 0
      }
      const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? process.env.CF_ACCOUNT_ID
      if (!account) {
        console.error(
          `umm-dev tapes pull: ${remote ? `rclone has no remote ${remote.split(':')[0]}` : 'no tapes.remote'} and no CLOUDFLARE_ACCOUNT_ID: cannot read the bucket`,
        )
        return 2
      }
      const had = await pullDaysApi({
        account,
        token: wranglerToken(cfg.root),
        bucket,
        cache: paths.cache,
        days: days.map((d) => `tapes/${d}`),
      })
      console.log(`Pulled ${had.length} of ${days.length} days through the Cloudflare API.`)
      return 0
    } catch (e) {
      return fail(e)
    }
  }

  /** @type {Awaited<ReturnType<typeof loadChunk>>} */
  let chunk
  try {
    chunk = await loadChunk(paths.chunk)
  } catch (e) {
    return fail(e)
  }

  if (sub === 'get') {
    if (!ids.length) {
      console.error('umm-dev tapes get <id>: which run? umm-dev tapes list prints them.')
      return 2
    }
    const runs = runsOnDisk(paths.cache, null, chunk)
    let code = 0
    for (const id of ids) {
      const found = findRun(runs, id)
      if (typeof found === 'string') {
        code = fail(found)
        continue
      }
      try {
        console.log(rel(writeTape(paths.out, found, chunk)))
      } catch (e) {
        code = fail(e)
      }
    }
    return code
  }

  const { rows, total, left } = listRuns(runsOnDisk(paths.cache, days, chunk), chunk, {
    hz,
    site: args.values.site ?? '',
    onlyLeft: args.values.left === true,
    min,
  })
  console.log(formatRows(LIST_HEAD, rows))
  console.log(`\n${total} runs in ${days[0]}..${days.at(-1)}, ${left} of them left before the end.`)
  return 0
}
