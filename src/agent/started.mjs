// @ts-check
/**
 * When a process started, for telling a lease entry's writer from a stranger with its pid.
 *
 * Windows gives a dead process's pid to the next program that starts, often within minutes, so
 * "a process with this pid lives" does not mean "the process that wrote this lives". The start
 * time settles it. A pid is free only once its process is dead, so a stranger holding it was
 * created AFTER the writer, never before.
 *
 * Windows only. Elsewhere this answers nothing, and an entry is judged by its pid alone: pids
 * there come round slowly, and Linux works a start time out from a clock that can be stepped, so
 * a check there could call a live holder dead.
 */
import { execFile } from 'node:child_process'
import { WIN } from './proc.mjs'

/** When this process started, epoch ms. A moment after Windows created it, never before. */
export const SELF_STARTED = Math.round(performance.timeOrigin)

/**
 * A WMI date, `20260101100000.123456-480`, as epoch ms, or null. The last part is minutes from
 * UTC, so the hour that repeats when summer time ends reads right.
 * @param {string} s
 */
export function parseWmiDate(s) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\.(\d{3})\d*([+-]\d+)$/.exec(s.trim())
  if (!m) return null
  const [y, mo, d, h, mi, sec, ms, offset] = m.slice(1).map(Number)
  return (
    Date.UTC(Number(y), Number(mo) - 1, d, h, mi, sec, ms) - /** @type {number} */ (offset) * 60_000
  )
}

/**
 * Ask Windows when each of these processes was created. A pid it says nothing about is left out:
 * no answer is not proof of anything. Takes about a second, so ask rarely. Never rejects.
 * @param {number[]} pids
 * @returns {Promise<Map<number, number>>} epoch ms by pid
 */
export function createdTimes(pids) {
  if (!WIN || pids.length === 0) return Promise.resolve(new Map())
  const where = pids.map((p) => `ProcessId=${Math.trunc(p)}`).join(' OR ')
  const script = `Get-WmiObject -Query 'SELECT ProcessId, CreationDate FROM Win32_Process WHERE ${where}' | ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.CreationDate }`
  /** @type {Promise<Map<number, number>>} */
  const answer = new Promise((resolve) => {
    execFile(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
      (_err, stdout) => {
        /** @type {Map<number, number>} */
        const out = new Map()
        for (const line of (stdout ?? '').split(/\r?\n/)) {
          const [pid, date] = line.trim().split(' ')
          const at = parseWmiDate(date ?? '')
          if (at !== null) out.set(Number(pid), at)
        }
        resolve(out)
      },
    )
  })
  return answer.catch(() => new Map())
}
