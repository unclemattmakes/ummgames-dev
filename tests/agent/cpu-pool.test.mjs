import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { capWorkers, nameOf, skipsPool } from '../../config/vitest-pool.mjs'
import { CpuPool, defaultSettings, grant, readSettings } from '../../src/agent/cpu-pool.mjs'

const POOL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../src/agent/cpu-pool.mjs',
)
const PLENTY = { freeMb: () => 100_000 }

/** @type {string} */
let dir
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-cpu-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

/** @param {Record<string, unknown>} s */
const settings = (s) => fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(s))
/** @param {number} pid @param {number} workers */
const entry = (pid, workers) => {
  fs.mkdirSync(path.join(dir, 'runs'), { recursive: true })
  const file = path.join(dir, 'runs', `${pid}.json`)
  fs.writeFileSync(file, JSON.stringify({ name: 'other', workers, asked: workers, since: 1 }))
  return file
}
/** The pid of a process that has ended. */
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid

describe('grant', () => {
  const s = { slots: 8, share: 4, waitSeconds: 60, keepFreeMb: 500, workerMb: 300 }
  const g = (/** @type {Partial<Parameters<typeof grant>[0]>} */ o) =>
    grant({ asked: 11, used: 0, freeMb: 100_000, settings: s, ...o })

  it('gives the least of what is asked, the share and what is free', () => {
    expect(g({})).toBe(4)
    expect(g({ asked: 2 })).toBe(2)
    expect(g({ used: 5 })).toBe(3)
    expect(g({ used: 6 })).toBe(2)
  })

  it('holds out for two workers, unless one is all it asks for or may have', () => {
    expect(g({ used: 7 })).toBe(0)
    expect(g({ used: 8 })).toBe(0)
    expect(g({ used: 7, asked: 1 })).toBe(1)
    expect(g({ used: 7, settings: { ...s, share: 1 } })).toBe(1)
  })

  it('takes what there is once it is late, and one worker when there is nothing', () => {
    expect(g({ used: 7, late: true })).toBe(1)
    expect(g({ used: 9, late: true })).toBe(1)
    expect(g({ used: 0, late: true })).toBe(4)
  })

  it('runs narrower when memory is short, and never waits for it', () => {
    expect(g({ freeMb: 1100 })).toBe(2)
    expect(g({ freeMb: 100 })).toBe(1)
    expect(g({ freeMb: 100, settings: { ...s, workerMb: 0 } })).toBe(4)
  })
})

describe('settings', () => {
  it('leaves four threads out and halves the rest, down to the smallest machine', () => {
    expect(defaultSettings(12)).toMatchObject({ slots: 8, share: 4 })
    expect(defaultSettings(2)).toMatchObject({ slots: 2, share: 1 })
  })

  it('takes the machine’s own numbers, and ignores what is not one', () => {
    settings({ slots: 6, share: 99, waitSeconds: 'soon', other: 1 })
    expect(readSettings(dir)).toMatchObject({ slots: 6, share: 6, waitSeconds: 60 })
    fs.writeFileSync(path.join(dir, 'settings.json'), '{ broken')
    expect(readSettings(dir)).toEqual(defaultSettings())
  })
})

describe('CpuPool', () => {
  it('books, shows and hands back', async () => {
    settings({ slots: 8, share: 4 })
    const pool = new CpuPool(dir, PLENTY)
    const got = await pool.take({ name: 'mine', asked: 11 })
    expect(got).toMatchObject({ workers: 4, used: 4, slots: 8 })
    expect(pool.status().runs).toMatchObject([{ name: 'mine', pid: process.pid, workers: 4 }])
    got.release()
    got.release()
    expect(pool.status().used).toBe(0)
    const log = fs.readFileSync(pool.logFile, 'utf8')
    expect(log).toMatch(/TAKE mine .*4 of 11 asked, 4\/8 in use/)
    expect(log.match(/DONE mine/g)).toHaveLength(1)
  })

  it('starts with one worker once it has waited long enough', async () => {
    settings({ slots: 4, share: 2, waitSeconds: 0.2 })
    entry(process.ppid, 4)
    let told = 0
    const got = await new CpuPool(dir, PLENTY).take({
      name: 'late',
      asked: 4,
      pollMs: 20,
      onWait: () => told++,
    })
    expect(got).toMatchObject({ workers: 1, used: 5 })
    expect(got.waitedMs).toBeGreaterThanOrEqual(200)
    expect(told).toBe(1)
    got.release()
  })

  it('waits for a suite that is about to finish, rather than start on its last slot', async () => {
    settings({ slots: 4, share: 2, waitSeconds: 30 })
    const other = entry(process.ppid, 3)
    setTimeout(() => fs.rmSync(other), 150)
    const got = await new CpuPool(dir, PLENTY).take({ name: 'soon', asked: 11, pollMs: 20 })
    expect(got).toMatchObject({ workers: 2, used: 2 })
    got.release()
  })

  it('takes back the slots of a run that is gone, and of one whose pid is a stranger’s', () => {
    const pool = new CpuPool(dir, PLENTY)
    entry(deadPid(), 4)
    const quiet = entry(process.ppid, 4)
    expect(pool.status().used).toBe(4)
    const old = new Date(Date.now() - 10 * 60_000)
    fs.utimesSync(quiet, old, old)
    expect(pool.status().used).toBe(0)
    expect(fs.readdirSync(pool.runsDir)).toEqual([])
  })

  it('moves a lock left by a crash aside', async () => {
    const pool = new CpuPool(dir, PLENTY)
    fs.mkdirSync(pool.lock)
    const old = new Date(Date.now() - 60_000)
    fs.utimesSync(pool.lock, old, old)
    const t0 = Date.now()
    expect(await pool.exclusive(() => 'ran')).toBe('ran')
    expect(Date.now() - t0).toBeLessThan(5000)
    expect(fs.existsSync(pool.lock)).toBe(false)
  })

  it('never books past its size when suites start together', async () => {
    settings({ slots: 5, share: 2, waitSeconds: 60, workerMb: 0 })
    const script = `
      const { CpuPool } = await import(${JSON.stringify(pathToFileURL(POOL).href)})
      const got = await new CpuPool(${JSON.stringify(dir)}).take({ name: 'r', asked: 2, pollMs: 20 })
      console.log(got.used)
      setTimeout(() => got.release(), 150)`
    const used = await Promise.all(
      Array.from(
        { length: 6 },
        () =>
          new Promise((resolve, reject) => {
            const child = spawn(process.execPath, ['--input-type=module', '-e', script])
            let out = ''
            child.stdout.on('data', (d) => {
              out += d
            })
            child.on('error', reject)
            child.on('close', () => resolve(Number(out)))
          }),
      ),
    )
    for (const n of used) {
      expect(n).toBeGreaterThan(0)
      expect(n).toBeLessThanOrEqual(5)
    }
    expect(new CpuPool(dir, PLENTY).status().used).toBe(0)
  }, 60_000)
})

describe('the Vitest setup', () => {
  it('caps every project, and leaves a lower number alone', () => {
    const own = { config: { maxWorkers: 1 } }
    const plain = { config: {} }
    const vitest = { config: {}, projects: [own, plain] }
    const root = { config: {} }
    capWorkers(vitest, root, 3)
    expect([own, plain, root, vitest].map((p) => p.config)).toEqual([
      { maxWorkers: 1 },
      { maxWorkers: 3 },
      { maxWorkers: 3 },
      { maxWorkers: 3 },
    ])
  })

  it('is off when told, and on a CI machine, but not for a session that sets CI', () => {
    expect(skipsPool({ UMM_CPU_POOL: 'off' })).toBe(true)
    expect(skipsPool({})).toBe(false)
    expect(skipsPool({ CI: '1', UMM_CPU_DIR: dir })).toBe(false)
  })

  it('names a worktree with its repository', () => {
    expect(nameOf('/p/my-game/.claude/worktrees/fix')).toBe('my-game/fix')
    expect(nameOf('/p/my-game')).toBe('my-game')
  })
})
