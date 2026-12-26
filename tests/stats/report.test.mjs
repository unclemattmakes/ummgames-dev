/** `@ummgames/dev/stats`: days, the pull, reading days back and grouping sessions. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  arrivalRows,
  daysOf,
  formatArrivals,
  isPlaytestSid,
  median,
  PLAYTEST_MARK,
  PLAYTEST_SITE,
  parseReportArgs,
  pullDays,
  readDays,
  sessionsOf,
  table,
  tally,
} from '../../src/stats/index.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-dev-stats-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe("a playtest page's sessions", () => {
  it('are told by the same mark and named the same as in the file a game copies', async () => {
    const file = new URL('../../runtime/stats/batch.ts', import.meta.url).href
    const batch = await import(/* @vite-ignore */ file)
    expect([PLAYTEST_MARK, PLAYTEST_SITE]).toEqual([batch.PLAYTEST_MARK, batch.PLAYTEST_SITE])
    for (const sid of ['a'.repeat(32), 'a'.repeat(24) + PLAYTEST_MARK, PLAYTEST_MARK, null])
      expect(isPlaytestSid(sid)).toBe(batch.isPlaytestSid(sid))
  })
})

describe('parseReportArgs and daysOf', () => {
  it('reads the shared flags and leaves the rest', () => {
    expect(
      parseReportArgs([
        '2026-11-01..2026-11-03',
        '--site',
        'portal',
        '--no-pull',
        '--json',
        '--wide',
      ]),
    ).toEqual({
      range: '2026-11-01..2026-11-03',
      days: null,
      sites: ['portal'],
      all: false,
      pull: false,
      json: true,
      rest: ['--wide'],
    })
  })
  const today = new Date(Date.UTC(2026, 10, 19, 3))
  it('covers today, a range and the last N days', () => {
    expect(daysOf({ today })).toEqual(['2026-11-19'])
    expect(daysOf({ range: '2026-10-30..2026-11-02' })).toEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ])
    expect(daysOf({ days: 3, today })).toEqual(['2026-11-17', '2026-11-18', '2026-11-19'])
  })
  it('throws on a bad day or count', () => {
    expect(() => daysOf({ range: 'yesterday' })).toThrow(/YYYY-MM-DD/)
    expect(() => daysOf({ days: 0 })).toThrow(/whole number/)
  })
})

describe('pullDays and readDays', () => {
  it('copies only the days the bucket has, then reads them back', () => {
    /** @type {string[][]} */
    const calls = []
    const pulled = pullDays({
      remote: 'r2:bucket',
      cache: tmp,
      days: ['2026-11-18', '2026-11-19'],
      run: (cmd, args) => {
        calls.push([cmd, ...args])
        if (args[0] === 'lsf') return '2026-11-17/\n2026-11-19/\n'
        const dir = path.join(/** @type {string} */ (args[2]), 's1')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, '0000.json'), '{"n":1}')
        return ''
      },
    })
    expect(pulled).toEqual(['2026-11-19'])
    expect(calls[1]).toEqual([
      'rclone',
      'copy',
      'r2:bucket/2026-11-19',
      path.join(tmp, '2026-11-19'),
    ])
    expect(readDays(tmp, ['2026-11-18', '2026-11-19'])).toEqual([{ n: 1 }])
  })
})

describe('sessionsOf', () => {
  /** @param {string} sid @param {number} seq @param {string} site @param {number[]} ts */
  const kept = (sid, seq, site, ts) => ({
    sid,
    seq,
    build: 'b',
    site,
    browser: 'chrome',
    events: ts.map((t, i) => ({ e: 'x', t, dev: i === ts.length - 1 ? 'touch' : 'mouse' })),
  })
  const raw = [
    kept('a', 1, 'portal', [9]),
    kept('a', 0, 'portal', [1, 5]),
    kept('b', 0, 'site', [2]),
    'junk',
  ]
  /** @param {unknown} r */
  const parse = (r) => (typeof r === 'object' && r !== null ? /** @type {any} */ (r) : null)

  it('groups by session in time order, counts refusals and keeps to the sites asked', () => {
    const { sessions, rejected } = sessionsOf(raw, { parse, sites: ['portal'] })
    expect(rejected).toBe(1)
    expect(sessions).toHaveLength(1)
    expect(sessions[0]?.events.map((/** @type {{ t: number }} */ e) => e.t)).toEqual([1, 5, 9])
    expect(sessions[0]?.device).toBe('touch')
    expect(sessionsOf(raw, { parse, sites: null }).sessions).toHaveLength(2)
  })
})

describe('median, tally and table', () => {
  it('sums', () => {
    expect(median([])).toBeNull()
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(tally(['a', 'b', 'a'])).toEqual({ a: 2, b: 1 })
  })
  it('pads a table', () => {
    expect(
      table(
        ['room', 'n'],
        [
          ['one', 12],
          ['three', null],
        ],
      ),
    ).toBe('room    n\none    12\nthree   -')
  })
})

describe('arrivalRows and formatArrivals', () => {
  /** @param {string} sid @param {string} build @param {Record<string, unknown>[]} events */
  const session = (sid, build, events) => ({
    sid,
    site: 'portal',
    build,
    browser: 'chrome',
    device: 'keyboard',
    first: /** @type {any} */ ({}),
    events: /** @type {any[]} */ (events),
  })
  const boot = (over = {}) => ({
    e: 'boot',
    gl: true,
    seen: true,
    focus: true,
    coarse: false,
    wide: 9,
    low: false,
    t: 0,
    dev: 'keyboard',
    ...over,
  })
  const sessions = [
    // Looked for nine seconds at 55 frames a second and left.
    session('a', 'b2', [
      boot(),
      { e: 'settle', fps: 55, moved: false, t: 5 },
      { e: 'gone', secs: 9, t: 11 },
    ]),
    // Opened in a background tab: no frames, gone twice, the last one counts.
    session('b', 'b2', [
      boot({ seen: false }),
      { e: 'gone', secs: 20, t: 20 },
      { e: 'gone', secs: 40, t: 42 },
    ]),
    // A phone that played, slowly.
    session('c', 'b1', [
      boot({ coarse: true }),
      { e: 'go', t: 2.5 },
      { e: 'settle', fps: 14, moved: true, t: 5 },
    ]),
    // No renderer.
    session('d', 'b2', [boot({ gl: false })]),
    // A build from before the option: no boot, so not a load.
    session('e', 'b0', [{ e: 'go', t: 1 }]),
  ]
  /** @param {{ events: any[] }} s */
  const startedAt = (s) => s.events.find((e) => e.e === 'go')?.t ?? null
  const rows = arrivalRows(sessions, { startedAt })

  it('counts every load that sent a boot, by what it met', () => {
    expect(rows.map((r) => r.group)).toEqual([
      'all loads',
      'desktop',
      'phone or tablet',
      'build b2',
      'build b1',
    ])
    expect(rows[0]).toEqual({
      group: 'all loads',
      loads: 4,
      hidden: 1,
      noGl: 1,
      drew: 2,
      slow: 1,
      mid: 0,
      fast: 1,
      started: 1,
      startedSecs: 2.5,
      looked: 3,
      lookedSecs: 24.5,
    })
    expect(rows[1]).toMatchObject({ loads: 3, started: 0, looked: 3 })
    expect(rows[2]).toMatchObject({ loads: 1, started: 1, slow: 1, lookedSecs: null })
  })

  it('has no rows, and no text, for sessions with no boot', () => {
    expect(arrivalRows(sessions.slice(4), { startedAt })).toEqual([])
    expect(formatArrivals([])).toBe('')
  })

  it('prints the rows under a heading', () => {
    const lines = formatArrivals(rows).split('\n')
    expect(lines).toHaveLength(7)
    expect(lines[0]).toMatch(/^Before the first input/)
    expect(lines[1]).toMatch(
      /^loads +n +hidden +no gl +drew +<20 fps +20-39 +40\+ +started +secs +never +looked$/,
    )
    expect(lines[2]).toMatch(
      /^all loads +4 +1 \(25%\) +1 \(25%\) +2 \(50%\) +1 \(50%\) +0 \(0%\) +1 \(50%\) +1 \(25%\) +2\.5 +3 \(75%\) +24\.5$/,
    )
  })
})
