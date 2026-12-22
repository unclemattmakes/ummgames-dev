/**
 * The pool through a real Vitest: does the number it books reach the workers Vitest starts?
 * Everything else about the pool is in cpu-pool.test.mjs.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cpuPool } from '../../config/vitest.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VITEST = path.join(ROOT, 'node_modules/vitest/vitest.mjs')
const FILES = 5

/** @type {string} */
let game
/** @type {string} */
let pool
beforeEach(() => {
  game = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-cpu-game-'))
  pool = path.join(game, 'pool')
  fs.mkdirSync(path.join(pool, 'runs'), { recursive: true })
  fs.mkdirSync(path.join(game, 'seen'))
  for (let i = 0; i < FILES; i++) {
    // Long enough that every worker Vitest is allowed takes a file.
    fs.writeFileSync(
      path.join(game, `t${i}.test.mjs`),
      `import fs from 'node:fs'
       it('sleeps', async () => {
         fs.writeFileSync('seen/${i}', process.env.VITEST_POOL_ID)
         await new Promise((r) => setTimeout(r, 700))
       })`,
    )
  }
})
afterEach(() => {
  fs.rmSync(game, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/**
 * @param {{ settings: object, test?: object, args?: string[], env?: Record<string, string> }} o
 * @returns {{ workers: number, stderr: string }}  workers: how many Vitest used
 */
function suite({ settings, test = {}, args = [], env = {} }) {
  fs.writeFileSync(path.join(pool, 'settings.json'), JSON.stringify({ workerMb: 0, ...settings }))
  const config = { test: { globals: true, globalSetup: [cpuPool], ...test } }
  fs.writeFileSync(path.join(game, 'vitest.config.mjs'), `export default ${JSON.stringify(config)}`)
  /** @type {NodeJS.ProcessEnv} */
  const clean = { ...process.env, UMM_CPU_DIR: pool, ...env }
  for (const k of Object.keys(clean)) {
    if (/^(VITEST|UMM_CPU_POOL_PID$)/.test(k)) delete clean[k]
  }
  const r = spawnSync(process.execPath, [VITEST, 'run', ...args], {
    cwd: game,
    env: clean,
    encoding: 'utf8',
  })
  expect(r.status, r.stdout + r.stderr).toBe(0)
  const seen = fs.readdirSync(path.join(game, 'seen'))
  const ids = seen.map((f) => fs.readFileSync(path.join(game, 'seen', f), 'utf8'))
  expect(
    fs.readdirSync(path.join(pool, 'runs')).filter((f) => f !== `${process.pid}.json`),
  ).toEqual([])
  return { workers: new Set(ids).size, stderr: r.stderr }
}

describe('a suite in the pool', () => {
  it('runs on its share, not on every thread', () => {
    const r = suite({ settings: { slots: 4, share: 2 } })
    expect(r.workers).toBe(2)
    expect(r.stderr).toContain('CPU pool: running on 2 workers (2 of 4 in use on this machine).')
  })

  it('caps a config made of projects, and a wider --maxWorkers', () => {
    const projects = [
      { test: { name: 'a', globals: true, include: ['t[01].test.mjs'] } },
      { test: { name: 'b', globals: true, include: ['t[234].test.mjs'] } },
    ]
    const settings = { slots: 4, share: 2 }
    expect(suite({ settings, test: { projects }, args: ['--maxWorkers=4'] }).workers).toBe(2)
  })

  it('starts on one worker when every slot stays taken', () => {
    const body = JSON.stringify({ name: 'other', workers: 2, asked: 2, since: 1 })
    fs.writeFileSync(path.join(pool, 'runs', `${process.pid}.json`), body)
    const r = suite({ settings: { slots: 2, share: 2, waitSeconds: 1 } })
    expect(r.workers).toBe(1)
    expect(r.stderr).toContain('2 of 2 workers are in use')
  })

  it('asks for one worker to run one file', () => {
    const r = suite({ settings: { slots: 4, share: 2 }, args: ['t0.test.mjs'] })
    expect(r.stderr).toContain('running on 1 worker (1 of 4')
  })

  it('stays out of the way when told to', () => {
    const r = suite({
      settings: { slots: 2, share: 1 },
      args: ['--maxWorkers=3'],
      env: { UMM_CPU_POOL: 'off' },
    })
    expect(r.workers).toBe(3)
    expect(r.stderr).not.toContain('CPU pool')
  })
})
