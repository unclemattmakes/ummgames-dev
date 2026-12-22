// @ts-check
/**
 * `umm-dev cpu status [--json]`
 *
 * Who is using the machine's pool of test workers. Suites book from it by themselves, through the
 * Vitest preset. See src/agent/cpu-pool.mjs for the rules and docs/cpu.md for how to use it.
 */
import { CpuPool } from '../agent/cpu-pool.mjs'

export const describe = 'show how test suites are sharing the CPU'

const HELP = `usage: umm-dev cpu status [--json]

  status    the test suites running on this machine, how many workers each has, and what is free
    --json  the same as JSON

  Suites book their own workers when their Vitest config uses the kit's preset. There is
  nothing to wrap and nothing to release. With fewer than two slots free, a suite waits up to
  waitSeconds (60), then starts with what is free, and at least one worker.

  The pool lives in UMM_CPU_DIR, else ~/.umm-dev/cpu: one per machine. settings.json there
  sets slots, share, waitSeconds, keepFreeMb and workerMb for this machine. Other env:
  UMM_CPU_POOL=off (one run outside the pool), UMM_CPU_PRIORITY=below. Docs: docs/cpu.md.

exit: 0 printed; 64 usage`

/** @param {string[]} argv */
export async function run(argv) {
  const [sub, ...rest] = argv
  if (sub === '--help' || sub === '-h' || sub === 'help' || rest.includes('--help')) {
    console.log(HELP)
    return 0
  }
  const json = rest.length === 1 && rest[0] === '--json'
  if (sub !== 'status' || (rest.length > 0 && !json)) {
    console.error(HELP)
    return 64
  }
  const s = new CpuPool().status()
  if (json) {
    console.log(JSON.stringify(s, null, 2))
    return 0
  }
  console.log(
    `${s.used} of ${s.settings.slots} workers in use, at most ${s.settings.share} per suite, ${s.freeMb} MB of memory free`,
  )
  for (const r of s.runs) {
    const minutes = Math.floor((Date.now() - r.since) / 60_000)
    console.log(`  ${r.name} (pid ${r.pid}): ${r.workers} of ${r.asked} asked, ${minutes}m`)
  }
  return 0
}
