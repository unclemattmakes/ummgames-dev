// @ts-check
/**
 * The code behind `umm-dev tapes`: session tapes kept by a game's stats Worker, read back. A local
 * stand-in for the Worker, the runs in a cache folder, a list of them and one run joined into a
 * tape file. The shape of a piece is the game's own copy of runtime/stats/tape-chunk.ts, loaded by
 * path, so this file never disagrees with what the game's page and Worker use. See docs/tapes.md.
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { moduleVite } from '../vite/game.mjs'
import { isPlaytestSid, PLAYTEST_SITE } from './index.mjs'

/**
 * A piece and a joined run, as much as this file reads of them (runtime/stats/tape-chunk.ts).
 * @typedef {Record<string, number | string>} Mark
 * @typedef {{ sid: string, build: string, sim: string, run: number, seq: number, steps: number,
 *   width: number, why: string, mark: Mark, head?: unknown }} Piece
 * @typedef {{ sid: string, build: string, sim: string, run: number, head: unknown, width: number,
 *   ticks: Uint8Array, cmds: number[][], marks: Mark[], why: string, short: boolean }} Tape
 * @typedef {{ parseChunk: (o: unknown, head: (raw: unknown) => unknown) => Piece | string,
 *   joinChunks: (pieces: readonly Piece[]) => Tape | string }} ChunkModule
 * @typedef {{ id: string, sid: string, run: number, site: string, at: string, pieces: Piece[] }} Run
 */

/** The `tapes` section's defaults. */
export const TAPES_DEFAULTS = {
  bucket: '',
  remote: '',
  worker: 'worker/stats/index.ts',
  chunk: 'src/stats/tape-chunk.ts',
  cache: 'dist-tapes',
  out: 'captures/tapes',
  hz: 60,
  keepDays: 30,
}

/**
 * The section's paths from the game root. `TAPES_CACHE` in `env` replaces `cache`.
 * @param {{ root: string, worker: string, chunk: string, cache: string, out: string }} cfg
 * @param {Record<string, string | undefined>} [env]
 */
export function tapesPaths(cfg, env = process.env) {
  return {
    cache: path.resolve(cfg.root, env.TAPES_CACHE || cfg.cache),
    out: path.resolve(cfg.root, cfg.out),
    chunk: path.resolve(cfg.root, cfg.chunk),
    worker: path.resolve(cfg.root, cfg.worker),
  }
}

/**
 * The game's copy of tape-chunk.ts, loaded as it is. Node strips its types, which it does from
 * 22.18 on and never inside `node_modules`.
 * @param {string} file
 * @returns {Promise<ChunkModule>}
 */
export async function loadChunk(file) {
  if (!fs.existsSync(file))
    throw new Error(
      `no ${file}: copy it with "umm-dev copy stats/tape-chunk.ts", or set tapes.chunk to the game's copy`,
    )
  /** @type {any} */
  let mod
  try {
    mod = await import(/* @vite-ignore */ pathToFileURL(file).href)
  } catch (err) {
    const code = /** @type {{ code?: string }} */ (err).code
    if (code === 'ERR_UNKNOWN_FILE_EXTENSION')
      throw new Error(
        `umm-dev tapes loads ${path.basename(file)} as TypeScript, which needs Node 22.18 or later (this is ${process.versions.node})`,
      )
    if (code === 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING')
      throw new Error(`${file} is inside node_modules, where Node does not load TypeScript`)
    throw err
  }
  if (typeof mod.parseChunk !== 'function' || typeof mod.joinChunks !== 'function')
    throw new Error(`${file} exports no parseChunk and joinChunks: is it a copy of tape-chunk.ts?`)
  return mod
}

const DAY_MS = 86_400_000
/** What `writeTape` writes, and whatever a game's own tool puts beside it under the same id. */
const OF_RUN = /^([0-9a-f]{8}-\d+)\./

/**
 * Deletes this machine's copies of tapes kept longer than `keepDays`, as the bucket's lifecycle
 * rule deletes the originals: a privacy page that names the days means these too. That is each day
 * folder under `<cache>/tapes/`, and in `out` every file named after a run, by the run's own date,
 * or by the file's when no tape is there to say. Nothing else in either folder is touched, and
 * 0 days keeps everything.
 * @param {{ cache: string, out: string, keepDays: number, now?: Date }} o
 * @returns {{ days: string[], runs: string[] }} what it deleted
 */
export function pruneTapes(o) {
  if (o.keepDays === 0) return { days: [], runs: [] }
  const today = (o.now ?? new Date()).getTime()
  const oldest = new Date(today - (o.keepDays - 1) * DAY_MS).toISOString().slice(0, 10)
  const list = (/** @type {string} */ dir) =>
    fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []

  const base = path.join(o.cache, 'tapes')
  const days = list(base)
    .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name) && d.name < oldest)
    .map((d) => d.name)
    .sort()
  for (const d of days) fs.rmSync(path.join(base, d), { recursive: true, force: true })

  /** @type {Map<string, string[]>} */
  const files = new Map()
  for (const f of list(o.out)) {
    const id = f.isFile() ? OF_RUN.exec(f.name)?.[1] : undefined
    if (id) files.set(id, [...(files.get(id) ?? []), path.join(o.out, f.name)])
  }
  /** @type {string[]} */
  const runs = []
  for (const [id, own] of files) {
    if (dayOf(path.join(o.out, `${id}.json`), own) >= oldest) continue
    for (const f of own) fs.rmSync(f, { force: true })
    runs.push(id)
  }
  return { days, runs: runs.sort() }
}

/**
 * The UTC day of a run in `out`: the tape's own `at`, or the oldest of its files' dates.
 * @param {string} tape
 * @param {readonly string[]} files
 */
function dayOf(tape, files) {
  try {
    const { at } = JSON.parse(fs.readFileSync(tape, 'utf8'))
    if (/^\d{4}-\d{2}-\d{2}/.test(at)) return at.slice(0, 10)
  } catch {
    // No tape beside them, or not one of ours.
  }
  const first = Math.min(...files.map((f) => fs.statSync(f).mtimeMs))
  return new Date(first).toISOString().slice(0, 10)
}

/** @param {number} secs */
export const clock = (secs) =>
  `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`

/**
 * Every run in the cache, each with its pieces, oldest first. `days` null reads every day. A file
 * that is not JSON or not a piece is skipped.
 * @param {string} cache
 * @param {readonly string[] | null} days
 * @param {ChunkModule} chunk
 * @returns {Run[]}
 */
export function runsOnDisk(cache, days, chunk) {
  const base = path.join(cache, 'tapes')
  /** @type {Map<string, Run>} */
  const runs = new Map()
  if (!fs.existsSync(base)) return []
  const dirs = (/** @type {string} */ dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
  for (const day of dirs(base)) {
    if (days && !days.includes(day)) continue
    for (const sid of dirs(path.join(base, day))) {
      for (const f of fs.readdirSync(path.join(base, day, sid)).sort()) {
        if (!f.endsWith('.json')) continue
        /** @type {any} */
        let raw
        try {
          raw = JSON.parse(fs.readFileSync(path.join(base, day, sid, f), 'utf8'))
        } catch {
          continue
        }
        // The head is kept as it is: the game's own tool checks it when it plays the tape.
        const piece = chunk.parseChunk(raw, (h) => (h === null || h === undefined ? null : h))
        if (typeof piece === 'string') continue
        const at = typeof raw.at === 'string' ? raw.at : ''
        const key = `${piece.sid}-${piece.run}`
        /** @type {Run} */
        const held = runs.get(key) ?? {
          id: `${piece.sid.slice(0, 8)}-${piece.run}`,
          sid: piece.sid,
          run: piece.run,
          site: isPlaytestSid(piece.sid)
            ? PLAYTEST_SITE
            : typeof raw.site === 'string'
              ? raw.site
              : '',
          at,
          pieces: [],
        }
        if (at < held.at) held.at = at
        held.pieces.push(piece)
        runs.set(key, held)
      }
    }
  }
  return [...runs.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

/**
 * The one run an id names, or why not. An id is the first eight characters of the session id, a
 * dash and the run's number, or the whole session id, a dash and the number.
 * @param {readonly Run[]} runs
 * @param {string} id
 * @returns {Run | string}
 */
export function findRun(runs, id) {
  const hits = runs.filter((r) => r.id === id || `${r.sid}-${r.run}` === id)
  if (hits.length === 1) return /** @type {Run} */ (hits[0])
  return hits.length
    ? `${id} names ${hits.length} runs: give the whole session id, a dash and the run's number`
    : `no run ${id} in the cache: try "umm-dev tapes pull", then "umm-dev tapes list"`
}

/**
 * A mark as `key=value` pairs, without `tick` and the choice count.
 * @param {Mark} mark
 */
export const markText = (mark) =>
  Object.entries(mark)
    .filter(([k]) => k !== 'tick' && k !== 'cmds')
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')

export const LIST_HEAD = [
  'id',
  'first piece (UTC)',
  'site',
  'build',
  'played',
  'end',
  'pieces',
  'mark',
]

/**
 * The list's rows. `total` and `left` count every run that passed `site` and `min`, whether or
 * not `onlyLeft` then hid it.
 * @param {readonly Run[]} runs
 * @param {ChunkModule} chunk
 * @param {{ hz: number, site?: string, onlyLeft?: boolean, min?: number }} o
 * @returns {{ rows: string[][], total: number, left: number }}
 */
export function listRuns(runs, chunk, o) {
  /** @type {string[][]} */
  const rows = []
  let left = 0
  let total = 0
  for (const r of runs) {
    if (o.site && r.site !== o.site) continue
    const t = chunk.joinChunks(r.pieces)
    if (typeof t === 'string') continue
    const end = t.marks.at(-1)
    const secs = t.ticks.length / t.width / o.hz
    if (!end || secs < (o.min ?? 0)) continue
    const over = t.why === 'end'
    total++
    if (!over) left++
    if (o.onlyLeft && over) continue
    rows.push([
      r.id,
      r.at.slice(0, 16).replace('T', ' '),
      r.site,
      t.build,
      clock(secs),
      over ? 'end' : `left (${t.why})`,
      `${t.marks.length}${t.short ? ', short' : ''}`,
      markText(end),
    ])
  }
  return { rows, total, left }
}

/**
 * Rows under a heading, every column padded to its widest cell.
 * @param {readonly string[]} head
 * @param {readonly (readonly string[])[]} rows
 */
export function formatRows(head, rows) {
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)))
  const line = (/** @type {readonly string[]} */ r) =>
    r
      .map((c, i) => c.padEnd(wide[i] ?? 0))
      .join('  ')
      .trimEnd()
  return [head, ...rows].map(line).join('\n')
}

/**
 * A run as the tape file `get` writes, or the reason its pieces do not make one.
 * @param {Run} run
 * @param {ChunkModule} chunk
 */
export function tapeFile(run, chunk) {
  const t = chunk.joinChunks(run.pieces)
  if (typeof t === 'string') return t
  return {
    id: run.id,
    sid: t.sid,
    run: t.run,
    build: t.build,
    sim: t.sim,
    site: run.site,
    at: run.at,
    why: t.why,
    short: t.short,
    width: t.width,
    head: t.head,
    cmds: t.cmds,
    marks: t.marks,
    ticks: gzipSync(t.ticks).toString('base64'),
  }
}

/**
 * Writes `<out>/<id>.json` and returns its path. Throws with the reason when the pieces do not
 * make a tape.
 * @param {string} out
 * @param {Run} run
 * @param {ChunkModule} chunk
 */
export function writeTape(out, run, chunk) {
  const tape = tapeFile(run, chunk)
  if (typeof tape === 'string') throw new Error(`${run.id}: ${tape}`)
  fs.mkdirSync(out, { recursive: true })
  const file = path.join(out, `${run.id}.json`)
  fs.writeFileSync(file, JSON.stringify(tape))
  return file
}

/**
 * A local stand-in for the game's stats Worker. It loads the Worker's module under node with
 * Vite's `ssrLoadModule`, answers each request with its `fetch` handler, and gives it a bucket
 * that writes every key under `tapes/` into `cache` and drops any other.
 * @param {{ root: string, worker: string, cache: string, port: number, hz: number,
 *   log?: (line: string) => void }} o `worker` is an absolute path inside `root`. Port 0 takes a free one.
 * @returns {Promise<{ port: number, url: string, close: () => Promise<void> }>}
 */
export async function startSink(o) {
  const log = o.log ?? console.log
  if (!fs.existsSync(o.worker))
    throw new Error(`no ${o.worker}: set tapes.worker to the game's stats Worker`)
  const vite = await moduleVite(o.root, { configFile: false })
  const rel = path.relative(o.root, o.worker).split(path.sep).join('/')
  const worker = (await vite.ssrLoadModule(`/${rel}`)).default
  if (typeof worker?.fetch !== 'function') {
    await vite.close()
    throw new Error(`${rel} has no default export with a fetch handler`)
  }
  const env = {
    STATS: {
      /** @param {string} key @param {string} body */
      async put(key, body) {
        const parts = key.split('/')
        // Only tapes: a play stats batch sent here by mistake is dropped.
        if (parts[0] !== 'tapes' || parts.some((p) => !p || p === '.' || p === '..')) return
        const file = path.join(o.cache, ...parts)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, body)
        const c = JSON.parse(body)
        log(
          `${String(c.sid).slice(0, 8)}-${c.run} piece ${c.seq}: ${c.steps} steps, ${c.why}, at ${clock(Number(c.mark?.tick ?? 0) / o.hz)}`,
        )
      },
    },
  }
  const server = http.createServer((req, res) => {
    /** @type {Buffer[]} */
    const parts = []
    req.on('data', (d) => parts.push(d))
    req.on('end', async () => {
      try {
        const headers = new Headers()
        for (const [k, v] of Object.entries(req.headers))
          if (typeof v === 'string' && k !== 'content-length') headers.set(k, v)
        const sends = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS'
        /** @type {Response} */
        const answer = await worker.fetch(
          new Request(`http://localhost:${port}${req.url}`, {
            method: req.method ?? 'GET',
            headers,
            ...(sends ? { body: Buffer.concat(parts) } : {}),
          }),
          env,
        )
        if (answer.status >= 400) log(`refused (${answer.status}): ${await answer.clone().text()}`)
        res.writeHead(answer.status, Object.fromEntries(answer.headers))
        res.end(Buffer.from(await answer.arrayBuffer()))
      } catch (err) {
        log(`the Worker threw: ${err instanceof Error ? err.message : err}`)
        res.writeHead(500).end()
      }
    })
  })
  let port = o.port
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, () => resolve(undefined))
  }).catch(async (err) => {
    await vite.close()
    throw err
  })
  const address = server.address()
  if (address && typeof address === 'object') port = address.port
  return {
    port,
    url: `http://localhost:${port}/tape`,
    close: async () => {
      await new Promise((resolve) => server.close(() => resolve(undefined)))
      await vite.close()
    },
  }
}
