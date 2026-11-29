/**
 * The pure half of `@ummgames/dev/sfx`, against signals built here with known answers: where a
 * sound starts, how many hits a take has, what note it is, what beat it plays.
 */
import { describe, expect, it } from 'vitest'
import {
  bakeLoop,
  dbOf,
  inspect,
  nextTake,
  onsets,
  peakMatch,
  peakOf,
  pitch,
  RATE,
  slice,
  tempo,
  trim,
  trimSting,
} from '../../src/sfx/index.mjs'

/** @param {number} seconds */
const blank = (seconds) => new Float32Array(Math.round(seconds * RATE))

/** A sine of `hz` at `amp`, `seconds` long, written into `x` from `at` seconds. */
function tone(
  /** @type {Float32Array} */ x,
  /** @type {number} */ at,
  /** @type {number} */ seconds,
  /** @type {number} */ hz,
  amp = 0.5,
) {
  const a = Math.round(at * RATE)
  const n = Math.round(seconds * RATE)
  for (let i = 0; i < n && a + i < x.length; i++)
    x[a + i] = (x[a + i] ?? 0) + amp * Math.sin((2 * Math.PI * hz * i) / RATE)
  return x
}

/** A struck hit at `at`: a 2 kHz tone dying away over `decay` seconds. */
function hit(/** @type {Float32Array} */ x, /** @type {number} */ at, amp = 0.8, decay = 0.03) {
  const a = Math.round(at * RATE)
  for (let i = 0; a + i < x.length && i < RATE * decay * 8; i++)
    x[a + i] =
      (x[a + i] ?? 0) +
      amp * Math.exp(-i / (RATE * decay)) * Math.sin((2 * Math.PI * 2000 * i) / RATE)
  return x
}

/** A click track: a hit on every beat at `bpm` from `from` seconds, the downbeat louder. */
function clicks(/** @type {number} */ seconds, /** @type {number} */ bpm, from = 0) {
  const x = blank(seconds)
  const beat = 60 / bpm
  for (let k = 0; from + k * beat < seconds - 0.3; k++)
    hit(x, from + k * beat, k % 4 === 0 ? 0.9 : 0.5, 0.02)
  return x
}

describe('inspect', () => {
  it('reads the peak, the onset and the length', () => {
    const x = tone(blank(1), 0.12, 0.3, 440, 0.5)
    const r = inspect([x])
    expect(r.peakDb).toBeCloseTo(dbOf(0.5), 1)
    expect(r.onset).toBeGreaterThan(0.119)
    expect(r.onset).toBeLessThan(0.122)
    expect(r.seconds).toBeCloseTo(1, 5)
  })

  it('takes the louder channel', () => {
    const r = inspect([blank(0.5), tone(blank(0.5), 0.2, 0.1, 440, 0.25)])
    expect(r.peakDb).toBeCloseTo(dbOf(0.25), 1)
    expect(r.onset).toBeGreaterThan(0.199)
  })

  it('calls silence late and quiet', () => {
    const r = inspect([blank(0.5)])
    expect(r.peakDb).toBeLessThan(-150)
    expect(r.onset).toBeCloseTo(0.5, 5)
  })
})

describe('peakMatch', () => {
  it('puts the loudest sample of every channel at the level asked', () => {
    const [l, r] = peakMatch(
      [tone(blank(0.2), 0, 0.2, 300, 0.1), tone(blank(0.2), 0, 0.2, 300, 0.05)],
      -1,
    )
    expect(dbOf(peakOf(/** @type {Float32Array} */ (l)))).toBeCloseTo(-1, 3)
    expect(
      peakOf(/** @type {Float32Array} */ (r)) / peakOf(/** @type {Float32Array} */ (l)),
    ).toBeCloseTo(0.5, 3)
  })

  it('leaves silence alone', () => {
    expect(peakOf(/** @type {Float32Array} */ (peakMatch([blank(0.1)])[0]))).toBe(0)
  })
})

describe('trim', () => {
  it('cuts a one-shot to its sound', () => {
    const { out, from } = trim([tone(blank(1), 0.2, 0.1, 440)])
    expect(from).toBeGreaterThan(0.197)
    expect(from).toBeLessThan(0.2)
    const len = (out[0]?.length ?? 0) / RATE
    expect(len).toBeGreaterThan(0.099)
    expect(len).toBeLessThan(0.103)
    expect(Math.abs(out[0]?.[0] ?? 1)).toBe(0)
    expect(Math.abs(out[0]?.at(-1) ?? 1)).toBe(0)
  })

  it('does not start on hiss under -50 dBFS', () => {
    const x = tone(blank(1), 0, 1, 7000, 0.002)
    tone(x, 0.4, 0.2, 440, 0.9)
    expect(trim([x]).from).toBeGreaterThan(0.39)
  })

  it('gives silence back empty', () => {
    expect(trim([blank(0.3)]).out[0]?.length).toBe(0)
  })
})

describe('slice', () => {
  /** Each hit starts at or up to 8 ms before its true onset (one 5 ms hop and the lead). */
  const early = (/** @type {{ at: number }[]} */ hits, /** @type {number[]} */ want) =>
    hits.length === want.length &&
    hits.every((h, i) => h.at <= (want[i] ?? 0) && h.at > (want[i] ?? 0) - 0.008)

  it('cuts a take of three hits into three', () => {
    const x = blank(0.8)
    for (const at of [0.05, 0.27, 0.5]) hit(x, at)
    const hits = slice(x, 0.2)
    expect(early(hits, [0.05, 0.27, 0.5])).toBe(true)
    for (const h of hits) expect(h.hit.length).toBeLessThanOrEqual(Math.round(0.2 * RATE))
  })

  it('ends a hit at the next one', () => {
    const x = blank(0.6)
    hit(x, 0.05)
    hit(x, 0.15)
    const [first] = slice(x, 0.3)
    expect((first?.hit.length ?? 0) / RATE).toBeCloseTo(0.1, 2)
  })

  it('leaves out a faint rattle between hits', () => {
    const x = blank(0.8)
    hit(x, 0.05, 0.8)
    hit(x, 0.3, 0.05)
    hit(x, 0.55, 0.8)
    expect(early(slice(x, 0.2), [0.05, 0.55])).toBe(true)
  })

  it('keeps at most `most`', () => {
    const x = blank(1.2)
    for (let k = 0; k < 8; k++) hit(x, 0.05 + k * 0.14)
    expect(slice(x, 0.1)).toHaveLength(5)
    expect(slice(x, 0.1, { most: 8 })).toHaveLength(8)
  })
})

describe('pitch', () => {
  it('finds a struck note to the cent', () => {
    const c5 = 523.2511
    const x = blank(0.5)
    tone(x, 0, 0.5, c5, 0.6)
    tone(x, 0, 0.5, c5 * 2, 0.2)
    tone(x, 0, 0.5, c5 * 3, 0.1)
    const hz = pitch(x)
    expect(Math.abs(1200 * Math.log2(hz / c5))).toBeLessThan(2)
  })

  it('finds a note anywhere from C4 to C8, within two cents', () => {
    for (const hz of [262.4, 271, 440 * 2 ** (-45 / 1200), 1000, 3000, 4100]) {
      const found = pitch(tone(blank(0.5), 0, 0.5, hz))
      expect(Math.abs(1200 * Math.log2(found / hz))).toBeLessThan(2)
    }
  })

  it('finds a note between semitones', () => {
    const hz = 440 * 2 ** (30 / 1200)
    expect(Math.abs(1200 * Math.log2(pitch(tone(blank(0.5), 0, 0.5, hz)) / hz))).toBeLessThan(2)
  })
})

describe('tempo', () => {
  it('hears the beat played, not the beat asked, to a hundredth of a BPM', () => {
    for (const played of [101.3, 104, 107, 109.7]) {
      const t = tempo(onsets([clicks(60, played, 1.37)]), 104)
      expect(Math.abs(t.bpm - played)).toBeLessThan(0.01)
    }
  })

  it('starts on a downbeat, within 10 ms', () => {
    const t = tempo(onsets([clicks(40, 107, 1.37)]), 104)
    // The downbeats are every fourth click from 1.37 s.
    const bars = (t.start - 1.37) / ((4 * 60) / 107)
    expect(Math.abs(bars - Math.round(bars)) * ((4 * 60) / 107)).toBeLessThan(0.01)
    expect(t.start).toBeGreaterThanOrEqual(1)
  })

  it('is not pulled off the beat by eighth notes between', () => {
    const x = clicks(40, 96, 0.8)
    const beat = 60 / 96
    for (let k = 0; 0.8 + (k + 0.5) * beat < 39; k++) hit(x, 0.8 + (k + 0.5) * beat, 0.3, 0.01)
    expect(Math.abs(tempo(onsets([x]), 100).bpm - 96)).toBeLessThan(0.01)
  })
})

describe('bakeLoop', () => {
  const x = clicks(40, 120, 0.5)

  it('keeps whole bars and leaves the tail', () => {
    const b = bakeLoop([x], 120)
    expect(b.bpm).toBeCloseTo(120, 0)
    expect(b.seconds).toBeCloseTo(b.bars * 2, 2)
    expect(b.start + b.seconds).toBeLessThanOrEqual(40 - 4)
  })

  it('crossfades the bar after the end over the head', () => {
    const b = bakeLoop([x, x], 120)
    const s0 = Math.round(b.start * RATE)
    const len = b.out[0]?.length ?? 0
    // At the seam the head is the music running on from the loop's end.
    expect(b.out[0]?.[0]).toBeCloseTo(x[s0 + len] ?? 0, 6)
    // A bar in, it is the head itself.
    const bar = Math.round(2 * RATE)
    expect(b.out[1]?.[bar + 10]).toBeCloseTo(x[s0 + bar + 10] ?? 0, 6)
  })

  it('throws on a take too short for a bar', () => {
    expect(() => bakeLoop([clicks(5, 120)], 120)).toThrow(/too short/)
  })
})

describe('trimSting', () => {
  it('cuts where the sound ends and fades to nothing', () => {
    const x = tone(blank(5), 0, 2, 330)
    const t = trimSting([x])
    expect(t.seconds).toBeGreaterThan(2)
    expect(t.seconds).toBeLessThan(2.11)
    expect(t.out[0]?.at(-1)).toBe(0)
  })
})

describe('nextTake', () => {
  it('never picks the last one twice running, and reaches every one', () => {
    let s = 7
    const rand = () => {
      s = (s * 16807) % 2147483647
      return s / 2147483647
    }
    let last = -1
    const seen = new Set()
    for (let k = 0; k < 200; k++) {
      const i = nextTake(5, last, rand)
      expect(i).not.toBe(last)
      expect(i).toBeGreaterThanOrEqual(0)
      expect(i).toBeLessThan(5)
      seen.add(i)
      last = i
    }
    expect(seen.size).toBe(5)
  })

  it('picks the only take', () => {
    expect(nextTake(1, 0)).toBe(0)
    expect(nextTake(0, -1)).toBe(0)
  })

  it('covers the top draw', () => {
    expect(nextTake(3, 0, () => 0.9999999)).toBe(2)
    expect(nextTake(3, 2, () => 0.9999999)).toBe(1)
  })
})
