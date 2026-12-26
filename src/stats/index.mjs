// @ts-check
/**
 * `@ummgames/dev/stats`: the shared half of a game's play stats report. Days and ranges, pulling
 * a stats bucket's days with rclone or the Cloudflare API, reading them back, and grouping kept
 * batches into sessions.
 * The game's own sums (rooms, levels, deaths) stay in the game. See docs/stats.md.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** The same two as runtime/stats/batch.ts, for tools that read kept objects with no game's copy. */
export const PLAYTEST_MARK = '91a47e57'
export const PLAYTEST_SITE = 'playtest-page'

/**
 * @param {unknown} sid
 * @returns {sid is string}
 */
export function isPlaytestSid(sid) {
  return typeof sid === 'string' && /^[0-9a-f]{32}$/.test(sid) && sid.endsWith(PLAYTEST_MARK)
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

/** @param {Date} d */
const iso = (d) => d.toISOString().slice(0, 10)

/**
 * @param {readonly string[]} argv
 * @returns {import('./index.d.ts').ReportArgs}
 */
export function parseReportArgs(argv) {
  /** @type {import('./index.d.ts').ReportArgs} */
  const out = { range: null, days: null, sites: [], all: false, pull: true, json: false, rest: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = /** @type {string} */ (argv[i])
    if (a === '--days') out.days = Number(argv[++i])
    else if (a === '--site') out.sites.push(argv[++i] ?? '')
    else if (a === '--all') out.all = true
    else if (a === '--no-pull') out.pull = false
    else if (a === '--json') out.json = true
    else if (a.startsWith('--')) out.rest.push(a)
    else out.range = a
  }
  return out
}

/**
 * @param {{ range?: string | null, days?: number | null, today?: Date }} [o]
 * @returns {string[]}
 */
export function daysOf(o = {}) {
  const today = o.today ?? new Date()
  if (o.days !== null && o.days !== undefined) {
    if (!Number.isInteger(o.days) || o.days < 1)
      throw new Error('--days takes a whole number of days')
    const n = o.days
    return Array.from({ length: n }, (_, i) =>
      iso(new Date(today.getTime() - i * DAY_MS)),
    ).reverse()
  }
  if (!o.range) return [iso(today)]
  const [from, to = from] = /** @type {[string, string?]} */ (o.range.split('..'))
  if (!DAY.test(from) || !DAY.test(to))
    throw new Error(`a day is YYYY-MM-DD, a range from..to (got ${o.range})`)
  /** @type {string[]} */
  const out = []
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY_MS) out.push(iso(new Date(t)))
  return out
}

/**
 * @param {{ remote: string, cache: string, days: readonly string[], run?: (cmd: string, args: string[]) => string }} o
 * @returns {string[]}
 */
export function pullDays(o) {
  const run =
    o.run ??
    ((cmd, args) =>
      execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }))
  // Only the days that are there: copying a missing prefix is an error to rclone.
  const present = new Set(
    run('rclone', ['lsf', o.remote, '--dirs-only'])
      .split('\n')
      .map((l) => l.replace(/\/$/, '').trim()),
  )
  const pulled = o.days.filter((d) => present.has(d))
  for (const d of pulled) run('rclone', ['copy', `${o.remote}/${d}`, path.join(o.cache, d)])
  return pulled
}

/**
 * @param {string} cache
 * @param {readonly string[]} days
 * @returns {unknown[]}
 */
export function readDays(cache, days) {
  /** @type {unknown[]} */
  const raw = []
  for (const d of days) {
    const dir = path.join(cache, d)
    if (!fs.existsSync(dir)) continue
    for (const sid of fs.readdirSync(dir).sort()) {
      const sdir = path.join(dir, sid)
      if (!fs.statSync(sdir).isDirectory()) continue
      for (const f of fs.readdirSync(sdir).sort())
        if (f.endsWith('.json')) raw.push(JSON.parse(fs.readFileSync(path.join(sdir, f), 'utf8')))
    }
  }
  return raw
}

/**
 * @template {import('./index.d.ts').KeptBatch} B
 * @param {readonly unknown[]} raw
 * @param {{ parse: (raw: unknown) => B | null, sites: ReadonlySet<string> | readonly string[] | null }} o
 * @returns {{ sessions: import('./index.d.ts').Session<B>[], rejected: number }}
 */
export function sessionsOf(raw, o) {
  const sites = o.sites === null ? null : new Set(o.sites)
  /** @type {Map<string, B[]>} */
  const bySid = new Map()
  let rejected = 0
  for (const r of raw) {
    const b = o.parse(r)
    if (!b) {
      rejected++
      continue
    }
    if (sites && !sites.has(b.site)) continue
    const list = bySid.get(b.sid) ?? []
    list.push(b)
    bySid.set(b.sid, list)
  }
  const sessions = [...bySid.values()].map((batches) => {
    batches.sort((a, b) => a.seq - b.seq)
    const first = /** @type {B} */ (batches[0])
    const events = batches.flatMap((b) => b.events).sort((a, b) => a.t - b.t)
    return {
      sid: first.sid,
      site: first.site,
      build: first.build,
      browser: first.browser,
      device: events.at(-1)?.dev ?? 'keyboard',
      first,
      events: /** @type {B['events']} */ (events),
    }
  })
  return { sessions, rejected }
}

/**
 * @param {readonly number[]} xs
 * @returns {number | null}
 */
export function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  const hi = s[mid] ?? 0
  const lo = s[mid - 1] ?? hi
  return s.length % 2 ? hi : (lo + hi) / 2
}

/**
 * @param {Iterable<string>} keys
 * @returns {Record<string, number>}
 */
export function tally(keys) {
  /** @type {Record<string, number>} */
  const out = {}
  for (const k of keys) out[k] = (out[k] ?? 0) + 1
  return out
}

/**
 * @param {readonly string[]} head
 * @param {readonly (readonly (string | number | null)[])[]} rows
 * @returns {string}
 */
export function table(head, rows) {
  const cells = [head, ...rows].map((r) => r.map((c) => (c === null ? '-' : String(c))))
  const widths = head.map((_, i) => Math.max(...cells.map((r) => (r[i] ?? '').length)))
  const line = (/** @type {string[]} */ r) =>
    r
      .map((c, i) => (i === 0 ? c.padEnd(widths[i] ?? 0) : c.padStart(widths[i] ?? 0)))
      .join('  ')
      .trimEnd()
  return cells.map(line).join('\n')
}

/**
 * @typedef {{ build: string, desk: boolean, hidden: boolean, noGl: boolean, fps: number | null,
 *   startedAt: number | null, goneSecs: number | null }} Load
 */

/**
 * @param {string} group
 * @param {readonly Load[]} rows
 * @returns {import('./index.d.ts').ArrivalRow}
 */
const arrivalRow = (group, rows) => {
  const fps = rows.flatMap((r) => (r.fps === null ? [] : [r.fps]))
  const looked = rows.filter((r) => r.startedAt === null)
  return {
    group,
    loads: rows.length,
    hidden: rows.filter((r) => r.hidden).length,
    noGl: rows.filter((r) => r.noGl).length,
    drew: fps.length,
    slow: fps.filter((f) => f < 20).length,
    mid: fps.filter((f) => f >= 20 && f < 40).length,
    fast: fps.filter((f) => f >= 40).length,
    started: rows.length - looked.length,
    startedSecs: median(rows.flatMap((r) => (r.startedAt === null ? [] : [r.startedAt]))),
    looked: looked.length,
    lookedSecs: median(looked.flatMap((r) => (r.goneSecs === null ? [] : [r.goneSecs]))),
  }
}

/**
 * @template {import('./index.d.ts').KeptBatch} B
 * @param {readonly import('./index.d.ts').Session<B>[]} sessions
 * @param {{ startedAt: (s: import('./index.d.ts').Session<B>) => number | null }} o
 * @returns {import('./index.d.ts').ArrivalRow[]}
 */
export function arrivalRows(sessions, o) {
  /** @type {Load[]} */
  const loads = []
  for (const s of sessions) {
    const events = /** @type {Record<string, any>[]} */ (s.events)
    const boot = events.find((e) => e.e === 'boot')
    if (!boot) continue
    const settle = events.find((e) => e.e === 'settle')
    const gone = events.filter((e) => e.e === 'gone').at(-1)
    loads.push({
      build: s.build,
      desk: !boot.coarse,
      hidden: !boot.seen,
      noGl: !boot.gl,
      fps: settle ? settle.fps : null,
      startedAt: o.startedAt(s),
      goneSecs: gone ? gone.secs : null,
    })
  }
  if (!loads.length) return []
  const builds = Object.entries(tally(loads.map((l) => l.build)))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k]) => k)
  return [
    arrivalRow('all loads', loads),
    arrivalRow(
      'desktop',
      loads.filter((l) => l.desk),
    ),
    arrivalRow(
      'phone or tablet',
      loads.filter((l) => !l.desk),
    ),
    ...builds.map((b) =>
      arrivalRow(
        `build ${b}`,
        loads.filter((l) => l.build === b),
      ),
    ),
  ]
}

/**
 * @param {readonly import('./index.d.ts').ArrivalRow[]} rows
 * @returns {string}
 */
export function formatArrivals(rows) {
  if (!rows.length) return ''
  const of = (/** @type {number} */ n, /** @type {number} */ all) =>
    all ? `${n} (${Math.round((100 * n) / all)}%)` : '-'
  const round1 = (/** @type {number | null} */ n) => (n === null ? null : Math.round(n * 10) / 10)
  return [
    'Before the first input (page loads that sent a boot: started hidden, no WebGL, drew 3 s of frames and at what rate; started, median secs; never started, median secs they looked)',
    table(
      [
        'loads',
        'n',
        'hidden',
        'no gl',
        'drew',
        '<20 fps',
        '20-39',
        '40+',
        'started',
        'secs',
        'never',
        'looked',
      ],
      rows.map((a) => [
        a.group,
        a.loads,
        of(a.hidden, a.loads),
        of(a.noGl, a.loads),
        of(a.drew, a.loads),
        of(a.slow, a.drew),
        of(a.mid, a.drew),
        of(a.fast, a.drew),
        of(a.started, a.loads),
        round1(a.startedSecs),
        of(a.looked, a.loads),
        round1(a.lookedSecs),
      ]),
    ),
  ].join('\n')
}

/**
 * @param {string} remote
 * @param {(cmd: string, args: string[]) => string} [run]
 * @returns {boolean}
 */
export function hasRemote(remote, run) {
  const name = remote.split(':')[0]
  if (!name) return false
  try {
    const names = (
      run ??
      ((cmd, args) =>
        execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
    )('rclone', ['listremotes'])
    return names.split(/\r?\n/).includes(`${name}:`)
  } catch {
    return false
  }
}

/**
 * @param {string} cwd
 * @returns {string}
 */
export function wranglerToken(cwd) {
  // wrangler's own script under this node: no shell, so it runs the same on Windows.
  const bin = path.join(cwd, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
  if (!fs.existsSync(bin)) throw new Error(`no wrangler in ${cwd}: add it to the game`)
  const out = execFileSync(process.execPath, [bin, 'auth', 'token', '--json'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const token = JSON.parse(out.slice(out.indexOf('{'))).token
  if (!token) throw new Error('wrangler gave no token: run `pnpm exec wrangler login`')
  return token
}

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4'

/**
 * @param {{ account: string, token: string, bucket: string, cache: string,
 *   days: readonly string[], fetch?: typeof fetch }} o
 * @returns {Promise<string[]>}
 */
export async function pullDaysApi(o) {
  const get = o.fetch ?? fetch
  const base = `${CLOUDFLARE_API}/accounts/${o.account}/r2/buckets/${o.bucket}/objects`
  const headers = { Authorization: `Bearer ${o.token}` }
  /** @type {string[]} */
  const had = []
  for (const day of o.days) {
    /** @type {string[]} */
    const keys = []
    /** @type {string | undefined} */
    let cursor
    do {
      const q = new URLSearchParams({ prefix: `${day}/`, per_page: '1000' })
      if (cursor) q.set('cursor', cursor)
      const res = await get(`${base}?${q}`, { headers })
      const page = /** @type {any} */ (await res.json())
      if (!page.success)
        throw new Error(
          `listing ${day}: ${(page.errors ?? []).map((/** @type {any} */ e) => e.message).join('; ') || `HTTP ${res.status}`}`,
        )
      keys.push(...page.result.map((/** @type {{ key: string }} */ r) => r.key))
      cursor = page.result_info?.is_truncated ? page.result_info.cursor : undefined
    } while (cursor)
    if (keys.length) had.push(day)
    for (const key of keys) {
      const file = path.join(o.cache, ...key.split('/'))
      if (fs.existsSync(file)) continue
      const res = await get(`${base}/${key.split('/').map(encodeURIComponent).join('/')}`, {
        headers,
      })
      if (!res.ok) throw new Error(`fetching ${key}: HTTP ${res.status}`)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, await res.text())
    }
  }
  return had
}
