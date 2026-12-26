/**
 * `umm-dev tapes`: the runs in a cache folder, the list, one run joined into a tape file, the
 * sink running a game's own Worker, and the bucket read through the Cloudflare API. The pieces are
 * made by the real uploader and kept by the real Worker handler, so the cache here is what a
 * game's bucket holds.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { run as tapesCommand } from '../../src/commands/tapes.mjs'
import { hasRemote, PLAYTEST_MARK, pullDaysApi } from '../../src/stats/index.mjs'
import {
  clock,
  findRun,
  formatRows,
  LIST_HEAD,
  listRuns,
  loadChunk,
  markText,
  pruneTapes,
  runsOnDisk,
  startSink,
  TAPES_DEFAULTS,
  tapeFile,
  tapesPaths,
  writeTape,
} from '../../src/stats/tapes.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const RUNTIME = path.join(ROOT, 'runtime/stats')
const CHUNK = path.join(RUNTIME, 'tape-chunk.ts')

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)
const { createTapeUploader } = await load('stats/tape-upload.ts')
const { tapeWorker } = await load('stats/tape-worker.ts')
const chunk = await loadChunk(CHUNK)

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-dev-tapes-'))
/** @type {string[]} */
const made = [tmp]
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true })
})
afterEach(() => vi.restoreAllMocks())

const SID_A = `aaaaaaaa${'1'.repeat(24)}`
const SID_B = `bbbbbbbb${'2'.repeat(24)}`
/** The same first eight characters as `SID_A`. */
const SID_C = `aaaaaaaa${'3'.repeat(24)}`

/**
 * Plays one run through the uploader and the Worker's handler, which writes its pieces under
 * `cache` as the bucket would hold them. Returns every step byte and choice of the run.
 * @param {string} cache
 * @param {{ sid: string, origin: string, at: string, secs: number, end?: boolean, runs?: number,
 *   drop?: number, width?: number }} o
 */
async function record(cache, o) {
  /** @type {string[]} */
  const sent = []
  let frames = 0
  const up = createTapeUploader({
    sid: o.sid,
    build: 'abc1234',
    now: () => frames / 60,
    send: (/** @type {string} */ body) => sent.push(body),
    markOf: (/** @type {{ tick: number, score: number, phase: string }} */ w) => ({ ...w }),
    first: 5,
    every: 20,
  })
  const width = o.width ?? 3
  /** @type {{ bytes: number[], cmds: number[][] }[]} */
  const tapes = []
  for (let r = 0; r < (o.runs ?? 1); r++) {
    /** @type {number[]} */
    const bytes = []
    /** @type {number[][]} */
    const cmds = []
    const w = { tick: 0, score: 0, phase: 'play' }
    const source = {
      sim: 'sim.1',
      width,
      head: () => ({ seed: 40 + r, mode: 'plain' }),
      steps: () => w.tick,
      cmds: () => cmds.length,
      cut: (/** @type {number} */ s, /** @type {number} */ c) => ({
        ticks: Uint8Array.from(bytes.slice(s * width)),
        cmds: cmds.slice(c),
      }),
    }
    up.frame(source, w, false)
    for (let n = 0; n < o.secs * 60; n++) {
      if (w.tick % 250 === 249) cmds.push([w.tick, 3, w.tick % 5])
      for (let i = 0; i < width; i++) bytes.push((w.tick + i * 9) & 255)
      w.tick++
      w.score += 2
      frames++
      up.frame(source, w, false)
    }
    if (o.end) {
      w.phase = 'won'
      up.frame(source, w, true)
    }
    tapes.push({ bytes, cmds })
  }
  up.hide()
  const worker = tapeWorker({
    sites: [
      { site: 'site', hosts: ['game.example'] },
      { site: 'portal', hosts: ['portal.example'] },
    ],
    head: (/** @type {unknown} */ raw) => raw,
    now: () => new Date(o.at),
  })
  const env = {
    STATS: {
      put: async (/** @type {string} */ key, /** @type {string} */ body) => {
        const file = path.join(cache, ...key.split('/'))
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, body)
      },
    },
  }
  for (const [i, body] of sent.entries()) {
    if (i === o.drop) continue
    const res = await worker.fetch(
      new Request('https://stats.example/tape', {
        method: 'POST',
        headers: { Origin: o.origin },
        body,
      }),
      env,
    )
    expect(res.status).toBe(204)
  }
  return tapes
}

/** A cache with four sessions over two days. */
const cache = path.join(tmp, 'cache')
const DAYS = ['2026-12-17', '2026-12-18']
// 70 s, left by closing the tab: pieces at 5, 25, 45, 65 and the hide.
const [left] = await record(cache, {
  sid: SID_A,
  origin: 'https://game.example',
  at: '2026-12-17T09:15:00Z',
  secs: 70,
})
// Two runs in one session, each played out. Steps of five bytes.
const [, wonSecond] = await record(cache, {
  sid: SID_B,
  origin: 'https://portal.example',
  at: '2026-12-18T11:00:00Z',
  secs: 30,
  end: true,
  runs: 2,
  width: 5,
})
// Its third piece never arrived.
await record(cache, {
  sid: SID_C,
  origin: 'https://game.example',
  at: '2026-12-18T12:00:00Z',
  secs: 70,
  drop: 2,
})
// Junk beside the pieces is passed over.
fs.writeFileSync(path.join(cache, 'tapes', '2026-12-18', SID_B, 'note.json'), '{')
fs.writeFileSync(path.join(cache, 'tapes', '2026-12-18', SID_B, '000-0009.json'), '{"v":1}')
fs.writeFileSync(path.join(cache, 'tapes', '2026-12-18', 'readme.txt'), 'not a session')

describe('the runs in a cache', () => {
  it('groups pieces into runs, oldest first, by the game’s own check', () => {
    const runs = runsOnDisk(cache, null, chunk)
    expect(runs.map((r) => [r.id, r.site, r.at, r.pieces.length])).toEqual([
      ['aaaaaaaa-0', 'site', '2026-12-17T09:15:00.000Z', 5],
      ['bbbbbbbb-0', 'portal', '2026-12-18T11:00:00.000Z', 3],
      ['bbbbbbbb-1', 'portal', '2026-12-18T11:00:00.000Z', 3],
      ['aaaaaaaa-0', 'site', '2026-12-18T12:00:00.000Z', 4],
    ])
    expect(runsOnDisk(cache, ['2026-12-18'], chunk).length).toBe(3)
    expect(runsOnDisk(cache, ['2026-12-01'], chunk)).toEqual([])
    expect(runsOnDisk(path.join(tmp, 'nowhere'), null, chunk)).toEqual([])
  })

  it("lists a playtest page's run under a site of its own, and can keep only those", async () => {
    const own = path.join(tmp, 'playtest')
    const sid = 'd'.repeat(24) + PLAYTEST_MARK
    const when = { origin: 'https://game.example', at: '2026-12-18T12:00:00Z', secs: 30 }
    await record(own, { sid, ...when })
    await record(own, { sid: SID_A, ...when })
    const runs = runsOnDisk(own, null, chunk)
    expect(runs.map((r) => [r.id, r.site]).sort()).toEqual([
      ['aaaaaaaa-0', 'site'],
      ['dddddddd-0', 'playtest-page'],
    ])
    const only = listRuns(runs, chunk, { hz: 60, site: 'playtest-page' })
    expect(only.rows.map((r) => r[0])).toEqual(['dddddddd-0'])
  })

  it('finds a run by its short id, and asks for the whole session id when two share it', () => {
    const runs = runsOnDisk(cache, null, chunk)
    expect(findRun(runs, 'bbbbbbbb-1')).toMatchObject({ sid: SID_B, run: 1 })
    expect(findRun(runs, 'aaaaaaaa-0')).toMatch(/names 2 runs/)
    expect(findRun(runs, `${SID_C}-0`)).toMatchObject({ sid: SID_C, run: 0 })
    expect(findRun(runs, 'cccccccc-0')).toMatch(/no run cccccccc-0/)
    expect(findRun(runs, 'bbbbbbbb-2')).toMatch(/no run/)
  })

  it('lists each run with how long it was played, how it ended and its last mark', () => {
    const runs = runsOnDisk(cache, DAYS, chunk)
    const all = listRuns(runs, chunk, { hz: 60 })
    expect(all.rows).toEqual([
      [
        'aaaaaaaa-0',
        '2026-12-17 09:15',
        'site',
        'abc1234',
        '1:10',
        'left (hide)',
        '5',
        'score=8400 phase=play',
      ],
      [
        'bbbbbbbb-0',
        '2026-12-18 11:00',
        'portal',
        'abc1234',
        '0:30',
        'end',
        '3',
        expect.any(String),
      ],
      [
        'bbbbbbbb-1',
        '2026-12-18 11:00',
        'portal',
        'abc1234',
        '0:30',
        'end',
        '3',
        expect.any(String),
      ],
      // A piece is missing: what came before it is 25 s of play.
      [
        'aaaaaaaa-0',
        '2026-12-18 12:00',
        'site',
        'abc1234',
        '0:25',
        'left (left)',
        '2, short',
        'score=3000 phase=play',
      ],
    ])
    expect(all.rows[1]?.[7]).toBe('score=3600 phase=won')
    expect([all.total, all.left]).toEqual([4, 2])
    // The time played follows the sim's rate.
    expect(listRuns(runs, chunk, { hz: 30 }).rows[0]?.[4]).toBe('2:20')

    const onlyLeft = listRuns(runs, chunk, { hz: 60, onlyLeft: true })
    expect(onlyLeft.rows.map((r) => r[5])).toEqual(['left (hide)', 'left (left)'])
    // The counts are of every run that passed the other filters.
    expect([onlyLeft.total, onlyLeft.left]).toEqual([4, 2])
    const portal = listRuns(runs, chunk, { hz: 60, site: 'portal' })
    expect([portal.rows.length, portal.total, portal.left]).toEqual([2, 2, 0])
    const long = listRuns(runs, chunk, { hz: 60, min: 30 })
    expect(long.rows.map((r) => r[4])).toEqual(['1:10', '0:30', '0:30'])
    expect(listRuns(runs, chunk, { hz: 60, min: 71 }).rows).toEqual([])
  })

  it('prints rows under their headings, each column as wide as its widest cell', () => {
    expect(
      formatRows(
        ['id', 'end', 'mark'],
        [
          ['aaaaaaaa-0', 'left (hide)', 'score=1'],
          ['b-1', 'end', ''],
        ],
      ),
    ).toBe(
      ['id          end          mark', 'aaaaaaaa-0  left (hide)  score=1', 'b-1         end'].join(
        '\n',
      ),
    )
    expect(LIST_HEAD).toEqual([
      'id',
      'first piece (UTC)',
      'site',
      'build',
      'played',
      'end',
      'pieces',
      'mark',
    ])
    expect(markText({ tick: 9, score: 3, phase: 'won', cmds: 2 })).toBe('score=3 phase=won')
    expect([clock(0), clock(59.9), clock(60), clock(754)]).toEqual([
      '0:00',
      '0:59',
      '1:00',
      '12:34',
    ])
  })

  it('writes a run as one tape file, its steps gzipped', () => {
    const runs = runsOnDisk(cache, null, chunk)
    const out = path.join(tmp, 'out')
    const run = findRun(runs, 'bbbbbbbb-1')
    if (typeof run === 'string') throw new Error(run)
    const file = writeTape(out, run, chunk)
    expect(file).toBe(path.join(out, 'bbbbbbbb-1.json'))
    const tape = JSON.parse(fs.readFileSync(file, 'utf8'))
    expect(Object.keys(tape)).toEqual([
      'id',
      'sid',
      'run',
      'build',
      'sim',
      'site',
      'at',
      'why',
      'short',
      'width',
      'head',
      'cmds',
      'marks',
      'ticks',
    ])
    expect(tape).toMatchObject({
      id: 'bbbbbbbb-1',
      sid: SID_B,
      run: 1,
      build: 'abc1234',
      sim: 'sim.1',
      site: 'portal',
      at: '2026-12-18T11:00:00.000Z',
      why: 'end',
      short: false,
      width: 5,
      head: { seed: 41, mode: 'plain' },
    })
    expect(Array.from(gunzipSync(Buffer.from(tape.ticks, 'base64')))).toEqual(wonSecond?.bytes)
    expect(tape.cmds).toEqual(wonSecond?.cmds)
    expect(tape.cmds.length).toBe(7)
    expect(tape.marks).toEqual([
      { tick: 300, score: 600, phase: 'play', cmds: 1 },
      { tick: 1500, score: 3000, phase: 'play', cmds: 6 },
      { tick: 1800, score: 3600, phase: 'won', cmds: 7 },
    ])

    // A run left open is a tape all the same, and one with a hole stops before it.
    const open = tapeFile(/** @type {any} */ (runs[0]), chunk)
    if (typeof open === 'string') throw new Error(open)
    expect(open.why).toBe('hide')
    expect(Array.from(gunzipSync(Buffer.from(open.ticks, 'base64')))).toEqual(left?.bytes)
    const holed = tapeFile(/** @type {any} */ (runs[3]), chunk)
    if (typeof holed === 'string') throw new Error(holed)
    expect([holed.short, holed.why, holed.marks.length]).toEqual([true, 'left', 2])
    // No first piece: no tape, and the reason names the run.
    const headless = { ...run, pieces: run.pieces.filter((p) => p.seq > 0) }
    expect(tapeFile(headless, chunk)).toBe('no first piece')
    expect(() => writeTape(out, headless, chunk)).toThrow('bbbbbbbb-1: no first piece')
  })
})

describe('loading the game’s copy of tape-chunk.ts', () => {
  it('says how to get the file when it is not there, and refuses a file that is not it', async () => {
    await expect(loadChunk(path.join(tmp, 'src/stats/tape-chunk.ts'))).rejects.toThrow(
      /umm-dev copy stats\/tape-chunk\.ts/,
    )
    const other = path.join(tmp, 'other.mjs')
    fs.writeFileSync(other, 'export const a = 1\n')
    await expect(loadChunk(other)).rejects.toThrow(/exports no parseChunk and joinChunks/)
  })

  // The command runs in plain node, with no Vitest to transform the file.
  it.skipIf(!process.features.typescript)('loads in plain node, which strips its types', () => {
    const code = `const m = await import(process.argv[1]); console.log(typeof m.parseChunk, typeof m.joinChunks, m.CHUNK_VERSION)`
    const out = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', code, new URL(`file:///${CHUNK.replace(/\\/g, '/')}`).href],
      { encoding: 'utf8' },
    )
    expect(out.trim()).toBe('function function 2')
  })

  it('imports nothing, so a copy loads from anywhere', () => {
    expect(fs.readFileSync(CHUNK, 'utf8')).not.toMatch(/^\s*import\s|\bfrom\s+['"]|require\(/m)
  })
})

describe('umm-dev tapes', () => {
  /** A game with a config, its copy of tape-chunk.ts and the cache above. */
  function game() {
    const root = path.join(tmp, 'game')
    if (!fs.existsSync(root)) {
      fs.mkdirSync(path.join(root, 'src/stats'), { recursive: true })
      fs.writeFileSync(path.join(root, 'package.json'), '{"name":"my-game"}')
      fs.writeFileSync(
        path.join(root, 'umm-dev.config.mjs'),
        'export default { tapes: { cache: "../cache", out: "tapes-out", hz: 30 } }\n',
      )
      fs.copyFileSync(CHUNK, path.join(root, 'src/stats/tape-chunk.ts'))
    }
    return root
  }

  /**
   * The day is the one the pieces above are from, or the command would delete them as old.
   * @param {string[]} argv @param {Record<string, string>} [env] @param {string} [now]
   */
  async function tapes(argv, env = {}, now = '2026-12-18T20:00:00Z') {
    vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] })
    /** @type {string[]} */
    const out = []
    /** @type {string[]} */
    const err = []
    vi.spyOn(console, 'log').mockImplementation((...a) => void out.push(a.join(' ')))
    vi.spyOn(console, 'error').mockImplementation((...a) => void err.push(a.join(' ')))
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
    try {
      const code = await tapesCommand(argv, { cwd: game() })
      return { code, out: out.join('\n'), err: err.join('\n') }
    } finally {
      vi.useRealTimers()
      vi.unstubAllEnvs()
      vi.restoreAllMocks()
    }
  }

  it('lists by default, over the days asked for, at the game’s step rate', async () => {
    const week = await tapes([])
    expect(week.code).toBe(0)
    const lines = week.out.split('\n')
    expect(lines[0]).toMatch(/^id +first piece \(UTC\) +site +build +played +end +pieces +mark$/)
    expect(lines.length).toBe(7)
    // tapes.hz is 30, so 4,200 steps are 2:20.
    expect(lines[1]).toMatch(
      /^aaaaaaaa-0 +2026-12-17 09:15 +site +abc1234 +2:20 +left \(hide\) +5 +score=8400 phase=play$/,
    )
    expect(lines.at(-1)).toBe('4 runs in 2026-12-12..2026-12-18, 2 of them left before the end.')
    const today = await tapes(['list', '--days', '1', '--left'])
    expect(today.out.split('\n').slice(1)).toEqual([
      expect.stringMatching(/^aaaaaaaa-0 +2026-12-18 12:00 .* left \(left\) +2, short/),
      '',
      '3 runs in 2026-12-18..2026-12-18, 1 of them left before the end.',
    ])
    const filtered = await tapes(['--site', 'portal', '--min', '61'])
    expect(filtered.out).toMatch(/\n0 runs in /)
  })

  it('deletes this machine’s copies once they are older than keepDays, and nothing else', async () => {
    const cache = path.join(tmp, 'old-cache')
    const out = path.join(tmp, 'old-out')
    const day = (/** @type {string} */ d) => path.join(cache, 'tapes', d)
    const put = (/** @type {string} */ file, body = '{}') => {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, body)
    }
    for (const d of ['2026-11-01', '2026-11-18', '2026-11-19', '2026-12-18', 'notes'])
      put(path.join(day(d), SID_A, '0-0.json'))
    put(path.join(cache, 'readme.txt'))
    const at = (/** @type {string} */ d) => JSON.stringify({ at: `${d}T10:00:00.000Z` })
    // An old run with its readout, a run still in its days, and one whose tape is gone: its file says.
    put(path.join(out, 'aaaaaaaa-0.json'), at('2026-11-18'))
    put(path.join(out, 'aaaaaaaa-0.txt'))
    put(path.join(out, 'aaaaaaaa-1.json'), at('2026-11-19'))
    put(path.join(out, 'bbbbbbbb-12.webm'))
    fs.utimesSync(
      path.join(out, 'bbbbbbbb-12.webm'),
      new Date('2026-11-02'),
      new Date('2026-11-02'),
    )
    // Not named after a run, however old.
    put(path.join(out, 'session-check.json'), at('2026-01-01'))
    const now = new Date('2026-12-18T20:00:00Z')
    expect(pruneTapes({ cache, out, keepDays: 0, now })).toEqual({ days: [], runs: [] })
    expect(pruneTapes({ cache, out, keepDays: 30, now })).toEqual({
      days: ['2026-11-01', '2026-11-18'],
      runs: ['aaaaaaaa-0', 'bbbbbbbb-12'],
    })
    expect(fs.readdirSync(path.join(cache, 'tapes'))).toEqual(['2026-11-19', '2026-12-18', 'notes'])
    expect(fs.existsSync(path.join(cache, 'readme.txt'))).toBe(true)
    expect(fs.readdirSync(out)).toEqual(['aaaaaaaa-1.json', 'session-check.json'])
    expect(pruneTapes({ cache, out, keepDays: 30, now })).toEqual({ days: [], runs: [] })
    expect(
      pruneTapes({ cache: path.join(tmp, 'none'), out: path.join(tmp, 'none'), keepDays: 30 }),
    ).toEqual({ days: [], runs: [] })
  })

  it('list deletes them before it reads, says so off stdout, and shows no older day', async () => {
    const cache = path.join(tmp, 'aged')
    fs.cpSync(path.join(tmp, 'cache'), cache, { recursive: true })
    const env = { TAPES_CACHE: cache }
    // 2026-12-17 is the thirtieth day back, and then the thirty-first.
    const last = await tapes(['--days', '90'], env, '2027-01-15T12:00:00Z')
    expect(last.err).toBe('')
    expect(last.out).toMatch(/\n4 runs in 2026-12-17\.\.2027-01-15/)
    const after = await tapes(['--days', '90'], env, '2027-01-16T12:00:00Z')
    expect(after.err).toMatch(/^Deleted this machine's tapes older than 30 days: 1 days of pieces/)
    expect(after.out).not.toMatch(/Deleted/)
    expect(after.out).toMatch(/\n3 runs in 2026-12-18\.\.2027-01-16/)
    expect(fs.readdirSync(path.join(cache, 'tapes'))).toEqual(['2026-12-18'])
  })

  it('get writes each run named and prints its path, and fails on one it cannot find', async () => {
    const got = await tapes(['get', 'bbbbbbbb-0', 'bbbbbbbb-1'])
    expect(got.code).toBe(0)
    expect(got.out.split('\n')).toEqual([
      path.join('tapes-out', 'bbbbbbbb-0.json'),
      path.join('tapes-out', 'bbbbbbbb-1.json'),
    ])
    const tape = JSON.parse(
      fs.readFileSync(path.join(game(), 'tapes-out', 'bbbbbbbb-0.json'), 'utf8'),
    )
    expect(tape).toMatchObject({ id: 'bbbbbbbb-0', head: { seed: 40, mode: 'plain' }, width: 5 })

    const mixed = await tapes(['get', 'nobody-0', `${SID_C}-0`, 'aaaaaaaa-0'])
    expect(mixed.code).toBe(1)
    expect(mixed.out).toBe(path.join('tapes-out', 'aaaaaaaa-0.json'))
    expect(mixed.err).toMatch(/no run nobody-0/)
    expect(mixed.err).toMatch(/aaaaaaaa-0 names 2 runs/)
    expect((await tapes(['get'])).code).toBe(2)
  })

  it('TAPES_CACHE replaces the cache folder', async () => {
    const empty = await tapes(['list'], { TAPES_CACHE: path.join(tmp, 'empty') })
    expect(empty.code).toBe(0)
    expect(empty.out).toMatch(/\n0 runs in /)
    expect(
      tapesPaths({ ...TAPES_DEFAULTS, root: path.join(tmp, 'game') }, { TAPES_CACHE: 'elsewhere' }),
    ).toEqual({
      cache: path.join(tmp, 'game', 'elsewhere'),
      out: path.join(tmp, 'game', 'captures', 'tapes'),
      chunk: path.join(tmp, 'game', 'src', 'stats', 'tape-chunk.ts'),
      worker: path.join(tmp, 'game', 'worker', 'stats', 'index.ts'),
    })
    expect(tapesPaths({ ...TAPES_DEFAULTS, root: path.join(tmp, 'game') }, {}).cache).toBe(
      path.join(tmp, 'game', 'dist-tapes'),
    )
  })

  it('refuses what it cannot run: a bad option, an unknown subcommand, a pull with no bucket', async () => {
    expect((await tapes(['--days', 'many'])).code).toBe(2)
    expect((await tapes(['--days', '0'])).code).toBe(2)
    expect((await tapes(['--port', '70000', 'sink'])).code).toBe(2)
    expect((await tapes(['watch', 'aaaaaaaa-0'])).code).toBe(2)
    expect((await tapes(['list', 'extra'])).code).toBe(2)
    const pull = await tapes(['pull'])
    expect(pull.code).toBe(2)
    expect(pull.err).toMatch(/set tapes\.bucket/)
    const help = await tapes(['--help'])
    expect(help.code).toBe(0)
    for (const word of ['sink', 'pull', 'list', 'get', '--port', '--days', '--site', '--left'])
      expect(help.out).toContain(word)
    expect(help.out).toContain('--min')
    expect(help.out).toContain('TAPES_CACHE')
  })
})

describe('the sink', () => {
  it('runs the game’s own Worker under node, and keeps only tapes', async () => {
    // Inside this repo's node_modules, so the game's vite resolves to the installed one with no
    // link to clean up. The folder is removed at the end.
    const root = fs.mkdtempSync(path.join(ROOT, 'node_modules', '.tapes-sink-'))
    made.push(root)
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"my-game"}')
    fs.cpSync(RUNTIME, path.join(root, 'src/stats'), { recursive: true })
    fs.mkdirSync(path.join(root, 'worker/stats'), { recursive: true })
    // A game's Worker: tapes on /tape, play stats on /, and a dev server's origin let in.
    fs.writeFileSync(
      path.join(root, 'worker/stats/index.ts'),
      `import { TAPE_PATH, tapeWorker } from '../../src/stats/tape-worker'
import { type StatsEnv, statsWorker } from '../../src/stats/worker'

const SITES = [{ site: 'playtest', hosts: ['playtest.invalid'] }]
const LOCAL = /^http:\\/\\/(localhost|127\\.0\\.0\\.1)(:\\d+)?$/
const stats = statsWorker({
  name: 'my-game',
  spec: { version: 1, meta: () => ({}), event: (r) => (r.e === 'start' ? { e: 'start' } : null) },
  sites: SITES,
})
const tapes = tapeWorker<{ seed: number }>({
  sites: SITES,
  head: (raw) => {
    const seed = (raw as { seed?: unknown } | null)?.seed
    return typeof seed === 'number' ? { seed } : null
  },
})

export default {
  async fetch(req: Request, env: StatsEnv): Promise<Response> {
    const to = new URL(req.url).pathname === TAPE_PATH ? tapes : stats
    if (!LOCAL.test(req.headers.get('Origin') ?? '')) return to.fetch(req, env)
    const headers = new Headers(req.headers)
    headers.set('Origin', 'https://playtest.invalid')
    return to.fetch(new Request(req, { headers }), env)
  },
}
`,
    )
    // One run's pieces, as a page would send them.
    const from = path.join(tmp, 'for-sink')
    await record(from, {
      sid: SID_A,
      origin: 'https://game.example',
      at: '2026-12-18T09:00:00Z',
      secs: 6,
    })
    const dir = path.join(from, 'tapes', '2026-12-18', SID_A)
    const bodies = fs
      .readdirSync(dir)
      .sort()
      .map((f) => {
        const {
          at: _at,
          site: _site,
          ...piece
        } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
        return JSON.stringify(piece)
      })
    expect(bodies.length).toBe(2)

    const kept = path.join(tmp, 'sink-cache')
    /** @type {string[]} */
    const lines = []
    const sink = await startSink({
      root,
      worker: path.join(root, 'worker/stats/index.ts'),
      cache: kept,
      port: 0,
      hz: 60,
      log: (line) => lines.push(line),
    })
    try {
      expect(sink.url).toBe(`http://localhost:${sink.port}/tape`)
      const post = (/** @type {string} */ body, origin = 'http://localhost:5173', url = sink.url) =>
        fetch(url, { method: 'POST', headers: { Origin: origin }, body })
      for (const body of bodies) expect((await post(body)).status).toBe(204)
      expect(lines).toEqual([
        'aaaaaaaa-0 piece 0: 300 steps, tick, at 0:05',
        'aaaaaaaa-0 piece 1: 60 steps, hide, at 0:06',
      ])
      const refused = await post(String(bodies[0]).replace(SID_A, 'nobody'))
      expect([refused.status, await refused.text()]).toEqual([400, 'bad sid'])
      expect((await post(String(bodies[0]), 'https://example.com')).status).toBe(403)
      expect(lines.slice(2)).toEqual([
        'refused (400): bad sid',
        'refused (403): origin not allowed',
      ])
      const options = await fetch(sink.url, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' },
      })
      expect(options.status).toBe(204)
      // A play stats batch goes through the Worker too, and the sink drops what it would keep.
      const batch = JSON.stringify({
        v: 1,
        sid: SID_A,
        seq: 0,
        build: 'abc1234',
        events: [{ e: 'start', t: 1, dev: 'keyboard' }],
      })
      expect(
        (await post(batch, 'http://localhost:5173', sink.url.replace('/tape', '/'))).status,
      ).toBe(204)
      expect(lines.length).toBe(4)
      expect(fs.readdirSync(kept)).toEqual(['tapes'])
    } finally {
      await sink.close()
    }
    // What it kept is a run the list reads, with the head the game's check kept.
    const runs = runsOnDisk(kept, null, chunk)
    expect(runs.map((r) => [r.id, r.site, r.pieces.length])).toEqual([
      ['aaaaaaaa-0', 'playtest', 2],
    ])
    const tape = tapeFile(/** @type {any} */ (runs[0]), chunk)
    if (typeof tape === 'string') throw new Error(tape)
    expect(tape.head).toEqual({ seed: 40 })
    expect(tape.marks.at(-1)).toMatchObject({ tick: 360, cmds: 1 })
  }, 30_000)

  it('says what is missing when the game has no such Worker', async () => {
    await expect(
      startSink({
        root: tmp,
        worker: path.join(tmp, 'worker/stats/index.ts'),
        cache: tmp,
        port: 0,
        hz: 60,
      }),
    ).rejects.toThrow(/set tapes\.worker/)
  })
})

describe('reading the bucket', () => {
  it('hasRemote looks the remote’s name up in rclone’s list', () => {
    /** @type {string[][]} */
    const calls = []
    const run = (/** @type {string} */ cmd, /** @type {string[]} */ args) => {
      calls.push([cmd, ...args])
      return 'other:\nmy-remote:\r\n'
    }
    expect(hasRemote('my-remote', run)).toBe(true)
    expect(hasRemote('my-remote:my-bucket', run)).toBe(true)
    expect(hasRemote('my', run)).toBe(false)
    expect(hasRemote('', run)).toBe(false)
    expect(calls[0]).toEqual(['rclone', 'listremotes'])
    // No rclone on the machine.
    expect(
      hasRemote('my-remote', () => {
        throw new Error('ENOENT')
      }),
    ).toBe(false)
  })

  it('pullDaysApi lists each day’s prefix, page by page, and fetches what the cache lacks', async () => {
    const bucket = new Map([
      ['tapes/2026-12-17/aaaa/000-0000.json', '{"seq":0}'],
      ['tapes/2026-12-17/aaaa/000-0001.json', '{"seq":1}'],
      ['tapes/2026-12-18/bb bb/000-0000.json', '{"seq":0}'],
    ])
    /** @type {string[]} */
    const asked = []
    const fake = /** @type {typeof fetch} */ (
      async (input, init) => {
        const url = new URL(String(input))
        asked.push(`${url.pathname}${url.search}`)
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tok')
        const base = '/client/v4/accounts/acct/r2/buckets/my-bucket/objects'
        if (url.pathname === base) {
          const prefix = url.searchParams.get('prefix') ?? ''
          const keys = [...bucket.keys()].filter((k) => k.startsWith(prefix))
          // One key a page, to walk the cursor.
          const at = Number(url.searchParams.get('cursor') ?? 0)
          return Response.json({
            success: true,
            result: keys.slice(at, at + 1).map((key) => ({ key })),
            result_info: { is_truncated: at + 1 < keys.length, cursor: String(at + 1) },
          })
        }
        const key = decodeURIComponent(url.pathname.slice(base.length + 1))
        const body = bucket.get(key)
        return body === undefined ? new Response('', { status: 404 }) : new Response(body)
      }
    )
    const dir = path.join(tmp, 'api-cache')
    const o = { account: 'acct', token: 'tok', bucket: 'my-bucket', cache: dir, fetch: fake }
    const days = ['tapes/2026-12-16', 'tapes/2026-12-17', 'tapes/2026-12-18']
    expect(await pullDaysApi({ ...o, days })).toEqual(['tapes/2026-12-17', 'tapes/2026-12-18'])
    expect(fs.readFileSync(path.join(dir, 'tapes/2026-12-17/aaaa/000-0001.json'), 'utf8')).toBe(
      '{"seq":1}',
    )
    expect(fs.existsSync(path.join(dir, 'tapes/2026-12-18/bb bb/000-0000.json'))).toBe(true)
    expect(asked.some((a) => a.endsWith('/tapes/2026-12-18/bb%20bb/000-0000.json'))).toBe(true)
    // A second pull lists again and fetches nothing it has.
    asked.length = 0
    await pullDaysApi({ ...o, days })
    expect(asked.every((a) => a.includes('?prefix='))).toBe(true)
    expect(asked.length).toBe(4)

    const denied = /** @type {typeof fetch} */ (
      async () => Response.json({ success: false, errors: [{ message: 'Authentication error' }] })
    )
    await expect(pullDaysApi({ ...o, days, fetch: denied })).rejects.toThrow(
      'listing tapes/2026-12-16: Authentication error',
    )
  })
})
