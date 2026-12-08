// @ts-check
/**
 * `umm-dev perf top <profile.cpuprofile> [n] [--json]`
 * `umm-dev perf places <places file> [--roots ...] [--rounds n] [--deck] ...`
 *
 * Sums a CPU profile's self time by function and prints the top ones; measures draw calls,
 * frame time and stills in each of a game's places. See docs/perf.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { parseRoots, runPlaces } from '../perf/places.mjs'
import { formatTop, selfTime } from '../perf/profile.mjs'

export const describe =
  'perf: a CPU profile summed by function; draw calls, frame time and stills by place'

const HELP = `usage: umm-dev perf top <profile.cpuprofile> [n] [--json]
       umm-dev perf places <places file> [--roots <name=dir,...>] [--rounds <n>] [--size <WxH>]
                           [--deck] [--igpu] [--cpu <n>] [--only <place,...>] [--out <dir>] [--port <n>]

  top       sum a .cpuprofile's self time by function and print the top n (default 20):
            share of the profile, milliseconds, function, file and line. Chrome's own
            entries, (program), (idle) and (garbage collector), have no file
    --json  every row as JSON: { totalMs, rows: [{ key, functionName, url, line, ms, share }] }

  A profile comes from Chrome's Profiler.stop (cpuProfile() in @ummgames/dev/testing writes
  one) or from DevTools' Performance panel, saved as .cpuprofile.

  places    draw calls, frame time and a still in each place the places file names, through
            the real game in Chrome, each root served by its own Vite dev server. Writes
            <out>/<root>-r0-<place>.png, diffs against the first root, table.md, results.json
    --roots   checkouts to hold against each other, name=dir, the first the base (default here=.)
    --rounds  rounds; from 2 the roots alternate, so a drift in the machine falls on both (default 1)
    --size    the viewport, WxH (default 1920x1080; 1280x800 with --deck)
    --deck    a Deck-class machine: 1280x800, the low-power GPU asked for, the CPU throttled 2x
    --igpu    ask Chrome for the low-power GPU (honoured on macOS; on Windows, Windows picks
              Chrome's GPU); the run prints the renderer and warns when it did not change
    --cpu     Chrome's CPU throttle while frames are timed (default 1; 2 with --deck)
    --only    only these places
    --out     where the files go (default captures/perf)
    --port    the first port tried for each root's server (default 5173)

  Run places inside the GPU lease: umm-dev gpu run --name <task> -- umm-dev perf places <file>

exit: 0 done; 1 a file is missing or unreadable, a trip failed, or the page logged errors; 64 usage`

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ values: Record<string, string | boolean | undefined>, positionals: string[] }} */
  let args
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        roots: { type: 'string' },
        rounds: { type: 'string' },
        size: { type: 'string' },
        deck: { type: 'boolean' },
        igpu: { type: 'boolean' },
        cpu: { type: 'string' },
        only: { type: 'string' },
        out: { type: 'string' },
        port: { type: 'string' },
      },
    })
  } catch (e) {
    console.error(`umm-dev perf: ${/** @type {Error} */ (e).message}\n\n${HELP}`)
    return 64
  }
  if (args.values.help) {
    console.log(HELP)
    return 0
  }
  const [sub, file, count, ...extra] = args.positionals
  if (sub === 'places' && file && count === undefined) return places(file, args.values, ctx)
  if (sub !== 'top' || !file || extra.length > 0) {
    console.error(HELP)
    return 64
  }
  const n = count === undefined ? 20 : Number(count)
  if (!Number.isInteger(n) || n < 1) {
    console.error(`umm-dev perf top: n must be a whole number from 1, not ${count}`)
    return 64
  }
  const at = path.resolve(ctx.cwd, file)
  /** @type {{ rows: import('../perf/profile.mjs').SelfTimeRow[], totalMs: number }} */
  let summed
  try {
    summed = selfTime(JSON.parse(fs.readFileSync(at, 'utf8')))
  } catch (e) {
    console.error(`umm-dev perf top: ${file}: ${/** @type {Error} */ (e).message}`)
    return 1
  }
  if (args.values.json) console.log(JSON.stringify(summed, null, 2))
  else console.log(formatTop(summed, n))
  return 0
}

/** @param {string | boolean | undefined} v */
const str = (v) => (typeof v === 'string' ? v : undefined)

/**
 * `umm-dev perf places <file>`.
 * @param {string} file
 * @param {Record<string, string | boolean | undefined>} o
 * @param {{ cwd: string }} ctx
 */
async function places(file, o, ctx) {
  /** @param {string} m */
  const usage = (m) => {
    console.error(`umm-dev perf places: ${m}`)
    return 64
  }
  /** @type {{ width: number, height: number } | undefined} */
  let size
  const sizeArg = str(o.size)
  if (sizeArg !== undefined) {
    const m = /^(\d+)x(\d+)$/.exec(sizeArg)
    if (!m) return usage(`--size is WxH, not ${sizeArg}`)
    size = { width: Number(m[1]), height: Number(m[2]) }
  }
  /** @param {string} name @param {string | undefined} v @param {(n: number) => boolean} ok */
  const num = (name, v, ok) => {
    if (v === undefined) return undefined
    const n = Number(v)
    if (!ok(n)) throw new Error(`--${name} cannot be ${v}`)
    return n
  }
  /** @type {import('../perf/index.js').PlacesOptions} */
  let options
  try {
    const rounds = num('rounds', str(o.rounds), (n) => Number.isInteger(n) && n >= 1)
    const cpu = num('cpu', str(o.cpu), (n) => n >= 1)
    const port = num('port', str(o.port), (n) => Number.isInteger(n) && n > 0 && n < 65536)
    options = {
      roots: parseRoots(str(o.roots) ?? 'here=.', ctx.cwd),
      out: path.resolve(ctx.cwd, str(o.out) ?? 'captures/perf'),
      cwd: ctx.cwd,
      ...(rounds !== undefined ? { rounds } : {}),
      ...(cpu !== undefined ? { cpu } : {}),
      ...(port !== undefined ? { port } : {}),
      ...(size ?? {}),
      ...(o.deck ? { deck: true } : {}),
      ...(o.igpu ? { igpu: true } : {}),
      ...(str(o.only) ? { only: (str(o.only) ?? '').split(',').filter(Boolean) } : {}),
    }
  } catch (e) {
    return usage(/** @type {Error} */ (e).message)
  }
  const at = path.resolve(ctx.cwd, file)
  for (const r of options.roots)
    if (!fs.existsSync(r.dir)) {
      console.error(`umm-dev perf places: root ${r.name}: ${r.dir} is not there`)
      return 1
    }
  /** @type {import('../perf/index.js').PlacesSpec} */
  let spec
  try {
    spec = (await import(pathToFileURL(at).href)).default
    if (!spec || typeof spec.frame !== 'function' || typeof spec.ready !== 'function')
      throw new Error('its default export needs ready() and frame(dt)')
    if (!Array.isArray(spec.trips) || spec.trips.length === 0)
      throw new Error('its default export needs trips')
  } catch (e) {
    console.error(`umm-dev perf places: ${file}: ${/** @type {Error} */ (e).message}`)
    return 1
  }
  try {
    const report = await runPlaces(spec, options)
    console.log(`\n${report.table}`)
    if (report.errors.length) {
      console.log(`page errors:\n${report.errors.join('\n')}`)
      return 1
    }
    return 0
  } catch (e) {
    console.error(`umm-dev perf places: ${/** @type {Error} */ (e).stack ?? e}`)
    return 1
  }
}
