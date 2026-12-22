// @ts-check
/**
 * The CPU pool: test workers shared by every suite on this machine.
 *
 * Left alone, Vitest starts one worker per CPU thread, less one, and no suite knows about the
 * next. Two sessions testing at once put twice the machine's threads to work: both crawl, tests
 * time out, and the desktop stops answering. A lock would fix that by making sessions queue. This
 * shares instead: a suite books the workers that are free, up to a share, and runs narrower when
 * the machine is busy.
 *
 * Rules it keeps:
 * - Nobody is stalled. With fewer than two slots free a suite waits `waitSeconds`, then starts
 *   with what there is, and with one worker if there is nothing. The pool may go over its size by that much, on purpose.
 * - Short of memory, a suite runs narrower. It never waits for memory.
 * - A failure here never fails a test run: the caller falls back to a plain cap.
 * - A dead run's slots come back by themselves: its pid is gone, or it stopped refreshing its
 *   entry. The refresh covers a pid that Windows gave to another program.
 *
 * Everything lives in one directory per machine (`poolDir`), never per repository:
 *
 *   <dir>/runs/<pid>.json   one entry per running suite; its mtime is the last refresh
 *   <dir>/lock/             held for the few ms it takes to count and book
 *   <dir>/settings.json     optional: this machine's own numbers (`SETTINGS`)
 *   <dir>/cpu-pool.log      one line per booking and release, for tuning those numbers
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stamp } from './lease.mjs'
import { pidAlive, sleep } from './proc.mjs'

/** A suite waits a little for this many workers: its number is fixed once it starts. */
const FLOOR = 2
/** How often a running suite refreshes its entry. */
const BEAT_MS = 10_000
/** An entry this long without a refresh is dead, whoever has its pid now. */
const DEAD_MS = 120_000
/** Counting and booking takes milliseconds, so a lock this old was left by a crash. */
const LOCK_STALE_MS = 10_000
/** Give up on the lock after this long and book without it. */
const LOCK_WAIT_MS = 15_000

/**
 * @typedef {{
 *   slots: number,
 *   share: number,
 *   waitSeconds: number,
 *   keepFreeMb: number,
 *   workerMb: number,
 * }} PoolSettings
 * @typedef {{
 *   name: string,
 *   pid: number,
 *   workers: number,
 *   asked: number,
 *   since: number,
 *   root: string,
 * }} PoolRun
 */

/**
 * The defaults for a machine with this many CPU threads: four threads stay out of the pool for
 * the person at the desk, dev servers and the sessions themselves, and one suite may take half.
 * @param {number} threads
 * @returns {PoolSettings}
 */
export function defaultSettings(threads = os.availableParallelism()) {
  const slots = Math.max(2, threads - 4)
  return {
    slots,
    share: Math.max(1, Math.floor(slots / 2)),
    waitSeconds: 60,
    keepFreeMb: 512,
    workerMb: 350,
  }
}

/**
 * The pool directory: `UMM_CPU_DIR`, else `<home>/.umm-dev/cpu`. Never per repository.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function poolDir(env = process.env) {
  return path.resolve(env.UMM_CPU_DIR || path.join(os.homedir(), '.umm-dev', 'cpu'))
}

/**
 * This machine's numbers: the defaults, with any positive number in `settings.json` over them.
 * Read at each booking, so an edit reaches every session without a restart.
 * @param {string} dir
 * @returns {PoolSettings}
 */
export function readSettings(dir) {
  const out = defaultSettings()
  /** @type {Record<string, unknown>} */
  let own = {}
  try {
    own = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')) ?? {}
  } catch {}
  for (const key of /** @type {(keyof PoolSettings)[]} */ (Object.keys(out))) {
    const v = own[key]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[key] = v
  }
  out.slots = Math.max(1, Math.floor(out.slots))
  out.share = Math.min(out.slots, Math.max(1, Math.floor(out.share)))
  return out
}

/**
 * How many workers a suite gets now. 0 means wait: too few slots are free, and it is not `late`
 * yet. A long suite that took the last slot would crawl on one worker to its end, though others
 * often finish seconds later.
 * @param {{ asked: number, used: number, freeMb: number, settings: PoolSettings, late?: boolean }} o
 */
export function grant({ asked, used, freeMb, settings: s, late = false }) {
  const free = s.slots - used
  if (!late && free < Math.min(asked, s.share, FLOOR)) return 0
  const byMemory = s.workerMb > 0 ? Math.floor((freeMb - s.keepFreeMb) / s.workerMb) : s.share
  return Math.max(1, Math.min(asked, s.share, free, byMemory))
}

export class CpuPool {
  /**
   * @param {string} [dir]
   * @param {{ freeMb?: () => number }} [o]  a test's own memory reading
   */
  constructor(dir = poolDir(), o = {}) {
    this.dir = dir
    this.runsDir = path.join(dir, 'runs')
    this.lock = path.join(dir, 'lock')
    this.logFile = path.join(dir, 'cpu-pool.log')
    this.freeMb = o.freeMb ?? (() => os.freemem() / 1024 / 1024)
  }

  /** @param {string} msg */
  log(msg) {
    try {
      fs.appendFileSync(this.logFile, `${stamp()} ${msg}\n`)
    } catch {}
  }

  /**
   * The suites running now, oldest first, removing dead entries on the way.
   * @returns {PoolRun[]}
   */
  runs() {
    /** @type {string[]} */
    let names = []
    try {
      names = fs.readdirSync(this.runsDir).filter((n) => /^\d+\.json$/.test(n))
    } catch {}
    /** @type {PoolRun[]} */
    const out = []
    for (const n of names) {
      const file = path.join(this.runsDir, n)
      try {
        const quiet = Date.now() - fs.statSync(file).mtimeMs
        const pid = Number.parseInt(n, 10)
        if (!pidAlive(pid) || quiet > DEAD_MS) {
          fs.rmSync(file, { force: true })
          this.log(`SWEEP pid ${pid} (${pidAlive(pid) ? 'stopped refreshing' : 'gone'})`)
          continue
        }
        const run = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (typeof run?.workers === 'number') out.push({ ...run, pid })
      } catch {
        // Released, or still being written, while we read: the next look settles it.
      }
    }
    return out.sort((a, b) => a.since - b.since)
  }

  /** @returns {{ dir: string, settings: PoolSettings, used: number, freeMb: number, runs: PoolRun[] }} */
  status() {
    const runs = this.runs()
    const used = runs.reduce((n, r) => n + r.workers, 0)
    return {
      dir: this.dir,
      settings: readSettings(this.dir),
      used,
      freeMb: Math.round(this.freeMb()),
      runs,
    }
  }

  /**
   * Run `fn` while no other suite is counting or booking. `fn` is synchronous, so the lock is
   * held for milliseconds. A lock left by a crash is moved aside. If the lock cannot be had, `fn`
   * runs without it: the worst that can follow is a few workers too many for one run.
   * @template T
   * @param {() => T} fn
   * @returns {Promise<T>}
   */
  async exclusive(fn) {
    const deadline = Date.now() + LOCK_WAIT_MS
    let mine = false
    while (!mine && Date.now() < deadline) {
      try {
        fs.mkdirSync(this.lock)
        mine = true
      } catch {
        try {
          if (Date.now() - fs.statSync(this.lock).mtimeMs > LOCK_STALE_MS) {
            const grave = `${this.lock}.stale-${process.pid}-${Date.now()}`
            fs.renameSync(this.lock, grave)
            fs.rmSync(grave, { recursive: true, force: true })
            continue
          }
        } catch {}
        await sleep(20 + Math.random() * 60)
      }
    }
    try {
      return fn()
    } finally {
      if (mine)
        fs.rmSync(this.lock, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
    }
  }

  /**
   * Book workers for this process, waiting at most `waitSeconds` for a slot.
   * @param {{ name: string, asked: number, root?: string, pollMs?: number,
   *   onWait?: (s: { used: number, slots: number, waitSeconds: number }) => void }} o
   * @returns {Promise<{ workers: number, used: number, slots: number, waitedMs: number,
   *   release: () => void }>}  `used` counts this booking
   */
  async take(o) {
    fs.mkdirSync(this.runsDir, { recursive: true })
    const file = path.join(this.runsDir, `${process.pid}.json`)
    const asked = Math.max(1, Math.floor(o.asked))
    const t0 = Date.now()
    let told = false
    for (;;) {
      const settings = readSettings(this.dir)
      const waitedMs = Date.now() - t0
      const late = waitedMs >= settings.waitSeconds * 1000
      const got = await this.exclusive(() => {
        const used = this.runs().reduce((n, r) => n + (r.pid === process.pid ? 0 : r.workers), 0)
        const freeMb = this.freeMb()
        const workers = grant({ asked, used, freeMb, settings, late })
        if (workers === 0) return { workers, used, freeMb, body: '' }
        const body = JSON.stringify({
          name: o.name,
          workers,
          asked,
          since: Date.now(),
          root: o.root ?? process.cwd(),
        })
        fs.writeFileSync(file, body)
        return { workers, used: used + workers, freeMb, body }
      })
      if (got.workers > 0) {
        this.log(
          `TAKE ${o.name} pid ${process.pid}: ${got.workers} of ${asked} asked, ${got.used}/${settings.slots} in use, waited ${Math.round(waitedMs / 1000)}s, ${Math.round(got.freeMb)} MB free`,
        )
        const release = this.hold(file, got.body, `${o.name} pid ${process.pid}: ${got.workers}`)
        return {
          workers: got.workers,
          used: got.used,
          slots: settings.slots,
          waitedMs,
          release,
        }
      }
      if (!told) {
        told = true
        o.onWait?.({ used: got.used, slots: settings.slots, waitSeconds: settings.waitSeconds })
      }
      await sleep(o.pollMs ?? 1000)
    }
  }

  /**
   * Keep an entry fresh until it is released or the process exits.
   * @param {string} file
   * @param {string} body
   * @param {string} label
   */
  hold(file, body, label) {
    const t0 = Date.now()
    const beat = setInterval(() => {
      try {
        const now = new Date()
        fs.utimesSync(file, now, now)
      } catch {
        // Swept while this process was asleep (a laptop lid): put it back.
        try {
          fs.writeFileSync(file, body)
        } catch {}
      }
    }, BEAT_MS)
    beat.unref()
    let done = false
    const release = () => {
      if (done) return
      done = true
      clearInterval(beat)
      process.off('exit', release)
      try {
        fs.rmSync(file, { force: true })
      } catch {}
      this.log(`DONE ${label} for ${Math.round((Date.now() - t0) / 1000)}s`)
    }
    process.on('exit', release)
    return release
  }
}
