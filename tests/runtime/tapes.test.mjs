/**
 * runtime/stats/tape-*.ts in node: a stand-in recorder cut into pieces on a clock the test moves,
 * the piece's check, the pieces joined back, and the Worker against a fake bucket. The files are
 * TypeScript, which Vitest transforms; the path is built at run time so this repo's own typecheck
 * leaves them to runtime/tsconfig.json.
 */
import { describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const chunkFile = await load('stats/tape-chunk.ts')
const {
  base64Length,
  base64ToBytes,
  bytesToBase64,
  CHUNK_MAX_BYTES,
  CHUNK_MAX_CMDS,
  CHUNK_MAX_TICK_BYTES,
  CHUNK_VERSION,
  chunkKey,
  joinChunks,
  parseChunk,
} = chunkFile
const { createTapeUploader } = await load('stats/tape-upload.ts')
const { TAPE_PATH, tapeWorker } = await load('stats/tape-worker.ts')

const SID = '0123456789abcdef0123456789abcdef'
const HZ = 60

/** A game's check of a head: a seed and a mode, and nothing else kept. */
const headOf = (/** @type {any} */ raw) =>
  typeof raw === 'object' && raw !== null && Number.isInteger(raw.seed) && raw.mode === 'plain'
    ? { seed: raw.seed, mode: raw.mode }
    : null

/**
 * A stand-in for a game's tape writer and its adapter in one: `step()` writes `width` bytes,
 * `cmd()` a choice at the step count so far.
 * @param {number} [width]
 * @param {unknown} [head]
 */
function recorder(width = 3, head = { seed: 7, mode: 'plain' }) {
  /** @type {number[]} */
  const bytes = []
  /** @type {number[][]} */
  const cmds = []
  let n = 0
  return {
    sim: 'sim.1',
    width,
    head: () => head,
    steps: () => n,
    cmds: () => cmds.length,
    cut: (/** @type {number} */ fromSteps, /** @type {number} */ fromCmds) => ({
      ticks: Uint8Array.from(bytes.slice(fromSteps * width)),
      cmds: cmds.slice(fromCmds).map((c) => [...c]),
    }),
    step() {
      for (let i = 0; i < width; i++) bytes.push((n * 31 + i * 7) & 255)
      n++
    },
    cmd(/** @type {number[]} */ ...rest) {
      cmds.push([n, ...rest])
    },
    bytes,
    list: cmds,
  }
}

/** @typedef {ReturnType<typeof recorder>} Recorder */
/** @typedef {{ tick: number, score: number, phase: string }} World */

/** @returns {World} */
const world = () => ({ tick: 0, score: 0, phase: 'play' })

/**
 * A page's uploader on a clock the test moves, keeping what it sends.
 * @param {Record<string, unknown>} [over]
 */
function page(over = {}) {
  /** @type {string[]} */
  const sent = []
  let frames = 0
  const up = createTapeUploader({
    sid: SID,
    build: 'abc1234',
    now: () => frames / HZ,
    send: (/** @type {string} */ body) => sent.push(body),
    markOf: (/** @type {World} */ w) => ({ tick: w.tick, score: w.score, phase: w.phase }),
    first: 5,
    every: 20,
    ...over,
  })
  return {
    up,
    sent,
    pieces: () => sent.map((s) => parseChunk(JSON.parse(s), headOf)),
    tick: (/** @type {number} */ secs) => {
      frames += Math.round(secs * HZ)
    },
    /**
     * `secs` of play: a step a frame, a choice every hundred steps.
     * @param {Recorder} rec @param {World} w @param {number} secs
     */
    play(rec, w, secs) {
      // The frame the run takes the screen, before its first step: the schedule starts here.
      up.frame(rec, w, false)
      for (let n = 0; n < secs * HZ; n++) {
        if (w.tick > 0 && w.tick % 100 === 0) rec.cmd(2, w.tick % 7)
        rec.step()
        w.tick++
        w.score += 3
        frames++
        up.frame(rec, w, false)
      }
    },
  }
}

describe('the uploader', () => {
  it('cuts a run on schedule, and its pieces join back into the same tape', () => {
    const p = page()
    const rec = recorder()
    const w = world()
    p.play(rec, w, 70)
    // One at 5 s, then every 20: 5, 25, 45, 65.
    expect(p.up.sent).toBe(4)
    // The player closes the tab: what the tape gained since goes at once, and only once.
    p.up.hide()
    p.up.hide()
    expect(p.sent.length).toBe(5)
    const pieces = p.pieces()
    expect(pieces.map((/** @type {any} */ c) => [c.seq, c.why, c.from, c.steps])).toEqual([
      [0, 'tick', 0, 300],
      [1, 'tick', 300, 1200],
      [2, 'tick', 1500, 1200],
      [3, 'tick', 2700, 1200],
      [4, 'hide', 3900, 300],
    ])
    expect(pieces[0].head).toEqual({ seed: 7, mode: 'plain' })
    expect(pieces[1]).not.toHaveProperty('head')
    expect(pieces[0]).toMatchObject({ v: 2, sid: SID, build: 'abc1234', sim: 'sim.1', width: 3 })
    expect(pieces[1].mark).toEqual({ tick: 1500, score: 4500, phase: 'play' })
    for (const s of p.sent) expect(s.length).toBeLessThan(CHUNK_MAX_BYTES / 4)

    // Out of order, and one sent twice: the same tape.
    const t = joinChunks([pieces[3], pieces[0], pieces[4], pieces[1], pieces[1], pieces[2]])
    expect(t).toMatchObject({
      sid: SID,
      build: 'abc1234',
      sim: 'sim.1',
      run: 0,
      head: { seed: 7, mode: 'plain' },
      width: 3,
      why: 'hide',
      short: false,
    })
    expect(Array.from(t.ticks)).toEqual(rec.bytes)
    expect(t.cmds).toEqual(rec.list)
    expect(rec.list.length).toBe(41)
    // Each mark says how many choices had been made by its cut.
    expect(t.marks.map((/** @type {any} */ m) => [m.tick, m.cmds])).toEqual([
      [300, 2],
      [1500, 14],
      [2700, 26],
      [3900, 38],
      [4200, 41],
    ])
    expect(t.marks.at(-1)).toEqual({ tick: 4200, score: 12600, phase: 'play', cmds: 41 })
  })

  it('a missing piece stops the tape there, and says so', () => {
    const p = page()
    const rec = recorder()
    p.play(rec, world(), 70)
    p.up.hide()
    const pieces = p.pieces()
    const holed = joinChunks([pieces[0], pieces[1], pieces[3], pieces[4]])
    expect(holed.short).toBe(true)
    expect(holed.why).toBe('left')
    expect(holed.marks.length).toBe(2)
    expect(Array.from(holed.ticks)).toEqual(rec.bytes.slice(0, 1500 * 3))
    expect(holed.cmds).toEqual(rec.list.slice(0, 14))
    expect(joinChunks([pieces[1]])).toBe('no first piece')
    expect(joinChunks([])).toBe('no first piece')
    // A piece of another width or another sim does not fit either.
    expect(joinChunks([pieces[0], { ...pieces[1], sim: 'sim.2' }]).short).toBe(true)
    expect(joinChunks([pieces[0], { ...pieces[1], width: 4 }]).marks.length).toBe(1)
  })

  it('says a run ended once, again when an endless run ends again, and closes one left for another', () => {
    const p = page()
    const a = recorder()
    const wa = world()
    p.play(a, wa, 12)
    wa.phase = 'lost'
    p.up.frame(a, wa, true)
    p.up.frame(a, wa, true)
    p.up.hide()
    expect(p.pieces().map((/** @type {any} */ c) => [c.run, c.seq, c.why, c.steps])).toEqual([
      [0, 0, 'tick', 300],
      [0, 1, 'end', 420],
    ])
    expect(p.pieces()[1].mark.phase).toBe('lost')
    // An endless run plays on after its end, and ends a second time.
    wa.phase = 'play'
    p.play(a, wa, 3)
    wa.phase = 'lost'
    p.up.frame(a, wa, true)
    p.up.frame(a, wa, true)
    expect(p.pieces().map((/** @type {any} */ c) => [c.seq, c.why, c.steps])).toEqual([
      [0, 'tick', 300],
      [1, 'end', 420],
      [2, 'end', 180],
    ])
    const whole = joinChunks(p.pieces())
    expect(whole.why).toBe('end')
    expect(Array.from(whole.ticks)).toEqual(a.bytes)

    // Another source is the session's second run. It is left for the title after eight seconds.
    const b = recorder(3, { seed: 8, mode: 'plain' })
    const wb = world()
    p.play(b, wb, 8)
    p.up.frame(null, wb, false)
    const last = p.pieces().slice(3)
    expect(last.map((/** @type {any} */ c) => [c.run, c.seq, c.why, c.mark.tick])).toEqual([
      [1, 0, 'tick', 300],
      [1, 1, 'left', 480],
    ])
    expect(last[0].head).toEqual({ seed: 8, mode: 'plain' })
    // Nothing on screen: nothing more goes.
    p.tick(100)
    p.up.frame(null, wb, false)
    p.up.hide()
    expect(p.up.sent).toBe(5)
  })

  it('closes a run with "left" when the next one starts straight away', () => {
    const p = page()
    const a = recorder()
    const wa = world()
    p.play(a, wa, 2)
    const b = recorder()
    const wb = world()
    p.play(b, wb, 1)
    p.up.hide()
    expect(p.pieces().map((/** @type {any} */ c) => [c.run, c.seq, c.why, c.steps])).toEqual([
      [0, 0, 'left', 120],
      [1, 0, 'hide', 60],
    ])
  })

  it('sends nothing for an untouched run, and a run left before its first piece still goes', () => {
    const p = page()
    const rec = recorder()
    const w = world()
    p.up.frame(rec, w, false)
    p.up.hide()
    // Over before a step was run: there is nothing to say.
    p.up.frame(rec, w, true)
    p.up.frame(null, w, false)
    expect(p.up.sent).toBe(0)
    const again = recorder()
    const w2 = world()
    p.play(again, w2, 2)
    p.up.hide()
    expect(p.pieces().map((/** @type {any} */ c) => [c.run, c.seq, c.why, c.steps])).toEqual([
      [1, 0, 'hide', 120],
    ])
  })

  it('reads the mark from the world of the last frame, when a game makes a new one each frame', () => {
    const p = page()
    const rec = recorder()
    p.up.frame(rec, { tick: 0, score: 0, phase: 'play' }, false)
    for (let n = 1; n <= 6 * HZ; n++) {
      rec.step()
      p.tick(1 / HZ)
      p.up.frame(rec, { tick: n, score: n * 2, phase: 'play' }, false)
    }
    p.up.hide()
    expect(p.pieces().map((/** @type {any} */ c) => c.mark)).toEqual([
      { tick: 300, score: 600, phase: 'play' },
      { tick: 360, score: 720, phase: 'play' },
    ])
  })

  it.each([1, 5, 64])('carries steps of %i bytes', (width) => {
    const p = page()
    const rec = recorder(width)
    p.play(rec, world(), 6)
    p.up.hide()
    const pieces = p.pieces()
    expect(pieces.map((/** @type {any} */ c) => [c.width, c.steps])).toEqual([
      [width, 300],
      [width, 60],
    ])
    expect(pieces[0].ticks.length).toBe(base64Length(300 * width))
    const t = joinChunks(pieces)
    expect(t.width).toBe(width)
    expect(t.ticks.length).toBe(360 * width)
    expect(Array.from(t.ticks)).toEqual(rec.bytes)
  })

  it('drops a run when stop says so, and carries on with the next', () => {
    let stopped = false
    /** @type {unknown[]} */
    const asked = []
    const p = page({
      stop: (/** @type {unknown} */ source) => {
        asked.push(source)
        return stopped
      },
    })
    const rec = recorder()
    const w = world()
    p.play(rec, w, 6)
    expect(p.up.sent).toBe(1)
    expect(asked).toEqual([rec])
    stopped = true
    p.play(rec, w, 30)
    p.up.hide()
    p.up.frame(rec, w, true)
    expect(p.up.sent).toBe(1)
    // Dropped for good: stop is not asked again, and a later no changes nothing.
    stopped = false
    p.play(rec, w, 30)
    p.up.hide()
    expect(p.up.sent).toBe(1)
    expect(asked.length).toBe(2)
    const next = recorder()
    p.play(next, world(), 6)
    expect(p.pieces().map((/** @type {any} */ c) => [c.run, c.seq])).toEqual([
      [0, 0],
      [1, 0],
    ])
  })

  it('stops a run whose piece would break a limit, and never throws', () => {
    // Too many step bytes: 12,001 steps of 3 bytes before the first cut.
    const long = page({ first: 1000 })
    const rec = recorder()
    const w = world()
    for (let n = 0; n < CHUNK_MAX_TICK_BYTES / 3 + 1; n++) rec.step()
    w.tick = rec.steps()
    long.up.frame(rec, w, false)
    expect(() => long.up.hide()).not.toThrow()
    expect(long.up.sent).toBe(0)
    // Nothing more of that run goes, however little it gains.
    long.play(rec, w, 30)
    long.up.frame(rec, w, true)
    expect(long.up.sent).toBe(0)
    // Exactly the limit goes, and the Worker's check takes it.
    const full = page({ first: 1000 })
    const edge = recorder()
    const we = world()
    for (let n = 0; n < CHUNK_MAX_TICK_BYTES / 3; n++) edge.step()
    we.tick = edge.steps()
    full.up.frame(edge, we, false)
    full.up.hide()
    expect(full.up.sent).toBe(1)
    expect(full.pieces()[0].steps).toBe(12_000)
    expect(full.sent[0]?.length).toBeLessThan(CHUNK_MAX_BYTES)

    // Too many choices.
    const busy = page()
    const many = recorder()
    many.step()
    for (let n = 0; n <= CHUNK_MAX_CMDS; n++) many.cmd(1)
    busy.up.frame(many, { tick: 1, score: 0, phase: 'play' }, false)
    busy.up.hide()
    expect(busy.up.sent).toBe(0)

    // A head so long that the body passes what the Worker reads.
    const fat = page()
    const big = recorder(3, { seed: 1, mode: 'plain', note: 'x'.repeat(CHUNK_MAX_BYTES) })
    const wf = world()
    fat.play(big, wf, 6)
    fat.up.hide()
    expect(fat.up.sent).toBe(0)

    // A width that is not one, and a source whose bytes and counts disagree.
    for (const bad of [0, 65, 1.5]) {
      const q = page()
      const r = recorder(3)
      r.width = bad
      q.play(r, world(), 1)
      q.up.hide()
      expect(q.up.sent, String(bad)).toBe(0)
    }
    const off = page()
    const liar = recorder()
    liar.cut = () => ({ ticks: new Uint8Array(4), cmds: [] })
    off.play(liar, world(), 1)
    off.up.hide()
    expect(off.up.sent).toBe(0)
  })

  it('survives a source, a markOf or a send that throws', () => {
    const p = page()
    const rec = recorder()
    const w = world()
    rec.cut = () => {
      throw new Error('broken recorder')
    }
    expect(() => p.play(rec, w, 6)).not.toThrow()
    expect(() => p.up.hide()).not.toThrow()
    expect(p.up.sent).toBe(0)

    const q = page({
      markOf: () => {
        throw new Error('no mark')
      },
    })
    expect(() => q.play(recorder(), world(), 6)).not.toThrow()
    expect(q.up.sent).toBe(0)

    const r = page({
      send: () => {
        throw new Error('offline')
      },
    })
    expect(() => r.play(recorder(), world(), 30)).not.toThrow()
    // A send that fails still counts: the piece is gone, and the next one follows it.
    expect(r.up.sent).toBe(2)
  })
})

describe('parseChunk', () => {
  /** A good first piece, as plain data. */
  const good = () => {
    const p = page()
    p.play(recorder(), world(), 6)
    return /** @type {Record<string, any>} */ (JSON.parse(/** @type {string} */ (p.sent[0])))
  }
  const bad = (/** @type {Record<string, unknown>} */ over) =>
    parseChunk({ ...good(), ...over }, headOf)

  it('rebuilds a good piece from the fields it knows', () => {
    const g = good()
    expect(parseChunk(g, headOf)).toEqual(g)
    expect(Object.keys(g).sort()).toEqual(
      'build cmds from head mark run seq sid sim steps ticks v why width'.split(' '),
    )
    // A field a client adds is not kept, at the top or in the head.
    const kept = parseChunk(
      { ...g, name: 'someone', ip: '1.2.3.4', head: { ...g.head, email: 'a@b.c' } },
      headOf,
    )
    expect(kept).toEqual(g)
    expect(kept).not.toHaveProperty('ip')
    expect(kept.head).not.toHaveProperty('email')
  })

  it('refuses a piece that is not one, with the reason', () => {
    const g = good()
    expect(parseChunk([g], headOf)).toBe('not a piece')
    expect(parseChunk(null, headOf)).toBe('not a piece')
    expect(parseChunk('piece', headOf)).toBe('not a piece')
    expect(bad({ v: 1 })).toBe('bad version')
    expect(CHUNK_VERSION).toBe(2)
    expect(bad({ sid: 'me' })).toBe('bad sid')
    expect(bad({ sid: SID.toUpperCase() })).toBe('bad sid')
    expect(bad({ build: 'a b' })).toBe('bad build')
    expect(bad({ build: '' })).toBe('bad build')
    expect(bad({ sim: 'x'.repeat(65) })).toBe('bad sim')
    expect(bad({ run: 1000 })).toBe('bad count')
    expect(bad({ run: -1 })).toBe('bad count')
    expect(bad({ seq: 10_000 })).toBe('bad count')
    expect(bad({ seq: 0.5 })).toBe('bad count')
    expect(bad({ width: 0 })).toBe('bad width')
    expect(bad({ width: 65 })).toBe('bad width')
    expect(bad({ width: 1.5 })).toBe('bad width')
    expect(bad({ width: undefined })).toBe('bad width')
    expect(bad({ steps: -1 })).toBe('bad steps')
    expect(bad({ steps: 1.5 })).toBe('bad steps')
    expect(bad({ from: -1 })).toBe('bad steps')
    expect(bad({ steps: 12_001 })).toBe('bad steps')
    // The limit is on steps times width, so fewer steps fit at a greater width.
    expect(bad({ steps: 563, width: 64 })).toBe('bad steps')
    expect(bad({ ticks: `${g.ticks}`.replace(/^./, '*') })).toBe('bad ticks')
    expect(bad({ ticks: 7 })).toBe('bad ticks')
    expect(bad({ steps: 1 })).toBe('bad length')
    expect(bad({ width: 4 })).toBe('bad length')
    expect(bad({ why: 'because' })).toBe('bad why')
    expect(bad({ why: undefined })).toBe('bad why')
    expect(bad({ cmds: 'none' })).toBe('bad cmds')
    expect(bad({ cmds: Array.from({ length: CHUNK_MAX_CMDS + 1 }, () => [0, 1]) })).toBe('bad cmds')
    expect(bad({ mark: { ...g.mark, tick: 1 } })).toBe('bad mark')
    expect(bad({ mark: undefined })).toBe('bad mark')
    expect(bad({ mark: [300] })).toBe('bad mark')
    expect(bad({ head: undefined })).toBe('bad head')
    // A later piece carries no head, and the first starts at step 0.
    expect(bad({ seq: 1 })).toBe('bad head')
    expect(bad({ from: 5, mark: { ...g.mark, tick: 305 }, cmds: [] })).toBe('bad head')
    expect(parseChunk(g, () => null)).toBe('head refused')
    expect(bad({ head: { seed: 'seven', mode: 'plain' } })).toBe('head refused')
    // The game's check is not asked about a later piece.
    const { head: _h, ...first } = g
    const later = { ...first, seq: 1 }
    expect(parseChunk(later, () => null)).toEqual(later)
  })

  it('takes choices of 2 to 8 whole numbers, in step order within the piece', () => {
    const g = good()
    const ok = (/** @type {unknown} */ cmds) => parseChunk({ ...g, cmds }, headOf).cmds
    expect(ok([])).toEqual([])
    expect(
      ok([
        [0, 0],
        [0, 1_000_000],
        [150, 1, 2, 3, 4, 5, 6, 7],
        [300, 9],
      ]),
    ).toEqual([
      [0, 0],
      [0, 1_000_000],
      [150, 1, 2, 3, 4, 5, 6, 7],
      [300, 9],
    ])
    for (const cmds of [
      [[5]],
      [[5, 1, 2, 3, 4, 5, 6, 7, 8]],
      [5, 1],
      [[5.5, 1]],
      [[5, 1.5]],
      [[5, -1]],
      [[5, 1_000_001]],
      [[5, '1']],
      [[301, 1]],
      [[-1, 1]],
      [
        [10, 1],
        [9, 1],
      ],
    ])
      expect(bad({ cmds }), JSON.stringify(cmds)).toBe('bad cmd')
    // A later piece's choices count steps from the run's start, not the piece's.
    const { head: _h, ...rest } = g
    const later = { ...rest, seq: 1, from: 300, mark: { ...g.mark, tick: 600 } }
    expect(parseChunk({ ...later, cmds: [[299, 1]] }, headOf)).toBe('bad cmd')
    expect(parseChunk({ ...later, cmds: [[300, 1]] }, headOf).cmds).toEqual([[300, 1]])
  })

  it('takes a mark of up to 12 short values, and rebuilds it', () => {
    const g = good()
    const mark = (/** @type {Record<string, unknown>} */ m) => {
      const out = parseChunk({ ...g, mark: { tick: 300, ...m } }, headOf)
      return typeof out === 'string' ? out : out.mark
    }
    expect(mark({})).toEqual({ tick: 300 })
    expect(mark({ gold: -2.5, phase: 'won', where: 'Room 2: north-east_3.b' })).toEqual({
      tick: 300,
      gold: -2.5,
      phase: 'won',
      where: 'Room 2: north-east_3.b',
    })
    const eleven = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, i]))
    expect(mark(eleven)).toEqual({ tick: 300, ...eleven })
    expect(mark({ ...eleven, more: 1 })).toBe('bad mark')
    expect(mark({ aB3456789012345x: 1 })).toEqual({ tick: 300, aB3456789012345x: 1 })
    for (const m of [
      { Gold: 1 },
      { '9lives': 1 },
      { a_b: 1 },
      { 'a-b': 1 },
      { aB3456789012345xy: 1 },
      { '': 1 },
      { gold: Number.POSITIVE_INFINITY },
      { gold: Number.NaN },
      { gold: null },
      { gold: true },
      { gold: [1] },
      { gold: { n: 1 } },
      { phase: 'x'.repeat(25) },
      { phase: 'a,b' },
      { phase: '<b>' },
      { phase: 'line\nbreak' },
      // `joinChunks` writes the count of choices under this key.
      { cmds: 3 },
    ])
      expect(mark(m), JSON.stringify(m)).toBe('bad mark')
    expect(mark({ phase: 'x'.repeat(24) })).toEqual({ tick: 300, phase: 'x'.repeat(24) })
    expect(mark({ tick: 299 })).toBe('bad mark')
    expect(mark({ tick: '300' })).toBe('bad mark')
    // Rebuilt, not passed through: the kept mark is a new plain object.
    const sent = JSON.parse('{"tick":300,"score":1,"__proto__":{"admin":1}}')
    expect(parseChunk({ ...g, mark: sent }, headOf)).toBe('bad mark')
    const own = { tick: 300, score: 1 }
    expect(parseChunk({ ...g, mark: own }, headOf).mark).not.toBe(own)
  })

  it('reads steps of any width from 1 to 64, up to 36,000 bytes a piece', () => {
    const g = good()
    for (const [width, steps] of [
      [1, 36_000],
      [3, 12_000],
      [64, 562],
    ]) {
      const piece = {
        ...g,
        width,
        steps,
        ticks: bytesToBase64(new Uint8Array(/** @type {number} */ (steps) * Number(width))),
        mark: { tick: steps },
        cmds: [],
      }
      const out = parseChunk(piece, headOf)
      expect(out, `${width}`).toMatchObject({ width, steps })
      expect(JSON.stringify(out).length).toBeLessThan(CHUNK_MAX_BYTES)
      expect(parseChunk({ ...piece, steps: Number(steps) + 1 }, headOf)).toBe('bad steps')
    }
  })

  it('base64 goes both ways, and a key names the day, the session, the run and the piece', () => {
    const bytes = Uint8Array.from([0, 255, 128, 3, 4])
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)) ?? [])).toEqual(Array.from(bytes))
    const long = Uint8Array.from({ length: 20_000 }, (_, i) => i & 255)
    expect(bytesToBase64(long)).toBe(Buffer.from(long).toString('base64'))
    expect(bytesToBase64(long).length).toBe(base64Length(20_000))
    expect(base64ToBytes('*')).toBeNull()
    expect(chunkKey({ sid: SID, run: 12, seq: 3 }, new Date('2026-12-18T23:59:00Z'))).toBe(
      `tapes/2026-12-18/${SID}/012-0003.json`,
    )
  })
})

describe('tapeWorker', () => {
  const SITES = [{ site: 'site', hosts: ['game.example'] }]
  const ORIGIN = 'https://game.example'

  function setup() {
    /** @type {Map<string, { body: string, opts: unknown }>} */
    const kept = new Map()
    const env = {
      STATS: {
        put: async (
          /** @type {string} */ key,
          /** @type {string} */ body,
          /** @type {unknown} */ opts,
        ) => {
          kept.set(key, { body, opts })
        },
      },
    }
    const worker = tapeWorker({
      sites: SITES,
      head: headOf,
      now: () => new Date('2026-12-18T10:30:00Z'),
    })
    /**
     * @param {string | null} body
     * @param {{ origin?: string | null, method?: string, headers?: Record<string, string> }} [o]
     * @returns {Promise<Response>}
     */
    const send = (body, o = {}) => {
      /** @type {Record<string, string>} */
      const headers = { 'User-Agent': 'Mozilla/5.0 Chrome/140.0', ...o.headers }
      const origin = o.origin === undefined ? ORIGIN : o.origin
      if (origin) headers.Origin = origin
      const method = o.method ?? 'POST'
      return worker.fetch(
        new Request(`https://stats.example${TAPE_PATH}`, {
          method,
          headers,
          ...(method === 'POST' ? { body } : {}),
        }),
        env,
      )
    }
    return { kept, send }
  }

  /** Two pieces of one run, as the page sent them. */
  const bodies = () => {
    const p = page()
    p.play(recorder(3, { seed: 7, mode: 'plain', extra: 'dropped' }), world(), 6)
    p.up.hide()
    return /** @type {[string, string]} */ (p.sent)
  }

  it('keeps a piece under tapes/, with when and from where and nothing else', async () => {
    const { kept, send } = setup()
    const [first, second] = bodies()
    const res = await send(first)
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect((await send(second)).status).toBe(204)
    expect([...kept.keys()]).toEqual([
      `tapes/2026-12-18/${SID}/000-0000.json`,
      `tapes/2026-12-18/${SID}/000-0001.json`,
    ])
    const a = [...kept.values()][0]
    expect(a?.opts).toEqual({ httpMetadata: { contentType: 'application/json' } })
    const stored = JSON.parse(a?.body ?? '')
    // Nothing of the browser or the network is kept beside it.
    expect(Object.keys(stored).sort()).toEqual(
      'at build cmds from head mark run seq sid sim site steps ticks v why width'.split(' '),
    )
    expect(stored).toMatchObject({ at: '2026-12-18T10:30:00.000Z', site: 'site', seq: 0 })
    // The head is what the game's check kept of it.
    expect(stored.head).toEqual({ seed: 7, mode: 'plain' })
    const later = JSON.parse([...kept.values()][1]?.body ?? '')
    expect(Object.keys(later).sort()).toEqual(
      'at build cmds from mark run seq sid sim site steps ticks v why width'.split(' '),
    )
    // What it kept reads back as the same pieces, and joins.
    const t = joinChunks([...kept.values()].map((k) => parseChunk(JSON.parse(k.body), headOf)))
    expect(t).toMatchObject({ short: false, why: 'hide' })
    expect(t.ticks.length).toBe(360 * 3)
  })

  it('answers every other request as the stats handler does, and keeps nothing', async () => {
    const { kept, send } = setup()
    const [first] = bodies()
    expect((await send(first, { origin: 'https://example.com' })).status).toBe(403)
    expect((await send(first, { origin: null })).status).toBe(403)
    expect((await send(first, { origin: 'http://game.example' })).status).toBe(403)
    const options = await send(null, { method: 'OPTIONS' })
    expect(options.status).toBe(204)
    expect(options.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(options.headers.get('Access-Control-Allow-Methods')).toBe('POST')
    expect(options.headers.get('Vary')).toBe('Origin')
    expect((await send(null, { method: 'OPTIONS', origin: 'https://example.com' })).status).toBe(
      403,
    )
    expect((await send(null, { method: 'GET' })).status).toBe(405)
    const big = await send('x'.repeat(CHUNK_MAX_BYTES + 1))
    expect([big.status, await big.text()]).toEqual([413, 'too big'])
    // Under the limit in characters and over it in bytes, with no length sent.
    const wide = await send('\u20ac'.repeat(CHUNK_MAX_BYTES / 2))
    expect([wide.status, await wide.text()]).toEqual([413, 'too big'])
    expect((await send(first, { headers: { 'Content-Length': '70000' } })).status).toBe(413)
    const notJson = await send('{')
    expect([notJson.status, await notJson.text()]).toEqual([400, 'not json'])
    const badSid = await send(first.replace(SID, 'nobody'))
    expect([badSid.status, await badSid.text()]).toEqual([400, 'bad sid'])
    expect(badSid.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    const refused = await send(first.replace('"mode":"plain"', '"mode":"odd"'))
    expect([refused.status, await refused.text()]).toEqual([400, 'head refused'])
    // A play stats batch is not a piece.
    const batch = await send(JSON.stringify({ v: 3, sid: SID, seq: 0, build: 'abc', events: [] }))
    expect(batch.status).toBe(400)
    expect(kept.size).toBe(0)
  })
})
