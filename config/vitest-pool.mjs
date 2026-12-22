// @ts-check
/**
 * The Vitest `globalSetup` that books a suite's workers from the machine's CPU pool
 * (src/agent/cpu-pool.mjs). `vitestConfig` adds it; a config that does not use the preset adds
 * `cpuPool` to its own `globalSetup`. docs/cpu.md.
 *
 * Why here: Vitest runs this after it has found the test files and before it starts a worker, and
 * only when there is something to run. It reads `maxWorkers` later still, so the number set here
 * is the one it uses. It holds however the suite was started: a package script, `pnpm exec
 * vitest run`, or one file by name.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CpuPool, defaultSettings, poolDir } from '../src/agent/cpu-pool.mjs'

/** Set for everything a pooled suite starts, so a suite inside a suite does not book again. */
const INSIDE = 'UMM_CPU_POOL_PID'
/** One booking per process, however many Vitest projects call this. */
const BOOKED = Symbol.for('umm-dev.cpu-pool.booked')

/**
 * The parts of Vitest this touches. Its own types are not imported: the kit works with whichever
 * Vitest the game has.
 * @typedef {{ maxWorkers?: number, watch?: boolean, root?: string }} ConfigLike
 * @typedef {{ config: ConfigLike }} ProjectLike
 * @typedef {{ config: ConfigLike, projects?: ProjectLike[], state?: { getPaths?: () => string[] } }} VitestLike
 */

/** To stderr, so a JSON reporter's stdout stays JSON. @param {string} line */
const say = (line) => process.stderr.write(`CPU pool: ${line}\n`)

/**
 * Should this run leave the pool alone? `UMM_CPU_POOL=off` says so. So does a CI machine, which
 * has the box to itself; one is told from a session that sets `CI` by having no `~/.umm-dev`.
 * @param {NodeJS.ProcessEnv} env
 */
export function skipsPool(env = process.env) {
  if (/^(off|0|false|none)$/i.test(env.UMM_CPU_POOL ?? '')) return true
  return Boolean(env.CI) && !env.UMM_CPU_DIR && !fs.existsSync(path.dirname(poolDir(env)))
}

/**
 * Cap every project at `workers`. One already set lower keeps its own number.
 * @param {VitestLike} vitest
 * @param {ProjectLike} project
 * @param {number} workers
 */
export function capWorkers(vitest, project, workers) {
  const top = vitest.config.maxWorkers
  for (const p of new Set([...(vitest.projects ?? []), project])) {
    p.config.maxWorkers = Math.min(p.config.maxWorkers || top || workers, workers)
  }
  vitest.config.maxWorkers = Math.min(top || workers, workers)
}

/** @param {ProjectLike & { vitest: VitestLike }} project */
export default async function setup(project) {
  const g = /** @type {Record<symbol, boolean | undefined>} */ (/** @type {unknown} */ (globalThis))
  if (g[BOOKED] || skipsPool()) return
  g[BOOKED] = true
  const { vitest } = project

  // Off by default: on a full machine a process below normal got a third to a half of the work done,
  // and tests with a time limit failed for it. Workers start at their parent's priority.
  if (process.env.UMM_CPU_PRIORITY === 'below') {
    try {
      os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL)
    } catch {}
  }

  // A watcher sits idle for hours between runs: holding slots for it would starve the rest.
  if (vitest.config.watch) return capWorkers(vitest, project, 2)
  // Started by a suite that has already booked: its parent's worker is waiting on it.
  if (process.env[INSIDE]) return capWorkers(vitest, project, 1)

  // A file runs in one worker, so a run of one file asks for one.
  const files = vitest.state?.getPaths?.().length || Number.POSITIVE_INFINITY
  const limit = vitest.config.maxWorkers || os.availableParallelism() - 1
  const asked = Math.max(1, Math.min(limit, files))
  try {
    const root = vitest.config.root ?? process.cwd()
    const got = await new CpuPool().take({
      name: nameOf(root),
      root,
      asked,
      onWait: (s) =>
        say(
          `${s.used} of ${s.slots} workers are in use. Waiting up to ${s.waitSeconds}s for two, then starting with what is free.`,
        ),
    })
    process.env[INSIDE] = String(process.pid)
    capWorkers(vitest, project, got.workers)
    say(
      `running on ${got.workers} worker${got.workers === 1 ? '' : 's'} (${got.used} of ${got.slots} in use on this machine).`,
    )
    return () => {
      delete process.env[INSIDE]
      g[BOOKED] = false
      got.release()
    }
  } catch (e) {
    const { share } = defaultSettings()
    capWorkers(vitest, project, Math.min(asked, share))
    say(`could not be read (${e instanceof Error ? e.message : e}). Running on up to ${share}.`)
  }
}

/**
 * What to call a suite in the status and the log: its folder, with the repository's in front when
 * the folder is a worktree under `.claude/worktrees`.
 * @param {string} root
 */
export function nameOf(root) {
  const parts = path.resolve(root).split(/[\\/]/)
  const at = parts.lastIndexOf('.claude')
  const own = parts.at(-1) || 'suite'
  return at > 0 && parts[at + 1] === 'worktrees' ? `${parts[at - 1]}/${own}` : own
}
